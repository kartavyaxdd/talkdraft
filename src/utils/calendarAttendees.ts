import type { CalendarAttendee, CalendarEvent } from "../types/calendar";
import { getMeetingJoinUrl } from "../helpers/meetingJoinUrl";
import { parseNoteParticipants } from "./noteAttendees";
import {
  meetingAttendeeVerdict,
  readCalendarRoster,
  unlistedOrganizerEmail,
} from "../helpers/meetingAttendeePolicy.js";

export function hasExternalAttendees(
  event: CalendarEvent,
  internalDomains: readonly string[]
): boolean {
  return (
    meetingAttendeeVerdict(event, { externalAttendees: "blocked", internalDomains }) === "external"
  );
}

export function parseAttendees(event: CalendarEvent): CalendarAttendee[] {
  return parseNoteParticipants(event.attendees);
}

/**
 * True when someone other than the current user is on the invite. The user is
 * on every event they can see, so a solo time block or a self-only event is
 * not a meeting.
 */
export function hasOtherAttendees(event: CalendarEvent): boolean {
  if (event.attendees_omitted) return true;
  const attendees = (readCalendarRoster(event.attendees) ?? []).filter(
    (attendee) => attendee && typeof attendee === "object"
  );
  return (
    attendees.some((attendee) => !attendee.self) ||
    event.attendees_count > Math.max(1, attendees.length) ||
    (!event.organizer_self &&
      attendees.length > 0 &&
      Boolean(unlistedOrganizerEmail(event, attendees)))
  );
}

// A title the user has on their own this often within the week ahead is a habit.
const ROUTINE_OCCURRENCES = 3;

/**
 * The week's events less the user's personal routines ("Drink water" six times a day).
 * An event with guests or a meeting link always stays, and so does a one-off plan.
 */
export function withoutRoutines(events: CalendarEvent[]): CalendarEvent[] {
  const isSolo = (event: CalendarEvent) => !hasOtherAttendees(event) && !getMeetingJoinUrl(event);
  const titleOf = (event: CalendarEvent) => event.summary?.trim().toLowerCase();
  const counts = new Map<string, number>();
  for (const event of events) {
    const title = titleOf(event);
    if (title && isSolo(event)) counts.set(title, (counts.get(title) ?? 0) + 1);
  }
  return events.filter(
    (event) => !isSolo(event) || (counts.get(titleOf(event) ?? "") ?? 0) < ROUTINE_OCCURRENCES
  );
}
