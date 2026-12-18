"use client";

import { useEffect } from "react";
import { startInstallListener } from "@/lib/install";

/** Registers the service worker (production only) and starts listening for the install prompt. */
export function RegisterSw() {
  useEffect(() => {
    startInstallListener();
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
      /* The app works the same without it. */
    });
  }, []);
  return null;
}
