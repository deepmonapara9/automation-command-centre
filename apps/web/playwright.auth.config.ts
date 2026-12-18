import { defineConfig, devices } from "@playwright/test";

// Runs against a build made with sign-in switched on (see the e2e:auth script).
export default defineConfig({
  testDir: "./e2e-auth",
  reporter: "list",
  use: { baseURL: "http://localhost:3102", trace: "off" },
  projects: [{ name: "desktop", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "pnpm exec next start -p 3102",
    url: "http://localhost:3102/login",
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
