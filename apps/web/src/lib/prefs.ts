import { useSyncExternalStore } from "react";

const listeners = new Set<() => void>();

/** A yes/no preference kept in localStorage, shared by every component that reads it. */
export function usePersistentFlag(key: string, initial = false): [boolean, (v: boolean) => void] {
  const get = () => {
    try {
      const v = window.localStorage.getItem(key);
      return v === null ? initial : v === "1";
    } catch {
      return initial;
    }
  };
  const value = useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    get,
    () => initial,
  );
  const set = (v: boolean) => {
    try {
      window.localStorage.setItem(key, v ? "1" : "0");
    } catch {
      /* private mode: lasts for this page only */
    }
    listeners.forEach((l) => l());
  };
  return [value, set];
}
