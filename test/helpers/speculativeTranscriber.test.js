const test = require("node:test");
const assert = require("node:assert/strict");

const load = () => import("../../src/helpers/speculativeTranscriber.js");
const frames = (count, level) =>
  Array.from({ length: count }, () => new Int16Array(800).fill(Math.round(level * 0x7fff)));
const speech = (count) => frames(count, 0.2);
const pause = (count) => frames(count, 0.0005);

async function run(decode, chunks, total) {
  const { SpeculativeTranscriber } = await load();
  const transcriber = new SpeculativeTranscriber(decode);
  for (const chunk of chunks) transcriber.push(chunk);
  return transcriber.finish(total ?? chunks.length * 800);
}

test("a pause decodes what came before it, and stop decodes only the rest", async () => {
  const lengths = [];
  const texts = ["I would rather.", "Use my voice."];
  const text = await run(
    async (samples) => {
      lengths.push(samples.length / 800);
      return texts[lengths.length - 1];
    },
    [...speech(80), ...pause(12), ...speech(30)]
  );
  assert.equal(text, "I would rather Use my voice.", "the join loses its full stop");
  assert.equal(lengths.length, 2);
  assert.equal(lengths[0] + lengths[1], 122, "no audio is lost or decoded twice");
});

test("a short breath and a short opening don't split the dictation", async () => {
  const decode = async () => assert.fail("nothing should decode early");
  assert.equal(await run(decode, [...speech(80), ...pause(6), ...speech(20)]), null);
  assert.equal(await run(decode, [...speech(20), ...pause(14), ...speech(10)]), null);
});

test("the caller decodes the recording itself when the early text can't stand in for it", async () => {
  const chunks = [...speech(80), ...pause(12), ...speech(30)];
  const failing = async () => {
    throw new Error("engine stopped");
  };
  assert.equal(await run(failing, chunks), null);
  assert.equal(await run(async () => "text", chunks, 1), null, "lengths differ");
  assert.equal(await run(async () => "", chunks), null, "only silence was heard");
});
