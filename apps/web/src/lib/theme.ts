import { useSyncExternalStore } from "react";
import { THEME_KEY as KEY } from "./theme-script";

export type ThemeChoice = "system" | "light" | "dark";

const listeners = new Set<() => void>();

function read(): ThemeChoice {
  if (typeof window === "undefined") return "system";
  try {
    const v = window.localStorage.getItem(KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}

/** Puts the "dark" class on <html> for a choice. "system" follows the operating system. */
export function applyTheme(choice: ThemeChoice): void {
  const dark =
    choice === "dark" ||
    (choice === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
}

export const themeStore = {
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onSystem = () => {
      if (read() === "system") applyTheme("system");
    };
    mq.addEventListener("change", onSystem);
    return () => {
      listeners.delete(fn);
      mq.removeEventListener("change", onSystem);
    };
  },
  get: read,
  set(choice: ThemeChoice): void {
    try {
      if (choice === "system") window.localStorage.removeItem(KEY);
      else window.localStorage.setItem(KEY, choice);
    } catch {
      /* private mode: the choice lasts for this page only */
    }
    applyTheme(choice);
    listeners.forEach((l) => l());
  },
};

export function useTheme(): [ThemeChoice, (c: ThemeChoice) => void] {
  const choice = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.get,
    () => "system" as ThemeChoice,
  );
  return [choice, themeStore.set];
}
