import { defineConfig } from "@playwright/test"

// Read-only smoke test: opens every page of a deployed preview and fails on errors.
// Run with BASE_URL=https://<preview>.vercel.app npx playwright test
export default defineConfig({
  testDir: "tests/smoke",
  timeout: 60_000,
  retries: 1,
  workers: 4,
  reporter: [["list"]],
  use: { baseURL: process.env.BASE_URL, extraHTTPHeaders: process.env.VERCEL_BYPASS ? { "x-vercel-protection-bypass": process.env.VERCEL_BYPASS } : {} },
})
