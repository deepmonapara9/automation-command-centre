"use client";

import type { UserSettings } from "@acc/contracts";
import { Bell } from "lucide-react";
import { Button, Card, CardHeader } from "@/components/ui";
import { useToast } from "@/components/toast";
import { repos } from "@/hooks/use-query";
import { usePush, type PushState } from "@/lib/push";

const NOTE: Partial<Record<PushState, string>> = {
  unsupported:
    "This browser cannot show notifications. Try Chrome, Edge or Safari, and install the app first on iPhone.",
  "needs-install":
    "On iPhone, add Other to your Home Screen first (see Install the app), then open it from there to turn notifications on.",
  unavailable:
    "Notifications are only available to signed-in accounts, once the server has finished setting up.",
  denied:
    "Notifications are blocked for this site. Allow them in your browser or phone settings, then come back.",
};

/** Push notifications for this device, and what they are about. Saved as soon as a box is ticked. */
export function NotificationsCard({ settings }: { settings: UserSettings }) {
  const { state, busy, enable, disable } = usePush();
  const toast = useToast();
  const save = async (patch: Partial<UserSettings>) => {
    const r = await repos.settings.update(patch);
    if (!r.ok) toast.error(r.message);
  };
  return (
    <Card aria-labelledby="notif-h">
      <CardHeader id="notif-h" title="Notifications" />
      <div className="space-y-4 p-4 text-sm">
        <p className="flex items-start gap-2 text-muted">
          <Bell aria-hidden className="mt-0.5 size-4 shrink-0" />A message on this device when
          something needs you, even when the app is closed.
        </p>

        {NOTE[state] && <p className="text-muted">{NOTE[state]}</p>}

        {state === "off" && (
          <Button
            variant="primary"
            disabled={busy}
            onClick={async () => {
              const r = await enable();
              r.ok ? toast.success(r.message) : toast.error(r.message);
            }}
          >
            Turn on for this device
          </Button>
        )}

        {state === "on" && (
          <>
            <p className="font-medium text-success">On for this device.</p>
            <fieldset className="space-y-2">
              <legend className="sr-only">What to be told about</legend>
              <label className="flex min-h-10 items-start gap-2.5">
                <input
                  type="checkbox"
                  defaultChecked={settings.notifyApprovals}
                  onChange={(e) => void save({ notifyApprovals: e.target.checked })}
                  className="mt-1 size-4 accent-accent"
                />
                <span>
                  An approval is waiting
                  <span className="block text-xs text-subtle">
                    Nothing is published until you approve it.
                  </span>
                </span>
              </label>
              <label className="flex min-h-10 items-start gap-2.5">
                <input
                  type="checkbox"
                  defaultChecked={settings.notifyFailures}
                  onChange={(e) => void save({ notifyFailures: e.target.checked })}
                  className="mt-1 size-4 accent-accent"
                />
                <span>
                  A run fails
                  <span className="block text-xs text-subtle">
                    With the automation&apos;s name.
                  </span>
                </span>
              </label>
            </fieldset>
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={busy}
                onClick={async () => {
                  const r = await repos.push.sendTest();
                  r.ok
                    ? toast.success("Test sent. It should arrive within a minute.")
                    : toast.error(r.message);
                }}
              >
                Send a test
              </Button>
              <Button
                variant="danger"
                disabled={busy}
                onClick={async () => {
                  const r = await disable();
                  r.ok ? toast.success(r.message) : toast.error(r.message);
                }}
              >
                Turn off for this device
              </Button>
            </div>
          </>
        )}
      </div>
    </Card>
  );
}
