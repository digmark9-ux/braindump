/**
 * Timezone-Aware Cron Schedule Helper
 * ───────────────────────────────────
 * Lightweight 5-field cron evaluator (min hour dom mon dow) with zero
 * external dependencies, used to compute Automation.nextRunAt.
 */

function parseCronField(field: string, min: number, max: number): Set<number> | null {
  const values = new Set<number>();
  const parts = field.trim().split(",");

  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) return null;

    const [rangePart, stepPart] = trimmed.split("/");
    const step = stepPart ? Number(stepPart) : 1;
    if (!Number.isInteger(step) || step <= 0) return null;

    let start = min;
    let end = max;

    if (rangePart !== "*") {
      if (rangePart.includes("-")) {
        const [a, b] = rangePart.split("-").map(Number);
        if (!Number.isInteger(a) || !Number.isInteger(b) || a < min || b > max || a > b) {
          return null;
        }
        start = a;
        end = b;
      } else {
        const n = Number(rangePart);
        if (!Number.isInteger(n) || n < min || n > max) return null;
        start = n;
        end = stepPart ? max : n;
      }
    }

    for (let v = start; v <= end; v += step) {
      values.add(v);
    }
  }

  return values.size > 0 ? values : null;
}

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

function getZonedParts(date: Date, timeZone: string) {
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour12: false,
      minute: "numeric",
      hour: "numeric",
      day: "numeric",
      month: "numeric",
      weekday: "short",
    });
  } catch {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: "UTC",
      hour12: false,
      minute: "numeric",
      hour: "numeric",
      day: "numeric",
      month: "numeric",
      weekday: "short",
    });
  }

  const parts = formatter.formatToParts(date);
  const num = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const weekdayStr = parts.find((p) => p.type === "weekday")?.value ?? "Sun";
  const rawHour = num("hour");
  return {
    minute: num("minute"),
    hour: rawHour === 24 ? 0 : rawHour,
    day: num("day"),
    month: num("month"),
    dow: WEEKDAY_MAP[weekdayStr] ?? 0,
  };
}

export function isValidCron(expression: string): boolean {
  const fields = expression.trim().split(/\s+/);
  if (fields.length !== 5) return false;
  return Boolean(
    parseCronField(fields[0], 0, 59) &&
      parseCronField(fields[1], 0, 23) &&
      parseCronField(fields[2], 1, 31) &&
      parseCronField(fields[3], 1, 12) &&
      parseCronField(fields[4], 0, 6)
  );
}

/**
 * Compute the next Date matching a 5-field cron expression in the given timezone.
 * Searches up to 31 days ahead in 1-minute increments (fast: exits as soon as matched).
 */
export function computeNextRunAt(
  expression: string,
  fromDate: Date = new Date(),
  timeZone: string = "UTC"
): Date | null {
  const fields = expression.trim().split(/\s+/);
  if (fields.length !== 5) return null;

  const minutes = parseCronField(fields[0], 0, 59);
  const hours = parseCronField(fields[1], 0, 23);
  const doms = parseCronField(fields[2], 1, 31);
  const months = parseCronField(fields[3], 1, 12);
  const dows = parseCronField(fields[4], 0, 6);
  if (!minutes || !hours || !doms || !months || !dows) return null;

  // Start at the next whole minute
  const candidate = new Date(fromDate.getTime());
  candidate.setSeconds(0, 0);
  candidate.setMinutes(candidate.getMinutes() + 1);

  const maxSteps = 31 * 24 * 60;
  for (let i = 0; i < maxSteps; i++) {
    const p = getZonedParts(candidate, timeZone);
    if (
      months.has(p.month) &&
      doms.has(p.day) &&
      dows.has(p.dow) &&
      hours.has(p.hour) &&
      minutes.has(p.minute)
    ) {
      return candidate;
    }
    // Skip to the start of the next hour in the target timezone (safe for +05:30, +05:45, etc.)
    if (
      !months.has(p.month) ||
      !doms.has(p.day) ||
      !dows.has(p.dow) ||
      !hours.has(p.hour)
    ) {
      const skipMinutes = Math.max(1, 60 - p.minute);
      candidate.setTime(candidate.getTime() + skipMinutes * 60_000);
      i += skipMinutes - 1;
    } else {
      candidate.setTime(candidate.getTime() + 60_000);
    }
  }

  return null;
}
