"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { MailCheck, Sparkles } from "lucide-react";
import { Button, Card, DemoBadge, Field, Input } from "@/components/ui";
import { createClient } from "@/lib/supabase/browser";
import { safeNext } from "@/lib/supabase/config";

type State =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "sent"; email: string }
  | { kind: "error"; message: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function LoginForm({ enabled }: { enabled: boolean }) {
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const [email, setEmail] = useState("");
  const [touched, setTouched] = useState(false);
  const [state, setState] = useState<State>(
    params.get("error") ? { kind: "error", message: params.get("error")! } : { kind: "idle" },
  );

  // Supabase reports a bad link in the address after a "#". Say so, then tidy the address.
  useEffect(() => {
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    if (!hash.get("error")) return;
    const expired =
      hash.get("error_code") === "otp_expired" || hash.get("error") === "access_denied";
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setState({
      kind: "error",
      message: expired
        ? "That sign-in link has expired or was already used. Each link works once. Request a new one and open it only once."
        : "That sign-in link did not work. Request a new one.",
    });
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }, []);

  const invalid = touched && !EMAIL.test(email.trim()) ? "Enter a valid email address." : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setTouched(true);
    const clean = email.trim().toLowerCase();
    if (!EMAIL.test(clean)) return;
    setState({ kind: "sending" });
    const { error } = await createClient().auth.signInWithOtp({
      email: clean,
      options: {
        emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`,
      },
    });
    if (error) {
      setState({
        kind: "error",
        message:
          error.status === 429
            ? "Too many sign-in emails were requested. Wait a few minutes and try again."
            : "We couldn't send the link. Check the address and try again.",
      });
    } else {
      setState({ kind: "sent", email: clean });
    }
  }

  return (
    <main className="grid min-h-dvh place-items-center px-4 py-10">
      <div className="w-full max-w-sm space-y-5">
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden
            className="grid size-9 place-items-center rounded-lg bg-primary text-primary-fg"
          >
            <Sparkles className="size-5" />
          </span>
          <div>
            <h1 className="text-lg font-semibold leading-tight">Command Centre</h1>
            <p className="text-xs text-subtle">Sign in with a link sent to your email</p>
          </div>
        </div>

        <Card>
          {!enabled ? (
            <div className="space-y-3 p-5 text-sm">
              <p className="flex items-center gap-2">
                <DemoBadge /> Sign-in is switched off in this build.
              </p>
              <p className="text-muted">
                This is the public demo. All data is simulated and stays in your browser.
              </p>
              <Link
                href="/"
                className="inline-flex min-h-10 items-center rounded-lg bg-primary px-3.5 font-medium text-primary-fg"
              >
                Open the demo
              </Link>
            </div>
          ) : state.kind === "sent" ? (
            <div role="status" className="space-y-3 p-5 text-sm">
              <MailCheck aria-hidden className="size-6 text-success" />
              <p className="font-medium">Check your email</p>
              <p className="text-muted">
                We sent a sign-in link to <span className="text-fg">{state.email}</span>. It works
                once and expires soon. You can close this tab.
              </p>
              <Button size="sm" onClick={() => setState({ kind: "idle" })}>
                Use a different email
              </Button>
            </div>
          ) : (
            <form onSubmit={submit} noValidate className="space-y-4 p-5">
              <Field label="Email" htmlFor="login-email" error={invalid}>
                <Input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  inputMode="email"
                  autoFocus
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  aria-invalid={!!invalid}
                  placeholder="you@example.com"
                />
              </Field>
              {state.kind === "error" && (
                <p
                  role="alert"
                  className="rounded-lg border border-danger/30 bg-danger/10 p-2.5 text-sm text-danger"
                >
                  {state.message}
                </p>
              )}
              <Button
                type="submit"
                variant="primary"
                className="w-full"
                disabled={state.kind === "sending"}
              >
                {state.kind === "sending" ? "Sending…" : "Email me a sign-in link"}
              </Button>
              <p className="text-xs text-subtle">
                No password. New addresses get an account automatically.
              </p>
            </form>
          )}
        </Card>
      </div>
    </main>
  );
}
