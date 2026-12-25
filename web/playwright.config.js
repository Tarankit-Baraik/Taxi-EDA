import { defineConfig, devices } from "@playwright/test";

// SITE=https://... tests a deployed site. Without it, the local build is served and tested.
// Test a deployed site with one --project at a time: Vercel answers a burst of visits with a security check.
const site = process.env.SITE, local = "http://localhost:4173";

export default defineConfig({
  testDir: "test",
  fullyParallel: true,
  workers: 4,
  timeout: 60_000,
  forbidOnly: !!process.env.CI,
  use: { baseURL: site ?? local, viewport: { width: 1440, height: 900 } },
  webServer: site ? undefined : { command: "npm run preview", url: local, reuseExistingServer: !process.env.CI },
  projects: [
    { name: "chrome", use: { channel: "chrome" } },
    { name: "firefox", use: { browserName: "firefox" } },
    { name: "safari", use: { browserName: "webkit" } },
    { name: "iphone", use: devices["iPhone 15"] },
    { name: "android", use: { ...devices["Pixel 7"], channel: "chrome" } },
  ],
});
