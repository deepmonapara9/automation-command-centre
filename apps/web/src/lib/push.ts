"use client";

import { useCallback, useEffect, useState } from "react";
import { repos } from "@/hooks/use-query";

export type PushState =
  | "checking"
  | "unsupported" // this browser cannot receive notifications
  | "needs-install" // iPhone: only an installed app can
  | "unavailable" // demo, or the server has no key yet
  | "denied" // the person blocked notifications in the browser
  | "off"
  | "on";

const toBytes = (b64: string) => {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const bin = atob(b64.replace(/-/g, "+").replace(/_/g, "/") + pad);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

const isIos = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isStandalone = () =>
  window.matchMedia("(display-mode: standalone)").matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

async function current(): Promise<{ state: PushState; endpoint?: string }> {
  if (
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    !("Notification" in window)
  ) {
    return { state: isIos() && !isStandalone() ? "needs-install" : "unsupported" };
  }
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) return { state: "unsupported" };
  if (Notification.permission === "denied") return { state: "denied" };
  const sub = await reg.pushManager.getSubscription();
  return sub ? { state: "on", endpoint: sub.endpoint } : { state: "off" };
}

async function resolve(): Promise<PushState> {
  const c = await current();
  if (c.state === "off" && (await repos.push.publicKey()) === null) return "unavailable";
  return c.state;
}

/** Turning notifications on and off for this device. Each call says what happened. */
export function usePush() {
  const [state, setState] = useState<PushState>("checking");
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => setState(await resolve()), []);

  useEffect(() => {
    let live = true;
    void resolve().then((next) => live && setState(next));
    return () => {
      live = false;
    };
  }, []);

  const enable = useCallback(async (): Promise<{ ok: boolean; message: string }> => {
    setBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        await refresh();
        return {
          ok: false,
          message: "Notifications were not allowed. You can change this in your browser settings.",
        };
      }
      const key = await repos.push.publicKey();
      if (!key)
        return {
          ok: false,
          message: "Notifications are not set up on the server yet. Try again in a minute.",
        };
      const reg = await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: toBytes(key) as BufferSource,
        }));
      const json = sub.toJSON();
      const saved = await repos.push.save({
        endpoint: sub.endpoint,
        p256dh: json.keys?.p256dh ?? "",
        auth: json.keys?.auth ?? "",
      });
      if (!saved.ok) {
        await sub.unsubscribe();
        return { ok: false, message: saved.message };
      }
      await refresh();
      return { ok: true, message: "Notifications are on for this device." };
    } catch {
      await refresh();
      return { ok: false, message: "This device could not turn notifications on." };
    } finally {
      setBusy(false);
    }
  }, [refresh]);

  const disable = useCallback(async (): Promise<{ ok: boolean; message: string }> => {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await repos.push.remove(sub.endpoint);
        await sub.unsubscribe();
      }
      await refresh();
      return { ok: true, message: "Notifications are off for this device." };
    } finally {
      setBusy(false);
    }
  }, [refresh]);

  return { state, busy, enable, disable };
}
