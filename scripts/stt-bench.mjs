/**
 * Speech-recognition benchmark for the radio vocabulary. Speaks each phrase
 * the way a trainee says it (Windows SAPI voices, two speeds, light noise),
 * runs whisper with and without the radio prompt, applies the radio
 * correction, and reports word error rate against the correct radio text.
 *
 *   node scripts/stt-bench.mjs
 *
 * Synthetic speech is cleaner than a phone microphone, so treat the numbers
 * as a regression gate, not as field accuracy.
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

const CALLSIGNS = ["BRAVO TOO WUN", "JULIETT ROMEO"];
const CASES = [
  [
    "Bravo two one, this is Juliet Romeo, radio check, over.",
    "BRAVO TOO WUN THIS IS JULIETT ROMEO RADIO CHECK OVER",
  ],
  [
    "Bravo two one, this is Juliet Romeo, I authenticate tango niner, over.",
    "BRAVO TOO WUN THIS IS JULIETT ROMEO I AUTHENTICATE TANGO NINER OVER",
  ],
  [
    "Bravo two one, this is Juliet Romeo, my location grid two four six one three seven, over.",
    "BRAVO TOO WUN THIS IS JULIETT ROMEO MY LOCATION GRID TOO FOWER SIX WUN TREE SEVEN OVER",
  ],
  ["I spell Juliet Romeo, over.", "I SPELL JULIETT ROMEO OVER"],
  [
    "Bravo two one, this is Juliet Romeo, send, over.",
    "BRAVO TOO WUN THIS IS JULIETT ROMEO SEND OVER",
  ],
  [
    "I read back, move to grid four two eight three six two, at zero six three zero zulu, on frequency two seven decimal five, over.",
    "I READ BACK MOVE TO GRID FOWER TOO AIT TREE SIX TOO AT ZERO SIX TREE ZERO ZULU ON FREQUENCY TOO SEVEN DAY-SEE-MAL FIFE OVER",
  ],
  [
    "Bravo two one, this is Juliet Romeo, contact, over.",
    "BRAVO TOO WUN THIS IS JULIETT ROMEO CONTACT OVER",
  ],
  ["Say again, over.", "SAY AGAIN OVER"],
];
const VOICES = [
  ["Microsoft David Desktop", 0],
  ["Microsoft Zira Desktop", 2],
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

/** SAPI's 16-bit PCM, resampled to 16 kHz, with a little hiss like a real room. */
function toWav16(raw) {
  const { fmt, data } = parseWav(raw);
  const n = Math.floor(data.length / 2);
  const ratio = fmt.rate / 16000;
  const len = Math.floor(n / ratio);
  const out = Buffer.alloc(44 + len * 2);
  for (let i = 0; i < len; i++) {
    const s = data.readInt16LE(Math.min(n - 1, Math.floor(i * ratio)) * 2) / 32768;
    const noisy = s + (Math.random() * 2 - 1) * 0.01;
    out.writeInt16LE(
      Math.max(-32768, Math.min(32767, Math.round(noisy * 32767))),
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
  return toWav16(raw);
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

const totals = { plain: 0, prompted: 0, corrected: 0, n: 0 };
const prompt = radioPrompt(CALLSIGNS);
for (const [voice, rate] of VOICES) {
  for (const [said, expected] of CASES) {
    const wav = await speak(said, voice, rate);
    const plain = (await transcribe(wav)).text;
    const prompted = (await transcribe(wav, { prompt })).text;
    const corrected = correctRadioText(prompted, { callsigns: CALLSIGNS });
    const scores = [
      wer(plain, expected),
      wer(prompted, expected),
      wer(corrected, expected),
    ];
    totals.plain += scores[0];
    totals.prompted += scores[1];
    totals.corrected += scores[2];
    totals.n += 1;
    console.log(`\n${voice.split(" ")[1]} r${rate}  "${said}"`);
    console.log(`  plain      ${(scores[0] * 100).toFixed(0).padStart(3)}%  ${plain}`);
    console.log(`  prompted   ${(scores[1] * 100).toFixed(0).padStart(3)}%  ${prompted}`);
    console.log(
      `  corrected  ${(scores[2] * 100).toFixed(0).padStart(3)}%  ${corrected}`,
    );
  }
}
const pct = (v) => `${((v / totals.n) * 100).toFixed(1)}%`;
console.log(
  `\nword error rate over ${totals.n} clips: plain ${pct(totals.plain)}, prompted ${pct(totals.prompted)}, prompted + corrected ${pct(totals.corrected)}`,
);
