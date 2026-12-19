import type {
  Approval,
  ApprovalDetail,
  Automation,
  AutomationStatus,
  AutomationTemplate,
  ContentDraft,
  Integration,
  Plan,
  Run,
  RunDetail,
  RunStatus,
  ScheduleConfig,
  UserSettings,
  FailureExplanation,
} from "./domain";
import type { AutomationEvent, EventCategory } from "./events";
import type { SpendStatus } from "./rules";

/**
 * The interface reads data only through these repositories. Release 1 ships
 * mock implementations; the API versions replace them without UI changes.
 */

export type Page<T> = { items: T[]; nextCursor: string | null };

export type DashboardData = {
  activeAutomations: number;
  runsToday: number;
  /** 0..1, over runs that finished today. */
  successRate: number;
  pendingApprovals: number;
  recentEvents: AutomationEvent[];
  activeList: Automation[];
  pending: Approval[];
};

export type CreateAutomationInput = {
  templateId: string;
  name: string;
  triggerType: "MANUAL" | "SCHEDULE";
  schedule: ScheduleConfig | null;
  runNow: boolean;
};

export type AutomationDetail = {
  automation: Automation;
  plan: Plan;
  runs: Run[];
};

export type RunFilter = {
  automationId?: string;
  status?: RunStatus;
};

export type EventFilter = {
  automationId?: string;
  category?: EventCategory;
  status?: "failed" | "ok";
  /** ISO date (yyyy-mm-dd) lower bound, inclusive. */
  from?: string;
  to?: string;
};

export type AnalyticsPeriod = 7 | 30 | 90;

export type AnalyticsData = {
  days: AnalyticsPeriod;
  runs: number;
  successRate: number;
  medianDurationMs: number;
  tokens: number;
  aiCostUsd: number;
  xApiCostUsd: number;
  daily: { date: string; runs: number; failed: number }[];
  perAutomation: {
    automationId: string;
    name: string;
    runs: number;
    successRate: number;
    medianDurationMs: number;
    tokens: number;
    aiCostUsd: number;
    xApiCostUsd: number;
  }[];
};

export type ApprovalDecisionError = "settled" | "expired" | "stale" | "invalid" | "not_found";

export type Result<T, E extends string = string> =
  { ok: true; value: T } | { ok: false; error: E; message: string; latest?: ContentDraft };

export interface AutomationRepository {
  list(filter?: { query?: string; status?: AutomationStatus }): Promise<Automation[]>;
  get(id: string): Promise<AutomationDetail | null>;
  templates(): Promise<AutomationTemplate[]>;
  create(input: CreateAutomationInput): Promise<Result<Automation>>;
  pause(id: string, runPolicy?: "finish" | "cancel"): Promise<Result<Automation>>;
  resume(id: string): Promise<Result<Automation>>;
  archive(id: string): Promise<Result<Automation>>;
  /** What the research step looks at. Saved as a new version; runs already started are unaffected. */
  updateSettings(
    id: string,
    input: { topics: string[]; feeds: string[] },
  ): Promise<Result<Automation>>;
  runNow(id: string): Promise<Result<Run>>;
}

export interface RunRepository {
  list(filter?: RunFilter): Promise<Run[]>;
  get(id: string): Promise<RunDetail | null>;
  cancel(id: string): Promise<Result<Run>>;
  retry(id: string): Promise<Result<Run>>;
  explain(id: string): Promise<Result<FailureExplanation>>;
  /**
   * When X did not say whether a post went out, a person checks the account and answers.
   * "posted" finishes the run (with the post link if they have it). "not_posted" makes it retryable.
   */
  resolvePublish(
    id: string,
    outcome: "posted" | "not_posted",
    postUrl?: string,
  ): Promise<Result<Run>>;
}

export interface EventRepository {
  list(filter?: EventFilter): Promise<AutomationEvent[]>;
}

export interface ApprovalRepository {
  list(): Promise<Approval[]>;
  get(id: string): Promise<ApprovalDetail | null>;
  editDraft(draftId: string, text: string): Promise<Result<ContentDraft>>;
  approve(
    id: string,
    input: {
      revision: number;
      text: string;
      /** ISO time to post, up to 7 days ahead. Omit to post now. */ publishAt?: string;
    },
  ): Promise<Result<Approval, ApprovalDecisionError>>;
  reject(id: string, reason?: string): Promise<Result<Approval, ApprovalDecisionError>>;
}

export interface PostRepository {
  /**
   * Publishes a post the person wrote. Pressing the button is the approval, so it is saved as
   * approved. With publishAt (up to 7 days ahead) it is held until then.
   */
  compose(input: { text: string; publishAt?: string }): Promise<Result<{ runId: string }>>;
  /** Moves a post that is approved and still waiting. Cancel it with runs.cancel. */
  reschedule(approvalId: string, publishAt: string): Promise<Result<true>>;
}

export interface IntegrationRepository {
  list(): Promise<Integration[]>;
  connect(provider: string): Promise<Result<Integration>>;
  disconnect(provider: string): Promise<Result<Integration>>;
}

export interface AnalyticsRepository {
  get(days: AnalyticsPeriod): Promise<AnalyticsData>;
  dashboard(): Promise<DashboardData>;
  /** Published posts with what X reported about each. */
  posts(): Promise<PostResult[]>;
  /** Spend so far this calendar month against the monthly limit. */
  spend(): Promise<SpendStatus>;
}

export type SourcePreference = { host: string; kind: "blocked" | "preferred" };

/** Sites the person never wants used, and sites they like. Applies to every automation. */
export interface SourcesRepository {
  list(): Promise<SourcePreference[]>;
  /** kind null removes the site from both lists. */
  set(host: string, kind: SourcePreference["kind"] | null): Promise<Result<true>>;
}

export type PostResultSlot = {
  slot: "1h" | "24h" | "7d";
  takenAt: string;
  likes: number | null;
  reposts: number | null;
  replies: number | null;
  quotes: number | null;
  impressions: number | null;
  /** Why the numbers are missing, when they are. */
  error: string | null;
};

export type PostResult = {
  draftId: string;
  automationName: string;
  text: string;
  url: string | null;
  publishedAt: string | null;
  slots: PostResultSlot[];
};

export interface ChatRepository {
  status(): Promise<{ linked: boolean; linkedAt: string | null }>;
  /** Starts linking Telegram: returns the bot's address with a one-time code. */
  start(): Promise<Result<{ botUsername: string; code: string; deepLink: string }>>;
  unlink(): Promise<Result<true>>;
}

export type AiStatus = { connected: boolean; last4: string | null };

/** Connecting a Claude API key for drafting. The key is stored on the server; it can be saved and removed but never read back. */
export interface AiRepository {
  status(): Promise<AiStatus>;
  saveKey(key: string): Promise<Result<true>>;
  removeKey(): Promise<Result<true>>;
  /** Makes one tiny request to check the key works and the account has credit. */
  test(): Promise<Result<{ model: string }>>;
}

export type PushSubscriptionInput = { endpoint: string; p256dh: string; auth: string };

/** Notifications to this person's devices. Only real accounts have them; the demo has none. */
export interface PushRepository {
  /** The key browsers need to subscribe, or null when push is not available. */
  publicKey(): Promise<string | null>;
  save(sub: PushSubscriptionInput): Promise<Result<true>>;
  remove(endpoint: string): Promise<Result<true>>;
  /** Queues a test notification to this person's devices. */
  sendTest(): Promise<Result<true>>;
}

export interface SettingsRepository {
  get(): Promise<UserSettings>;
  update(patch: Partial<UserSettings>): Promise<Result<UserSettings>>;
  resetDemo(): Promise<void>;
}

/**
 * What this implementation can really do. The demo can do everything, simulated. A real
 * implementation says plainly which actions are not live yet, and screens explain instead
 * of showing a button that cannot work.
 */
export type Capabilities = {
  runNow: boolean;
  retry: boolean;
  explainFailures: boolean;
  connectIntegrations: boolean;
  /** Shown when an action above is false. */
  unavailableNote: string;
};

export interface Repositories {
  capabilities: Capabilities;
  automations: AutomationRepository;
  runs: RunRepository;
  events: EventRepository;
  approvals: ApprovalRepository;
  posts: PostRepository;
  integrations: IntegrationRepository;
  analytics: AnalyticsRepository;
  settings: SettingsRepository;
  push: PushRepository;
  sources: SourcesRepository;
  chat: ChatRepository;
  ai: AiRepository;
}
