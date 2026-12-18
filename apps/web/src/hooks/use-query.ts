"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Repositories } from "@acc/contracts";
import { repositories } from "@/data";
import { dataVersion } from "@/data/version";
import { store } from "@/mocks/store";
import { liveStatus } from "@/data/live";
import { authEnabled } from "@/lib/supabase/config";

export type Query<T> = {
  data: T | undefined;
  loading: boolean;
  error: string | null;
  reload: () => void;
};

/**
 * Runs an async read through the repository interfaces and re-runs it whenever
 * demo data changes, so pausing, approving or rejecting updates every place
 * that shows the item.
 */
export function useQuery<T>(read: (repos: Repositories) => Promise<T>, deps: unknown[]): Query<T> {
  const demoVersion = useSyncExternalStore(store.subscribe, store.getVersion, () => 0);
  const realVersion = useSyncExternalStore(dataVersion.subscribe, dataVersion.getVersion, () => 0);
  const version = demoVersion + realVersion;
  const [state, setState] = useState<{ data?: T; loading: boolean; error: string | null }>({
    loading: true,
    error: null,
  });
  const [tick, setTick] = useState(0);
  const readRef = useRef(read);
  useEffect(() => {
    readRef.current = read;
  });

  useEffect(() => {
    let live = true;
    readRef.current(repositories).then(
      (data) => live && setState({ data, loading: false, error: null }),
      (e: unknown) =>
        live &&
        setState((s) => ({
          data: s.data,
          loading: false,
          error: e instanceof Error ? e.message : "Something went wrong.",
        })),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, tick, ...deps]);

  // With real data the worker changes things in the background. Live updates tell us when; without
  // them, look again every 15 seconds. While live, a slow check every minute still covers a missed message.
  const live = useSyncExternalStore(liveStatus.subscribe, liveStatus.get, () => "off") === "live";
  useEffect(() => {
    if (!authEnabled) return;
    const id = setInterval(() => setTick((t) => t + 1), live ? 60_000 : 15_000);
    return () => clearInterval(id);
  }, [live]);

  const reload = useCallback(() => {
    setState((s) => ({ ...s, loading: true, error: null }));
    setTick((t) => t + 1);
  }, []);

  return {
    data: state.data,
    loading: state.loading && state.data === undefined,
    error: state.error,
    reload,
  };
}

/** Handle for mutations. Screens call the repository, never the store. */
export { repositories as repos } from "@/data";
