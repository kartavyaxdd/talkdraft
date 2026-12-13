const test = require("node:test");
const assert = require("node:assert/strict");
const { createRendererServer, installBrowserGlobals } = require("../lib/rendererTestHarness");
const { REALTIME_TOKEN_PROVIDERS } = require("../../src/helpers/realtimeTokenProviders");

async function loadSettingsWithStorage(t, initialStorage = {}) {
  const { storage } = installBrowserGlobals(t, {
    initialStorage: { customDictionary: '["OpenWhispr"]', ...initialStorage },
    window: {
      electronAPI: {
        getOpenAIKey: async () => "",
        setDictionary: async () => {},
        syncNotificationPreferences: async () => {},
      },
    },
  });
  const vite = await createRendererServer(t, {
    cachePrefix: "openwhispr-preview-default-test-",
  });
  const { useSettingsStore } = await vite.ssrLoadModule("/stores/settingsStore.ts");
  return { storage, useSettingsStore };
}

test("showTranscriptionPreview defaults off, so the pill shows only the waveform, and can be turned on", async (t) => {
  const { storage, useSettingsStore } = await loadSettingsWithStorage(t, {});
  assert.equal(useSettingsStore.getState().showTranscriptionPreview, false);

  useSettingsStore.getState().setShowTranscriptionPreview(true);
  assert.equal(storage.getItem("showTranscriptionPreview"), "true");
  assert.equal(useSettingsStore.getState().showTranscriptionPreview, true);
});

test("showTranscriptionPreview preserves a saved preference", async (t) => {
  const { useSettingsStore } = await loadSettingsWithStorage(t, {
    showTranscriptionPreview: "true",
  });
  assert.equal(useSettingsStore.getState().showTranscriptionPreview, true);
});

test("gemini-realtime token provider forwards supportsLivePartials and preserves compatibility with older API responses", async () => {
  const streamingToken = await REALTIME_TOKEN_PROVIDERS["gemini-realtime"](
    {
      postServerToken: async () => ({
        token: "gw-token-live",
        websocketUrl: "wss://gw.openwhispr.com/v1/gemini/live",
        model: "gemini-transcribe-live-1",
        routedBackend: "vertex-gemini-live",
        supportsLivePartials: true,
        cleanup: true,
        cleanupModel: "gemma-4-31b",
      }),
    },
    { mode: "openwhispr", purpose: "dictation", gatewayVersion: 1, language: "nl" },
    1
  );
  assert.equal(streamingToken.supportsLivePartials, true);
  assert.equal(streamingToken.routedBackend, "vertex-gemini-live");

  const batchedToken = await REALTIME_TOKEN_PROVIDERS["gemini-realtime"](
    {
      postServerToken: async () => ({
        token: "gw-token-batch",
        websocketUrl: "wss://gw.openwhispr.com/v1/gemini/live",
        model: "gpt-transcribe",
        routedBackend: "openai-gpt-transcribe",
        supportsLivePartials: false,
        cleanup: true,
      }),
    },
    { mode: "openwhispr", purpose: "dictation", gatewayVersion: 1, language: "ru" },
    1
  );
  assert.equal(batchedToken.supportsLivePartials, false);
  assert.equal(batchedToken.routedBackend, "openai-gpt-transcribe");

  const legacyServerToken = await REALTIME_TOKEN_PROVIDERS["gemini-realtime"](
    {
      postServerToken: async () => ({
        token: "gw-token-legacy",
        websocketUrl: "wss://gw.openwhispr.com/v1/gemini/live",
        model: "gpt-transcribe",
        routedBackend: "openai-gpt-transcribe",
        cleanup: false,
      }),
    },
    { mode: "openwhispr", purpose: "dictation", gatewayVersion: 1, language: "ru" },
    1
  );
  assert.equal("supportsLivePartials" in legacyServerToken, false);
  assert.equal(legacyServerToken.routedBackend, "openai-gpt-transcribe");
});
