"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { containsLink, validateDraft, xLength, xPostCostUsd, X_POST_LIMIT } from "@acc/contracts";
import { Button, Card, Field, Modal, PageHeader } from "@/components/ui";
import { useToast } from "@/components/toast";
import { repos, useQuery } from "@/hooks/use-query";
import { cn } from "@/lib/cn";
import { usd } from "@/lib/format";
import { PostLaterDialog } from "@/features/approvals/post-later";

/** Write a post yourself. Pressing Post is the approval, so there is a confirmation first. */
export function ComposeScreen() {
  const toast = useToast();
  const router = useRouter();
  const integrations = useQuery((r) => r.integrations.list(), []);
  const [text, setText] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [laterOpen, setLaterOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const problems = validateDraft(text);
  const len = xLength(text);
  const x = integrations.data?.find((i) => i.provider === "x");
  const connected = x?.status === "CONNECTED";
  const ready = text.trim().length > 0 && problems.length === 0;

  async function send(at?: Date) {
    setBusy(true);
    const r = await repos.posts.compose({ text, publishAt: at?.toISOString() });
    setBusy(false);
    setConfirm(false);
    setLaterOpen(false);
    if (!r.ok) {
      toast.error(r.message);
      return;
    }
    toast.success(
      at
        ? `Scheduled for ${at.toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}.`
        : "Posting within a minute.",
    );
    setText("");
    router.push(at ? "/calendar" : `/executions?run=${r.value.runId}`);
  }

  return (
    <>
      <PageHeader
        title="Write a post"
        description="Write it yourself. It goes out only when you press Post, now or at a time you choose."
      />
      {integrations.data && !connected && (
        <p
          role="status"
          className="mb-4 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm"
        >
          X is not connected, so this post would fail.{" "}
          <Link href="/integrations" className="font-medium underline">
            Connect X
          </Link>
        </p>
      )}
      <Card className="p-4">
        <Field
          label="Your post"
          htmlFor="compose-text"
          hint={
            containsLink(text)
              ? `Posts with a link cost ${usd(xPostCostUsd(text))} on X.`
              : `Posting costs about ${usd(xPostCostUsd(text))} on X.`
          }
        >
          <textarea
            id="compose-text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={8}
            placeholder="What do you want to say?"
            aria-invalid={text.length > 0 && problems.length > 0}
            aria-describedby="compose-count"
            className="w-full rounded-lg border border-line bg-bg p-3 text-base hover:border-subtle sm:text-sm"
          />
          <p
            id="compose-count"
            aria-live="polite"
            className={cn(
              "text-right font-mono text-xs",
              len > X_POST_LIMIT ? "text-danger" : "text-muted",
            )}
          >
            {len} / {X_POST_LIMIT}
          </p>
        </Field>
        {text.length > 0 && problems.length > 0 && (
          <ul className="mt-2 space-y-1 text-sm text-danger" role="alert">
            {problems.map((p) => (
              <li key={p.code}>{p.message}</li>
            ))}
          </ul>
        )}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Button disabled={!ready || busy} onClick={() => setLaterOpen(true)}>
            Post later
          </Button>
          <Button variant="primary" disabled={!ready || busy} onClick={() => setConfirm(true)}>
            Post now
          </Button>
        </div>
      </Card>

      <Modal
        open={confirm}
        onOpenChange={setConfirm}
        title="Post this to X now?"
        description={
          x?.accountLabel ? `It will be posted to ${x.accountLabel}.` : "It will be posted to X."
        }
      >
        <p className="whitespace-pre-wrap break-words rounded-lg border border-line bg-bg p-3 text-sm">
          {text}
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button onClick={() => setConfirm(false)}>Not yet</Button>
          <Button variant="primary" disabled={busy} onClick={() => send()}>
            Yes, post it
          </Button>
        </div>
      </Modal>

      <PostLaterDialog
        open={laterOpen}
        onOpenChange={setLaterOpen}
        busy={busy}
        onChoose={(at) => send(at)}
        title="Post later"
        description="It is posted at the time you choose, using your device's clock. You can move or cancel it from the calendar."
        action="Schedule it"
      />
    </>
  );
}
