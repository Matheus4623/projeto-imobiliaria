import { defineConfig, devices } from "@playwright/test";

const app = "http://127.0.0.1:3188";
const supabaseFixture = "http://127.0.0.1:54390";

export default defineConfig({
  testDir: "./tests/e2e",
  workers: 1,
  expect: { timeout: 15_000 },
  use: {
    ...devices["Desktop Chrome"],
    channel: process.env.PLAYWRIGHT_CHANNEL,
    baseURL: app,
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: "node tests/fixtures/supabase.mjs",
      url: supabaseFixture + "/health",
      timeout: 30_000,
      env: { GSI_FIXTURE_PORT: "54390" },
    },
    {
      command:
        "node node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port 3188",
      url: app + "/login",
      timeout: 120_000,
      env: {
        GSI_NEXT_DIST_DIR: ".next-e2e",
        NEXT_PUBLIC_APP_URL: app,
        NEXT_PUBLIC_SUPABASE_URL: supabaseFixture,
        SUPABASE_SECRET_KEY: "secret-fixture-only",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "publishable-fixture-only",
      },
    },
  ],
});
