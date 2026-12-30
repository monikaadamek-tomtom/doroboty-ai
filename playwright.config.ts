import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 4,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: "http://127.0.0.1:3106",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      testIgnore: "analytics.spec.ts",
      use: {
        ...devices["Desktop Chrome"],
        // A fake microphone lets the voice follow-up record without a real device or prompt.
        permissions: ["microphone"],
        launchOptions: {
          args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
        },
      },
    },
    {
      name: "analytics",
      // Runs after the main journeys: both projects together overload a developer machine and
      // make timing-sensitive journeys flaky.
      dependencies: ["chromium"],
      testMatch: "analytics.spec.ts",
      use: { ...devices["Desktop Chrome"], baseURL: "http://127.0.0.1:3108" },
    },
  ],
  webServer: [
    {
      command: "npm run preview -- --port 3106",
      url: "http://127.0.0.1:3106",
      reuseExistingServer: false,
    },
    {
      // Separate build with a fake analytics key; see scripts/serve-analytics-e2e.mjs.
      command: "node scripts/serve-analytics-e2e.mjs",
      url: "http://127.0.0.1:3108",
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
