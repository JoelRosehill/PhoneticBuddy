/**
 * Drives the map with real touch input through the DevTools protocol, so hit
 * testing and pointer capture behave the way they do on a phone.
 *
 *   node scripts/touch-test.mjs [url]
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const url = process.argv[2] || "http://127.0.0.1:4321/";
const PORT = 9344;
const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const profile = path.join(os.tmpdir(), `pb-touch-${Date.now()}`);

const edge = spawn(
  EDGE,
  [
    "--headless=new",
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--disable-gpu",
    "--hide-scrollbars",
  ],
  { stdio: "ignore" },
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function target() {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await fetch(`http://127.0.0.1:${PORT}/json/list`).then((r) =>
        r.json(),
      );
      const page = list.find((t) => t.type === "page");
      if (page) return page;
    } catch {
      /* not up yet */
    }
    await sleep(200);
  }
  throw new Error("devtools never came up");
}

const page = await target();
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => {
  ws.onopen = res;
  ws.onerror = rej;
});

let seq = 0;
const pending = new Map();
ws.onmessage = (e) => {
  const msg = JSON.parse(e.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
};
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const id = ++seq;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });

const evaluate = async (expression) => {
  const r = await send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (r.result?.exceptionDetails)
    throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300));
  return r.result?.result?.value;
};

await send("Page.enable");
await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", {
  width: 390,
  height: 844,
  deviceScaleFactor: 2,
  mobile: true,
});
await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 2 });

await send("Page.navigate", { url });
await sleep(2500);

const centre = (sel) =>
  evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(sel)});
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);

async function touch(type, x, y) {
  await send("Input.dispatchTouchEvent", {
    type,
    touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 1 }],
  });
}

async function tap(sel) {
  const p = await centre(sel);
  if (!p) throw new Error(`missing ${sel}`);
  await touch("touchStart", p.x, p.y);
  await sleep(60);
  await touch("touchEnd", p.x, p.y);
  return p;
}

const results = {};

// 1. Tap the pack at country zoom.
await tap(".pin.pack .dot");
await sleep(1100);
results.afterPackTap = Math.round(await evaluate("window.PB.getMap().rel"));

// 2. Tap mission 01.
await tap(".pin.mnode .dot");
await sleep(500);
results.briefing = await evaluate(
  "document.querySelector('.briefhead h1')?.textContent || null",
);

// 3. Back, then drag starting on the pack: must not open the briefing.
await evaluate("document.getElementById('briefBack').click()");
await sleep(500);
const pack = await centre(".pin.pack .dot");
await touch("touchStart", pack.x, pack.y);
for (let i = 1; i <= 6; i++) {
  await send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [{ x: pack.x + i * 20, y: pack.y + i * 12, id: 1 }],
  });
  await sleep(20);
}
await touch("touchEnd", pack.x + 120, pack.y + 72);
await sleep(400);
results.afterPinDrag = await evaluate(
  "document.getElementById('viewBriefing').classList.contains('hidden') ? 'stayed' : 'opened'",
);

// 4. Drag the background at pack zoom: cluster must stay on screen.
const stage = await evaluate(`(() => {
  const r = document.querySelector('.mapstage').getBoundingClientRect();
  return { x: r.x + 60, y: r.y + r.height - 80 };
})()`);
await touch("touchStart", stage.x, stage.y);
for (let i = 1; i <= 8; i++) {
  await send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [{ x: stage.x + i * 60, y: stage.y - i * 40, id: 1 }],
  });
  await sleep(20);
}
await touch("touchEnd", stage.x + 480, stage.y - 320);
await sleep(300);
results.pinsOnScreen = await evaluate(`(() => {
  const w = window.innerWidth, h = window.innerHeight;
  return [...document.querySelectorAll('.pin.mnode')].filter((p) => {
    const r = p.getBoundingClientRect();
    return r.x > -80 && r.x < w + 80 && r.y > 0 && r.y < h + 80;
  }).length;
})()`);

// 5. Back to Latvia.
await evaluate("document.getElementById('mapBack').click()");
await sleep(900);
results.afterBack = Math.round(await evaluate("window.PB.getMap().rel"));

console.log(JSON.stringify(results, null, 2));

ws.close();
edge.kill();
await sleep(300);
fs.rm(profile, { recursive: true, force: true }, () => {});
process.exit(0);
