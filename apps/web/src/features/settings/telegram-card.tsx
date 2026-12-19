"use client";

import { useEffect, useState } from "react";
import { Send } from "lucide-react";
import { Button, Card, CardHeader } from "@/components/ui";
import { useToast } from "@/components/toast";
import { repos, useQuery } from "@/hooks/use-query";
import { formatDateTime } from "@/lib/format";

/** Approve drafts from Telegram. Linking takes one tap in the bot, and approving takes two. */
export function TelegramCard() {
  const q = useQuery((r) => r.chat.status(), []);
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<{ deepLink: string; botUsername: string; code: string } | null>(
    null,
  );
  const [problem, setProblem] = useState<string | null>(null);
  const linked = q.data?.linked ?? false;

  // While a link is waiting, look again every few seconds so the card turns to "Linked".
  useEffect(() => {
    if (!link || linked) return;
    const id = setInterval(q.reload, 4000);
    return () => clearInterval(id);
  }, [link, linked, q.reload]);

  return (
    <Card aria-labelledby="tg-h">
      <CardHeader id="tg-h" title="Approve from Telegram" />
      <div className="space-y-3 p-4 text-sm">
        <p className="flex items-start gap-2 text-muted">
          <Send aria-hidden className="mt-0.5 size-4 shrink-0" />
          New drafts arrive in a Telegram chat with Approve and Reject buttons. Approving asks you
          to confirm before anything is posted.
        </p>

        {linked ? (
          <>
            <p className="font-medium text-success">
              Linked{q.data?.linkedAt ? ` on ${formatDateTime(q.data.linkedAt)}` : ""}.
            </p>
            <Button
              variant="danger"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                const r = await repos.chat.unlink();
                setBusy(false);
                setLink(null);
                q.reload();
                r.ok ? toast.success("Telegram is unlinked.") : toast.error(r.message);
              }}
            >
              Unlink Telegram
            </Button>
          </>
        ) : link ? (
          <div className="space-y-2">
            <a
              href={link.deepLink}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-primary px-4 font-medium text-primary-fg hover:opacity-90"
            >
              Open @{link.botUsername} and tap Start
            </a>
            <p className="text-xs text-subtle">
              Or send <span className="font-mono">/start {link.code}</span> to the bot. The code
              works for 15 minutes. This page updates when it is linked.
            </p>
          </div>
        ) : (
          <>
            <Button
              variant="primary"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setProblem(null);
                const r = await repos.chat.start();
                setBusy(false);
                if (r.ok) setLink(r.value);
                else setProblem(r.message);
              }}
            >
              Link Telegram
            </Button>
            {problem && (
              <p
                role="alert"
                className="rounded-lg border border-danger/30 bg-danger/10 p-2.5 text-danger"
              >
                {problem}
              </p>
            )}
            <details className="text-xs text-muted">
              <summary className="cursor-pointer">First time? How the bot is set up</summary>
              <ol className="mt-2 list-decimal space-y-1 pl-5">
                <li>In Telegram, message @BotFather and send /newbot. Follow the steps.</li>
                <li>Copy the token it gives you.</li>
                <li>
                  In your Supabase project, open Edge Functions, then Secrets, and add it as{" "}
                  <span className="font-mono">TELEGRAM_BOT_TOKEN</span>. Never paste the token into
                  this app or a chat.
                </li>
                <li>Come back here and press Link Telegram.</li>
              </ol>
            </details>
          </>
        )}
      </div>
    </Card>
  );
}
