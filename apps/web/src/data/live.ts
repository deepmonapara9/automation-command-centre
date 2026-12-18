import { createClient } from "@/lib/supabase/browser";
import { dataVersion } from "./version";

export type LiveStatus = "off" | "connecting" | "live" | "offline";

let status: LiveStatus = "off";
const listeners = new Set<() => void>();
function set(next: LiveStatus) {
  if (next === status) return;
  status = next;
  listeners.forEach((l) => l());
}

/** Whether changes are arriving as they happen ("live"), or the page is only checking now and then. */
export const liveStatus = {
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  get: (): LiveStatus => status,
};

const TABLES = [
  "automation_runs",
  "execution_steps",
  "approvals",
  "automation_events",
  "content_drafts",
];

/**
 * Listens for changes to the signed-in person's runs, steps, approvals, drafts and events, and makes
 * every screen read again. The database only sends rows this person may see (row-level security).
 * Bursts, such as a run writing several steps at once, are merged into one refresh.
 * Returns a function that stops listening.
 */
export function startLive(): () => void {
  const client = createClient();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const refresh = () => {
    clearTimeout(timer);
    timer = setTimeout(() => dataVersion.bump(), 250);
  };
  set("connecting");
  const channel = client.channel("live-changes");
  for (const table of TABLES) {
    channel.on("postgres_changes", { event: "*", schema: "public", table }, refresh);
  }
  channel.subscribe((s) => {
    if (s === "SUBSCRIBED") {
      set("live");
      // Anything that changed while the connection was down.
      refresh();
    } else if (s === "CHANNEL_ERROR" || s === "TIMED_OUT" || s === "CLOSED") {
      set("offline");
    }
  });
  return () => {
    clearTimeout(timer);
    void client.removeChannel(channel);
    set("off");
  };
}
