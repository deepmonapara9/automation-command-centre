import { expect, test, type Page } from "@playwright/test";

const SECTIONS = [
  "Overview",
  "Automations",
  "Executions",
  "Write a post",
  "Calendar",
  "Schedules",
  "Approvals",
  "Integrations",
  "Analytics",
  "Settings",
];

async function openNav(page: Page, name: string) {
  const menu = page.getByRole("button", { name: "More" });
  if (await menu.isVisible()) await menu.click();
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name }).click();
}

test("a tester can say what is running, failing and waiting", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await expect(page.getByText("Active automations", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Pending approvals", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Demo clock").first()).toBeVisible();
  await expect(page.getByText("Evening Build-in-Public Post").first()).toBeVisible();
});

test("every navigation item works", async ({ page }) => {
  await page.goto("/");
  for (const name of SECTIONS) {
    await openNav(page, name);
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  }
});

test("an automation can be created, paused and resumed, and it shows everywhere", async ({
  page,
}) => {
  await page.goto("/automations/new");
  await page.getByRole("radio", { name: /Weekly Research Digest/ }).click();
  await page.getByLabel("Name").fill("E2E digest");
  await page.getByRole("button", { name: "Create and activate" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E digest" })).toBeVisible();
  await expect(page.getByText("Active", { exact: true }).first()).toBeVisible();

  await page.getByRole("button", { name: "Pause" }).click();
  await expect(page.getByText("Paused", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Paused: no future runs")).toBeVisible();

  await openNav(page, "Automations");
  await page.getByLabel("Search automations").fill("E2E digest");
  const row = page
    .locator('[data-testid="automation-item"]:visible')
    .filter({ hasText: "E2E digest" });
  await expect(row.getByText("Paused", { exact: true })).toBeVisible();
  await row.getByRole("button", { name: "Resume" }).click();
  await expect(row.getByText("Active", { exact: true })).toBeVisible();

  await openNav(page, "Executions");
  await page.getByRole("link", { name: "Activity timeline" }).click();
  await expect(page.getByText("Resumed “E2E digest”").first()).toBeVisible();
});

test("search and filter the automations list, with an empty state", async ({ page }) => {
  await page.goto("/automations");
  await page.getByLabel("Filter by status").selectOption("PAUSED");
  await expect(
    page.getByText("Evening Build-in-Public Post").locator("visible=true"),
  ).toBeVisible();
  await expect(page.getByText("Weekly Research Digest").locator("visible=true")).toHaveCount(0);
  await page.getByLabel("Search automations").fill("zzz-nothing");
  await expect(page.getByText("No automations match").locator("visible=true")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page.getByText("Weekly Research Digest").locator("visible=true")).toBeVisible();
});

test("activity can be filtered, and a failure can be understood and retried", async ({ page }) => {
  await page.goto("/activity");
  await page.getByLabel("Status").selectOption("failed");
  await expect(
    page.getByText("Publishing failed: the X connection has expired.").first(),
  ).toBeVisible();
  await page.getByRole("link", { name: "Open run" }).first().click();

  const dialog = page.getByRole("dialog", { name: "Run inspector" });
  await expect(dialog.getByText("Failed at “publish”")).toBeVisible();
  await dialog.getByRole("button", { name: "Explain this failure" }).click();
  await expect(dialog.getByText(/The X connection has expired/).first()).toBeVisible();
  await expect(dialog.getByText("Safe next step")).toBeVisible();

  // Still expired: retry fails, and the earlier attempt stays visible.
  await dialog.getByRole("button", { name: "Retry from failed step" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "still expired" })).toBeVisible();
  await expect(dialog.getByText("attempt 2")).toBeVisible();
  await expect(dialog.getByText("earlier attempt, kept")).toBeVisible();

  // Reconnect X, then retry.
  await page.goto("/integrations");
  await page.getByRole("button", { name: "Reconnect" }).click();
  await expect(page.getByText("Connected", { exact: true })).toBeVisible();
  await page.goto("/runs/run-x-2");
  await page.getByRole("button", { name: "Retry from failed step" }).click();
  await expect(page.getByText("Published after retry.").first()).toBeVisible();
});

test("a draft can be edited, validated, approved", async ({ page }) => {
  await page.goto("/approvals?id=appr-1");
  const box = page.getByLabel("Draft post");
  await expect(box).toBeVisible();
  await box.fill("x".repeat(290));
  await expect(page.getByText("10 characters over the 280 limit.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve and publish" })).toBeDisabled();
  await box.fill("Edited and short. Visible state beats clever agents.");
  await expect(page.getByRole("button", { name: "Approve and publish" })).toBeEnabled();
  await page.getByRole("button", { name: "Approve and publish" }).click();
  await expect(page.getByText("Approved. In this demo nothing is really posted.")).toBeVisible();
  await expect(page.getByText("Approved version")).toBeVisible();
  await expect(page.getByText("Edited and short.").first()).toBeVisible();
  // The overview updates too.
  await openNav(page, "Overview");
  await expect(
    page.getByRole("link", { name: /Daily AI Research and X Publisher.*Publish a post/ }),
  ).toHaveCount(0);
});

test("a draft can be rejected with a reason", async ({ page }) => {
  await page.goto("/approvals?id=appr-2");
  await page.getByRole("button", { name: "Reject", exact: true }).click();
  await page.getByLabel("Reason (optional)").fill("Too many links");
  await page.getByRole("button", { name: "Reject draft" }).click();
  await expect(page.getByText("Rejected. Nothing was published.")).toBeVisible();
  await expect(page.getByText("Too many links")).toBeVisible();
});

test("a link raises the shown X cost", async ({ page }) => {
  await page.goto("/approvals?id=appr-2");
  await expect(page.getByText(/a link raises the cost from \$0.015 to \$0.20/)).toBeVisible();
});

test("the command palette navigates and pauses", async ({ page, isMobile }) => {
  test.skip(!!isMobile, "keyboard shortcut");
  await page.goto("/");
  // Wait until the page has hydrated and loaded data, so the shortcut is wired up.
  await expect(page.getByText("Evening Build-in-Public Post").first()).toBeVisible();
  await page.keyboard.press("Control+K");
  const input = page.getByRole("combobox", { name: "Search commands" });
  await input.fill("pause weekly");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Paused “Weekly Research Digest”.")).toBeVisible();
  await page.keyboard.press("Control+K");
  await page.getByRole("combobox", { name: "Search commands" }).fill("go to analytics");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "Analytics" })).toBeVisible();
});

test("a plain-language instruction proposes a labelled demo plan", async ({ page, isMobile }) => {
  test.skip(!!isMobile, "keyboard shortcut");
  await page.goto("/");
  await expect(page.getByText("Evening Build-in-Public Post").first()).toBeVisible();
  await page.keyboard.press("Control+K");
  await page
    .getByRole("combobox", { name: "Search commands" })
    .fill("post AI news on X every weekday");
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Proposed plan" });
  await expect(dialog.getByText("Daily AI Research and X Publisher")).toBeVisible();
  await expect(dialog.getByText(/AI planner arrives in release 4/)).toBeVisible();
  await dialog.getByRole("button", { name: "Review and create" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "New automation" })).toBeVisible();
  await expect(page.getByLabel("Name")).toHaveValue("Daily AI Research and X Publisher");
});

test("analytics changes period; integrations warn before disconnecting", async ({ page }) => {
  await page.goto("/analytics");
  await page.getByRole("button", { name: "90 days" }).click();
  await expect(page.getByRole("img", { name: /over 90 days/ })).toBeVisible();
  await page.goto("/integrations");
  await page.getByRole("button", { name: "Disconnect" }).click();
  await expect(page.getByText("These automations will be affected")).toBeVisible();
  await expect(
    page.getByRole("dialog").getByText("Daily AI Research and X Publisher"),
  ).toBeVisible();
});

test("settings save and demo data resets", async ({ page }) => {
  await page.goto("/settings");
  await page.getByLabel("Name").fill("");
  await page.getByLabel("Name").blur();
  await expect(page.getByText("Name cannot be empty.")).toBeVisible();
  await page.getByLabel("Name").fill("Ada");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Settings saved.")).toBeVisible();
  await page.getByRole("button", { name: "Reset demo data" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Reset" }).click();
  await expect(page.getByLabel("Name")).toHaveValue("Demo User");
});

test("the run inspector has its own link and shows every simulated item labelled", async ({
  page,
}) => {
  await page.goto("/runs/run-x-2");
  await expect(page.getByRole("heading", { level: 1, name: "Run inspector" })).toBeVisible();
  await expect(
    page.getByText("Demo", { exact: true }).locator("visible=true").first(),
  ).toBeVisible();
  await page.goto("/runs/does-not-exist");
  await expect(page.getByText("Run not found")).toBeVisible();
});

test("the theme can be switched, is remembered, and the palette can change it", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByText("Evening Build-in-Public Post").first()).toBeVisible();
  await page.getByRole("button", { name: "Change theme" }).click();
  await page.getByRole("menuitem", { name: "Dark" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.getByRole("button", { name: "Change theme" }).click();
  await page.getByRole("menuitem", { name: "Light" }).click();
  await expect(page.locator("html")).not.toHaveClass(/dark/);
});

test("the theme can be changed from the command palette", async ({ page, isMobile }) => {
  test.skip(!!isMobile, "keyboard shortcut");
  await page.goto("/");
  await expect(page.getByText("Evening Build-in-Public Post").first()).toBeVisible();
  await page.keyboard.press("Control+K");
  await page.getByRole("combobox", { name: "Search commands" }).fill("theme dark");
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).toHaveClass(/dark/);
});

test("executions lists runs, filters them and opens one", async ({ page }) => {
  await page.goto("/executions");
  await expect(page.getByRole("heading", { level: 1, name: "Executions" })).toBeVisible();
  const rows = page.locator('[data-testid="execution-item"]:visible');
  await expect(rows.filter({ hasText: "Failed" }).first()).toBeVisible();
  await page.getByLabel("Filter by status").selectOption("FAILED");
  await expect(rows.filter({ hasText: "Completed" })).toHaveCount(0);
  await page.getByLabel("Search executions").fill("zzz-nothing");
  await expect(page.getByText("No executions match")).toBeVisible();
  await page.getByLabel("Search executions").fill("");
  await rows.filter({ hasText: "Failed" }).first().getByRole("link").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page).toHaveURL(/run=/);
});

test("schedules lists scheduled automations and pauses one", async ({ page }) => {
  await page.goto("/schedules");
  await expect(page.getByRole("heading", { level: 1, name: "Schedules" })).toBeVisible();
  const item = page.getByRole("listitem").filter({ hasText: "Weekly Research Digest" });
  await expect(item).toBeVisible();
  await item.getByRole("button", { name: "Pause" }).click();
  await expect(item.getByRole("button", { name: "Resume" })).toBeVisible();
  await item.getByRole("button", { name: "Resume" }).click();
  await expect(item.getByRole("button", { name: "Pause" })).toBeVisible();
});

test("the bell lists what needs attention and links to it", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Evening Build-in-Public Post").first()).toBeVisible();
  await page.getByRole("button", { name: /Notifications, \d+ need attention/ }).click();
  await expect(page.getByText("Approval waiting: Evening Build-in-Public Post")).toBeVisible();
  await page
    .getByRole("link", { name: /Evening Build-in-Public Post/ })
    .first()
    .click();
  await expect(page).toHaveURL(/approvals/);
});

test("the sidebar collapses and stays collapsed", async ({ page, isMobile }) => {
  test.skip(!!isMobile, "the sidebar is a drawer on phones");
  await page.goto("/");
  await expect(page.getByText("Evening Build-in-Public Post").first()).toBeVisible();
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  await expect(page.getByRole("button", { name: "Expand sidebar" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Expand sidebar" })).toBeVisible();
});

test("a monthly spending limit can be set, warns, and stops runs", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByText("Monthly spending limit")).toBeVisible();
  await page.getByLabel("Limit per month (US dollars)").fill("-5");
  await page.getByRole("button", { name: "Save limit" }).click();
  await expect(page.getByText(/Enter an amount from 0 to 100000/)).toBeVisible();
  await page.getByLabel("Limit per month (US dollars)").fill("0.01");
  await page.getByRole("button", { name: "Save limit" }).click();
  await expect(page.getByText("Spending limit saved.")).toBeVisible();
  await expect(page.getByRole("meter", { name: "Spent this month" })).toBeVisible();

  await page.goto("/");
  await expect(page.getByRole("alert").filter({ hasText: "spending limit reached" })).toBeVisible();

  await page.goto("/automations");
  const row = page
    .locator('[data-testid="automation-item"]:visible')
    .filter({ hasText: "Docs Link Health Check" });
  await row.getByRole("link", { name: "Open" }).click();
  await page.getByRole("button", { name: /Run now/ }).click();
  await expect(page.getByText(/Run started/)).toBeVisible();
  await page.goto("/executions");
  await expect(
    page
      .getByText(/monthly spending limit is reached/)
      .locator("visible=true")
      .first(),
  ).toBeVisible();

  await page.goto("/settings");
  await page.getByLabel("Limit per month (US dollars)").fill("");
  await page.getByRole("button", { name: "Save limit" }).click();
  await expect(page.getByText("Spending limit removed.")).toBeVisible();
});

test("executions can be exported as CSV and JSON", async ({ page }) => {
  await page.goto("/executions");
  await expect(page.locator('[data-testid="execution-item"]:visible').first()).toBeVisible();
  const [csv] = await Promise.all([
    page.waitForEvent("download"),
    (async () => {
      await page.getByRole("button", { name: "Export" }).click();
      await page.getByRole("menuitem", { name: "Download CSV" }).click();
    })(),
  ]);
  expect(csv.suggestedFilename()).toMatch(/^executions-\d{4}-\d{2}-\d{2}\.csv$/);
  const text = (await import("node:fs")).readFileSync((await csv.path())!, "utf8");
  expect(text).toContain("Run id,Automation,Status");
  await expect(page.getByText(/Saved executions-.*\.csv/)).toBeVisible();

  const [json] = await Promise.all([
    page.waitForEvent("download"),
    (async () => {
      await page.getByRole("button", { name: "Export" }).click();
      await page.getByRole("menuitem", { name: "Download JSON" }).click();
    })(),
  ]);
  const parsed = JSON.parse((await import("node:fs")).readFileSync((await json.path())!, "utf8"));
  expect(Array.isArray(parsed) && parsed.length > 0).toBe(true);
});

test("analytics export offers per-automation and daily files", async ({ page }) => {
  await page.goto("/analytics");
  await page.getByRole("button", { name: "Export" }).click();
  await expect(page.getByRole("menuitem", { name: "Per automation (CSV)" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Runs per day (CSV)" })).toBeVisible();
});

test("a draft offers other options and one can be put in the editor", async ({ page }) => {
  await page.goto("/approvals?id=appr-1");
  await expect(page.getByText("Other options from the same sources")).toBeVisible();
  await page.getByRole("button", { name: "Use this one" }).first().click();
  await expect(page.getByRole("button", { name: "In the editor" })).toBeVisible();
  await expect(page.getByLabel("Draft post")).toHaveValue(/Worth reading right now:/);
  await expect(page.getByText("Edited from the original draft.")).toBeVisible();
});

test("the digest email setting is saved", async ({ page }) => {
  await page.goto("/settings");
  await page.getByLabel(/Email me digests/).check();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Settings saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel(/Email me digests/)).toBeChecked();
});

const PHONE_PAGES = [
  "/",
  "/automations",
  "/automations/auto-x",
  "/automations/new",
  "/executions",
  "/activity",
  "/schedules",
  "/approvals",
  "/approvals?id=appr-1",
  "/integrations",
  "/analytics",
  "/settings",
  "/runs/run-x-2",
];

test("on a phone no page scrolls sideways", async ({ page, isMobile }) => {
  test.skip(!isMobile, "phone only");
  for (const path of PHONE_PAGES) {
    await page.goto(path);
    await page.waitForTimeout(400);
    const [scroll, client] = await page.evaluate(() => [
      document.documentElement.scrollWidth,
      document.documentElement.clientWidth,
    ]);
    expect(scroll, `${path} is wider than the screen`).toBeLessThanOrEqual(client);
  }
});

test("on a phone the bottom tabs navigate and More opens the full menu", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "phone only");
  await page.goto("/");
  const tabs = page.getByRole("navigation", { name: "Quick navigation" });
  await expect(tabs).toBeVisible();
  await tabs.getByRole("link", { name: "Automations" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Automations" })).toBeVisible();
  await expect(tabs.getByRole("link", { name: "Automations" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await tabs.getByRole("link", { name: /Approvals/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Approvals" })).toBeVisible();
  await tabs.getByRole("button", { name: "More" }).click();
  await expect(page.getByRole("dialog").getByRole("link", { name: "Schedules" })).toBeVisible();
});

test("on a phone an automation can be run from the list", async ({ page, isMobile }) => {
  test.skip(!isMobile, "phone only");
  await page.goto("/automations");
  const card = page
    .locator('[data-testid="automation-item"]:visible')
    .filter({ hasText: "Docs Link Health Check" });
  await card.getByRole("button", { name: /Run .* now/ }).click();
  await expect(page.getByText(/Docs Link Health Check: /)).toBeVisible();
  await page.goto("/executions");
  await expect(
    page
      .locator('[data-testid="execution-item"]:visible')
      .filter({ hasText: "Docs Link Health Check" })
      .first(),
  ).toBeVisible();
});

test("on a phone the approve and reject buttons stay in reach", async ({ page, isMobile }) => {
  test.skip(!isMobile, "phone only");
  await page.goto("/approvals?id=appr-1");
  const approve = page.getByRole("button", { name: "Approve and publish" });
  await expect(approve).toBeInViewport();
  await expect(page.getByRole("button", { name: "Reject" })).toBeInViewport();
});

test("the app uses the Nunito font", async ({ page }) => {
  await page.goto("/");
  const family = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
  expect(family).toContain("Nunito");
  const loaded = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].some((f) => f.family.includes("Nunito") && f.status === "loaded");
  });
  expect(loaded).toBe(true);
});

test("the app can be installed: manifest, icons and shortcuts are served", async ({ request }) => {
  const res = await request.get("/manifest.webmanifest");
  expect(res.ok()).toBe(true);
  const m = await res.json();
  expect(m).toMatchObject({ name: "Other", display: "standalone", start_url: "/", scope: "/" });
  const purposes = m.icons.map((i: { purpose: string }) => i.purpose);
  expect(purposes).toContain("any");
  expect(purposes).toContain("maskable");
  expect(m.icons.some((i: { sizes: string }) => i.sizes === "512x512")).toBe(true);
  expect(m.shortcuts.length).toBeGreaterThan(0);
  for (const icon of m.icons) {
    const r = await request.get(icon.src);
    expect(r.status(), icon.src).toBe(200);
    expect(r.headers()["content-type"]).toContain("image/png");
  }
  const sw = await request.get("/sw.js");
  expect(sw.ok()).toBe(true);
  expect(sw.headers()["cache-control"]).toContain("no-cache");
});

test("the service worker starts and keeps the offline page ready", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Evening Build-in-Public Post").first()).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  const ready = await page.evaluate(async () => !!(await caches.match("/offline")));
  expect(ready).toBe(true);
  await page.goto("/offline");
  await expect(page.getByRole("heading", { name: "You are offline" })).toBeVisible();
});

test("settings explains how to install the app", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByText("Install the app")).toBeVisible();
  await expect(page.getByText(/Add Other to your home screen/)).toBeVisible();
});

test("settings has a notifications card that says when it is not available", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Notifications" })).toBeVisible();
  await expect(page.getByText(/A message on this device when something needs you/)).toBeVisible();
  // The demo has no real account to notify, so there is no button that cannot work.
  await expect(page.getByRole("button", { name: "Turn on for this device" })).toHaveCount(0);
});

test("what an automation researches can be changed, and bad input is explained", async ({
  page,
}) => {
  await page.goto("/automations/auto-x");
  await expect(page.getByRole("heading", { name: "What it researches" })).toBeVisible();
  await page.getByLabel("Topics").fill("agents, evals, observability");
  await page.getByLabel("News feeds").fill("http://not-secure.example.com/feed");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Every feed must be a full https:// address.")).toBeVisible();
  await page.getByLabel("News feeds").fill("https://example.com/feed.xml");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved. It applies from the next run.")).toBeVisible();
  await expect(page.getByText("v2 (active)")).toBeVisible();
  await expect(page.getByLabel("Topics")).toHaveValue("agents, evals, observability");
});

test("a draft can be approved to post later, with the time kept", async ({ page }) => {
  await page.goto("/approvals?id=appr-1");
  await page.getByRole("button", { name: "Post later" }).click();
  const dialog = page.getByRole("dialog", { name: "Approve and post later" });
  await expect(dialog.getByRole("button", { name: "Approve for this time" })).toBeDisabled();
  await dialog.getByLabel("In 1 hour").check();
  await dialog.getByRole("button", { name: "Approve for this time" }).click();
  await expect(page.getByText(/Approved\. It will be posted at/)).toBeVisible();
  await expect(page.getByText("Set to post at")).toBeVisible();
});

test("sites can be marked from a draft's sources, and the demo says it needs an account", async ({
  page,
}) => {
  await page.goto("/approvals?id=appr-1");
  await page
    .getByRole("button", { name: /Never use example\.com/ })
    .first()
    .click();
  await expect(page.getByText("Source lists need a real account.")).toBeVisible();
});

test("analytics shows post results, and settings offers Telegram", async ({ page }) => {
  await page.goto("/analytics");
  await expect(page.getByRole("heading", { name: "Post results" })).toBeVisible();
  await expect(page.getByText("No posts yet")).toBeVisible();
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Approve from Telegram" })).toBeVisible();
  await page.getByRole("button", { name: "Link Telegram" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Telegram needs a real account." }),
  ).toBeVisible();
});

test("settings offers Claude drafting, and the demo says it needs a real account", async ({
  page,
}) => {
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Write drafts with Claude" })).toBeVisible();
  await page.getByLabel("Anthropic API key").fill("sk-ant-api03-aaaaaaaaaaaaaaaaaaaaaaaaaaaa");
  await page.getByRole("button", { name: "Save and test key" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "needs a real account" })).toBeVisible();
  await page.getByLabel("How your posts should sound").fill("Plain and direct.");
  await expect(page.getByRole("button", { name: "Save style notes" })).toBeEnabled();
  await expect(page.getByLabel(/Haiku 5.5/)).toBeChecked();
});

test("a post can be written, scheduled, moved and cancelled from the calendar", async ({
  page,
}) => {
  await page.goto("/compose");
  await expect(page.getByRole("button", { name: "Post now" })).toBeDisabled();
  await page.getByLabel("Your post").fill("A post I wrote myself, for later.");
  await expect(page.getByText("33 / 280")).toBeVisible();
  await page.getByRole("button", { name: "Post later" }).click();
  const dialog = page.getByRole("dialog", { name: "Post later" });
  await dialog.getByLabel("In 1 hour").check();
  await dialog.getByRole("button", { name: "Schedule it" }).click();
  await expect(page).toHaveURL(/\/calendar/);
  const item = page.getByTestId("calendar-item").filter({ hasText: "A post I wrote myself" });
  await expect(item).toBeVisible();
  await item.getByRole("button", { name: "Move" }).click();
  const move = page.getByRole("dialog", { name: "Move this post" });
  await move.getByLabel("In 1 hour").check();
  await move.getByRole("button", { name: "Move it" }).click();
  await expect(page.getByText("Moved.")).toBeVisible();
  await item.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Cancel post" }).click();
  await expect(item).toHaveCount(0);
  // The hidden "Posts I write" automation never appears in the automations list.
  await page.goto("/automations");
  await expect(page.getByText("Posts I write")).toHaveCount(0);
});

test("writing a post asks before it posts now, and refuses a post that is too long", async ({
  page,
}) => {
  await page.goto("/compose");
  await page.getByLabel("Your post").fill("x".repeat(300));
  await expect(page.getByRole("alert").getByText(/over the 280 limit/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Post now" })).toBeDisabled();
  await page.getByLabel("Your post").fill("Written by hand.");
  await page.getByRole("button", { name: "Post now" }).click();
  await expect(page.getByRole("dialog", { name: "Post this to X now?" })).toBeVisible();
  await page.getByRole("button", { name: "Not yet" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Post now" }).click();
  await page.getByRole("button", { name: "Yes, post it" }).click();
  await expect(page).toHaveURL(/executions/);
});
