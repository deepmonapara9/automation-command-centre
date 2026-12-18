type Listener = () => void;

let version = 0;
const listeners = new Set<Listener>();

/**
 * Bumped after every change to real data, so every screen that shows it reads again.
 * (The demo store has its own version with the same job.)
 */
export const dataVersion = {
  subscribe(fn: Listener): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  getVersion: (): number => version,
  bump(): void {
    version++;
    listeners.forEach((l) => l());
  },
};
