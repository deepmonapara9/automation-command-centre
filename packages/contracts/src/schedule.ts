/**
 * The next time a simple cron schedule fires, in a given time zone.
 * Supports "minute hour * * days", where days is "*", a number, a list or a range
 * (0 or 7 is Sunday), for example "0 9 * * 1-5". Anything else returns null.
 * The local time is kept through daylight-saving changes.
 */
export function nextRunAt(cron: string, timezone: string, after: Date): Date | null {
  const parts = cron.trim().split(/\s+/);
  if (parts.length !== 5) return null;
  const [min, hour, dom, mon, dow] = parts as [string, string, string, string, string];
  if (dom !== "*" || mon !== "*" || !/^\d+$/.test(min) || !/^\d+$/.test(hour)) return null;
  const minute = Number(min);
  const h = Number(hour);
  if (minute > 59 || h > 23) return null;
  const days = parseDays(dow);
  if (!days) return null;

  const local = localDate(after, timezone);
  for (let offset = 0; offset <= 8; offset++) {
    const day = new Date(Date.UTC(local.y, local.m - 1, local.d + offset));
    if (!days.has(day.getUTCDay())) continue;
    const instant = zonedToInstant(
      day.getUTCFullYear(),
      day.getUTCMonth() + 1,
      day.getUTCDate(),
      h,
      minute,
      timezone,
    );
    if (instant.getTime() > after.getTime()) return instant;
  }
  return null;
}

function parseDays(field: string): Set<number> | null {
  if (field === "*") return new Set([0, 1, 2, 3, 4, 5, 6]);
  const out = new Set<number>();
  for (const piece of field.split(",")) {
    const m = /^(\d)(?:-(\d))?$/.exec(piece);
    if (!m) return null;
    const a = Number(m[1]);
    const b = m[2] === undefined ? a : Number(m[2]);
    if (a > 7 || b > 7 || a > b) return null;
    for (let i = a; i <= b; i++) out.add(i % 7);
  }
  return out.size ? out : null;
}

function localDate(date: Date, timezone: string) {
  const p = formatParts(date, timezone);
  return { y: p.year, m: p.month, d: p.day };
}

function formatParts(date: Date, timezone: string) {
  const f = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  });
  const out: Record<string, number> = {};
  for (const part of f.formatToParts(date)) {
    if (part.type !== "literal") out[part.type] = Number(part.value);
  }
  return out as {
    year: number;
    month: number;
    day: number;
    hour: number;
    minute: number;
    second: number;
  };
}

/** Milliseconds the zone is ahead of UTC at a moment. */
function offsetMs(at: Date, timezone: string): number {
  const p = formatParts(at, timezone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

function zonedToInstant(y: number, m: number, d: number, h: number, min: number, tz: string): Date {
  const guess = Date.UTC(y, m - 1, d, h, min);
  const first = guess - offsetMs(new Date(guess), tz);
  const second = guess - offsetMs(new Date(first), tz);
  return new Date(second);
}
