const modelManager = require("../helpers/modelManagerBridge").default;
const debugLogger = require("../helpers/debugLogger");
const {
  joinContinuation,
  reusablePrefix,
  transcriptOf,
  withoutFullStop,
  wrapTranscript,
} = require("../helpers/earlyCleanup");

class LocalReasoningService {
  constructor() {
    this.isProcessing = false;
    this.activeRequestId = null;
    this.abortController = null;
    // The last dictation cleanup's model and prompt, which the next one almost always
    // shares, and the cleanup running ahead of it.
    this.cleanupRequest = null;
    this.early = null;
  }

  // Cleans what has been said so far, on a server that is already up. Best effort: the
  // cleanup after stop checks that its request matches before using any of it.
  cleanEarly(priorText, segment) {
    const request = this.cleanupRequest;
    const server = modelManager.serverManager;
    if (!request || this.isProcessing || !server?.ready) return;
    if (modelManager.currentServerModelId !== request.modelId) return;
    const text = withoutFullStop([priorText, segment.trim()].filter(Boolean).join(" "));
    this.early?.controller.abort();
    const controller = new AbortController();
    const early = { ...request, text, output: null, controller };
    this.early = early;
    early.done = modelManager
      .runInference(request.modelId, wrapTranscript(text), {
        maxTokens: this.calculateMaxTokens(text.length),
        temperature: 0,
        systemPrompt: request.systemPrompt,
        disableThinking: true,
        busyWaitMs: 0,
        signal: controller.signal,
      })
      .then((output) => {
        early.output = output;
      })
      .catch(() => {});
  }

  // What this request can continue from the early cleanup, if anything.
  _earlyPrefix(early, text, modelId, config) {
    const transcript = transcriptOf(text);
    if (transcript === null || config.temperature !== 0) return null;
    const systemPrompt = config.systemPrompt || "";
    this.cleanupRequest = { modelId, systemPrompt };
    return reusablePrefix(early, { modelId, systemPrompt, transcript });
  }

  async isAvailable() {
    try {
      await modelManager.ensureLlamaCpp();
      const models = await modelManager.getAllModels();
      return models.some((model) => model.isDownloaded);
    } catch {
      return false;
    }
  }

  async processText(text, modelId, config = {}) {
    debugLogger.logReasoning("LOCAL_BRIDGE_START", {
      modelId,
      textLength: text.length,
      hasConfig: Object.keys(config).length > 0,
    });

    if (this.isProcessing) {
      // Typed so the renderer can translate it: a note summarised in parts
      // holds this bridge for minutes, and whatever arrives meanwhile (another
      // note's action, dictation cleanup) used to surface this text raw.
      throw Object.assign(new Error("Already processing a request"), { code: "LOCAL_MODEL_BUSY" });
    }

    this.isProcessing = true;
    this.activeRequestId = config.requestId ?? null;
    const abortController = new AbortController();
    this.abortController = abortController;
    const startTime = Date.now();

    try {
      config.signal?.throwIfAborted();
      const early = this.early;
      this.early = null;
      if (early && !early.output) {
        // Waiting for one still running would cost what it was meant to save.
        early.controller.abort();
        await early.done;
        config.signal?.throwIfAborted();
      }
      const assistantPrefix = this._earlyPrefix(early, text, modelId, config);
      const inferenceConfig = {
        maxTokens: config.maxTokens ?? this.calculateMaxTokens(text.length),
        temperature: config.temperature ?? 0.7,
        topK: config.topK ?? 40,
        topP: config.topP ?? 0.9,
        repeatPenalty: config.repeatPenalty ?? 1.1,
        systemPrompt: config.systemPrompt || "",
        disableThinking: config.disableThinking !== false,
        requireCompleteOutput: config.requireCompleteOutput,
        responseFormat: config.responseFormat,
        refuseClippedByWindow: config.refuseClippedByWindow,
        // A minimum context window for this request. Rebuilding this object
        // field-by-field is what silently orphaned it before #2142: it was
        // declared, written by selection editing, and never forwarded.
        contextSize: config.contextSize,
        // How long to wait for another model's answer before giving up.
        busyWaitMs: config.busyWaitMs,
      };

      debugLogger.logReasoning("LOCAL_BRIDGE_INFERENCE", {
        modelId,
        config: inferenceConfig,
      });

      const output = await modelManager.runInference(modelId, text, {
        ...inferenceConfig,
        assistantPrefix,
        signal: config.signal
          ? AbortSignal.any([config.signal, abortController.signal])
          : abortController.signal,
      });
      config.signal?.throwIfAborted();
      const result = assistantPrefix ? joinContinuation(assistantPrefix, output) : output;
      let cleanResult = result;
      // Thinking tags inside a JSON string are document data. The caller
      // validates the complete envelope instead of stripping anything from it.
      if (!config.responseFormat) {
        const stripThinking = config.disableThinking !== false;
        cleanResult = stripThinking
          ? (await import("../helpers/stripThinking.js")).stripThinkingTags(result)
          : result.trim();
      }

      const processingTime = Date.now() - startTime;

      debugLogger.logReasoning("LOCAL_BRIDGE_SUCCESS", {
        modelId,
        processingTimeMs: processingTime,
        continuedEarlyCleanup: !!assistantPrefix,
        resultLength: cleanResult.length,
        resultPreview: cleanResult.substring(0, 100) + (cleanResult.length > 100 ? "..." : ""),
      });

      return cleanResult;
    } catch (error) {
      const processingTime = Date.now() - startTime;

      debugLogger.logReasoning("LOCAL_BRIDGE_ERROR", {
        modelId,
        processingTimeMs: processingTime,
        error: error.message,
        stack: error.stack,
      });

      throw error;
    } finally {
      this.isProcessing = false;
      this.activeRequestId = null;
      this.abortController = null;
    }
  }

  // Only the caller that tagged the request can abort it, so a cancelled note
  // never kills a dictation cleanup that took the slot after it. The abort also
  // reaches a request still waiting for the server, which would otherwise swap
  // its model in and run anyway once the other model's answer is done.
  cancel(requestId) {
    if (!requestId || requestId !== this.activeRequestId) return;
    this.abortController?.abort();
    modelManager.cancelInference();
  }

  calculateMaxTokens(textLength, minTokens = 512, maxTokens = 2048, multiplier = 2) {
    return Math.max(minTokens, Math.min(textLength * multiplier, maxTokens));
  }
}

module.exports = {
  default: new LocalReasoningService(),
};
