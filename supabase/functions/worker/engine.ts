// Pure logic for the run engine. No Deno or network code here, so it is unit-tested from apps/web.
// Rules that also exist in @acc/contracts (X length, draft checks, next-run time) are repeated because
// an Edge Function cannot import the workspace package. Tests keep the two in step.

// ---------------------------------------------------------------------------------------------
// X post rules
// ---------------------------------------------------------------------------------------------

const X_LIMIT = 280;
const X_LINK = 23;
const BANNED = ["guaranteed", "100% safe", "act now"];

export function xLength(text: string): number {
  return text.replace(/https?:\/\/\S+/g, "x".repeat(X_LINK)).length;
}

/** First problem with a draft, or null. Same checks as validateDraft in @acc/contracts. */
export function draftProblem(text: string): string | null {
  if (!text.trim()) return "The post is empty.";
  const len = xLength(text);
  if (len > X_LIMIT) return `${len - X_LIMIT} characters over the ${X_LIMIT} limit.`;
  const lower = text.toLowerCase();
  for (const word of BANNED)
    if (lower.includes(word)) return `Contains the banned phrase “${word}”.`;
  return null;
}

// ---------------------------------------------------------------------------------------------
// Similarity: a new post must not be close to anything posted or drafted in the last 90 days.
// ---------------------------------------------------------------------------------------------

const words = (t: string) =>
  new Set(
    t
      .toLowerCase()
      .replace(/https?:\/\/\S+/g, " ")
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 2),
  );

export function similarity(a: string, b: string): number {
  const x = words(a);
  const y = words(b);
  if (!x.size || !y.size) return 0;
  let shared = 0;
  for (const w of x) if (y.has(w)) shared++;
  return shared / (x.size + y.size - shared);
}

export const SIMILARITY_LIMIT = 0.6;

export function tooSimilar(text: string, previous: string[]): string | null {
  for (const p of previous) {
    if (similarity(text, p) >= SIMILARITY_LIMIT)
      return "Too similar to a post from the last 90 days.";
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Research: feeds are fetched only from public addresses, and their text is data, never instructions.
// ---------------------------------------------------------------------------------------------

export const DEFAULT_FEEDS = [
  "https://hnrss.org/frontpage?points=100",
  "https://simonwillison.net/atom/everything/",
  "https://github.blog/feed/",
];

/** Returns why a URL may not be fetched, or null if it is a public http(s) address. */
export function blockedUrl(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return "Not a valid address.";
  }
  if (u.protocol !== "http:" && u.protocol !== "https:")
    return "Only http and https addresses are allowed.";
  if (u.username || u.password) return "Addresses with credentials are not allowed.";
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host.includes(".") && !host.includes(":")) return "Internal host names are not allowed.";
  if (/(^|\.)(localhost|local|internal|localdomain|lan|home|corp)$/.test(host))
    return "Internal host names are not allowed.";
  if (isPrivateIp(host)) return "Private network addresses are not allowed.";
  return null;
}

export function isPrivateIp(ip: string): boolean {
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      a >= 224
    );
  }
  if (ip.includes(":")) {
    const l = ip.toLowerCase();
    if (l === "::" || l === "::1") return true;
    if (l.startsWith("fc") || l.startsWith("fd") || l.startsWith("fe80")) return true;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(l);
    if (mapped) return isPrivateIp(mapped[1]!);
    // URL parsing rewrites ::ffff:10.0.0.1 as ::ffff:a00:1, so read the hex form too.
    const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(l);
    if (hex) {
      const hi = parseInt(hex[1]!, 16);
      const lo = parseInt(hex[2]!, 16);
      return isPrivateIp(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
    }
  }
  return /^0x[0-9a-f]+$/i.test(ip) || /^\d+$/.test(ip); // decimal or hex integer forms of an address
}

export type FeedItem = {
  title: string;
  link: string;
  date: string | null;
  summary: string;
  feed: string;
};

const entities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

function decode(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === "#") {
        const code =
          e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code < 0x110000
          ? String.fromCodePoint(code)
          : m;
      }
      return entities[e.toLowerCase()] ?? m;
    });
}

/** Plain text only: tags removed, entities decoded, whitespace collapsed. */
export function plain(s: string, max = 300): string {
  const text = decode(decode(s).replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
  return text.length > max ? text.slice(0, max - 1) + "…" : text;
}

const tag = (block: string, name: string) => {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i").exec(block);
  return m ? m[1]! : null;
};

/** Reads RSS (<item>) and Atom (<entry>) feeds. */
export function parseFeed(xml: string, feed: string): FeedItem[] {
  const out: FeedItem[] = [];
  const blocks = [...xml.matchAll(/<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi)].map(
    (m) => m[2]!,
  );
  for (const b of blocks) {
    const title = plain(tag(b, "title") ?? "", 200);
    let link = plain(tag(b, "link") ?? "", 500);
    if (!link) {
      const href = /<link[^>]*\shref=["']([^"']+)["'][^>]*>/i.exec(b);
      link = href ? decode(href[1]!) : "";
    }
    const rawDate =
      tag(b, "pubDate") ?? tag(b, "published") ?? tag(b, "updated") ?? tag(b, "dc:date");
    const t = rawDate ? Date.parse(plain(rawDate, 60)) : NaN;
    if (!title || !link || blockedUrl(link)) continue;
    out.push({
      title,
      link,
      date: Number.isFinite(t) ? new Date(t).toISOString() : null,
      summary: plain(tag(b, "description") ?? tag(b, "summary") ?? tag(b, "content") ?? "", 240),
      feed,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Assessing sources: relevance, recency and reliability. If nothing is good enough, no post.
// ---------------------------------------------------------------------------------------------

export type Scored = FeedItem & {
  /** What the article page itself says (its description or first paragraph), when it could be read. */
  detail?: string;
  score: number;
  relevance: number;
  recency: number;
  reliability: number;
};
export const SCORE_THRESHOLD = 0.45;

export function scoreItem(item: FeedItem, topics: string[], now: Date, reliability = 0.8): Scored {
  const text = `${item.title} ${item.summary}`.toLowerCase();
  const terms = topics.flatMap((t) => t.toLowerCase().split(/\s+/)).filter((t) => t.length > 1);
  const hit = terms.filter((t) =>
    new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(text),
  );
  const relevance = terms.length
    ? Math.min(1, new Set(hit).size / Math.max(1, Math.min(terms.length, 2)))
    : 0;
  const ageDays = item.date
    ? Math.max(0, (now.getTime() - Date.parse(item.date)) / 86_400_000)
    : 14;
  const recency = ageDays <= 1 ? 1 : Math.max(0, 1 - (ageDays - 1) / 13);
  const score = relevance === 0 ? 0 : 0.5 * relevance + 0.3 * recency + 0.2 * reliability;
  return { ...item, relevance, recency, reliability, score: Math.round(score * 1000) / 1000 };
}

export type SourcePrefs = { blocked: string[]; preferred: string[] };

/** True when a link is on one of the sites, or on a subdomain of one. */
export function onSite(link: string, sites: string[]): boolean {
  const h = hostOf(link);
  return !!h && sites.some((s) => h === s || h.endsWith(`.${s}`));
}

/**
 * Picks the best sources. Sites the person banned are never used; sites they like get a small boost,
 * but only if the story is already relevant enough to be chosen.
 */
export function assess(
  items: FeedItem[],
  topics: string[],
  now: Date,
  keep = 3,
  prefs: SourcePrefs = { blocked: [], preferred: [] },
): Scored[] {
  const seen = new Set<string>();
  return items
    .filter((i) => (seen.has(i.link) ? false : (seen.add(i.link), true)))
    .filter((i) => !onSite(i.link, prefs.blocked))
    .map((i) => scoreItem(i, topics, now))
    .filter((s) => s.score >= SCORE_THRESHOLD)
    .map((s) =>
      onSite(s.link, prefs.preferred)
        ? { ...s, score: Math.min(1, Math.round((s.score + 0.1) * 1000) / 1000) }
        : s,
    )
    .sort((a, b) => b.score - a.score)
    .slice(0, keep);
}

// ---------------------------------------------------------------------------------------------
// Drafting. The template provider only restates what a source says, and is labelled as such.
// ---------------------------------------------------------------------------------------------

const hostOf = (link: string) => {
  try {
    return new URL(link).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

/**
 * One usable sentence from a source's own summary, or "" if the summary is feed boilerplate
 * (for example Hacker News's "Article URL: ... Points: ..."), too short, or just restates the title.
 */
export function firstSentence(summary: string, title: string): string {
  if (/article url|comments url|points:/i.test(summary)) return "";
  const text = summary
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const m = /^(.{25,170}?[.!?])(\s|$)/.exec(text);
  const sentence = (m ? m[1]! : text.length >= 25 && text.length <= 170 ? text : "").trim();
  if (sentence.length < 25) return "";
  if (similarity(sentence, title) > 0.7) return "";
  return sentence;
}

/**
 * A draft built only from one source's own words: its title, one of its own sentences, and where
 * it is from. No AI, nothing invented, no link. `n` picks the n-th source.
 */
/** The most informative sentence we have: from the article page first, then the feed's summary. */
export function bestSentence(s: Scored): string {
  return (s.detail ? firstSentence(s.detail, s.title) : "") || firstSentence(s.summary, s.title);
}

/**
 * What an article page says about itself: its description tag, or failing that its first long paragraph.
 * Returned as plain text only; markup is stripped and the length is capped.
 */
export function pageDetail(html: string): string {
  const meta = (names: string[]) => {
    for (const tagMatch of html.matchAll(/<meta\b[^>]*>/gi)) {
      const t = tagMatch[0];
      const key = /\b(?:property|name)=["']([^"']+)["']/i.exec(t)?.[1]?.toLowerCase();
      if (!key || !names.includes(key)) continue;
      const content = /\bcontent=(?:"([^"]*)"|'([^']*)')/i.exec(t);
      const v = plain(content?.[1] ?? content?.[2] ?? "", 400);
      if (v.length >= 40) return v;
    }
    return "";
  };
  const fromMeta = meta(["og:description", "twitter:description", "description"]);
  if (fromMeta) return fromMeta;
  for (const p of html.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)) {
    const v = plain(p[1] ?? "", 400);
    if (v.length >= 80 && !/cookie|subscribe|sign up|javascript/i.test(v)) return v;
  }
  return "";
}

/** Sources that have something to say come first; the order is otherwise kept. */
export function bestFirst(sources: Scored[]): Scored[] {
  return [...sources].sort((a, b) => Number(!!bestSentence(b)) - Number(!!bestSentence(a)));
}

export function templateDraft(sources: Scored[], n = 0): string {
  const ordered = bestFirst(sources);
  const s = ordered[n % Math.max(1, ordered.length)];
  if (!s) return "";
  const host = hostOf(s.link);
  const sentence = bestSentence(s);
  const plain = `Worth reading: “${s.title}” (${host})`;
  const rich = sentence ? `Worth reading: “${s.title}” — ${sentence} (${host})` : plain;
  const text = rich.length <= 270 ? rich : plain;
  return text.length > 270 ? `${text.slice(0, 267)}…` : text;
}

export type DraftOption = { label: string; text: string };

/** Cuts at a word boundary and adds an ellipsis. */
function shorten(t: string, max: number): string {
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return (space > max * 0.5 ? cut.slice(0, space) : cut).replace(/[\s,;:–-]+$/, "") + "…";
}

/**
 * Up to three different posts built only from the chosen sources, so a person can pick the one that
 * reads best instead of getting a single fixed shape. Every option passes the same checks as a draft.
 */
export function templateOptions(all: Scored[]): DraftOption[] {
  const sources = bestFirst(all);
  const out: DraftOption[] = [];
  const add = (label: string, raw: string) => {
    const text = raw.trim();
    if (!text || draftProblem(text) || out.some((o) => similarity(o.text, text) > 0.8)) return;
    out.push({ label, text });
  };
  const [first, second] = sources;
  if (!first) return out;

  add("One story with its key point", templateDraft(sources, 0));

  if (sources.length >= 2) {
    const top = sources.slice(0, 3);
    const build = (n: number, titleMax: number) =>
      `Worth reading right now:\n${top
        .slice(0, n)
        .map((s) => `• ${shorten(s.title, titleMax)} (${hostOf(s.link)})`)
        .join("\n")}`;
    let text = build(top.length, 80);
    if (text.length > 270) text = build(top.length, 55);
    if (text.length > 270 && top.length > 2) text = build(2, 70);
    if (text.length > 270) text = build(2, 45);
    add("Short roundup of the top stories", text);
  }

  const s = second ?? first;
  const sentence = bestSentence(s);
  const body = sentence
    ? `${shorten(s.title, 110)}\n\n${sentence}\n\nSource: ${hostOf(s.link)}`
    : `Worth a look: ${shorten(s.title, 150)}\n\nSource: ${hostOf(s.link)}`;
  add(second ? "A second story, spaced out" : "The same story, spaced out", body);
  return out;
}

const esc = (t: string) =>
  t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The weekly digest as an email: subject, plain text and HTML. Web text is escaped, links must be http(s). */
export function digestEmail(
  chosen: Scored[],
  when: Date,
): { subject: string; text: string; html: string } {
  const n = chosen.length;
  const day = when.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const subject = `Research digest: ${n} ${n === 1 ? "source" : "sources"} worth reading`;
  const rows = chosen.map((c) => {
    const when2 = c.date ? c.date.slice(0, 10) : "";
    const meta = [hostOf(c.link), when2].filter(Boolean).join(" · ");
    return { c, meta };
  });
  const text =
    `Research digest, ${day}\n\n` +
    rows
      .map(({ c, meta }) => `${c.title}\n${meta}\n${c.summary ? c.summary + "\n" : ""}${c.link}`)
      .join("\n\n") +
    "\n\nSent because “Email me digests” is on in Settings.\n";
  const html =
    `<div style="font-family:system-ui,sans-serif;max-width:560px;margin:0 auto;color:#18181b">` +
    `<h2 style="margin:0 0 4px">Research digest</h2><p style="margin:0 0 20px;color:#52525b">${esc(day)}</p>` +
    rows
      .map(({ c, meta }) => {
        const href = /^https?:\/\//i.test(c.link) ? esc(c.link) : "";
        const title = href
          ? `<a href="${href}" style="color:#5a45c8;font-weight:600;text-decoration:none">${esc(c.title)}</a>`
          : `<strong>${esc(c.title)}</strong>`;
        return (
          `<p style="margin:0 0 18px">${title}<br>` +
          `<span style="color:#6b6b76;font-size:13px">${esc(meta)}</span>` +
          (c.summary ? `<br><span>${esc(c.summary)}</span>` : "") +
          `</p>`
        );
      })
      .join("") +
    `<p style="color:#6b6b76;font-size:12px">Sent because “Email me digests” is on in Settings.</p></div>`;
  return { subject, text, html };
}

// ---------------------------------------------------------------------------------------------
// Schedules: the next time a simple cron fires, keeping local time through daylight saving.
// ---------------------------------------------------------------------------------------------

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
  const p = fmt(after, timezone);
  for (let offset = 0; offset <= 8; offset++) {
    const day = new Date(Date.UTC(p.year, p.month - 1, p.day + offset));
    if (!days.has(day.getUTCDay())) continue;
    const at = zoned(
      day.getUTCFullYear(),
      day.getUTCMonth() + 1,
      day.getUTCDate(),
      h,
      minute,
      timezone,
    );
    if (at.getTime() > after.getTime()) return at;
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

function fmt(date: Date, timeZone: string) {
  const f = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  });
  const o: Record<string, number> = {};
  for (const part of f.formatToParts(date))
    if (part.type !== "literal") o[part.type] = Number(part.value);
  return o as {
    year: number;
    month: number;
    day: number;
    hour: number;
    minute: number;
    second: number;
  };
}

function zoned(y: number, m: number, d: number, h: number, min: number, tz: string): Date {
  const offset = (at: Date) => {
    const p = fmt(at, tz);
    return (
      Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) -
      Math.floor(at.getTime() / 1000) * 1000
    );
  };
  const guess = Date.UTC(y, m - 1, d, h, min);
  const first = guess - offset(new Date(guess));
  return new Date(guess - offset(new Date(first)));
}

// ---------------------------------------------------------------------------------------------
// Resuming a run: which step is next, from what is already saved.
// ---------------------------------------------------------------------------------------------

export type StepRow = { step_key: string; attempt: number; status: string; output: unknown };
export type PlanStep = {
  key: string;
  type: string;
  needs?: string[];
  config?: Record<string, unknown>;
};

export type Next =
  | { kind: "run"; step: PlanStep; attempt: number }
  | { kind: "wait"; reason: string }
  | { kind: "done" };

/** Finished steps keep their results and are not repeated. A retry adds a new attempt. */
export function nextStep(plan: PlanStep[], rows: StepRow[]): Next {
  for (const step of plan) {
    const mine = rows.filter((r) => r.step_key === step.key);
    const latest = mine.sort((a, b) => b.attempt - a.attempt)[0];
    if (latest && (latest.status === "COMPLETED" || latest.status === "SKIPPED")) continue;
    if (!latest) return { kind: "run", step, attempt: 1 };
    if (latest.status === "PENDING") return { kind: "run", step, attempt: latest.attempt };
    if (latest.status === "RUNNING" && step.type === "approval.request")
      return { kind: "wait", reason: "Waiting for approval." };
    if (latest.status === "RUNNING") return { kind: "run", step, attempt: latest.attempt };
    return { kind: "wait", reason: "A step failed and has not been retried." };
  }
  return { kind: "done" };
}
