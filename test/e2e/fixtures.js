// @ts-check
import { test as base, expect } from "@playwright/test";

/* Every test runs hermetically and fails on any page error or console error, which also catches
   Content-Security-Policy violations. Web fonts are stubbed so the suite never touches the
   network. */
export const test = base.extend({
  page: async ({ page }, use) => {
    /** @type {string[]} */
    const problems = [];
    page.on("pageerror", err => problems.push(`pageerror: ${err.message}`));
    page.on("console", msg => { if(msg.type() === "error") problems.push(`console: ${msg.text()}`); });
    await page.route(/fonts\.(googleapis|gstatic)\.com/, route =>
      route.fulfill({ status: 200, contentType: "text/css", body: "" }));

    await use(page);

    expect(problems, "page logged errors").toEqual([]);
  }
});

export { expect };

/**
 * Open the app on the simulated radio with the page clock frozen, and wait for startup.
 * @param {import("@playwright/test").Page} page
 * @param {string} [query] extra query parameters, e.g. "&debug"
 */
export async function openSim(page, query = ""){
  await page.clock.install({ time: new Date("2026-01-01T09:00:00Z") });
  await page.goto(`./?sim${query}`);
  await expect(page.locator("html")).toHaveAttribute("data-ready", "true");
}

/**
 * Start scanning and let the simulator run long enough to populate the list.
 * @param {import("@playwright/test").Page} page
 */
export async function startScan(page){
  await page.getByRole("button", { name: "Start scan" }).click();
  await page.clock.runFor(1000);
}

/** @param {import("@playwright/test").Page} page */
export function deviceRows(page){
  return page.getByRole("list", { name: /Nearby devices/ }).getByRole("button");
}
