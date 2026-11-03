import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { ROOT } from "./prompt.mjs";

const run = promisify(execFile);

const BIN =
  process.env.WHISPER_BIN ||
  path.join(ROOT, "bin", "whisper", "Release", "whisper-cli.exe");
const MODEL = process.env.WHISPER_MODEL || path.join(ROOT, "models", "ggml-base.en.bin");
const THREADS = Math.max(2, Math.min(6, os.cpus().length - 2));

const DIGIT_WORDS = {
  0: "ZERO",
  1: "WUN",
  2: "TOO",
  3: "TREE",
  4: "FOWER",
  5: "FIFE",
  6: "SIX",
  7: "SEVEN",
  8: "AIT",
  9: "NINER",
};

const SPELLING_FIXES = [
  [/\bALFA\b/g, "ALPHA"],
  [/\bJULIET\b/g, "JULIETT"],
  [/\bX[\s-]?RAY\b/g, "XRAY"],
];

/** Whisper writes "2-1" and "Alpha 1-1"; the net speaks TREE FOWER FIFE. */
export function normaliseTranscript(text) {
  let out = String(text || "").trim();

  out = out.replace(/(\d)\s*[-–—]\s*(?=\d)/g, "$1 ");
  out = out.replace(/\d/g, (d) => ` ${DIGIT_WORDS[d]} `);
  out = out.replace(/\s{2,}/g, " ").trim();
  out = out.toUpperCase();

  for (const [re, to] of SPELLING_FIXES) out = out.replace(re, to);

  out = out
    .replace(/[“”"']/g, "")
    .replace(/\s+([,.!?])/g, "$1")
    .replace(/[!?]+$/g, "")
    .trim();

  return out;
}

export function sttAvailable() {
  return fs.existsSync(BIN) && fs.existsSync(MODEL);
}

/* whisper.cpp already uses most of the CPU for one clip, so two players
   talking at once are transcribed one after the other, not side by side. */
let queue = Promise.resolve();

/**
 * Browser sends 16 kHz mono 16-bit PCM WAV. whisper.cpp reads WAV directly,
 * so there is no ffmpeg step anywhere in the pipeline.
 */
export function transcribe(wavBuffer) {
  const job = queue.then(() => runWhisper(wavBuffer));
  queue = job.catch(() => {});
  return job;
}

async function runWhisper(wavBuffer) {
  if (!sttAvailable()) throw new Error("whisper binary or model missing");

  const id = crypto.randomBytes(8).toString("hex");
  const wav = path.join(os.tmpdir(), `pb-${id}.wav`);

  try {
    await fs.promises.writeFile(wav, wavBuffer);
    const started = Date.now();
    const { stdout } = await run(
      BIN,
      [
        "-m",
        MODEL,
        "-f",
        wav,
        "-l",
        "en",
        "-t",
        String(THREADS),
        "-nt",
        "-np",
        "--no-prints",
      ],
      { timeout: 30000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
    );

    const text = stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("whisper_") && !l.startsWith("ggml"))
      .join(" ")
      .replace(/\[[\d:.\s>-]+\]/g, "")
      .replace(/\s{2,}/g, " ")
      .trim();

    return { text: normaliseTranscript(text), ms: Date.now() - started };
  } finally {
    fs.unlink(wav, () => {});
  }
}
