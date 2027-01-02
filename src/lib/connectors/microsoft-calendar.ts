/**
 * Microsoft Outlook Calendar Connector Helpers
 * ────────────────────────────────────────────
 * Implements the exact same CalendarHelpers interface over Microsoft Graph v1.0.
 */

import {
  computeFreeSlots,
  type CalendarEvent,
  type CalendarHelpers,
} from "./calendar";
import { graphFetch } from "./microsoft-graph";

function normalizeGraphDate(dtObj: any): string {
  const raw = String(dtObj?.dateTime ?? "");
  if (!raw) return "";
  // Graph returns ISO-like strings without offset when timeZone=UTC
  if (dtObj?.timeZone === "UTC" && !/[zZ]|[+-]\d{2}:\d{2}$/.test(raw)) {
    return `${raw}Z`;
  }
  return raw;
}

function toUtcGraphDate(iso: string): { dateTime: string; timeZone: string } {
  const d = new Date(iso);
  const value = Number.isNaN(d.getTime()) ? iso : d.toISOString().replace(/Z$/, "");
  return { dateTime: value, timeZone: "UTC" };
}

export function createOutlookCalendarHelpers(
  accessToken: string,
  dryRun: boolean = false
): CalendarHelpers {
  if (dryRun) {
    return {
      createEvent: async (event) => {
        console.log(
          `[DRY RUN][Outlook Cal] Would create event: "${event.summary}" (${event.start} → ${event.end})`
        );
        return { id: "dry-run-outlook-event-id" };
      },
      listEvents: async () => [
        {
          id: "dry-run-ol-evt-1",
          summary: "Teams Weekly Sync",
          start: new Date(Date.now() + 3_600_000).toISOString(),
          end: new Date(Date.now() + 7_200_000).toISOString(),
          status: "confirmed",
        },
        {
          id: "dry-run-ol-evt-2",
          summary: "Project Review",
          start: new Date(Date.now() + 86_400_000).toISOString(),
          end: new Date(Date.now() + 90_000_000).toISOString(),
          status: "confirmed",
        },
      ],
      findFreeSlots: async (
        dateIso,
        durationMinutes = 30,
        workStartHour = 9,
        workEndHour = 17
      ) => {
        const day = new Date(dateIso);
        const start = new Date(day);
        start.setHours(workStartHour, 0, 0, 0);
        const end = new Date(day);
        end.setHours(workEndHour, 0, 0, 0);
        const busy = [
          {
            id: "busy-1",
            summary: "Standup",
            start: new Date(start.getTime() + 60 * 60_000).toISOString(),
            end: new Date(start.getTime() + 90 * 60_000).toISOString(),
            status: "confirmed",
          },
        ];
        return computeFreeSlots(busy, start, end, durationMinutes);
      },
      deleteEvent: async (eventId) => {
        console.log(`[DRY RUN][Outlook Cal] Would delete event ${eventId}`);
      },
      updateEvent: async (eventId, updates) => {
        console.log(`[DRY RUN][Outlook Cal] Would update event ${eventId}:`, updates);
      },
    };
  }

  const mapEvent = (item: any): CalendarEvent => ({
    id: String(item.id ?? ""),
    summary: String(item.subject ?? "(No title)"),
    start: normalizeGraphDate(item.start),
    end: normalizeGraphDate(item.end),
    description: item.bodyPreview || undefined,
    status: item.isCancelled ? "cancelled" : "confirmed",
  });

  return {
    createEvent: async (event) => {
      const res = await graphFetch<{ id: string }>(accessToken, "/me/events", {
        method: "POST",
        body: JSON.stringify({
          subject: event.summary,
          start: toUtcGraphDate(event.start),
          end: toUtcGraphDate(event.end),
          body: {
            contentType: "Text",
            content: event.description || "",
          },
        }),
      });
      return { id: res.id || `outlook-evt-${Date.now()}` };
    },

    listEvents: async (timeMin, timeMax) => {
      const startIso = timeMin || new Date().toISOString();
      const endIso =
        timeMax || new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      const res = await graphFetch<{ value?: any[] }>(
        accessToken,
        `/me/calendarView?startDateTime=${encodeURIComponent(
          startIso
        )}&endDateTime=${encodeURIComponent(endIso)}&$top=50&$orderby=${encodeURIComponent(
          "start/dateTime"
        )}&$select=id,subject,start,end,bodyPreview,isCancelled`,
        {
          headers: { Prefer: 'outlook.timezone="UTC"' },
        }
      );
      return (res?.value || []).map(mapEvent);
    },

    findFreeSlots: async (
      dateIso,
      durationMinutes = 30,
      workStartHour = 9,
      workEndHour = 17
    ) => {
      const base = new Date(dateIso);
      if (Number.isNaN(base.getTime())) {
        throw new Error(`Invalid date provided to findFreeSlots: ${dateIso}`);
      }
      const dayStart = new Date(base);
      dayStart.setHours(workStartHour, 0, 0, 0);
      const dayEnd = new Date(base);
      dayEnd.setHours(workEndHour, 0, 0, 0);

      const res = await graphFetch<{ value?: any[] }>(
        accessToken,
        `/me/calendarView?startDateTime=${encodeURIComponent(
          dayStart.toISOString()
        )}&endDateTime=${encodeURIComponent(
          dayEnd.toISOString()
        )}&$top=50&$select=id,subject,start,end,isCancelled`,
        {
          headers: { Prefer: 'outlook.timezone="UTC"' },
        }
      );
      const events = (res?.value || []).map(mapEvent);
      return computeFreeSlots(events, dayStart, dayEnd, durationMinutes);
    },

    deleteEvent: async (eventId) => {
      await graphFetch(
        accessToken,
        `/me/events/${encodeURIComponent(eventId)}`,
        { method: "DELETE" }
      );
    },

    updateEvent: async (eventId, updates) => {
      const body: Record<string, any> = {};
      if (updates.summary !== undefined) body.subject = updates.summary;
      if (updates.description !== undefined) {
        body.body = { contentType: "Text", content: updates.description };
      }
      if (updates.start !== undefined) body.start = toUtcGraphDate(updates.start);
      if (updates.end !== undefined) body.end = toUtcGraphDate(updates.end);

      await graphFetch(
        accessToken,
        `/me/events/${encodeURIComponent(eventId)}`,
        {
          method: "PATCH",
          body: JSON.stringify(body),
        }
      );
    },
  };
}
