"use client";

import { useState } from "react";
import type { UserSettings } from "@acc/contracts";
import {
  Async,
  Button,
  Card,
  CardHeader,
  DemoBadge,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
} from "@/components/ui";
import { useToast } from "@/components/toast";
import { repos, useQuery } from "@/hooks/use-query";
import { NotificationsCard } from "@/features/settings/notifications-card";
import { TelegramCard } from "@/features/settings/telegram-card";
import { InstallCard } from "@/features/settings/install-card";
import { SpendingCard } from "@/features/spending/spending";
import { isDemo } from "@/lib/supabase/config";

const ZONES = ["Asia/Kolkata", "UTC", "Europe/London", "America/New_York", "America/Los_Angeles"];

export function SettingsScreen() {
  const q = useQuery((r) => r.settings.get(), []);
  return (
    <>
      <PageHeader
        title="Settings"
        description="Profile, time zone, approval rules and your data."
      />
      <Async query={q} rows={6}>
        {q.data && <Form key={JSON.stringify(q.data)} initial={q.data} />}
      </Async>
    </>
  );
}

function Form({ initial }: { initial: UserSettings }) {
  const toast = useToast();
  const [s, setS] = useState(initial);
  const [touched, setTouched] = useState(false);
  const [confirm, setConfirm] = useState<"delete" | "reset" | null>(null);
  const nameError = touched && !s.name.trim() ? "Name cannot be empty." : null;
  const dirty = JSON.stringify(s) !== JSON.stringify(initial);

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader title="Profile and approvals" action={isDemo ? <DemoBadge /> : undefined} />
        <form
          className="space-y-4 p-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setTouched(true);
            if (!s.name.trim()) return;
            const r = await repos.settings.update(s);
            r.ok ? toast.success("Settings saved.") : toast.error(r.message);
          }}
        >
          <Field label="Name" htmlFor="set-name" error={nameError}>
            <Input
              id="set-name"
              value={s.name}
              onChange={(e) => setS({ ...s, name: e.target.value })}
              onBlur={() => setTouched(true)}
              aria-invalid={!!nameError}
            />
          </Field>
          <Field
            label="Email"
            htmlFor="set-email"
            hint={
              isDemo
                ? "Demo address. Approval emails arrive in a later release."
                : "The address you sign in with. Approval emails arrive in a later release."
            }
          >
            <Input id="set-email" value={s.email} readOnly />
          </Field>
          <Field label="Time zone" htmlFor="set-tz">
            <Select
              id="set-tz"
              value={s.timezone}
              onChange={(e) => setS({ ...s, timezone: e.target.value })}
            >
              {ZONES.map((z) => (
                <option key={z}>{z}</option>
              ))}
            </Select>
          </Field>
          <Field
            label="Approval expires after (hours)"
            htmlFor="set-exp"
            hint="Used when an automation does not set its own time."
          >
            <Input
              id="set-exp"
              type="number"
              min={1}
              max={168}
              value={s.defaultApprovalExpiryHours}
              onChange={(e) =>
                setS({
                  ...s,
                  defaultApprovalExpiryHours: Math.min(
                    168,
                    Math.max(1, Number(e.target.value) || 1),
                  ),
                })
              }
            />
          </Field>
          <label className="flex min-h-10 items-start gap-2.5 text-sm">
            <input type="checkbox" checked disabled className="mt-1 accent-[#a78bfa]" />
            <span>
              Require approval before publishing
              <span className="block text-xs text-subtle">
                Always on. Publishing needs approval by default.
              </span>
            </span>
          </label>
          <label className="flex min-h-10 items-start gap-2.5 text-sm">
            <input
              type="checkbox"
              checked={s.emailDigests}
              onChange={(e) => setS({ ...s, emailDigests: e.target.checked })}
              className="mt-1 size-4 accent-accent"
            />
            <span>
              Email me digests
              <span className="block text-xs text-subtle">
                {isDemo
                  ? "Real accounts only: a finished Weekly Research Digest is emailed to your address."
                  : "A finished Weekly Research Digest is emailed to your address. The run shows whether the email went out."}
              </span>
            </span>
          </label>
          <div className="flex justify-end">
            <Button type="submit" variant="primary" disabled={!dirty}>
              Save changes
            </Button>
          </div>
        </form>
      </Card>

      <div className="space-y-4">
        <SpendingCard limitUsd={initial.monthlyLimitUsd} />
        <NotificationsCard settings={initial} />
        <TelegramCard />
        <InstallCard />
        <Card>
          <CardHeader title="Writing style" />
          <p className="p-4 text-sm text-muted">
            Writing samples and style notes arrive in release 2, when drafts are generated for real.
          </p>
        </Card>
        {isDemo ? (
          <Card>
            <CardHeader title="Your data" />
            <div className="space-y-3 p-4 text-sm">
              <p className="text-muted">
                This prototype keeps demo changes in your browser only. Nothing leaves it.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => setConfirm("reset")}>Reset demo data</Button>
                <Button
                  onClick={async () => {
                    const blob = new Blob([localStorage.getItem("acc-demo-v1") ?? "{}"], {
                      type: "application/json",
                    });
                    const a = document.createElement("a");
                    a.href = URL.createObjectURL(blob);
                    a.download = "acc-demo-data.json";
                    a.click();
                    URL.revokeObjectURL(a.href);
                    toast.success("Demo data exported.");
                  }}
                >
                  Export demo data
                </Button>
                <Button variant="danger" onClick={() => setConfirm("delete")}>
                  Delete account
                </Button>
              </div>
            </div>
          </Card>
        ) : (
          <Card>
            <CardHeader title="Your data" />
            <p className="p-4 text-sm text-muted">
              Your automations, runs and approvals are stored in your account and visible only to
              you. Exporting your data and deleting your account arrive in release 3.
            </p>
          </Card>
        )}
      </div>

      <Modal
        open={confirm === "reset"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Reset demo data?"
        description="Everything you changed in this prototype goes back to the starting data."
      >
        <div className="flex justify-end gap-2">
          <Button onClick={() => setConfirm(null)}>Cancel</Button>
          <Button
            variant="primary"
            onClick={async () => {
              await repos.settings.resetDemo();
              setConfirm(null);
              toast.success("Demo data reset.");
            }}
          >
            Reset
          </Button>
        </div>
      </Modal>
      <Modal
        open={confirm === "delete"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Delete account?"
        description="This prototype has no real account. Deleting clears the demo data in this browser, like a reset."
      >
        <div className="flex justify-end gap-2">
          <Button onClick={() => setConfirm(null)}>Cancel</Button>
          <Button
            variant="danger"
            onClick={async () => {
              await repos.settings.resetDemo();
              setConfirm(null);
              toast.success("Demo account cleared.");
            }}
          >
            Clear demo account
          </Button>
        </div>
      </Modal>
    </div>
  );
}
