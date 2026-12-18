export type DigestItem = { title: string; url: string | null };

/**
 * Reads the digest text the worker saves ("Digest: 3 sources" then "- Title (https://...)" lines).
 * Only addresses that are plain http(s) become links. Everything else stays plain text.
 */
export function parseDigest(text: string): { heading: string; items: DigestItem[] } | null {
  const lines = text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const heading = lines[0];
  if (!heading || !/^(Digest|Report):/.test(heading)) return null;
  const items: DigestItem[] = [];
  for (const line of lines.slice(1)) {
    const m = /^-\s+(.*?)\s+\((https?:\/\/[^\s)]+)\)$/.exec(line);
    if (m) {
      let safe: string | null = null;
      try {
        const u = new URL(m[2]!);
        if (u.protocol === "https:" || u.protocol === "http:") safe = u.toString();
      } catch {
        safe = null;
      }
      items.push({ title: m[1]!, url: safe });
    } else items.push({ title: line.replace(/^-\s+/, ""), url: null });
  }
  return { heading, items };
}
