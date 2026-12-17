import type { AutomationEvent } from "@acc/contracts";
import { buildSeed, type Seed } from "./seed";
import { getClockOffset, resetClock, setClockOffset } from "./clock";

const KEY = "acc-demo-v1";

type Listener = () => void;

/** Mutable demo state, shared by every mock repository. */
class DemoStore {
  state: Seed = buildSeed();
  private listeners = new Set<Listener>();
  private version = 0;
  private loaded = false;
  private nextId = 1000;

  /** Load persisted demo state once, on the client. */
  hydrate(): void {
    if (this.loaded || typeof window === "undefined") return;
    this.loaded = true;
    try {
      const raw = window.localStorage.getItem(KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as { state: Seed; offset: number; nextId: number };
      this.state = saved.state;
      this.nextId = saved.nextId;
      setClockOffset(saved.offset);
      this.version++;
    } catch {
      /* ignore a corrupt save and keep the seed */
    }
  }

  id(prefix: string): string {
    return `${prefix}-${this.nextId++}`;
  }

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getVersion = (): number => this.version;

  /** Call after every mutation: saves the state and tells every screen. */
  commit(): void {
    this.version++;
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(
          KEY,
          JSON.stringify({ state: this.state, offset: getClockOffset(), nextId: this.nextId }),
        );
      } catch {
        /* storage full or blocked: the demo still works in memory */
      }
    }
    this.listeners.forEach((l) => l());
  }

  reset(): void {
    this.state = buildSeed();
    this.nextId = 1000;
    resetClock();
    if (typeof window !== "undefined") window.localStorage.removeItem(KEY);
    this.version++;
    this.listeners.forEach((l) => l());
  }

  addEvent(e: Omit<AutomationEvent, "id" | "position" | "userId">): AutomationEvent {
    const last = this.state.events[this.state.events.length - 1];
    const full: AutomationEvent = {
      ...e,
      id: this.id("evt"),
      position: String(Number(last?.position ?? 0) + 1),
      userId: "demo-user",
    };
    this.state.events.push(full);
    return full;
  }
}

export const store = new DemoStore();
