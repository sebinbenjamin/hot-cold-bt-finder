// @ts-check
import { test, expect, openSim, startScan, deviceRows } from "./fixtures.js";

test.describe("support check", () => {
  test("explains the fix and disables acquisition without Web Bluetooth", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, "bluetooth", { get: () => undefined, configurable: true });
    });
    await page.goto("./");
    await expect(page.locator("html")).toHaveAttribute("data-ready", "true");
    await expect(page.locator("#support")).toHaveText(/can't do Bluetooth\. Use Chrome/);
    await expect(page.getByRole("button", { name: "Start scan" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Add a device by hand" })).toBeDisabled();
  });

  test("labels the simulator so synthetic devices are never mistaken for real ones", async ({ page }) => {
    await openSim(page);
    await expect(page.locator("#support")).toHaveText(/Simulated radio/);
  });
});

test.describe("device list", () => {
  test("scanning lists every device, strongest first", async ({ page }) => {
    await openSim(page);
    await startScan(page);
    await expect(page.locator("#statusText")).toHaveText("Scanning");
    await expect(deviceRows(page)).toHaveCount(6);
    await expect(page.locator("#count")).toHaveText("6 devices");
    await expect(deviceRows(page).first()).toContainText("Watch");
  });

  test("filters by name and hides unnamed devices", async ({ page }) => {
    await openSim(page);
    await startScan(page);

    await page.getByRole("searchbox").fill("tag");
    await page.clock.runFor(100);
    await expect(deviceRows(page)).toHaveCount(1);
    await expect(page.locator("#count")).toHaveText("1 of 6 shown");

    await page.getByRole("searchbox").fill("");
    await page.getByRole("button", { name: "Named only" }).click();
    await page.clock.runFor(100);
    await expect(deviceRows(page)).toHaveCount(4);
    await expect(deviceRows(page).filter({ hasText: "Unnamed device" })).toHaveCount(0);
  });

  test("stopping the scan returns to idle", async ({ page }) => {
    await openSim(page);
    await startScan(page);
    await page.getByRole("button", { name: "Stop scan" }).click();
    await expect(page.locator("#statusText")).toHaveText("Idle");
    await expect(page.getByRole("button", { name: "Start scan" })).toBeEnabled();
  });

  test("drops devices that go quiet", async ({ page }) => {
    await openSim(page);
    await startScan(page);
    await page.evaluate(() => window.__sim?.setSilent("sim-tv", true));
    await page.clock.runFor(14_000);
    await expect(deviceRows(page)).toHaveCount(5);
    await expect(deviceRows(page).filter({ hasText: "Living room TV" })).toHaveCount(0);
  });

  test("renders hostile device names as text, never as markup", async ({ page }) => {
    await openSim(page);
    const evil = `<img src=x onerror="window.__pwned=1">`;
    await page.evaluate(name => window.__sim?.add({ id: "sim-evil", name, metres: 2 }), evil);
    await startScan(page);
    await expect(deviceRows(page).filter({ hasText: evil })).toHaveCount(1);
    await expect(page.locator("#list img")).toHaveCount(0);
    expect(await page.evaluate(() => /** @type {any} */ (window).__pwned)).toBeUndefined();
  });

  test("adds one device by hand through the picker path", async ({ page }) => {
    await openSim(page);
    await page.getByRole("searchbox").fill("Ear");
    await page.getByRole("button", { name: "Add a device by hand" }).click();
    await expect(page.locator("#statusText")).toHaveText("Watching 1");
    await page.clock.runFor(500);
    await expect(deviceRows(page)).toHaveCount(1);
    await expect(deviceRows(page).first()).toContainText("Earbuds");
    await expect(deviceRows(page).first()).toContainText("dBm");
  });

  test("a picker filter that matches nothing changes nothing", async ({ page }) => {
    await openSim(page);
    await page.getByRole("searchbox").fill("zzz");
    await page.getByRole("button", { name: "Add a device by hand" }).click();
    await expect(page.locator("#hint")).toHaveText(`Picker is showing names starting with "zzz".`);
    await expect(page.locator("#statusText")).toHaveText("Idle");
  });

  test("picking the same device twice does not duplicate rows", async ({ page }) => {
    await openSim(page);
    await page.getByRole("searchbox").fill("Ear");
    await page.getByRole("button", { name: "Add a device by hand" }).click();
    await page.clock.runFor(500);
    await expect(deviceRows(page)).toHaveCount(1);
    await expect(page.locator("#statusText")).toHaveText("Watching 1");

    await page.getByRole("button", { name: "Add a device by hand" }).click();
    await page.clock.runFor(100);
    await expect(page.locator("#hint")).toHaveText("Already on the list.");
    await expect(deviceRows(page)).toHaveCount(1);
    await expect(page.locator("#statusText")).toHaveText("Watching 1");
  });

  test("holds row order while focus is in the list and preserves focus on expiry", async ({ page }) => {
    await openSim(page);
    await page.evaluate(() => {
      window.__sim?.setNoise(0);
      window.__sim?.setDistance("sim-watch", 1);
      window.__sim?.setDistance("sim-buds", 5);
      window.__sim?.setDistance("sim-keys", 10);
      window.__sim?.setDistance("sim-tv", 15);
    });
    await startScan(page);
    await expect(deviceRows(page).first()).toContainText("Watch");

    const budsRow = deviceRows(page).filter({ hasText: "Earbuds" });
    await budsRow.focus();
    await expect(budsRow).toBeFocused();

    await page.evaluate(() => {
      window.__sim?.setDistance("sim-watch", 25);
      window.__sim?.setDistance("sim-keys", 0.5);
    });
    await page.clock.runFor(2000);
    await expect(deviceRows(page).first()).toContainText("Watch");
    await expect(budsRow).toBeFocused();

    await page.evaluate(() => window.__sim?.setSilent("sim-buds", true));
    await page.clock.runFor(14_000);
    await expect(budsRow).toHaveCount(0);
    await expect(page.locator("#list button:focus")).toHaveCount(1);
  });
});

test.describe("failure paths", () => {
  test("without scanning, the scan button becomes the picker", async ({ page }) => {
    await openSim(page, "&scan=off");
    const scan = page.getByRole("button", { name: "Use picker instead" });
    await expect(scan).toBeEnabled();
    await scan.click();
    await expect(page.locator("#statusText")).toHaveText("Watching 1");
    await page.clock.runFor(500);
    await expect(deviceRows(page)).toHaveCount(1);
  });

  test("a scan that hears nothing says what to try next", async ({ page }) => {
    await openSim(page);
    await page.evaluate(() => window.__sim?.devices().forEach(d => window.__sim?.setSilent(d.id, true)));
    await startScan(page);
    await expect(page.locator("#hint")).toHaveText("Listening. Strongest first.");
    await page.clock.runFor(7000);
    await expect(page.locator("#hint")).toHaveText(/^Nothing coming through\./);
  });

  test("a refused scan shows the fix, not the raw error, and can be retried", async ({ page }) => {
    await openSim(page);
    await page.evaluate(() => window.__sim?.failNextScan("NotAllowedError"));
    await page.getByRole("button", { name: "Start scan" }).click();
    await expect(page.locator("#hint")).toHaveText("Permission refused. Tap Start scan and choose Allow.");
    await expect(page.locator("#statusText")).toHaveText("Idle");
    await expect(page.locator("body")).not.toContainText("NotAllowedError");

    await startScan(page);
    await expect(deviceRows(page)).toHaveCount(6);
  });
});

test.describe("hunt", () => {
  test("walking towards the target reads warmer, away reads colder, silence reads lost", async ({ page }) => {
    await openSim(page);
    await page.evaluate(() => { window.__sim?.setNoise(0.5); window.__sim?.setDistance("sim-keys", 15); });
    await startScan(page);

    await deviceRows(page).filter({ hasText: "Keys tag" }).click();
    await expect(page.locator("#viewHunt")).toBeVisible();
    await expect(page.locator("#targetName")).toHaveText("Keys tag");
    await page.clock.runFor(3000);
    await expect(page.locator("#verdictWord")).toHaveText("No change");

    for(const m of [12, 9, 6, 4, 3, 2]){
      await page.evaluate(d => window.__sim?.setDistance("sim-keys", d), m);
      await page.clock.runFor(400);
    }
    await expect(page.locator("#verdictWord")).toHaveText("Warmer");
    await expect(page.locator("#verdictWhy")).toHaveText(/^Up .* keep going$/);

    for(const m of [3, 5, 8, 12, 16, 20]){
      await page.evaluate(d => window.__sim?.setDistance("sim-keys", d), m);
      await page.clock.runFor(400);
    }
    await expect(page.locator("#verdictWord")).toHaveText("Colder");

    await page.evaluate(() => window.__sim?.setSilent("sim-keys", true));
    await page.clock.runFor(9000);
    await expect(page.locator("#verdictWord")).toHaveText("Lost it");
  });

  test("the gauge tracks signal strength", async ({ page }) => {
    await openSim(page);
    await page.evaluate(() => { window.__sim?.setNoise(0); window.__sim?.setDistance("sim-keys", 20); });
    await startScan(page);
    await deviceRows(page).filter({ hasText: "Keys tag" }).click();
    await page.clock.runFor(3000);
    const far = Number(await page.locator("#rssiVal").textContent());

    await page.evaluate(() => window.__sim?.setDistance("sim-keys", 1));
    await page.clock.runFor(3000);
    const near = Number(await page.locator("#rssiVal").textContent());
    expect(near).toBeGreaterThan(far + 20);
    await expect(page.locator("#distVal")).toHaveText(/metre|arm's length/);
  });

  test("is fully operable from the keyboard", async ({ page, isMobile }) => {
    test.skip(isMobile, "keyboard navigation is a desktop concern");
    await openSim(page);
    await startScan(page);
    await deviceRows(page).first().focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("#viewHunt")).toBeVisible();
    await expect(page.locator("#targetName")).toBeFocused();

    await page.getByRole("button", { name: "Back to list" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("#viewList")).toBeVisible();
  });

  test("verdict stays stable between packets and turns lost past 8 seconds", async ({ page }) => {
    await openSim(page);
    await page.evaluate(() => { window.__sim?.setNoise(0.5); window.__sim?.setDistance("sim-keys", 15); });
    await startScan(page);

    await deviceRows(page).filter({ hasText: "Keys tag" }).click();
    await page.clock.runFor(3000);

    for(const m of [12, 9, 6, 4, 3, 2]){
      await page.evaluate(d => window.__sim?.setDistance("sim-keys", d), m);
      await page.clock.runFor(400);
    }
    await expect(page.locator("#verdictWord")).toHaveText("Warmer");

    await page.evaluate(() => window.__sim?.setSilent("sim-keys", true));
    await page.clock.runFor(3000);
    await expect(page.locator("#verdictWord")).toHaveText("Warmer");

    await page.clock.runFor(6000);
    await expect(page.locator("#verdictWord")).toHaveText("Lost it");
  });

  test("entering a new hunt does not carry stale state from the previous target", async ({ page }) => {
    await openSim(page);
    await page.evaluate(() => {
      window.__sim?.setNoise(0.5);
      window.__sim?.setDistance("sim-keys", 15);
      window.__sim?.add({ id: "sim-quiet", name: "Quiet tag", metres: 5 });
      window.__sim?.setSilent("sim-quiet", true);
    });
    await startScan(page);

    await deviceRows(page).filter({ hasText: "Keys tag" }).click();
    await page.clock.runFor(3000);
    for(const m of [12, 9, 6, 4, 3, 2]){
      await page.evaluate(d => window.__sim?.setDistance("sim-keys", d), m);
      await page.clock.runFor(400);
    }
    await expect(page.locator("#verdictWord")).toHaveText("Warmer");

    await page.getByRole("button", { name: "Back to list" }).click();
    await page.clock.runFor(50);

    await page.getByRole("searchbox").fill("Quiet");
    await page.getByRole("button", { name: "Add a device by hand" }).click();
    await page.clock.runFor(50);
    await deviceRows(page).filter({ hasText: "Quiet tag" }).click();

    await expect(page.locator("#targetName")).toHaveText("Quiet tag");
    await expect(page.locator("#rssiVal")).toHaveText("--");
    await expect(page.locator("#distVal")).toHaveText("waiting for a signal");
    await expect(page.locator("#verdictWord")).toHaveText("Hold still");
    await expect(page.locator("#verdictWhy")).toHaveText("Waiting for the first reading");
    await expect(page.locator("#verdict")).not.toHaveClass(/\b(warmer|colder)\b/);
  });

  test("sound and buzz toggles report their state", async ({ page }) => {
    await openSim(page);
    await startScan(page);
    await deviceRows(page).first().click();

    const sound = page.locator("#btnSound");
    await expect(sound).toHaveText("Sound on");
    await expect(sound).toHaveAttribute("data-on", "true");
    await sound.click();
    await expect(sound).toHaveText("Sound off");
    await expect(sound).toHaveAttribute("data-on", "false");
    await sound.click();
    await expect(sound).toHaveText("Sound on");
    await expect(sound).toHaveAttribute("data-on", "true");

    const buzz = page.locator("#btnBuzz");
    await expect(buzz).toHaveText("Buzz on");
    await expect(buzz).toHaveAttribute("data-on", "true");
    await buzz.click();
    await expect(buzz).toHaveText("Buzz off");
    await expect(buzz).toHaveAttribute("data-on", "false");
    await buzz.click();
    await expect(buzz).toHaveText("Buzz on");
    await expect(buzz).toHaveAttribute("data-on", "true");
  });
});

test.describe("diagnostics", () => {
  test("is absent without ?debug", async ({ page }) => {
    await openSim(page);
    await expect(page.locator("#debug")).toBeHidden();
  });

  test("reports radio, capabilities and advert traffic under ?debug", async ({ page }) => {
    await openSim(page, "&debug");
    await expect(page.locator("#debug")).toBeVisible();
    await startScan(page);
    const rows = page.locator("#dbgRows");
    await expect(rows).toContainText("simulated");
    await expect(rows.locator(".dbg-row", { hasText: /^adverts/ })).toContainText(/scan=[1-9]\d*/);
    await expect(rows.locator(".dbg-row", { hasText: /^last error/ })).toContainText("none");
  });

  test("falls back to a selectable textarea when clipboard copy fails", async ({ page }) => {
    await openSim(page, "&debug");
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: () => Promise.reject(new DOMException("denied", "NotAllowedError")) },
        configurable: true
      });
    });
    await page.getByRole("button", { name: "Copy diagnostics" }).click();
    const text = page.locator("#dbgText");
    await expect(text).toBeVisible();
    await expect(text).toHaveValue(/radio: simulated/);
    await expect(text).toHaveValue(/adverts: scan=0 picker=0/);
    await expect(page.locator("#btnCopyDiag")).toHaveText("Copy blocked — select the text below");
  });
});
