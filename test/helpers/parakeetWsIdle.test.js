const test = require("node:test");
const assert = require("node:assert/strict");
const ParakeetWsServer = require("../../src/helpers/parakeetWsServer");
const { createLocalSpeechPrewarm } = require("../../src/helpers/localSpeechPrewarm");

const MINUTE = 60 * 1000;

function readyServer(t, { runtime = "offline" } = {}) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const server = new ParakeetWsServer();
  let stops = 0;
  server.stop = async () => {
    stops++;
    server.ready = false;
  };
  server.ready = true;
  server.modelRuntime = runtime;
  server.postponeIdleStop();
  return { server, stops: () => stops, pass: (minutes) => t.mock.timers.tick(minutes * MINUTE) };
}

test("the speech engine is unloaded after 10 idle minutes, counted from the last use", (t) => {
  const { server, stops, pass } = readyServer(t);
  pass(9);
  server.reserveTranscription()();
  pass(9);
  assert.equal(stops(), 0);
  pass(1);
  assert.equal(stops(), 1);
});

test("a transcription that is still running keeps the engine", (t) => {
  const { server, stops, pass } = readyServer(t);
  const release = server.reserveTranscription();
  pass(25);
  assert.equal(stops(), 0);
  release();
  pass(10);
  assert.equal(stops(), 1);
});

test("Keep model loaded and a live stream's engine are never unloaded", (t) => {
  const { server, stops, pass } = readyServer(t);
  server.setKeepResident(true);
  pass(60);
  assert.equal(stops(), 0);
  server.setKeepResident(false);
  pass(10);
  assert.equal(stops(), 1);
});

test("an online engine is left to its stream", (t) => {
  const { stops, pass } = readyServer(t, { runtime: "online" });
  pass(60);
  assert.equal(stops(), 0);
});

test("a recording that starts just before the idle stop keeps the engine", (t) => {
  const { server, stops, pass } = readyServer(t);
  const prewarm = createLocalSpeechPrewarm({
    parakeetManager: {
      isModelDownloaded: () => true,
      getServerStatus: () => ({ running: true }),
      serverManager: { wsServer: server },
    },
  });
  prewarm.setRoute({ engine: "parakeet", model: "m" });
  pass(9.9);
  prewarm.setLifecycleState("recording");
  pass(1);
  assert.equal(stops(), 0);
});
