const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const CalendarActionQueue = require("../../src/helpers/calendarActionQueue");

const note = {
  id: 1,
  title: "Planning",
  created_at: "2026-12-12T12:00:00",
  enhanced_content: "- [ ] Send report — Ann",
};
function fixture(t, send = async () => {}, options) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ow-calendar-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "queue.json");
  const queue = new CalendarActionQueue(file, send, options);
  queue.settings({ userName: "Ann", calendarSync: { mode: "review" } });
  return { queue, file };
}

test("pending jobs persist across restarts and never send without approval", async (t) => {
  let sent = 0;
  const { queue, file } = fixture(t);
  queue.enqueue(note, "ann@test");
  const next = new CalendarActionQueue(file, async () => {
    sent++;
  });
  await next.retry();
  assert.equal(sent, 0);
  assert.equal(next.state.calendarSync.mode, "review");
  const key = next.state.jobs[0].key;
  next.review(key, true);
  const approved = new CalendarActionQueue(file, async () => {
    sent++;
  });
  await approved.retry();
  assert.equal(sent, 1);
  const synced = new CalendarActionQueue(file, async () => {
    sent++;
  });
  synced.enqueue(note, "ann@test");
  assert.equal(synced.state.jobs.length, 0);
  assert.deepEqual(synced.state.synced, [key]);
});

test("dismissal persists, duplicate extraction is ignored, auto only approves new items", async (t) => {
  const { queue, file } = fixture(t);
  queue.enqueue(note, "ann@test");
  queue.enqueue(note, "ann@test");
  assert.equal(queue.state.jobs.length, 1);
  queue.settings({ userName: "Ann", calendarSync: { mode: "auto" } });
  assert.equal(queue.state.jobs[0].status, "pending");
  queue.review(queue.state.jobs[0].key, false);
  const next = new CalendarActionQueue(file, async () => {});
  next.enqueue(note, "ann@test");
  assert.equal(next.state.jobs.length, 0);
  next.enqueue({ ...note, id: 2 }, "ann@test");
  assert.equal(next.state.jobs[0].status, "approved");
  await next.retry();
  assert.equal(next.state.jobs.length, 0);
});

test("network and server failures persist with exponential backoff and fixed event dates", async (t) => {
  let now = 100000;
  let calls = 0;
  const { queue, file } = fixture(
    t,
    async () => {
      calls++;
      throw new Error("offline");
    },
    { now: () => now }
  );
  queue.settings({ userName: "Ann", calendarSync: { mode: "auto" } });
  queue.enqueue(note, "ann@test");
  const start = queue.state.jobs[0].event.start;
  await queue.retry();
  assert.equal(calls, 1);
  assert.equal(queue.state.jobs[0].nextAttempt, now + 60000);
  await queue.retry();
  assert.equal(calls, 1);
  now += 60000;
  const next = new CalendarActionQueue(
    file,
    async () => {
      throw Object.assign(new Error("server"), { statusCode: 503 });
    },
    { now: () => now }
  );
  await next.retry();
  assert.equal(next.state.jobs[0].nextAttempt, now + 120000);
  assert.deepEqual(next.state.jobs[0].event.start, start);
  now += 120000;
  next.send = async () => {
    calls++;
  };
  await next.retry();
  assert.equal(next.state.jobs.length, 0);
  assert.equal(calls, 2);
});

test("only validation failures are dropped and logged; auth/rate limits stay queued", async (t) => {
  const logs = [];
  const { queue } = fixture(
    t,
    async (job) => {
      throw Object.assign(new Error("API"), {
        statusCode: Number(job.event.summary.match(/\d+/)[0]),
      });
    },
    { log: (...args) => logs.push(args) }
  );
  queue.settings({ userName: "Ann", calendarSync: { mode: "auto" } });
  queue.enqueue(
    {
      ...note,
      enhanced_content: [400, 401, 403, 429, 503]
        .map((status) => `- [ ] Action ${status} — Ann`)
        .join("\n"),
    },
    "ann@test"
  );
  await queue.retry();
  assert.equal(logs.length, 1);
  assert.equal(queue.state.jobs.length, 4);
  assert.equal(queue.state.dismissed.length, 1);
});

test("concurrent retries send once and aborted work remains queued", async (t) => {
  let resolve;
  let calls = 0;
  const { queue } = fixture(t, async () => {
    calls++;
    await new Promise((done) => {
      resolve = done;
    });
  });
  queue.settings({ userName: "Ann", calendarSync: { mode: "auto" } });
  queue.enqueue(note, "ann@test");
  const first = queue.retry();
  await queue.retry();
  assert.equal(calls, 1);
  resolve();
  await first;
  queue.enqueue({ ...note, id: 2 }, "ann@test");
  await queue.retry(AbortSignal.abort());
  assert.equal(queue.state.jobs.length, 1);
});

test("corrupt queues are preserved instead of silently overwritten", (t) => {
  const { file } = fixture(t);
  fs.writeFileSync(file, "broken");
  assert.throws(() => new CalendarActionQueue(file, async () => {}));
  assert.equal(fs.readFileSync(file, "utf8"), "broken");
});
