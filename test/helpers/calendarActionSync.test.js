const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

function fixture(t, fetch) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ow-action-sync-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const original = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === "electron")
      return {
        app: { getPath: () => dir },
        net: { fetch },
        BrowserWindow: { getAllWindows: () => [] },
      };
    if (request === "./secretCrypto")
      return {
        encrypt: (value) => Buffer.from(`encrypted:${value}`),
        decrypt: (blob) => ({ value: blob.toString().slice(10) }),
      };
    return original.call(this, request, parent, isMain);
  };
  let Manager;
  try {
    delete require.cache[require.resolve("../../src/helpers/googleCalendarManager")];
    delete require.cache[require.resolve("../../src/helpers/googleCalendarOAuth")];
    Manager = require("../../src/helpers/googleCalendarManager");
  } finally {
    Module._load = original;
  }
  const login = {
    id: 1,
    google_email: "ann@test",
    access_token: "access",
    refresh_token: "refresh",
    expires_at: Date.now() + 3600000,
    scope: "https://www.googleapis.com/auth/calendar.events",
  };
  const db = {
    activeAccountId: "a",
    getGoogleTokens: () => login,
    getGoogleTokensByEmail: (email) => (email === login.google_email ? login : null),
    updateGoogleTokens: (_id, values) => {
      Object.assign(login, values);
      return { success: true };
    },
  };
  const manager = new Manager(db, null, {});
  return { manager, db, login };
}
const response = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
const note = {
  id: 7,
  title: "Planning",
  created_at: "2026-12-12T12:00:00",
  enhanced_content: "- [ ] Send report — Ann",
};

test("processed action reaches review, approval and Google with server dedupe before POST", async (t) => {
  const calls = [];
  const { manager } = fixture(t, async (url, options) => {
    calls.push({ url, options });
    return response(options.method === "POST" ? { id: "created" } : { items: [] });
  });
  const queue = manager.getActionQueue();
  queue.settings({ userName: "Ann", calendarSync: { mode: "review" } });
  manager.enqueueActions(note);
  await queue.retry(manager._syncAbort.signal);
  assert.equal(calls.length, 0);
  const key = queue.state.jobs[0].key;
  queue.review(key, true);
  await queue.retry(manager._syncAbort.signal);
  assert.equal(calls.length, 2);
  assert.equal(
    new URL(calls[0].url).searchParams.get("privateExtendedProperty"),
    `owInstanceKey=${key}`
  );
  assert.equal(calls[1].url, "https://www.googleapis.com/calendar/v3/calendars/primary/events");
  const event = JSON.parse(calls[1].options.body);
  assert.equal(event.extendedProperties.private.owInstanceKey, key);
  assert.equal(calls[1].options.headers.Authorization, "Bearer access");
  assert.equal(queue.state.jobs.length, 0);
  manager.enqueueActions(note);
  assert.equal(queue.state.jobs.length, 0);
});

test("server private property prevents creation after the local key store was reset", async (t) => {
  let calls = 0;
  const { manager } = fixture(t, async () => {
    calls++;
    return response({ items: [{ id: "existing" }] });
  });
  const queue = manager.getActionQueue();
  queue.settings({ userName: "Ann", calendarSync: { mode: "auto" } });
  manager.enqueueActions(note);
  await queue.retry(manager._syncAbort.signal);
  assert.equal(calls, 1);
  assert.equal(queue.state.synced.length, 1);
});

test("a lost POST response recovers by deterministic ID without a duplicate", async (t) => {
  let key,
    calls = 0;
  const { manager } = fixture(t, async (url, options) => {
    calls++;
    if (url.includes("?")) return response({ items: [] });
    if (options.method === "POST") return response({}, 409);
    assert.ok(url.endsWith(`/0a${key}`));
    return response({ extendedProperties: { private: { owInstanceKey: key } } });
  });
  const queue = manager.getActionQueue();
  queue.settings({ userName: "Ann", calendarSync: { mode: "auto" } });
  manager.enqueueActions(note);
  key = queue.state.jobs[0].key;
  await queue.retry(manager._syncAbort.signal);
  assert.equal(calls, 3);
  assert.equal(queue.state.jobs.length, 0);
});

test("jobs remain bound to the original login and queues are scoped to the app account", async (t) => {
  const { manager, db, login } = fixture(t, async () => {
    throw new Error("should not fetch");
  });
  const queue = manager.getActionQueue();
  queue.settings({ userName: "Ann", calendarSync: { mode: "auto" } });
  manager.enqueueActions(note);
  login.google_email = "bob@test";
  await queue.retry(manager._syncAbort.signal);
  assert.equal(queue.state.jobs[0].email, "ann@test");
  assert.match(queue.state.jobs[0].error, /original/);
  manager._haltSync();
  manager._actionQueue = null;
  db.activeAccountId = "b";
  assert.equal(manager.getActionQueue().state.jobs.length, 0);
  assert.equal(manager.getActionQueue().state.userName, "");
  manager._actionQueue = null;
  db.activeAccountId = "a";
  assert.equal(manager.getActionQueue().state.jobs.length, 1);
});

test("refresh tokens migrate to secure storage and decrypt only when used", async (t) => {
  const { manager, login } = fixture(t);
  await manager.oauth.getValidAccessToken("ann@test");
  assert.match(login.refresh_token, /^owenc:/);
  assert.notEqual(login.refresh_token, "refresh");
  login.expires_at = 0;
  manager.oauth.refreshAccessToken = async (token) => {
    assert.equal(token, "refresh");
    return { access_token: "new", refresh_token: "rotated", expires_in: 3600 };
  };
  assert.equal(await manager.oauth.getValidAccessToken("ann@test"), "new");
  assert.equal(manager.oauth.decodeRefreshToken(login.refresh_token), "rotated");
});

test("old read-only grants stay queued until renewed consent", async (t) => {
  const { manager, login } = fixture(t, async () => {
    throw new Error("should not fetch");
  });
  login.scope = "https://www.googleapis.com/auth/calendar.events.readonly";
  const queue = manager.getActionQueue();
  queue.settings({ userName: "Ann", calendarSync: { mode: "auto" } });
  manager.enqueueActions(note);
  await queue.retry(manager._syncAbort.signal);
  assert.match(queue.state.jobs[0].error, /Reconnect/);
});

test("actions extracted before connecting Google stay queued and bind to the first login", async (t) => {
  const { manager, db, login } = fixture(t, async (_url, options) =>
    response(options.method === "POST" ? {} : { items: [] })
  );
  db.getGoogleTokens = () => null;
  const queue = manager.getActionQueue();
  queue.settings({ userName: "Ann", calendarSync: { mode: "auto" } });
  manager.enqueueActions(note);
  assert.equal(queue.state.jobs[0].email, null);
  await queue.retry(manager._syncAbort.signal);
  assert.match(queue.state.jobs[0].error, /Connect Google/);
  db.getGoogleTokens = () => login;
  queue.state.jobs[0].nextAttempt = 0;
  await queue.retry(manager._syncAbort.signal);
  assert.equal(queue.state.jobs.length, 0);
  assert.equal(queue.state.synced.length, 1);
});
