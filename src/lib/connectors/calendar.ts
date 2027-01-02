/**
 * Google Calendar Connector Helpers
 */

import { google } from "googleapis";

export interface FreeSlot {
  start: string;
  end: string;
  minutes: number;
}

export interface CalendarHelpers {
  createEvent: (event: {
    summary: string;
    start: string; // ISO date string
    end: string;   // ISO date string
    description?: string;
  }) => Promise<{ id: string }>;
  listEvents: (timeMin?: string, timeMax?: string) => Promise<CalendarEvent[]>;
  findFreeSlots: (
    dateIso: string,
    durationMinutes?: number,
    workStartHour?: number,
    workEndHour?: number
  ) => Promise<FreeSlot[]>;
  deleteEvent: (eventId: string) => Promise<void>;
  updateEvent: (
    eventId: string,
    updates: { summary?: string; start?: string; end?: string; description?: string }
  ) => Promise<void>;
}

export interface CalendarEvent {
  id: string;
  summary: string;
  start: string;
  end: string;
  description?: string;
  status: string;
}

export function computeFreeSlots(
  events: CalendarEvent[],
  dayStart: Date,
  dayEnd: Date,
  durationMinutes: number
): FreeSlot[] {
  const minMs = Math.max(15, durationMinutes) * 60_000;
  const busy = events
    .filter((e) => e.status !== "cancelled" && e.start && e.end)
    .map((e) => ({
      start: Math.max(dayStart.getTime(), new Date(e.start).getTime()),
      end: Math.min(dayEnd.getTime(), new Date(e.end).getTime()),
    }))
    .filter((b) => !Number.isNaN(b.start) && !Number.isNaN(b.end) && b.end > b.start)
    .sort((a, b) => a.start - b.start);

  const slots: FreeSlot[] = [];
  let cursor = dayStart.getTime();
  for (const block of busy) {
    if (block.start - cursor >= minMs) {
      slots.push({
        start: new Date(cursor).toISOString(),
        end: new Date(block.start).toISOString(),
        minutes: Math.round((block.start - cursor) / 60_000),
      });
    }
    cursor = Math.max(cursor, block.end);
  }
  if (dayEnd.getTime() - cursor >= minMs) {
    slots.push({
      start: new Date(cursor).toISOString(),
      end: new Date(dayEnd.getTime()).toISOString(),
      minutes: Math.round((dayEnd.getTime() - cursor) / 60_000),
    });
  }
  return slots;
}

export function createCalendarHelpers(
  accessToken: string,
  dryRun: boolean = false
): CalendarHelpers {
  const auth = new google.auth.OAuth2();
  auth.setCredentials({ access_token: accessToken });
  const calendar = google.calendar({ version: "v3", auth });

  const sampleEvents: CalendarEvent[] = [
    {
      id: "sample-event-1",
      summary: "Team Standup",
      start: new Date().toISOString(),
      end: new Date(Date.now() + 30 * 60000).toISOString(),
      description: "Daily sync",
      status: "confirmed",
    },
    {
      id: "sample-event-2",
      summary: "Lunch with Sarah",
      start: new Date(Date.now() + 3 * 3600000).toISOString(),
      end: new Date(Date.now() + 4 * 3600000).toISOString(),
      status: "confirmed",
    },
  ];

  if (dryRun) {
    return {
      createEvent: async (event) => {
        console.log(`[DRY RUN] Would create event: "${event.summary}"`);
        return { id: "dry-run-event-id" };
      },
      listEvents: async (timeMin, timeMax) => {
        console.log(`[DRY RUN] Would list events`);
        return sampleEvents;
      },
      findFreeSlots: async (dateIso, durationMinutes = 30, workStartHour = 9, workEndHour = 18) => {
        console.log(`[DRY RUN] Would find free ${durationMinutes}m slots on ${dateIso}`);
        const d = new Date(dateIso);
        const base = Number.isNaN(d.getTime()) ? new Date() : d;
        const start = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate(), workStartHour, 0));
        const end = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate(), workEndHour, 0));
        return computeFreeSlots(sampleEvents, start, end, durationMinutes);
      },
      deleteEvent: async (eventId) => {
        console.log(`[DRY RUN] Would delete event ${eventId}`);
      },
      updateEvent: async (eventId, updates) => {
        console.log(`[DRY RUN] Would update event ${eventId}:`, updates);
      },
    };
  }

  return {
    createEvent: async (event) => {
      const res = await calendar.events.insert({
        calendarId: "primary",
        requestBody: {
          summary: event.summary,
          description: event.description,
          start: { dateTime: event.start },
          end: { dateTime: event.end },
        },
      });
      return { id: res.data.id! };
    },

    listEvents: async (timeMin, timeMax) => {
      const res = await calendar.events.list({
        calendarId: "primary",
        timeMin: timeMin ?? new Date().toISOString(),
        timeMax,
        singleEvents: true,
        orderBy: "startTime",
      });
      return (res.data.items ?? []).map((e) => ({
        id: e.id!,
        summary: e.summary ?? "",
        start: e.start?.dateTime ?? e.start?.date ?? "",
        end: e.end?.dateTime ?? e.end?.date ?? "",
        description: e.description ?? undefined,
        status: e.status ?? "unknown",
      }));
    },

    findFreeSlots: async (dateIso, durationMinutes = 30, workStartHour = 9, workEndHour = 18) => {
      const parsed = new Date(dateIso);
      const base = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
      const dayStart = new Date(base);
      dayStart.setHours(workStartHour, 0, 0, 0);
      const dayEnd = new Date(base);
      dayEnd.setHours(workEndHour, 0, 0, 0);
      if (dayEnd.getTime() <= dayStart.getTime()) {
        return [];
      }
      const res = await calendar.events.list({
        calendarId: "primary",
        timeMin: dayStart.toISOString(),
        timeMax: dayEnd.toISOString(),
        singleEvents: true,
        orderBy: "startTime",
      });
      const events: CalendarEvent[] = (res.data.items ?? []).map((e) => ({
        id: e.id!,
        summary: e.summary ?? "",
        start: e.start?.dateTime ?? e.start?.date ?? "",
        end: e.end?.dateTime ?? e.end?.date ?? "",
        description: e.description ?? undefined,
        status: e.status ?? "unknown",
      }));
      return computeFreeSlots(events, dayStart, dayEnd, durationMinutes);
    },

    deleteEvent: async (eventId) => {
      await calendar.events.delete({
        calendarId: "primary",
        eventId,
      });
    },

    updateEvent: async (eventId, updates) => {
      await calendar.events.patch({
        calendarId: "primary",
        eventId,
        requestBody: {
          summary: updates.summary,
          description: updates.description,
          ...(updates.start && { start: { dateTime: updates.start } }),
          ...(updates.end && { end: { dateTime: updates.end } }),
        },
      });
    },
  };
}
