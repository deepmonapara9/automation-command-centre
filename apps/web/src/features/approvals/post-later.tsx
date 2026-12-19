"use client";

import { useMemo, useState } from "react";
import { Button, Field, Input, Modal } from "@/components/ui";

export type Option = { id: string; label: string; at: Date };

const HOUR = 3_600_000;

/** Times a person is likely to want, in their own clock. Only ones in the future are offered. */
export function presets(now: Date): Option[] {
  const at = (days: number, h: number) => {
    const d = new Date(now);
    d.setDate(d.getDate() + days);
    d.setHours(h, 0, 0, 0);
    return d;
  };
  const out: Option[] = [{ id: "1h", label: "In 1 hour", at: new Date(now.getTime() + HOUR) }];
  for (const [id, days, h, label] of [
    ["today-18", 0, 18, "Today at 6 PM"],
    ["tonight-20", 0, 20, "Today at 8 PM"],
    ["tomorrow-9", 1, 9, "Tomorrow at 9 AM"],
    ["tomorrow-18", 1, 18, "Tomorrow at 6 PM"],
  ] as const) {
    const when = at(days, h);
    if (when.getTime() > now.getTime() + 15 * 60_000) out.push({ id, label, at: when });
  }
  return out.slice(0, 4);
}

/** "2026-12-19T18:30" for a datetime-local box, in the device's own time. */
const local = (d: Date) =>
  new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

export function PostLaterDialog({
  open,
  onOpenChange,
  busy,
  onChoose,
  title = "Approve and post later",
  description = "You approve now. It is posted at the time you choose, using your device's clock. You can cancel the run before then.",
  action = "Approve for this time",
}: {
  title?: string;
  description?: string;
  action?: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  busy: boolean;
  onChoose: (at: Date) => void;
}) {
  const opened = useMemo(() => (open ? new Date() : null), [open]);
  const options = useMemo(() => (opened ? presets(opened) : []), [opened]);
  const [pick, setPick] = useState("");
  const [custom, setCustom] = useState("");
  const chosen =
    pick === "custom"
      ? custom
        ? new Date(custom)
        : null
      : (options.find((o) => o.id === pick)?.at ?? null);
  const min = opened ? local(new Date(opened.getTime() + 5 * 60_000)) : undefined;
  const max = opened ? local(new Date(opened.getTime() + 7 * 24 * HOUR)) : undefined;
  const valid =
    !!chosen &&
    !!opened &&
    chosen.getTime() > opened.getTime() + 2 * 60_000 &&
    chosen.getTime() <= opened.getTime() + 7 * 24 * HOUR;

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
    >
      <fieldset className="space-y-2">
        <legend className="sr-only">When to post</legend>
        {options.map((o) => (
          <label
            key={o.id}
            className="flex min-h-11 items-center gap-3 rounded-lg border border-line px-3 text-sm has-[:checked]:border-accent"
          >
            <input
              type="radio"
              name="when"
              checked={pick === o.id}
              onChange={() => setPick(o.id)}
              className="accent-accent"
            />
            <span className="flex-1">{o.label}</span>
            <span className="text-xs text-subtle">
              {o.at.toLocaleString(undefined, {
                weekday: "short",
                hour: "numeric",
                minute: "2-digit",
              })}
            </span>
          </label>
        ))}
        <label className="flex min-h-11 items-center gap-3 rounded-lg border border-line px-3 text-sm has-[:checked]:border-accent">
          <input
            type="radio"
            name="when"
            checked={pick === "custom"}
            onChange={() => setPick("custom")}
            className="accent-accent"
          />
          <span>Pick a time</span>
        </label>
      </fieldset>
      {pick === "custom" && (
        <div className="mt-3">
          <Field label="Date and time" htmlFor="post-at" hint="From 5 minutes to 7 days ahead.">
            <Input
              id="post-at"
              type="datetime-local"
              min={min}
              max={max}
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
            />
          </Field>
        </div>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <Button onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button
          variant="primary"
          disabled={!valid || busy}
          onClick={() => chosen && onChoose(chosen)}
        >
          {action}
        </Button>
      </div>
    </Modal>
  );
}
