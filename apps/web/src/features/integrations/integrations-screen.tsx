"use client";

import { useState } from "react";
import type { Integration } from "@acc/contracts";
import { Async, Button, Card, DemoBadge, Modal, PageHeader, StatusBadge } from "@/components/ui";
import { useToast } from "@/components/toast";
import { repos, useQuery } from "@/hooks/use-query";
import { formatDateTime } from "@/lib/format";
import { INTEGRATION_STATUS } from "@/lib/status";

export function IntegrationsScreen() {
  const q = useQuery((r) => r.integrations.list(), []);
  const autos = useQuery((r) => r.automations.list(), []);
  const toast = useToast();
  const [confirm, setConfirm] = useState<Integration | null>(null);

  // Which automations use X: any whose template publishes to X.
  const affected = (provider: string) =>
    provider === "x"
      ? (autos.data ?? []).filter(
          (a) => a.templateId === "tpl-x-publisher" && a.status !== "ARCHIVED",
        )
      : [];

  async function connect(i: Integration) {
    const r = await repos.integrations.connect(i.provider);
    r.ok ? toast.success(`${i.name} connected${i.demo ? " (demo)" : ""}.`) : toast.error(r.message);
  }

  return (
    <>
      <PageHeader
        title="Integrations"
        description="Connect the accounts your automations use. Only the permissions each one needs are requested."
      />
      <Async query={q} rows={5}>
        <div className="grid gap-4 md:grid-cols-2">
          {q.data?.map((i) => {
            const st = INTEGRATION_STATUS[i.status];
            return (
              <Card key={i.provider} as="article" className="flex flex-col">
                <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
                  <div>
                    <h2 className="text-sm font-semibold">{i.name}</h2>
                    <p className="text-xs text-subtle">
                      {i.accountLabel ?? (i.available ? "No account connected" : "Not connected")}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {i.demo && <DemoBadge />}
                    <StatusBadge {...st} />
                  </div>
                </div>
                <div className="flex-1 space-y-3 p-4 text-sm">
                  {i.lastError && (
                    <p
                      role="alert"
                      className="rounded-lg border border-danger/30 bg-danger/10 p-2.5 text-danger"
                    >
                      {i.lastError}
                    </p>
                  )}
                  {i.scopes.length > 0 ? (
                    <div>
                      <p className="mb-1 text-xs font-medium text-muted">
                        Permissions requested (the fewest needed)
                      </p>
                      <ul className="space-y-1">
                        {i.scopes.map((s) => (
                          <li key={s.scope}>
                            <span className="font-mono text-xs">{s.scope}</span>{" "}
                            <span className="text-muted">— {s.allows}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : (
                    <p className="text-muted">
                      {i.available
                        ? "Connecting will ask for the permissions it needs and show what each allows."
                        : (i.unavailableReason ?? "Not available in this release.")}
                    </p>
                  )}
                  {i.connectedAt && (
                    <p className="text-xs text-subtle">Connected {formatDateTime(i.connectedAt)}</p>
                  )}
                </div>
                <div className="flex flex-wrap justify-end gap-2 border-t border-line p-3">
                  {i.status === "ERROR" && (
                    <Button variant="primary" onClick={() => connect(i)}>
                      Reconnect
                    </Button>
                  )}
                  {i.status === "DISCONNECTED" && (
                    <Button variant="primary" disabled={!i.available} onClick={() => connect(i)}>
                      {i.available ? "Connect" : "Not available yet"}
                    </Button>
                  )}
                  {(i.status === "CONNECTED" || i.status === "ERROR") && (
                    <Button variant="danger" onClick={() => setConfirm(i)}>
                      Disconnect
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      </Async>

      <Modal
        open={!!confirm}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={`Disconnect ${confirm?.name ?? ""}?`}
        description="Automations that use it cannot publish until you reconnect."
      >
        {confirm && (
          <>
            {affected(confirm.provider).length > 0 ? (
              <div className="text-sm">
                <p className="mb-1 text-xs font-medium text-muted">
                  These automations will be affected
                </p>
                <ul className="list-disc space-y-0.5 pl-5">
                  {affected(confirm.provider).map((a) => (
                    <li key={a.id}>{a.name}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="text-sm text-muted">No automations use this integration.</p>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <Button onClick={() => setConfirm(null)}>Cancel</Button>
              <Button
                variant="danger"
                onClick={async () => {
                  const r = await repos.integrations.disconnect(confirm.provider);
                  setConfirm(null);
                  r.ok ? toast.success(`${confirm.name} disconnected.`) : toast.error(r.message);
                }}
              >
                Disconnect
              </Button>
            </div>
          </>
        )}
      </Modal>
    </>
  );
}
