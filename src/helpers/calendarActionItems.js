const crypto = require("crypto");
const { parseDbTimestamp } = require("./dbTimestamp");

const normalizeText = (text) => text.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();

function isUserAction(text, userName) {
  const name = userName.normalize("NFKC").trim().replace(/\s+/gu, " ");
  if (!name) return false;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (
    new RegExp(`(?<![\\p{L}\\p{M}\\p{N}_])${escaped}(?![\\p{L}\\p{M}\\p{N}_])`, "iu").test(
      text.normalize("NFKC").replace(/\s+/gu, " ")
    )
  )
    return true;
  if (
    /(?:—|–|assigned to:?)\s*(?:you|me|myself)\s*[.!]?$/iu.test(text) ||
    /^(?:you|me):\s/iu.test(text)
  )
    return true;
  // A request explicitly assigned to somebody else is not direct address.
  if (/(?:—|–)\s*\S/iu.test(text)) return false;
  return /^(?:you\s+(?:will|should|need to|must)|can you|could you|please)\b/iu.test(text);
}

function localDate(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

// Relative dates refer to the meeting, never to the time a retry happens.
// Deliberately avoid guessing ambiguous numeric dates such as 03/04.
function parseDueDate(text, anchor = new Date()) {
  const iso = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/u);
  if (iso) {
    const date = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
    return localDate(date) === iso[0] ? iso[0] : null;
  }
  const date = new Date(anchor);
  if (!Number.isFinite(date.getTime())) return null;
  if (/\btomorrow\b/iu.test(text)) date.setDate(date.getDate() + 1);
  else if (/\btoday\b/iu.test(text)) {
    /* meeting day */
  } else {
    const weekday = text.match(
      /\b(?:by|due(?: on)?|on|next)\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/iu
    );
    if (weekday) {
      const day = [
        "sunday",
        "monday",
        "tuesday",
        "wednesday",
        "thursday",
        "friday",
        "saturday",
      ].indexOf(weekday[1].toLowerCase());
      date.setDate(date.getDate() + ((day - date.getDay() + 7) % 7 || 7));
    } else {
      const monthDate = text.match(
        /\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?\b/iu
      );
      if (!monthDate) return null;
      const month = [
        "january",
        "february",
        "march",
        "april",
        "may",
        "june",
        "july",
        "august",
        "september",
        "october",
        "november",
        "december",
      ].indexOf(monthDate[1].toLowerCase());
      date.setFullYear(Number(monthDate[3] || date.getFullYear()), month, 1);
      date.setDate(Number(monthDate[2]));
      if (date.getMonth() !== month) return null;
      if (!monthDate[3] && date < new Date(anchor).setHours(0, 0, 0, 0))
        date.setFullYear(date.getFullYear() + 1);
    }
  }
  return localDate(date);
}

function dedupeKey(meetingId, text, dueDate) {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify([String(meetingId), normalizeText(text), dueDate || ""]))
    .digest("hex");
}

function actionJobs(note, userName, now = new Date()) {
  const anchor = parseDbTimestamp(note.created_at) || now;
  const jobs = [];
  for (const line of (note.enhanced_content || "").split(/\r?\n/u)) {
    const match = line.match(/^\s*[-*+]\s+\[ \]\s+(.+)$/u);
    if (!match) continue;
    // Owner mentions may be Markdown links inserted by tagActionItemOwners.
    const text = match[1]
      .replace(/\[([^\]]+)\]\([^)]*\)/gu, "$1")
      .replace(/\*\*/gu, "")
      .trim();
    if (!isUserAction(text, userName)) continue;
    const dueDate = parseDueDate(text, anchor);
    let start, end;
    if (dueDate) {
      const next = new Date(`${dueDate}T12:00:00`);
      next.setDate(next.getDate() + 1);
      start = { date: dueDate };
      end = { date: localDate(next) };
    } else {
      const morning = new Date(now);
      morning.setDate(morning.getDate() + 1);
      morning.setHours(9, 0, 0, 0);
      start = { dateTime: morning.toISOString() };
      end = { dateTime: new Date(morning.getTime() + 15 * 60000).toISOString() };
    }
    const key = dedupeKey(note.client_note_id || note.id, text, dueDate);
    jobs.push({
      key,
      event: {
        id: `0a${key}`,
        summary: text,
        description: `${note.title || ""}\nOpenWhispr meeting: ${note.client_note_id || note.id}${note.calendar_event_id ? `\nCalendar event: ${note.calendar_event_id}` : ""}`,
        start,
        end,
        extendedProperties: { private: { owInstanceKey: key } },
      },
    });
  }
  return jobs;
}

module.exports = { isUserAction, parseDueDate, dedupeKey, actionJobs };
