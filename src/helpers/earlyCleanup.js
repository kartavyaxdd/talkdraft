// Cleans a dictation's earlier phrases while the rest is still being spoken, so the
// cleanup after stop only has to write the ending. Used by localReasoningBridge.js.
const TRANSCRIPT = /^<transcript>\n([\s\S]*)\n<\/transcript>$/;
// The words nearest the join are written again, since what follows can change them.
const REWRITTEN_WORDS = 6;
const MIN_KEPT_WORDS = 4;
// A correction can reach back into what was already cleaned ("Tuesday, no wait,
// Wednesday"), so the whole transcript is cleaned again. English only: so is the caller.
const CORRECTION =
  /\b(no|nope|not|wait|actually|sorry|or rather|instead|mean|meant|scratch|delete|remove|correction|oops|never ?mind|change|make (it|that))\b/i;

function transcriptOf(prompt) {
  return TRANSCRIPT.exec(prompt)?.[1] ?? null;
}

function wrapTranscript(text) {
  return `<transcript>\n${text}\n</transcript>`;
}

// The same join as SpeculativeTranscriber's, so the text at stop starts with this one.
function withoutFullStop(text) {
  return text.trim().replace(/\.$/, "");
}

/**
 * How the cleanup of `transcript` can begin, given that `early.text` was cleaned into
 * `early.output` under the same request, or null when it must be written from the start.
 */
function reusablePrefix(early, { modelId, systemPrompt, transcript }) {
  if (!early?.output || early.modelId !== modelId || early.systemPrompt !== systemPrompt)
    return null;
  if (!transcript.startsWith(early.text)) return null;
  if (CORRECTION.test(transcript.slice(early.text.length))) return null;
  const words = early.output.trim().split(" ");
  const kept = words.slice(0, -REWRITTEN_WORDS);
  return kept.length >= MIN_KEPT_WORDS ? kept.join(" ") : null;
}

// llama-server answers a prefilled turn with the continuation alone or with the whole
// turn, depending on its version.
function joinContinuation(prefix, output) {
  if (output.startsWith(prefix)) return output;
  return /^[\s.,;:!?]/.test(output) ? prefix + output : `${prefix} ${output}`;
}

module.exports = {
  joinContinuation,
  reusablePrefix,
  transcriptOf,
  withoutFullStop,
  wrapTranscript,
};
