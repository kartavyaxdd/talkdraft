const test = require("node:test");
const assert = require("node:assert/strict");
const { joinContinuation, reusablePrefix } = require("../../src/helpers/earlyCleanup");

const early = {
  modelId: "m",
  systemPrompt: "s",
  text: "um the meeting with Sarah is on Tuesday at three and we need the budget",
  output: "The meeting with Sarah is on Tuesday at 3 and we need the budget.",
};
const request = (rest, extra) => ({
  modelId: "m",
  systemPrompt: "s",
  transcript: early.text + rest,
  ...extra,
});

test("an ending continues the early cleanup, less the words it may change", () => {
  assert.equal(
    reusablePrefix(early, request(" for the new office")),
    "The meeting with Sarah is on Tuesday at"
  );
});

test("a correction, another request or another transcript starts from the beginning", () => {
  assert.equal(reusablePrefix(early, request(" no wait it's on Wednesday")), null);
  assert.equal(reusablePrefix(early, request(" Actually Wednesday")), null);
  assert.equal(reusablePrefix(early, request("", { systemPrompt: "formal" })), null);
  assert.equal(reusablePrefix(early, request("", { modelId: "other" })), null);
  assert.equal(reusablePrefix(early, request("", { transcript: "something else" })), null);
  assert.equal(reusablePrefix({ ...early, output: null }, request("")), null, "unfinished");
  assert.equal(reusablePrefix({ ...early, output: "Too short." }, request("")), null);
  assert.equal(reusablePrefix(null, request("")), null);
});

test("a continuation joins its prefix whether or not the server repeats it", () => {
  assert.equal(joinContinuation("Send it", " to Sam."), "Send it to Sam.");
  assert.equal(joinContinuation("Send it", "to Sam."), "Send it to Sam.");
  assert.equal(joinContinuation("Send it", ", please."), "Send it, please.");
  assert.equal(joinContinuation("Send it", "Send it to Sam."), "Send it to Sam.");
});
