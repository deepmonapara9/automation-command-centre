/** Fixed demo clock: 17 Dec 2026, 09:30 in Asia/Kolkata (04:00 UTC). */
export const DEMO_NOW = new Date("2026-12-17T04:00:00.000Z");
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

let offset = 0;

/** Demo time. Advances by one minute per interaction so ordering is stable. */
export function now(): Date {
  return new Date(DEMO_NOW.getTime() + offset);
}
export function tick(): void {
  offset += 60_000;
}
export function resetClock(): void {
  offset = 0;
}
export function setClockOffset(ms: number): void {
  offset = ms;
}
export function getClockOffset(): number {
  return offset;
}
export function ago(ms: number): string {
  return new Date(DEMO_NOW.getTime() - ms).toISOString();
}
export function ahead(ms: number): string {
  return new Date(DEMO_NOW.getTime() + ms).toISOString();
}
export const H = HOUR;
export const D = DAY;
export const M = 60_000;
