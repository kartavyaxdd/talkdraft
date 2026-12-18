const test = require("node:test");
const assert = require("node:assert/strict");

const load = () => import("../../src/services/ai/providers.ts");

const recorder = (statuses) => {
  const calls = [];
  const fetch = async (_url, init) => {
    calls.push(init.body);
    return { status: statuses[calls.length - 1] ?? 200 };
  };
  return { calls, fetch };
};

test("withThinkingOff adds enable_thinking:false and keeps other template kwargs", async () => {
  const { withThinkingOff } = await load();
  const { calls, fetch } = recorder([200]);
  const body = JSON.stringify({ model: "m", chat_template_kwargs: { foo: 1 } });
  const res = await withThinkingOff(fetch)("u", { method: "POST", body });
  assert.equal(res.status, 200);
  assert.equal(calls.length, 1);
  assert.deepEqual(JSON.parse(calls[0]).chat_template_kwargs, { foo: 1, enable_thinking: false });
});

test("withThinkingOff resends the original body when the server refuses the field", async () => {
  const { withThinkingOff } = await load();
  const { calls, fetch } = recorder([400, 200]);
  const body = JSON.stringify({ model: "m" });
  const res = await withThinkingOff(fetch)("u", { method: "POST", body });
  assert.equal(res.status, 200);
  assert.equal(calls.length, 2);
  assert.equal(calls[1], body);
});

test("withThinkingOff passes non-JSON bodies through untouched", async () => {
  const { withThinkingOff } = await load();
  const { calls, fetch } = recorder([200]);
  await withThinkingOff(fetch)("u", { method: "POST", body: "not json" });
  assert.deepEqual(calls, ["not json"]);
});
