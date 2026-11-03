/**
 * Screenshot helper using Edge's DevTools protocol so the layout viewport is
 * genuinely phone-sized (headless --window-size does not set it).
 *
 *   node scripts/shot.mjs <url> <outfile> [width] [height]
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const [url, out, w = "390", h = "844", script] = process.argv.slice(2);
const PORT = 9333;
const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";

const profile = path.join(os.tmpdir(), `pb-shot-${Date.now()}`);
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
  throw new Error("edge devtools never came up");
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

await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", {
  width: Number(w),
  height: Number(h),
  deviceScaleFactor: 2,
  mobile: true,
});

await send("Page.navigate", { url });
await sleep(2600);

if (script) {
  await send("Runtime.enable");
  const r = await send("Runtime.evaluate", {
    expression: script,
    awaitPromise: true,
    returnByValue: true,
  });
  if (r.exceptionDetails) {
    console.error("eval error:", JSON.stringify(r.exceptionDetails).slice(0, 500));
  } else if (r.result?.result?.value !== undefined) {
    console.log("eval ->", r.result.result.value);
  }
  await sleep(4500);
}

const shot = await send("Page.captureScreenshot", {
  format: "png",
  captureBeyondViewport: false,
});
fs.writeFileSync(out, Buffer.from(shot.result.data, "base64"));
console.log(`wrote ${out} (${w}x${h} @2x)`);

ws.close();
// Edge forks renderer and GPU children that outlive the launcher; killing the
// parent alone leaves them running after every capture. Match them by this
// run's private profile directory instead.
if (process.platform === "win32") {
  const dir = path.basename(profile);
  spawnSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-Command",
      `Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -like '*${dir}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`,
    ],
    { stdio: "ignore", windowsHide: true },
  );
} else {
  edge.kill();
}
await sleep(300);
fs.rm(profile, { recursive: true, force: true }, () => {});
process.exit(0);
