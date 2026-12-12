const test = require("node:test");
const assert = require("node:assert/strict");
const {
  isUserAction,
  parseDueDate,
  dedupeKey,
  actionJobs,
} = require("../../src/helpers/calendarActionItems");

test("filters case-insensitive whole names, self assignments and direct address", () => {
  for (const text of [
    "Send report — ANN",
    "Ask Ann for feedback — Bob",
    "Send report — You",
    "Can you send the report?",
    "You need to check the draft",
  ]) {
    assert.equal(isUserAction(text, "Ann"), true, text);
  }
  for (const text of [
    "Ask Anna",
    "Annual report — Bob",
    "Bob will ask you for help",
    "Send report — Them",
    "Everyone review the draft",
    "Please send the report — Bob",
  ]) {
    assert.equal(isUserAction(text, "Ann"), false, text);
  }
  assert.equal(isUserAction("Send report — You", ""), false);
  assert.equal(isUserAction("Ask ÉLODIE", "Élodie"), true);
  assert.equal(isUserAction("Ask Élodiex", "Élodie"), false);
  assert.equal(isUserAction("Ask A+B", "A+B"), true);
});

test("due dates validate ISO dates and resolve relative days against the meeting", () => {
  const anchor = new Date(2026, 11, 31, 14);
  assert.equal(parseDueDate("due tomorrow", anchor), "2027-01-01");
  assert.equal(parseDueDate("due today", anchor), "2026-12-31");
  assert.equal(parseDueDate("by Friday", anchor), "2027-01-01");
  assert.equal(parseDueDate("due January 3", anchor), "2027-01-03");
  assert.equal(parseDueDate("due March 3, 2027", anchor), "2027-03-03");
  assert.equal(parseDueDate("due 2028-02-29", anchor), "2028-02-29");
  assert.equal(parseDueDate("due 2027-02-29", anchor), null);
  assert.equal(parseDueDate("due April 31", anchor), null);
  assert.equal(parseDueDate("due 03/04", anchor), null);
  assert.equal(parseDueDate("no deadline", anchor), null);
});

test("stable keys normalize case, whitespace and Unicode with unambiguous fields", () => {
  const key = dedupeKey("meeting", "  Send  REPORT ", "2026-12-31");
  assert.match(key, /^[a-f0-9]{64}$/);
  assert.equal(key, dedupeKey("meeting", "send report", "2026-12-31"));
  assert.notEqual(key, dedupeKey("other", "send report", "2026-12-31"));
  assert.notEqual(key, dedupeKey("meeting", "send report", null));
  assert.notEqual(dedupeKey("ab", "c", null), dedupeKey("a", "bc", null));
});

const note = {
  id: 7,
  client_note_id: "meeting-7",
  title: "Planning",
  created_at: "2026-12-31T14:00:00",
  enhanced_content:
    "- [ ] Send report tomorrow — [Ann](mention:ann)\n- [ ] Check draft — You\n- [x] Done — Ann\n- [ ] Other — Bob",
};

test("existing unchecked items become all-day events or fixed next-morning reminders", () => {
  const now = new Date(2027, 0, 2, 18);
  const jobs = actionJobs(note, "Ann", now);
  assert.equal(jobs.length, 2);
  assert.deepEqual(jobs[0].event.start, { date: "2027-01-01" });
  assert.deepEqual(jobs[0].event.end, { date: "2027-01-02" });
  const reminder = jobs[1].event;
  const start = new Date(reminder.start.dateTime);
  assert.equal(start.getHours(), 9);
  assert.equal(start.getDate(), 3);
  assert.equal(new Date(reminder.end.dateTime) - start, 15 * 60000);
  assert.match(reminder.description, /Planning\nOpenWhispr meeting: meeting-7/);
  assert.equal(jobs[0].event.extendedProperties.private.owInstanceKey, jobs[0].key);
  assert.match(jobs[0].event.id, /^[0-9a-v]{5,1024}$/);
});
