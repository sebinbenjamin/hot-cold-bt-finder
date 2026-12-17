// @ts-check
/* The browser-enforced defences, checked in a real browser. These provoke policy violations on
   purpose, so they use the plain Playwright page rather than the fail-on-console-error fixture. */
import { test, expect } from "@playwright/test";

/** @param {import("@playwright/test").Page} page */
async function open(page){
  await page.goto("./?sim");
  await expect(page.locator("html")).toHaveAttribute("data-ready", "true");
}

test("the browser refuses to parse strings as HTML", async ({ page }) => {
  await open(page);
  const outcome = await page.evaluate(() => {
    try{ document.createElement("div").innerHTML = "<b>x</b>"; return "parsed"; }
    catch(err){ return err instanceof TypeError ? "refused" : String(err); }
  });
  expect(outcome).toBe("refused");
});

test("the browser refuses to set an inline event handler from a string", async ({ page }) => {
  await open(page);
  const outcome = await page.evaluate(() => {
    const b = document.createElement("button");
    try{ b.setAttribute("onclick", "window.__inline = 1"); }
    catch(err){ return err instanceof TypeError ? "refused" : String(err); }
    document.body.append(b);
    b.click();
    return "__inline" in window ? "ran" : "set";
  });
  expect(outcome).toBe("refused");
});

test("no script can create a Trusted Types policy to get around that", async ({ page }) => {
  await open(page);
  const outcome = await page.evaluate(() => {
    const tt = /** @type {{ createPolicy: (name: string, rules: { createHTML: (s: string) => string }) => unknown } | undefined} */ (
      /** @type {any} */ (window).trustedTypes
    );
    if(!tt) return "unsupported";
    try{ tt.createPolicy("bypass", { createHTML: s => s }); return "created"; }
    catch(err){ return err instanceof TypeError ? "refused" : String(err); }
  });
  expect(outcome).toBe("refused");
});

/* Markup that reaches the page through the HTML parser is not a Trusted Types sink, so this
   checks the script-src policy alone: inject an inline script and an inline handler into the
   real index.html, after its policy, and verify neither runs and the browser reports both. */
test("inline script and inline handlers in the page do not run", async ({ page }) => {
  await page.addInitScript(() => {
    /** @type {string[]} */
    const seen = [];
    Object.defineProperty(window, "__violations", { value: seen });
    document.addEventListener("securitypolicyviolation", e => seen.push(e.effectiveDirective));
  });
  await page.route(url => url.pathname === "/", async route => {
    const response = await route.fetch();
    const html = await response.text();
    expect(html).toContain("</body>");
    const injected = `<script>window.__inlineScript = 1</script>`
      + `<button id="inline-handler" onclick="window.__inlineHandler = 1">x</button></body>`;
    await route.fulfill({ response, body: html.replace("</body>", injected) });
  });
  await open(page);

  await page.locator("#inline-handler").dispatchEvent("click");

  await expect.poll(() => page.evaluate(() => /** @type {string[]} */ (/** @type {any} */ (window).__violations)))
    .toEqual(expect.arrayContaining(["script-src-elem", "script-src-attr"]));

  const result = await page.evaluate(() => ({
    script: "__inlineScript" in window,
    handler: "__inlineHandler" in window
  }));
  expect(result.script, "inline <script> ran").toBe(false);
  expect(result.handler, "inline onclick ran").toBe(false);
});

test("the page cannot send data anywhere", async ({ page }) => {
  await open(page);
  const outcome = await page.evaluate(() => fetch("/index.html").then(() => "sent", () => "blocked"));
  expect(outcome).toBe("blocked");
});

test("both typefaces load from our own origin", async ({ page, baseURL }) => {
  const origin = new URL(baseURL ?? "").origin;
  /** @type {string[]} */
  const foreign = [];
  page.on("request", req => {
    if(new URL(req.url()).origin !== origin) foreign.push(req.url());
  });
  await open(page);
  const fonts = [
    `400 16px "Barlow Condensed"`,
    `500 16px "Barlow Condensed"`,
    `600 16px "Barlow Condensed"`,
    `400 16px "IBM Plex Mono"`,
    `600 16px "IBM Plex Mono"`
  ];
  for(const font of fonts){
    const statuses = await page.evaluate(
      f => document.fonts.load(f).then(faces => faces.map(face => face.status)), font);
    expect(statuses, font).toEqual(["loaded"]);
  }
  expect(foreign, "third-party requests").toEqual([]);
});
