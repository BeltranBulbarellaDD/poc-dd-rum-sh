import { defineConfig, devices } from "@playwright/test";

// Storefront tests against a live dev store with the app installed and the theme app embed active.
// The store sits behind Cloudflare: tests run one at a time, with a pause between them (see the spec).
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL:
      process.env.SHOPIFY_STOREFRONT_URL ??
      "https://devstore-vlkpbg9v.myshopify.com",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
