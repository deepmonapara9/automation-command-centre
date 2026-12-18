import type { AutomationTemplate, Plan } from "./domain";

export const TEMPLATES: AutomationTemplate[] = [
  {
    id: "tpl-x-publisher",
    name: "Daily AI Research and X Publisher",
    description:
      "Every weekday, research AI and developer news, draft one original X post in your style and send it for approval.",
    defaultSchedule: {
      cron: "0 9 * * 1-5",
      timezone: "Asia/Kolkata",
      label: "Weekdays at 9:00 AM",
    },
    triggerType: "SCHEDULE",
    steps: ["Research", "Assess sources", "Draft", "Validate", "Approval", "Publish"],
    integrations: ["X"],
    approvalPoints: ["Publishing a post to X"],
  },
  {
    id: "tpl-weekly-digest",
    name: "Weekly Research Digest",
    description: "Collect the week's best sources into one summary. Nothing is published.",
    defaultSchedule: { cron: "0 17 * * 5", timezone: "Asia/Kolkata", label: "Fridays at 5:00 PM" },
    triggerType: "SCHEDULE",
    steps: ["Research", "Assess sources", "Summarise"],
    integrations: [],
    approvalPoints: [],
  },
  {
    id: "tpl-link-check",
    name: "Link Health Check",
    description: "Check that a list of public links still responds. Runs on demand.",
    defaultSchedule: null,
    triggerType: "MANUAL",
    steps: ["Fetch links", "Report"],
    integrations: [],
    approvalPoints: [],
  },
];

/** The structured plan a template produces. It is validated by code before anything can run. */
export function planForTemplate(
  templateId: string,
  trigger: { type: "MANUAL" | "SCHEDULE"; cron?: string; timezone?: string },
): Plan | null {
  const t = trigger.type === "SCHEDULE" ? trigger : { type: "MANUAL" as const };
  switch (templateId) {
    case "tpl-x-publisher":
      return {
        version: 1,
        trigger: t,
        steps: [
          { key: "research", type: "research.web", config: { topics: ["AI", "developer tools"] } },
          { key: "assess", type: "sources.assess", needs: ["research"] },
          { key: "draft", type: "content.generate", needs: ["assess"], config: { platform: "x" } },
          { key: "validate", type: "content.validate", needs: ["draft"] },
          {
            key: "approve",
            type: "approval.request",
            needs: ["validate"],
            config: { expiresInHours: 24 },
          },
          { key: "publish", type: "x.publish", needs: ["approve"] },
        ],
      };
    case "tpl-weekly-digest":
      return {
        version: 1,
        trigger: t,
        steps: [
          { key: "research", type: "research.web", config: { topics: ["AI"] } },
          { key: "assess", type: "sources.assess", needs: ["research"] },
          {
            key: "summarise",
            type: "content.generate",
            needs: ["assess"],
            config: { platform: "digest" },
          },
        ],
      };
    case "tpl-link-check":
      return {
        version: 1,
        trigger: t,
        steps: [
          { key: "fetch", type: "research.web", config: { mode: "links" } },
          {
            key: "report",
            type: "content.generate",
            needs: ["fetch"],
            config: { platform: "report" },
          },
        ],
      };
    default:
      return null;
  }
}
