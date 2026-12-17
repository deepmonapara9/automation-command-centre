import type {
  ApprovalStatus,
  AutomationStatus,
  IntegrationStatus,
  RunStatus,
  StepStatus,
} from "@acc/contracts";

export type Tone = "success" | "warning" | "danger" | "accent" | "neutral";
type Entry = { label: string; tone: Tone };

export const RUN_STATUS: Record<RunStatus, Entry> = {
  QUEUED: { label: "Queued", tone: "neutral" },
  RUNNING: { label: "Running", tone: "accent" },
  WAITING_APPROVAL: { label: "Waiting for approval", tone: "warning" },
  COMPLETED: { label: "Completed", tone: "success" },
  FAILED: { label: "Failed", tone: "danger" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
};

export const AUTOMATION_STATUS: Record<AutomationStatus, Entry> = {
  DRAFT: { label: "Draft", tone: "neutral" },
  ACTIVE: { label: "Active", tone: "success" },
  PAUSED: { label: "Paused", tone: "warning" },
  ARCHIVED: { label: "Archived", tone: "neutral" },
};

export const STEP_STATUS: Record<StepStatus, Entry> = {
  PENDING: { label: "Pending", tone: "neutral" },
  RUNNING: { label: "Running", tone: "accent" },
  COMPLETED: { label: "Completed", tone: "success" },
  FAILED: { label: "Failed", tone: "danger" },
  SKIPPED: { label: "Skipped", tone: "neutral" },
};

export const APPROVAL_STATUS: Record<ApprovalStatus, Entry> = {
  PENDING: { label: "Pending", tone: "warning" },
  APPROVED: { label: "Approved", tone: "success" },
  REJECTED: { label: "Rejected", tone: "danger" },
  EXPIRED: { label: "Expired", tone: "neutral" },
};

export const INTEGRATION_STATUS: Record<IntegrationStatus, Entry> = {
  CONNECTED: { label: "Connected", tone: "success" },
  DISCONNECTED: { label: "Not connected", tone: "neutral" },
  ERROR: { label: "Connection error", tone: "danger" },
};
