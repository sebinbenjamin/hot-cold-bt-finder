// @ts-check
import { defineConfig, devices } from "@playwright/test";

const PORT = 4173;

/* End-to-end suite. Real Bluetooth needs hardware and native OS dialogs no automation can reach,
   so these tests drive the app through the ?sim radio, with the page clock under test control:
   every advert, frame and click-track beat happens exactly when the test says. */
export default defineConfig({
  testDir: "test/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}/`,
    trace: "retain-on-failure"
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } }
  ],
  webServer: {
    command: `node scripts/serve.js ${PORT}`,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: !process.env.CI
  }
});
