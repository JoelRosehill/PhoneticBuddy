/**
 * Loads the app in WebKit (the engine behind Safari) and reports anything that
 * would make a phone show a blank or broken page.
 *
 *   npm i --no-save playwright
 *   $env:PLAYWRIGHT_BROWSERS_PATH="$PWD\.pw-browsers"
 *   npx playwright install webkit
 *   node scripts/webkit-check.mjs [url] [out.png]
 */
/* global document, window, location, CSS */
import { webkit, devices } from "playwright";

const url = process.argv[2] || "http://127.0.0.1:4321/";
const out = process.argv[3] || "outputs/shots/webkit.png";

const browser = await webkit.launch();
const context = await browser.newContext({ ...devices["iPhone 13"] });
const page = await context.newPage();

const errors = [];
const warnings = [];
page.on("pageerror", (e) => errors.push(`PAGEERROR ${e.message}`));
page.on("console", (m) => {
  if (m.type() === "error") errors.push(`CONSOLE ${m.text()}`);
  else if (m.type() === "warning") warnings.push(m.text());
});
page.on("requestfailed", (r) =>
  errors.push(`REQUESTFAILED ${r.url()} ${r.failure()?.errorText}`),
);

const started = Date.now();
await page.goto(url, { waitUntil: "networkidle", timeout: 30000 });
await page.waitForTimeout(1500);

const info = await page.evaluate(() => {
  const box = (sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { w: Math.round(r.width), h: Math.round(r.height) };
  };
  return {
    supports: {
      dvh: CSS.supports("height", "100dvh"),
      inset: CSS.supports("inset", "0"),
      gap: CSS.supports("gap", "1px"),
      backdrop: CSS.supports("backdrop-filter", "blur(2px)"),
      grow: CSS.supports("flex", "1 1 0"),
    },
    app: box(".app"),
    main: box("main"),
    view: box("#viewMissions"),
    pane: box(".mappane"),
    stage: box(".mapstage"),
    pins: document.querySelectorAll(".pin").length,
    paths: document.querySelectorAll(".land").length,
    chip: document.querySelector(".pin.pack .plabel")?.textContent?.trim() || null,
    pb: typeof window.PB,
  };
});

await page.screenshot({ path: out });

// Exercise the real flow in this engine: pack -> mission -> briefing.
const flow = {};
try {
  await page.locator(".pin.pack .plabel").click();
  await page.waitForTimeout(1100);
  flow.expanded = await page.evaluate(() => window.PB.getMap().rel);
  flow.missionLabels = await page.locator(".pin.mnode.labels").count();

  await page.locator(".pin.mnode .hit").first().click({ force: true });
  await page.waitForTimeout(500);
  flow.briefing = await page.locator(".briefhead h1").textContent();
  flow.briefingVisible = await page.locator("#viewBriefing").isVisible();
} catch (err) {
  flow.error = err.message.split("\n")[0];
}

const perf = await page.evaluate(() => {
  const t = performance.getEntriesByType("navigation")[0] || {};
  const res = performance.getEntriesByType("resource").map((r) => ({
    n: r.name.replace(location.origin, ""),
    d: Math.round(r.duration),
  }));
  return {
    domContentLoaded: Math.round(t.domContentLoadedEventEnd || 0),
    loadEvent: Math.round(t.loadEventEnd || 0),
    resources: res,
  };
});

console.log(`loaded in ${Date.now() - started}ms`);
console.log(JSON.stringify(info, null, 2));
console.log("flow:", JSON.stringify(flow));
console.log("perf:", JSON.stringify(perf));
if (warnings.length) console.log("warnings:", warnings.slice(0, 6));
console.log(errors.length ? `ERRORS:\n${errors.join("\n")}` : "no errors");

await browser.close();
process.exit(errors.length ? 1 : 0);
