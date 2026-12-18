/** Turning screen data into files the person can keep. Everything runs in the browser. */

export type Cell = string | number | boolean | null | undefined;

/**
 * One CSV cell. Text that a spreadsheet would run as a formula (starting with = + - @ or a control
 * character) gets a leading apostrophe, so web text in a summary can never execute when opened.
 */
export function csvCell(v: Cell): string {
  if (v === null || v === undefined) return "";
  let t = typeof v === "string" ? v : String(v);
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}

export function toCsv(columns: string[], rows: Cell[][]): string {
  const lines = [columns, ...rows].map((r) => r.map(csvCell).join(","));
  // The byte order mark makes Excel read the file as UTF-8.
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}

export function toJson(data: unknown): string {
  return JSON.stringify(data, null, 2) + "\n";
}

export function stamp(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

export function download(filename: string, content: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: `${mime};charset=utf-8` }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
