import { now } from "@/mocks/clock";

/** The demo user's time zone. Fixed so screenshots and tests stay stable. */
export const TZ = "Asia/Kolkata";

export function formatDateTime(iso: string | null, tz = TZ): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: tz,
  }).format(new Date(iso));
}

export function formatTime(iso: string | null, tz = TZ): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: tz,
  }).format(new Date(iso));
}

export function relative(iso: string | null): string {
  if (!iso) return "—";
  const diff = new Date(iso).getTime() - now().getTime();
  const m = Math.round(Math.abs(diff) / 60_000);
  if (m < 1) return "just now";
  let text: string;
  if (m < 60) text = `${m} min`;
  else if (m < 60 * 24) text = `${Math.round(m / 60)} h`;
  else text = `${Math.round(m / 1440)} d`;
  return diff < 0 ? `${text} ago` : `in ${text}`;
}

export function duration(ms: number | null): string {
  if (ms == null) return "—";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

export const usd = (n: number) => `$${n.toFixed(n < 1 ? 3 : 2)}`;
export const pct = (n: number) => `${Math.round(n * 100)}%`;
export const num = (n: number) => new Intl.NumberFormat("en-US").format(n);
