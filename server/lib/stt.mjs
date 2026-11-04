import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { ROOT } from "./prompt.mjs";
import { NATO, DIGITS } from "./radiotext.mjs";

const run = promisify(execFile);

const BIN =
  process.env.WHISPER_BIN ||
  path.join(ROOT, "bin", "whisper", "Release", "whisper-cli.exe");
/**
 * The best speech model present. A bigger model hears accented, natural-speed
 * speech far better; base.en is the fallback that ships with the setup notes.
 */
function pickModel() {
  if (process.env.WHISPER_MODEL) return process.env.WHISPER_MODEL;
  const dir = path.join(ROOT, "models");
  const wanted = ["ggml-small.en.bin", "ggml-small.en-q5_1.bin", "ggml-base.en.bin"];
  return path.join(
    dir,
    wanted.find((f) => fs.existsSync(path.join(dir, f))) || wanted.at(-1),
  );
}
const MODEL = pickModel();

export const sttModel = () => path.basename(MODEL);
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
export function transcribe(wavBuffer, options = {}) {
  const job = queue.then(() => runWhisper(wavBuffer, options));
  queue = job.catch(() => {});
  return job;
}

/**
 * Whisper conditions on its prompt as if it were the previous sentence, so a
 * line of real radio traffic with this net's callsigns teaches it the
 * vocabulary: NATO words, digit words, prowords, and how they are written.
 */
export function radioPrompt(callsigns = []) {
  const [station = "BRAVO TOO WUN", self = "ALPHA WUN WUN"] = callsigns;
  return [
    `${station}, THIS IS ${self}, RADIO CHECK, OVER.`,
    `${self}, THIS IS ${station}, ROGER, LOUD AND CLEAR, AUTHENTICATE TANGO FIFE, OVER.`,
    `I AUTHENTICATE KILO NINER, OVER. MY LOCATION GRID TOO FOWER SIX WUN TREE SEVEN, OVER.`,
    "I SPELL. I READ BACK. SAY AGAIN. WILCO. OUT.",
    "ZERO WUN TOO TREE FOWER FIFE SIX SEVEN AIT NINER.",
    "ALPHA BRAVO CHARLIE DELTA ECHO FOXTROT GOLF HOTEL INDIA JULIETT KILO LIMA MIKE",
    "NOVEMBER OSCAR PAPA QUEBEC ROMEO SIERRA TANGO UNIFORM VICTOR WHISKEY XRAY YANKEE ZULU.",
  ].join(" ");
}

/** Words whisper may write while the grammar is on: radio words and plain number words. */
const GRAMMAR_WORDS = [
  ...NATO,
  "X-RAY",
  "ALFA",
  "JULIET",
  ...DIGITS,
  "ZERO",
  "ONE",
  "TWO",
  "THREE",
  "FOUR",
  "FIVE",
  "SIX",
  "SEVEN",
  "EIGHT",
  "NINE",
  "NINER",
  "OH",
  "THIS",
  "IS",
  "OVER",
  "OUT",
  "ROGER",
  "WILCO",
  "SAY",
  "AGAIN",
  "I",
  "SPELL",
  "AUTHENTICATE",
  "GRID",
  "LOCATION",
  "MY",
  "RADIO",
  "CHECK",
  "LOUD",
  "AND",
  "CLEAR",
  "READ",
  "BACK",
  "SEND",
  "MESSAGE",
  "CONTACT",
  "REPORT",
  "ENEMY",
  "STRENGTH",
  "FIRE",
  "MISSION",
  "REQUEST",
  "ADJUST",
  "LEFT",
  "RIGHT",
  "ADD",
  "DROP",
  "SHOT",
  "CORRECTION",
  "WRONG",
  "NEGATIVE",
  "AFFIRMATIVE",
  "STANDBY",
  "WAIT",
  "DISREGARD",
  "FIGURES",
  "MOVE",
  "TO",
  "AT",
  "ON",
  "FREQUENCY",
  "DECIMAL",
  "HEAR",
  "YOU",
  "INFANTRY",
  "IN",
  "THE",
  "OPEN",
  "BREAK",
  "CLEARED",
  "READBACK",
  "CORRECT",
  "SIGNAL",
  "STATION",
  "CALLSIGN",
  "POSITION",
  "TIME",
  "SILENCE",
  "NOTHING",
  "HEARD",
  "UNKNOWN",
  "IT",
  "HE",
  "SHE",
  "A",
  "OF",
  "FOR",
  "WITH",
  "NO",
  "YES",
  "NOT",
  "ALL",
  "AFTER",
  "BEFORE",
];

/**
 * A GBNF grammar that lets whisper write only radio words, in any order, with
 * commas and full stops. Letters are case-insensitive because whisper
 * capitalises as it likes. Everything unusual a player says is still pulled
 * toward the nearest radio word, which is the point on a noisy phone mic and
 * the cost when a player says something off-script.
 */
export function radioGrammar() {
  const literal = (w) =>
    [...w]
      .map((c) =>
        /[A-Za-z]/.test(c) ? `[${c.toUpperCase()}${c.toLowerCase()}]` : `"${c}"`,
      )
      .join(" ");
  const words = [...new Set(GRAMMAR_WORDS)];
  return [
    'root ::= " "? word (gap word)* tail',
    'gap ::= [,.]? " "',
    "tail ::= [,.!?]?",
    `word ::= ${words.map((_, i) => `w${i}`).join(" | ")}`,
    ...words.map((w, i) => `w${i} ::= ${literal(w)}`),
    "",
  ].join("\n");
}

let grammarFile = null;
function grammarPath() {
  if (!grammarFile) {
    grammarFile = path.join(os.tmpdir(), `pb-radio-${process.pid}.gbnf`);
    fs.writeFileSync(grammarFile, radioGrammar());
  }
  return grammarFile;
}

/** Whisper's own annotations are not speech: [BLANK_AUDIO], (static), [MUSIC]. */
export function stripAnnotations(text) {
  return String(text || "")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/\([^)]*\)/g, " ")
    .replace(/\*[^*]*\*/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * Is there speech in this 16-bit PCM clip? Whisper turns silence and room noise
 * into words ("YOU", "THE END."), so a clip with no stretch of speech clearly
 * above its own noise floor never reaches it.
 */
export function hasSpeech(wavBuffer) {
  if (wavBuffer.length < 44 + 640) return false;
  const pcm = wavBuffer.subarray(44);
  const frame = 320; // 20 ms at 16 kHz
  const levels = [];
  for (let at = 0; at + frame * 2 <= pcm.length; at += frame * 2) {
    let sum = 0;
    for (let i = 0; i < frame; i++) {
      const v = pcm.readInt16LE(at + i * 2) / 32768;
      sum += v * v;
    }
    levels.push(Math.sqrt(sum / frame));
  }
  if (!levels.length) return false;
  const sorted = [...levels].sort((a, b) => a - b);
  const floor = sorted[Math.floor(sorted.length * 0.2)];
  const gate = Math.max(0.006, floor * 3.5);
  return levels.filter((l) => l > gate).length >= 8;
}

/** Phrases whisper invents for non-speech; nobody keys a radio to say them. */
const PHANTOMS = new Set([
  "YOU",
  "THE END",
  "THANK YOU",
  "THANKS FOR WATCHING",
  "BYE",
  "SWEET",
  "THE DISTANT",
  "SUBTITLES BY THE AMARA ORG COMMUNITY",
]);

export function isPhantom(text) {
  const words = String(text)
    .toUpperCase()
    .replace(/[^A-Z\s]/g, " ")
    .trim()
    .replace(/\s+/g, " ");
  return !words || PHANTOMS.has(words);
}

async function runWhisper(wavBuffer, { prompt, grammar } = {}) {
  if (!sttAvailable()) throw new Error("whisper binary or model missing");
  if (!hasSpeech(wavBuffer)) return { text: "", ms: 0, silent: true };

  const id = crypto.randomBytes(8).toString("hex");
  const wav = path.join(os.tmpdir(), `pb-${id}.wav`);

  try {
    await fs.promises.writeFile(wav, wavBuffer);
    const started = Date.now();
    const args = [
      "-m",
      MODEL,
      "-f",
      wav,
      "-l",
      "en",
      "-t",
      String(THREADS),
      "-sns",
      "-nt",
      "-np",
      "--no-prints",
    ];
    if (prompt) args.push("--prompt", prompt);
    if (grammar) args.push("--grammar", grammarPath(), "--grammar-rule", "root");
    const { stdout } = await run(BIN, args, {
      timeout: 30000,
      windowsHide: true,
      maxBuffer: 4 * 1024 * 1024,
    });

    const text = stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("whisper_") && !l.startsWith("ggml"))
      .join(" ");

    const heard = normaliseTranscript(stripAnnotations(text));
    return {
      text: isPhantom(heard) ? "" : heard,
      ms: Date.now() - started,
    };
  } finally {
    fs.unlink(wav, () => {});
  }
}
