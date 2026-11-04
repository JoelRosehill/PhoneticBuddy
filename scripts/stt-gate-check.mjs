/**
 * Does the speech gate keep quiet speech and reject silence? Speaks one phrase
 * at several volumes, then runs silence, room noise and a short tap.
 *
 *   node scripts/stt-gate-check.mjs
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { hasSpeech, transcribe } from "../server/lib/stt.mjs";

const file = path.join(os.tmpdir(), "pb-gate.wav");
const script = [
  "Add-Type -AssemblyName System.Speech",
  "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer",
  "$s.SelectVoice('Microsoft David Desktop')",
  `$s.SetOutputToWaveFile('${file}')`,
  "$s.Speak('Bravo two one, this is Juliet Romeo, radio check, over.')",
  "$s.Dispose()",
].join("; ");
execFileSync("powershell.exe", ["-NoProfile", "-Command", script], { windowsHide: true });

const raw = fs.readFileSync(file);
let off = 12;
let rate = 0;
let data = null;
while (off + 8 <= raw.length) {
  const id = raw.toString("ascii", off, off + 4);
  const size = raw.readUInt32LE(off + 4);
  if (id === "fmt ") rate = raw.readUInt32LE(off + 12);
  if (id === "data") data = raw.subarray(off + 8, off + 8 + size);
  off += 8 + size + (size % 2);
}

function wav(samples) {
  const n = samples.length;
  const b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0);
  b.writeUInt32LE(36 + n * 2, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24);
  b.writeUInt32LE(32000, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(n * 2, 40);
  samples.forEach((v, i) =>
    b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v * 32767))), 44 + i * 2),
  );
  return b;
}

const ratio = rate / 16000;
const len = Math.floor(data.length / 2 / ratio);
const speech = (gain, noise) =>
  wav(
    Array.from(
      { length: len },
      (_, i) =>
        (data.readInt16LE(Math.floor(i * ratio) * 2) / 32768) * gain +
        (Math.random() * 2 - 1) * noise,
    ),
  );
const noise = (amp, n) =>
  wav(Array.from({ length: n }, () => (Math.random() * 2 - 1) * amp));

let bad = 0;
const check = async (name, w, expectSpeech) => {
  const heard = hasSpeech(w);
  const text = heard ? (await transcribe(w)).text : "";
  const ok = heard === expectSpeech;
  if (!ok) bad += 1;
  console.log(
    `${ok ? "ok  " : "FAIL"} ${name.padEnd(22)} speech=${heard}  ${JSON.stringify(text)}`,
  );
};

for (const [gain, floor] of [
  [1, 0.005],
  [0.3, 0.005],
  [0.1, 0.003],
  [0.05, 0.002],
]) {
  await check(`speech, volume ${gain}`, speech(gain, floor), true);
}
await check("silence", noise(0.0005, 32000), false);
await check("room noise", noise(0.01, 32000), false);
await check("loud steady noise", noise(0.05, 32000), false);
await check("short tap", noise(0.01, 4800), false);
process.exit(bad ? 1 : 0);
