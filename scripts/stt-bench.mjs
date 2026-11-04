/**
 * Speech-recognition benchmark for the radio vocabulary.
 *
 * Phrases are spoken the way a trainee says them (Windows SAPI voices) under
 * conditions that make a small model slip: normal and fast speech, a shifted
 * voice speed as a stand-in for other speakers, and microphone noise. Each
 * clip goes through whisper in several configurations, with and without the
 * radio correction, and is scored by word error rate against the correct
 * radio text.
 *
 *   node scripts/stt-bench.mjs            # all configurations
 *   node scripts/stt-bench.mjs --quick    # fewer clips
 *   node scripts/stt-bench.mjs --grammar  # also try grammar-limited decoding (slow)
 *
 * Synthetic speech is cleaner than a real phone microphone and has no
 * accent, so use the numbers to compare configurations, not as field accuracy.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { transcribe, radioPrompt, sttAvailable } from "../server/lib/stt.mjs";
import { correctRadioText } from "../server/lib/radiotext.mjs";

const run = promisify(execFile);
if (!sttAvailable()) {
  console.error("whisper binary or model missing");
  process.exit(1);
}
const QUICK = process.argv.includes("--quick");
// Grammar-limited decoding is five times slower and measured no better.
const WITH_GRAMMAR = process.argv.includes("--grammar");

const CALLSIGNS = [
  { said: "BRAVO TOO WUN", written: "BRAVO TWO ONE" },
  { said: "JULIETT ROMEO", written: "JULIETT ROMEO" },
];
const CASES = [
  [
    "Bravo two one, this is Juliet Romeo, radio check, over.",
    "BRAVO TWO ONE THIS IS JULIETT ROMEO RADIO CHECK OVER",
  ],
  [
    "Bravo two one, this is Juliet Romeo, I authenticate tango niner, over.",
    "BRAVO TWO ONE THIS IS JULIETT ROMEO I AUTHENTICATE TANGO NINER OVER",
  ],
  [
    "Bravo two one, this is Juliet Romeo, my location grid two four six one three seven, over.",
    "BRAVO TWO ONE THIS IS JULIETT ROMEO MY LOCATION GRID TOO FOWER SIX WUN TREE SEVEN OVER",
  ],
  ["I spell Juliet Romeo, over.", "I SPELL JULIETT ROMEO OVER"],
  [
    "Bravo two one, this is Juliet Romeo, send, over.",
    "BRAVO TWO ONE THIS IS JULIETT ROMEO SEND OVER",
  ],
  [
    "I read back, move to grid four two eight three six two, at zero six three zero zulu, on frequency two seven decimal five, over.",
    "I READ BACK MOVE TO GRID FOWER TOO AIT TREE SIX TOO AT ZERO SIX TREE ZERO ZULU ON FREQUENCY TOO SEVEN DAY-SEE-MAL FIFE OVER",
  ],
  [
    "Bravo two one, this is Juliet Romeo, contact report, enemy grid four two eight three six two, strength three, infantry in the open, over.",
    "BRAVO TWO ONE THIS IS JULIETT ROMEO CONTACT REPORT ENEMY GRID FOWER TOO AIT TREE SIX TOO STRENGTH TREE INFANTRY IN THE OPEN OVER",
  ],
  ["Say again, over.", "SAY AGAIN OVER"],
];
const VOICES = [
  ["Microsoft David Desktop", "David"],
  ["Microsoft Zira Desktop", "Zira"],
];
const CONDITIONS = [
  { name: "normal", rate: 0, shift: 1, noise: 0.01 },
  { name: "fast", rate: 3, shift: 1, noise: 0.01 },
  { name: "other-voice+noise", rate: 1, shift: 1.12, noise: 0.03 },
  { name: "harsh", rate: 3, shift: 1.2, noise: 0.06 },
];
const CONFIGS = [
  { name: "plain", opts: () => ({}) },
  {
    name: "prompt",
    opts: () => ({ prompt: radioPrompt(["BRAVO TOO WUN", "JULIETT ROMEO"]) }),
  },
  ...(WITH_GRAMMAR ? [{ name: "grammar", opts: () => ({ grammar: true }) }] : []),
];

function parseWav(buf) {
  let off = 12;
  let fmt = null;
  let data = null;
  while (off + 8 <= buf.length) {
    const id = buf.toString("ascii", off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    if (id === "fmt ") fmt = { rate: buf.readUInt32LE(off + 12) };
    if (id === "data") data = buf.subarray(off + 8, off + 8 + size);
    off += 8 + size + (size % 2);
  }
  return { fmt, data };
}

/** 16-bit PCM at 16 kHz. `shift` plays the clip faster/slower, which also moves the pitch. */
function toWav16(raw, { shift, noise }) {
  const { fmt, data } = parseWav(raw);
  const n = Math.floor(data.length / 2);
  const ratio = (fmt.rate / 16000) * shift;
  const len = Math.floor(n / ratio);
  const out = Buffer.alloc(44 + len * 2);
  for (let i = 0; i < len; i++) {
    const s = data.readInt16LE(Math.min(n - 1, Math.floor(i * ratio)) * 2) / 32768;
    const v = s + (Math.random() * 2 - 1) * noise;
    out.writeInt16LE(
      Math.max(-32768, Math.min(32767, Math.round(v * 32767))),
      44 + i * 2,
    );
  }
  out.write("RIFF", 0);
  out.writeUInt32LE(36 + len * 2, 4);
  out.write("WAVEfmt ", 8);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(16000, 24);
  out.writeUInt32LE(32000, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write("data", 36);
  out.writeUInt32LE(len * 2, 40);
  return out;
}

async function speak(text, voice, rate) {
  const file = path.join(
    os.tmpdir(),
    `pb-bench-${Date.now()}-${Math.random().toString(36).slice(2)}.wav`,
  );
  const ps = [
    "Add-Type -AssemblyName System.Speech",
    "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer",
    `$s.SelectVoice('${voice}')`,
    `$s.Rate = ${rate}`,
    `$s.SetOutputToWaveFile('${file.replace(/\\/g, "\\\\")}')`,
    `$s.Speak('${text.replace(/'/g, "")}')`,
    "$s.Dispose()",
  ].join("; ");
  await run("powershell.exe", ["-NoProfile", "-Command", ps], { windowsHide: true });
  const raw = fs.readFileSync(file);
  fs.unlink(file, () => {});
  return raw;
}

const words = (s) =>
  String(s)
    .toUpperCase()
    .replace(/[^A-Z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter(Boolean);

/** Word error rate: edits needed to turn the heard words into the expected ones. */
function wer(heard, expected) {
  const a = words(heard);
  const b = words(expected);
  const d = Array.from({ length: a.length + 1 }, (_, i) => [
    i,
    ...new Array(b.length).fill(0),
  ]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(
        d[i - 1][j] + 1,
        d[i][j - 1] + 1,
        d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
  }
  return d[a.length][b.length] / b.length;
}

const totals = Object.fromEntries(
  CONFIGS.flatMap((c) => [[c.name, { raw: 0, fixed: 0, ms: 0, n: 0 }]]),
);
const byCondition = {};

const cases = QUICK ? CASES.slice(0, 4) : CASES;
for (const [voice, label] of VOICES) {
  for (const [said, expected] of cases) {
    const raw = await speak(said, voice, 0);
    for (const cond of CONDITIONS) {
      // Fast speech is a SAPI setting; the rest is applied to the samples.
      const source = cond.rate ? await speak(said, voice, cond.rate) : raw;
      const wav = toWav16(source, cond);
      for (const config of CONFIGS) {
        const out = await transcribe(wav, config.opts());
        const fixed = correctRadioText(out.text, { callsigns: CALLSIGNS });
        const t = totals[config.name];
        const key = `${cond.name}|${config.name}`;
        byCondition[key] ??= { raw: 0, fixed: 0, n: 0 };
        const scores = [wer(out.text, expected), wer(fixed, expected)];
        t.raw += scores[0];
        t.fixed += scores[1];
        t.ms += out.ms;
        t.n += 1;
        byCondition[key].raw += scores[0];
        byCondition[key].fixed += scores[1];
        byCondition[key].n += 1;
        if (scores[1] > 0) {
          console.log(`\n[${label} ${cond.name} ${config.name}] "${said}"`);
          console.log(`  heard      ${out.text}`);
          console.log(`  corrected  ${fixed}   (${(scores[1] * 100).toFixed(0)}%)`);
        }
      }
    }
  }
}

const pct = (v, n) => `${((v / n) * 100).toFixed(1)}%`;
console.log("\nword error rate (lower is better), raw -> with radio correction");
for (const c of CONFIGS) {
  const t = totals[c.name];
  console.log(
    `  ${c.name.padEnd(8)} ${pct(t.raw, t.n).padStart(6)} -> ${pct(t.fixed, t.n).padStart(6)}   ${Math.round(t.ms / t.n)} ms per clip`,
  );
}
console.log("\nby condition");
for (const cond of CONDITIONS) {
  const line = CONFIGS.map((c) => {
    const x = byCondition[`${cond.name}|${c.name}`];
    return `${c.name} ${pct(x.fixed, x.n)}`;
  }).join("   ");
  console.log(`  ${cond.name.padEnd(18)} ${line}`);
}
