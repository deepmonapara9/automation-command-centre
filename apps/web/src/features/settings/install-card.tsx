"use client";

import { Smartphone } from "lucide-react";
import { Button, Card, CardHeader } from "@/components/ui";
import { useToast } from "@/components/toast";
import { useInstall } from "@/lib/install";

/** Install on the home screen. Shows the real button where the browser allows it, and the steps where not. */
export function InstallCard() {
  const { state, install } = useInstall();
  const toast = useToast();
  return (
    <Card aria-labelledby="install-h">
      <CardHeader id="install-h" title="Install the app" />
      <div className="space-y-3 p-4 text-sm">
        <p className="flex items-start gap-2 text-muted">
          <Smartphone aria-hidden className="mt-0.5 size-4 shrink-0" />
          Add Other to your home screen to open it like an app, full screen, with its own icon.
        </p>
        {state === "installed" && (
          <p className="font-medium text-success">Installed. You are using the app now.</p>
        )}
        {state === "available" && (
          <Button
            variant="primary"
            onClick={async () => {
              const ok = await install();
              if (ok) toast.success("Installed. Look for Other on your home screen.");
            }}
          >
            Install Other
          </Button>
        )}
        {state === "ios" && (
          <ol className="list-decimal space-y-1 pl-5 text-muted">
            <li>Open this page in Safari.</li>
            <li>Tap the Share button.</li>
            <li>Choose Add to Home Screen, then Add.</li>
          </ol>
        )}
        {state === "unsupported" && (
          <p className="text-muted">
            Use your browser&apos;s menu and choose Install app or Add to Home screen. If you do not
            see it, open this page in Chrome, Edge or Safari.
          </p>
        )}
      </div>
    </Card>
  );
}
