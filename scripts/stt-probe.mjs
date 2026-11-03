import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);
const BASE = "http://127.0.0.1:4321";
const PHRASE =
  process.argv[2] || "BRAVO TWO ONE, THIS IS ALPHA ONE ONE, RADIO CHECK, OVER.";

const tmp = path.join(os.tmpdir(), `pb-sapi-${Date.now()}.wav`);
const ps = [
  "Add-Type -AssemblyName System.Speech",
  "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer",
  "$s.SelectVoice('Microsoft David Desktop')",
  "$s.Rate = -1",
  `$s.SetOutputToWaveFile('${tmp.replace(/\\/g, "\\\\")}')`,
  `$s.Speak('${PHRASE.replace(/['"]/g, "")}')`,
  "$s.Dispose()",
].join("; ");

await run("powershell.exe", ["-NoProfile", "-Command", ps], { windowsHide: true });
const raw = fs.readFileSync(tmp);

function parseWav(buf) {
  let off = 12;
  let fmt = null;
  let data = null;
  while (off + 8 <= buf.length) {
    const id = buf.toString("ascii", off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    const body = buf.subarray(off + 8, off + 8 + size);
    if (id === "fmt ") {
      fmt = {
        channels: body.readUInt16LE(2),
        rate: body.readUInt32LE(4),
        bits: body.readUInt16LE(14),
      };
    } else if (id === "data") data = body;
    off += 8 + size + (size % 2);
  }
  return { fmt, data };
}

function toSamples(buf, fmt) {
  const n = Math.floor(buf.length / 2);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = buf.readInt16LE(i * 2) / 32768;
  return out;
}

function resample(samples, from, to) {
  const ratio = from / to;
  const len = Math.floor(samples.length / ratio);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const pos = i * ratio;
    const a = Math.floor(pos);
    const b = Math.min(a + 1, samples.length - 1);
    out[i] = samples[a] + (samples[b] - samples[a]) * (pos - a);
  }
  return out;
}

function encodeWav16(samples, rate) {
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + samples.length * 2, 4);
  buf.write("WAVEfmt ", 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) {
    buf.writeInt16LE(Math.max(-32768, Math.min(32767, samples[i] * 32767)), 44 + i * 2);
  }
  return buf;
}

const { fmt, data } = parseWav(raw);
const mono = toSamples(data, fmt);
const resampled = resample(mono, fmt.rate, 16000);
const wav = encodeWav16(resampled, 16000);
console.log(`source ${fmt.rate}Hz ${mono.length} samples -> ${resampled.length} @16k`);

const s = await fetch(BASE + "/api/session", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    missionId: process.env.MISSION || "radio-check",
    variant: "drill",
  }),
}).then((r) => r.json());

const res = await fetch(BASE + "/api/turn", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ sessionId: s.sessionId, audioBase64: wav.toString("base64") }),
});
const out = await res.json();
console.log("status", res.status);
console.log("HEARD  >", out.playerText);
console.log("REPLY  >", out.say);
console.log("timing", out.timing);
