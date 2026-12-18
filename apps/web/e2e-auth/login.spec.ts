import { expect, test } from "@playwright/test";

// Supabase's email endpoint is mocked, so no real email is ever sent.
const OTP = "**/auth/v1/otp*";

test("signed-out visitors are sent to sign in, and keep where they were going", async ({
  page,
}) => {
  await page.goto("/approvals?id=appr-1");
  await expect(page).toHaveURL(/\/login\?next=%2Fapprovals%3Fid%3Dappr-1$/);
  await expect(page.getByRole("heading", { level: 1, name: "Other" })).toBeVisible();
  // The sign-in page stands alone: no sidebar.
  await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
});

test("the email is validated before anything is sent", async ({ page }) => {
  let sent = false;
  await page.route(OTP, (r) => {
    sent = true;
    return r.fulfill({ status: 200, json: {} });
  });
  await page.goto("/login");
  await page.getByLabel("Email").fill("not-an-email");
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByText("Enter a valid email address.")).toBeVisible();
  expect(sent).toBe(false);
});

test("a valid email sends one link that returns to the page they wanted", async ({ page }) => {
  const calls: { url: string; body: string | null }[] = [];
  await page.route(OTP, (r) => {
    calls.push({ url: r.request().url(), body: r.request().postData() });
    return r.fulfill({ status: 200, json: {} });
  });
  await page.goto("/login?next=%2Fapprovals");
  await page.getByLabel("Email").fill("  Someone@Example.com ");
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByRole("status").getByText("Check your email")).toBeVisible();
  await expect(page.getByText("someone@example.com")).toBeVisible();
  expect(calls).toHaveLength(1);
  expect(calls[0]!.body).toContain("someone@example.com");
  const redirect = new URL(calls[0]!.url).searchParams.get("redirect_to");
  expect(redirect).toBe("http://localhost:3102/auth/callback?next=%2Fapprovals");
});

test("an off-site next parameter is ignored", async ({ page }) => {
  let redirect: string | null = null;
  await page.route(OTP, (r) => {
    redirect = new URL(r.request().url()).searchParams.get("redirect_to");
    return r.fulfill({ status: 200, json: {} });
  });
  await page.goto("/login?next=https%3A%2F%2Fevil.example");
  await page.getByLabel("Email").fill("a@b.co");
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByText("Check your email")).toBeVisible();
  expect(redirect).toBe("http://localhost:3102/auth/callback?next=%2F");
});

test("rate limiting and other failures show a clear message", async ({ page }) => {
  await page.route(OTP, (r) =>
    r.fulfill({
      status: 429,
      json: { code: 429, error_code: "over_email_send_rate_limit", msg: "rate limit" },
    }),
  );
  await page.goto("/login");
  await page.getByLabel("Email").fill("a@b.co");
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Too many sign-in emails");

  await page.unroute(OTP);
  await page.route(OTP, (r) => r.fulfill({ status: 500, json: { msg: "boom" } }));
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("couldn't send the link");
});

test("a used or missing link code explains itself", async ({ page }) => {
  await page.goto("/auth/callback");
  await expect(page).toHaveURL(/\/login\?error=/);
  await expect(page.getByRole("main").getByRole("alert")).toContainText("missing its code");
});

test("a spent or expired emailed link says so, and leaves no error in the address", async ({
  page,
}) => {
  await page.goto(
    "/login#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired",
  );
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "expired or was already used",
  );
  await expect(page).toHaveURL(/\/login$/);
  // No confusing "valid email" message before anyone has typed anything.
  await expect(page.getByText("Enter a valid email address.")).toHaveCount(0);
});

test("signing out returns to the sign-in page", async ({ request }) => {
  const res = await request.post("/auth/signout", { maxRedirects: 0 });
  expect(res.status()).toBe(303);
  expect(res.headers()["location"]).toContain("/login");
});

test("the install files are reachable without signing in", async ({ request }) => {
  for (const path of [
    "/manifest.webmanifest",
    "/sw.js",
    "/offline",
    "/pwa-icon/192",
    "/pwa-icon/maskable",
  ]) {
    const res = await request.get(path, { maxRedirects: 0 });
    expect(res.status(), `${path} must not redirect to sign-in`).toBe(200);
  }
});
