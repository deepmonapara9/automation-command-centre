"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { AutomationTemplate } from "@acc/contracts";
import { Check } from "lucide-react";
import {
  Async,
  Button,
  Card,
  CardHeader,
  DemoBadge,
  Field,
  Input,
  Select,
  PageHeader,
} from "@/components/ui";
import { useToast } from "@/components/toast";
import { repos, useQuery } from "@/hooks/use-query";
import { isDemo } from "@/lib/supabase/config";
import { cn } from "@/lib/cn";

const ZONES = ["Asia/Kolkata", "UTC", "Europe/London", "America/New_York", "America/Los_Angeles"];
const SCHEDULES = [
  { label: "Weekdays at 9:00 AM", cron: "0 9 * * 1-5" },
  { label: "Every day at 9:00 AM", cron: "0 9 * * *" },
  { label: "Fridays at 5:00 PM", cron: "0 17 * * 5" },
  { label: "Mondays at 8:00 AM", cron: "0 8 * * 1" },
];

export function CreateAutomation() {
  const params = useSearchParams();
  const q = useQuery((r) => r.automations.templates(), []);
  const [templateId, setTemplateId] = useState<string | null>(params.get("template"));
  const tpl = q.data?.find((t) => t.id === templateId);

  return (
    <>
      <PageHeader
        title="New automation"
        description="Start from a template, review the plan, then activate it or run it once first."
      />
      <Async query={q} rows={5}>
        <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
          <Card>
            <CardHeader title="1. Choose a template" action={isDemo ? <DemoBadge /> : undefined} />
            <ul className="space-y-2 p-3" role="radiogroup" aria-label="Templates">
              {q.data?.map((t) => (
                <li key={t.id}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={templateId === t.id}
                    onClick={() => setTemplateId(t.id)}
                    className={cn(
                      "flex w-full items-start gap-3 rounded-lg border p-3 text-left transition-colors",
                      templateId === t.id
                        ? "border-accent bg-accent/10"
                        : "border-line hover:border-subtle",
                    )}
                  >
                    <span
                      className={cn(
                        "mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border",
                        templateId === t.id
                          ? "border-accent bg-accent text-accent-fg"
                          : "border-line",
                      )}
                    >
                      {templateId === t.id && <Check aria-hidden className="size-3" />}
                    </span>
                    <span>
                      <span className="block text-sm font-medium">{t.name}</span>
                      <span className="block text-xs text-muted">{t.description}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>

          <Card>
            <CardHeader title="2. Review and set up" />
            {tpl ? (
              <SetupForm key={tpl.id} tpl={tpl} />
            ) : (
              <p className="p-4 text-sm text-muted">Choose a template to see its plan.</p>
            )}
          </Card>
        </div>
      </Async>
    </>
  );
}

function SetupForm({ tpl }: { tpl: AutomationTemplate }) {
  const router = useRouter();
  const toast = useToast();
  const [name, setName] = useState(tpl.name);
  const [trigger, setTrigger] = useState<"MANUAL" | "SCHEDULE">(tpl.triggerType);
  const [cron, setCron] = useState(tpl.defaultSchedule?.cron ?? SCHEDULES[0]!.cron);
  const [tz, setTz] = useState(tpl.defaultSchedule?.timezone ?? "Asia/Kolkata");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const nameError = touched && !name.trim() ? "Give the automation a name." : null;

  async function submit(runNow: boolean) {
    setTouched(true);
    if (!name.trim()) return;
    setBusy(true);
    const label = SCHEDULES.find((s) => s.cron === cron)?.label ?? cron;
    const r = await repos.automations.create({
      templateId: tpl.id,
      name,
      triggerType: trigger,
      schedule: trigger === "SCHEDULE" ? { cron, timezone: tz, label } : null,
      runNow,
    });
    setBusy(false);
    if (r.ok) {
      toast.success(runNow ? "Created and run once." : "Created and activated.");
      router.push(`/automations/${r.value.id}`);
    } else toast.error(r.message);
  }

  return (
    <form
      className="space-y-4 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit(false);
      }}
    >
      <div className="rounded-lg border border-line bg-bg p-3 text-sm">
        <p className="mb-1 text-xs font-medium text-muted">Proposed plan</p>
        <ol className="list-decimal space-y-0.5 pl-5">
          {tpl.steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
        <p className="mt-2 text-xs text-muted">
          Integrations: {tpl.integrations.join(", ") || "none"}.{" "}
          {tpl.approvalPoints.length
            ? `Approval needed for: ${tpl.approvalPoints.join(", ")}.`
            : "No approval points."}
        </p>
        {tpl.integrations.includes("X") && (
          <p className="mt-1 text-xs text-warning">X must be connected before this can publish.</p>
        )}
      </div>
      <Field label="Name" htmlFor="auto-name" error={nameError}>
        <Input
          id="auto-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => setTouched(true)}
          aria-invalid={!!nameError}
        />
      </Field>
      <Field label="Trigger" htmlFor="auto-trigger">
        <Select
          id="auto-trigger"
          value={trigger}
          onChange={(e) => setTrigger(e.target.value as "MANUAL" | "SCHEDULE")}
        >
          <option value="SCHEDULE">On a schedule</option>
          <option value="MANUAL">Run on demand</option>
        </Select>
      </Field>
      {trigger === "SCHEDULE" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Schedule" htmlFor="auto-cron">
            <Select id="auto-cron" value={cron} onChange={(e) => setCron(e.target.value)}>
              {SCHEDULES.map((s) => (
                <option key={s.cron} value={s.cron}>
                  {s.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Time zone"
            htmlFor="auto-tz"
            hint="Stays at the same local time through daylight saving."
          >
            <Select id="auto-tz" value={tz} onChange={(e) => setTz(e.target.value)}>
              {ZONES.map((z) => (
                <option key={z}>{z}</option>
              ))}
            </Select>
          </Field>
        </div>
      )}
      <div className="flex flex-wrap justify-end gap-2 pt-1">
        {repos.capabilities.runNow && (
          <Button disabled={busy} onClick={() => void submit(true)}>
            Create and run once
          </Button>
        )}
        <Button type="submit" variant="primary" disabled={busy}>
          Create and activate
        </Button>
      </div>
    </form>
  );
}
