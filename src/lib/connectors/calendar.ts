/**
 * Google Calendar Connector Helpers
 */

import { google } from "googleapis";

export interface CalendarHelpers {
  createEvent: (event: {
    summary: string;
    start: string; // ISO date string
    end: string;   // ISO date string
    description?: string;
  }) => Promise<{ id: string }>;
  listEvents: (timeMin?: string, timeMax?: string) => Promise<CalendarEvent[]>;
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
