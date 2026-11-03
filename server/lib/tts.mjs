import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import { ROOT } from "./prompt.mjs";

const run = promisify(execFile);

const CACHE_DIR = path.join(ROOT, "cache", "tts");
fs.mkdirSync(CACHE_DIR, { recursive: true });

const DEFAULT_VOICE = process.env.OPERATOR_VOICE || "en-US-GuyNeural";
const SAPI_VOICE = "Microsoft David Desktop";

/**
 * Operator voice presets. The id is what missions store; the Edge `voice` and
 * prosody are what the server applies. SAPI is the offline fallback.
 */
export const VOICE_PRESETS = Object.freeze({
  "calm-male": Object.freeze({
    id: "calm-male",
    label: "Calm male",
    description: "Slow, level delivery. Good for learning the procedure.",
    voice: "en-US-GuyNeural",
    sapi: "Microsoft David Desktop",
    rate: 0.96,
    pitch: "-4Hz",
    volume: 100,
  }),
  "tense-female": Object.freeze({
    id: "tense-female",
    label: "Tense female",
    description: "Faster and higher. Sounds like a busy net under pressure.",
    voice: "en-US-JennyNeural",
    sapi: "Microsoft Zira Desktop",
    rate: 1.07,
    pitch: "+8Hz",
    volume: 100,
  }),
  "field-radio": Object.freeze({
    id: "field-radio",
    label: "Field radio",
    description: "Clipped and flat. The default voice for line traffic.",
    voice: "en-US-EricNeural",
    sapi: "Microsoft David Desktop",
    rate: 1.02,
    pitch: "-2Hz",
    volume: 94,
  }),
  "drill-instructor": Object.freeze({
    id: "drill-instructor",
    label: "Drill instructor",
    description: "Low, slow and loud. Every word lands like an order.",
    voice: "en-US-ChristopherNeural",
    sapi: "Microsoft David Desktop",
    rate: 0.88,
    pitch: "-10Hz",
    volume: 100,
  }),
});

export const VOICE_PRESET_IDS = Object.freeze(Object.keys(VOICE_PRESETS));

const PRESET_ALIASES = {
  calm: "calm-male",
  "calm-male": "calm-male",
  "calm male": "calm-male",
  tense: "tense-female",
  "tense-female": "tense-female",
  "tense female": "tense-female",
  female: "tense-female",
  field: "field-radio",
  "field-radio": "field-radio",
  "field radio": "field-radio",
  radio: "field-radio",
  drill: "drill-instructor",
  instructor: "drill-instructor",
  "drill-instructor": "drill-instructor",
  "drill instructor": "drill-instructor",
};

/** Fold any spelling of a preset name to one of VOICE_PRESET_IDS. */
export function normalizeVoicePreset(value) {
  if (!value) return null;
  const key = String(value)
    .trim()
    .toLowerCase()
    .replace(/[_\s]+/g, "-");
  if (VOICE_PRESETS[key]) return key;
  return PRESET_ALIASES[key] || null;
}

export const ENVIRONMENT_IDS = Object.freeze([
  "clear",
  "rain",
  "fire",
  "bombs",
  "radio-strength",
  "stutters",
]);

const EFFECT_ALIASES = {
  rain: "rain",
  rainy: "rain",
  rainfall: "rain",
  storm: "rain",
  fire: "fire",
  flames: "fire",
  burning: "fire",
  bombs: "bombs",
  bomb: "bombs",
  explosion: "bombs",
  explosions: "bombs",
  artillery: "bombs",
  "radio-strength": "radio-strength",
  radio: "radio-strength",
  signal: "radio-strength",
  static: "radio-strength",
  weak: "radio-strength",
  stutters: "stutters",
  stutter: "stutters",
  glitch: "stutters",
  clear: "clear",
  quiet: "clear",
  silence: "clear",
};

function effectId(name) {
  if (!name) return null;
  const key = String(name)
    .trim()
    .toLowerCase()
    .replace(/[_\s]+/g, "-");
  if (ENVIRONMENT_IDS.includes(key)) return key;
  return EFFECT_ALIASES[key] || null;
}

const clamp01 = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0;
};

/**
 * Missions store radio strength on the 1-5 scale (5 is a clean link). Older
 * callers pass 0..1. Accept both and return 0..1 for the audio chain.
 */
function normalizeStrength(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 1;
  if (n <= 1) return clamp01(n);
  return clamp01((n - 1) / 4);
}

/**
 * Canonical environment:
 *   { weather: "clear" | "rain",
 *     hazards: ("fire" | "bombs")[],
 *     radio: { strength: 0..1, stutter: boolean, static: boolean } }
 *
 * Also accepts builder shorthand { effects: ["rain", "fire"] } and the flat
 * legacy form { rain: true, fire: true, strength: 0.5 }.
 */
export function normalizeEnvironment(environment) {
  const raw =
    environment == null
      ? {}
      : typeof environment === "string" || Array.isArray(environment)
        ? { effects: environment }
        : environment;

  const effects = new Set();
  const addEffects = (value) => {
    if (!value) return;
    if (Array.isArray(value)) {
      for (const item of value) addEffects(item);
      return;
    }
    if (typeof value === "object") {
      for (const [key, on] of Object.entries(value)) if (on) addEffects(key);
      return;
    }
    for (const part of String(value)
      .toLowerCase()
      .split(/[,\s]+/)) {
      const id = effectId(part);
      if (id) effects.add(id);
    }
  };
  addEffects(raw.effects);
  addEffects(raw.ambience);

  let weather = "clear";
  const weatherWord = String(raw.weather ?? raw.conditions ?? "").toLowerCase();
  if (
    raw.rain === true ||
    effects.has("rain") ||
    ["rain", "rainy", "raining", "storm", "stormy", "downpour", "showers"].includes(
      weatherWord,
    )
  ) {
    weather = "rain";
  }

  const hazards = new Set();
  const addHazard = (value) => {
    if (!value) return;
    if (Array.isArray(value)) return value.forEach(addHazard);
    const id = effectId(value);
    if (id === "fire" || id === "bombs") hazards.add(id);
  };
  addHazard(raw.hazards ?? raw.hazard);
  if (raw.fire === true) addHazard("fire");
  if (raw.bombs === true) addHazard("bombs");
  if (effects.has("fire")) hazards.add("fire");
  if (effects.has("bombs")) hazards.add("bombs");

  const radioRaw = raw.radio;
  let strength = 1;
  let stutter = false;
  let staticNoise = false;

  if (typeof radioRaw === "number") {
    strength = radioRaw;
  } else if (radioRaw && typeof radioRaw === "object") {
    strength = radioRaw.strength ?? radioRaw.signal ?? 1;
    // Only a broken link stutters the spoken text; light is audio-only.
    stutter = radioRaw.stutter === true || radioRaw.stutter === "heavy";
    staticNoise =
      Boolean(radioRaw.static ?? radioRaw.staticNoise ?? radioRaw.noise) &&
      radioRaw.static !== "none";
  }

  if (raw.strength !== undefined) strength = raw.strength;
  if (raw.signal !== undefined) strength = raw.signal;
  strength = normalizeStrength(strength);

  stutter = Boolean(stutter || raw.stutter === true || effects.has("stutters"));
  staticNoise = Boolean(
    staticNoise || raw.static === true || effects.has("radio-strength"),
  );

  if (effects.has("radio-strength") && strength > 0.8) strength = 0.45;

  return {
    weather,
    hazards: [...hazards],
    radio: {
      strength: Number(strength.toFixed(3)),
      stutter,
      static: staticNoise,
    },
  };
}

/**
 * Everything the browser needs to mix the same environment on its end. The
 * generated MP3 is already stuttered and prosody-tuned; rain, fire, bombs and
 * the static bed are WebAudio work, so they travel as metadata.
 */
export function environmentEffects(environment) {
  const env = normalizeEnvironment(environment);
  const ids = [];
  if (env.weather === "rain") ids.push("rain");
  if (env.hazards.includes("fire")) ids.push("fire");
  if (env.hazards.includes("bombs")) ids.push("bombs");

  const weak = env.radio.strength <= 0.6;
  const staticNoise = env.radio.static || weak;
  if (staticNoise) ids.push("radio-strength");
  if (env.radio.stutter) ids.push("stutters");

  const staticAmount = Math.min(
    0.5,
    (staticNoise ? 0.08 : 0) + (1 - env.radio.strength) * 0.26,
  );
  const highpass = 300 + (1 - env.radio.strength) * 550;
  const lowpass = 2900 - (1 - env.radio.strength) * 1400;

  return {
    ids,
    silent: ids.length === 0 && env.radio.strength >= 0.999,
    environment: env,
    weather: env.weather,
    hazards: env.hazards,
    strength: env.radio.strength,
    static: staticNoise,
    stutter: env.radio.stutter,
    staticAmount: Number(staticAmount.toFixed(3)),
    filter: {
      highpass: Math.round(highpass),
      lowpass: Math.round(lowpass),
    },
    gain: Number((0.62 + 0.38 * env.radio.strength).toFixed(3)),
  };
}

/* ------------------------------------------------------------------ stutter */

const STUTTER_SKIP = new Set([
  "OVER",
  "OUT",
  "ROGER",
  "WILCO",
  "SAY",
  "AGAIN",
  "READ",
  "BACK",
  "THIS",
  "IS",
  "STANDBY",
  "WAIT",
]);

function hashSeed(value) {
  return (
    parseInt(
      crypto.createHash("sha1").update(String(value)).digest("hex").slice(0, 8),
      16,
    ) || 1
  );
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Analog-radio stutter: repeat one or two words, never a proword. The repeat
 * is a real word repeat rather than a truncation so the protocol remains
 * intelligible while the audio still sounds like a rough net. Deterministic
 * for a given text and voice, which keeps the audio cache useful.
 */
export function applyRadioStutter(text, seed = 0) {
  const source = String(text ?? "");
  const parts = source.split(/(\s+)/);
  const candidates = [];
  const coreOf = (part) => part.replace(/^[^A-Za-z]+|[^A-Za-z'-]+$/g, "");

  parts.forEach((part, index) => {
    const core = coreOf(part);
    if (core.length < 4) return;
    if (STUTTER_SKIP.has(core.toUpperCase())) return;
    candidates.push(index);
  });

  // If every word was a proword or too short, repeat one anyway: a stutter
  // environment must still sound like a stutter on a terse transmission.
  if (!candidates.length) {
    parts.forEach((part, index) => {
      if (coreOf(part).length >= 2) candidates.push(index);
    });
  }

  if (!candidates.length) return source;

  const rnd = mulberry32(hashSeed(source) + (Number(seed) >>> 0));
  const count = candidates.length > 14 ? 2 : 1;
  const chosen = new Set();
  for (let i = 0; i < count; i++) {
    chosen.add(candidates[Math.floor(rnd() * candidates.length)]);
  }

  for (const index of chosen) {
    const part = parts[index];
    const core = coreOf(part);
    const suffix = part.slice(part.indexOf(core) + core.length);
    parts[index] = `${core}, ${core}${suffix}`;
  }
  return parts.join("");
}

/* ------------------------------------------------------------------ tts core */

export const STOCK = [
  "ROGER, OVER.",
  "STANDBY, OVER.",
  "SAY AGAIN, LAST TRANSMISSION GARBLED, OVER.",
  "WILCO, OVER.",
  "NEGATIVE, OVER.",
  "SILENCE, SILENCE, SILENCE.",
  "WAIT OUT.",
  "OUT.",
];

function hash(text, voice, signature = "") {
  const key = signature
    ? `${voice}\u0000${signature}\u0000${text}`
    : voice + "\u0000" + text;
  return crypto.createHash("sha1").update(key).digest("hex");
}

const cachePath = (text, voice, signature = "") =>
  path.join(CACHE_DIR, `${hash(text, voice, signature)}.mp3`);

/* One live websocket per voice, kept open between turns. Opening a fresh
   connection costs ~1.2 s, which is the difference between a radio and a
   phone call, so the client is reused and calls are serialised per voice. */
const clients = new Map();

async function client(voice) {
  let c = clients.get(voice);

  if (c) {
    await c.ready.catch(() => {});
    const open = c.tts._ws && c.tts._ws.readyState === 1;
    if (c.healthy && open) return c;
    clients.delete(voice);
  }

  const tts = new MsEdgeTTS({
    connectionTimeoutMs: 8000,
    synthesisTimeoutMs: 15000,
  });

  c = {
    tts,
    healthy: true,
    queue: Promise.resolve(),
    ready: tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3),
  };
  clients.set(voice, c);

  try {
    await c.ready;
  } catch (err) {
    c.healthy = false;
    clients.delete(voice);
    throw err;
  }
  return c;
}

function synthWith(tts, text, prosody) {
  return new Promise((resolve, reject) => {
    try {
      const chunks = [];
      const { audioStream } = tts.toStream(text, prosody);
      audioStream.on("data", (d) => chunks.push(Buffer.from(d)));
      audioStream.on("end", () => {
        const buf = Buffer.concat(chunks);
        if (!buf.length) return reject(new Error("empty audio"));
        resolve(buf);
      });
      audioStream.on("error", reject);
    } catch (err) {
      reject(err);
    }
  });
}

async function edgeSynthesize(text, voice, prosody, attempt = 0) {
  const c = await client(voice);
  const job = c.queue.then(() => synthWith(c.tts, text, prosody));
  c.queue = job.catch(() => {});
  try {
    const buf = await job;
    if (c.tts._ws && c.tts._ws.readyState !== 1) c.healthy = false;
    return buf;
  } catch (err) {
    c.healthy = false;
    clients.delete(voice);
    // The service drops idle sockets. One fresh connection is cheaper than
    // dropping to the robotic local voice for the rest of the exercise.
    if (attempt < 1) return edgeSynthesize(text, voice, prosody, attempt + 1);
    throw err;
  }
}

async function sapiSynthesize(text, { voice = SAPI_VOICE, rate = 1 } = {}) {
  const out = path.join(
    CACHE_DIR,
    `sapi-${Date.now()}-${Math.random().toString(36).slice(2)}.wav`,
  );
  const safe = text.replace(/['"`]/g, "");
  const safeVoice = String(voice || SAPI_VOICE).replace(/[^\w .-]/g, "");
  const sapiRate = Math.max(-10, Math.min(10, Math.round((Number(rate || 1) - 1) * 10)));
  const ps = [
    "Add-Type -AssemblyName System.Speech",
    "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer",
    `try { $s.SelectVoice('${safeVoice}') } catch { }`,
    `$s.Rate = ${sapiRate}`,
    "$s.Volume = 100",
    `$s.SetOutputToWaveFile('${out.replace(/\\/g, "\\\\")}')`,
    `$s.Speak('${safe}')`,
    "$s.Dispose()",
  ].join("; ");

  await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps], {
    timeout: 20000,
    windowsHide: true,
  });
  const buf = fs.readFileSync(out);
  fs.unlink(out, () => {});
  return buf;
}

function prosodyFor(presetId, effects, overrides = {}) {
  const preset = presetId ? VOICE_PRESETS[presetId] : null;
  const rate = Number(overrides.rate ?? preset?.rate ?? 1);
  const pitch = String(overrides.pitch ?? preset?.pitch ?? "+0Hz");
  const baseVolume = Number(overrides.volume ?? preset?.volume ?? 100);
  const volume = Math.round(
    Math.min(100, Math.max(0, baseVolume * (0.72 + 0.28 * effects.strength))),
  );
  return {
    rate: Number.isFinite(rate) ? rate : 1,
    pitch,
    volume: Number.isFinite(volume) ? volume : 100,
  };
}

/**
 * Synthesize one transmission.
 *
 * Backwards compatible: `synthesize(text, voice)` still works. New callers
 * pass an options object:
 *
 *   synthesize(text, { voicePreset: "field-radio", environment })
 *   synthesize(text, { voice: "en-US-JennyNeural", environment })
 *
 * The returned object always has { buffer, mime, cached, engine, ms }. It also
 * reports the resolved voice preset, canonical environment and the `effects`
 * metadata (ids, static amount, filter, gain) the browser needs to finish the
 * radio mix.
 */
export async function synthesize(text, opts = {}, extra = {}) {
  const started = Date.now();
  const options =
    typeof opts === "string"
      ? { ...(extra || {}), voice: opts }
      : { ...(opts || {}), ...(extra || {}) };

  const presetId = normalizeVoicePreset(options.voicePreset ?? options.preset);
  const preset = presetId ? VOICE_PRESETS[presetId] : null;
  // A chosen preset owns the voice, so the user's pick is audible. An explicit
  // voice is still honoured when no valid preset was supplied.
  const voice = String(preset?.voice || options.voice || DEFAULT_VOICE);

  const environment = normalizeEnvironment(options.environment);
  const effects = environmentEffects(environment);

  const sourceText = String(text ?? "");
  const spoken = effects.stutter
    ? applyRadioStutter(sourceText, presetId ? hashSeed(presetId) : 0)
    : sourceText;

  const prosody = prosodyFor(presetId, effects, options);
  const tuned = prosody.rate !== 1 || prosody.pitch !== "+0Hz" || prosody.volume !== 100;
  const signature = [
    presetId || "",
    tuned ? `${prosody.rate}:${prosody.pitch}:${prosody.volume}` : "",
    effects.stutter ? "stutter" : "",
  ]
    .filter(Boolean)
    .join("|");

  const file = cachePath(spoken, voice, signature);
  const base = {
    voice,
    voicePreset: presetId,
    environment,
    effects,
    spoken,
  };

  if (fs.existsSync(file)) {
    return {
      ...base,
      buffer: fs.readFileSync(file),
      mime: "audio/mpeg",
      cached: true,
      engine: "cache",
      ms: Date.now() - started,
    };
  }

  try {
    const buf = await edgeSynthesize(spoken, voice, prosody);
    fs.writeFileSync(file, buf);
    return {
      ...base,
      buffer: buf,
      mime: "audio/mpeg",
      cached: false,
      engine: "edge",
      ms: Date.now() - started,
    };
  } catch (err) {
    console.warn("[tts] edge failed, falling back to SAPI:", err.message);
    const buf = await sapiSynthesize(spoken, {
      voice: preset?.sapi || SAPI_VOICE,
      rate: prosody.rate,
    });
    return {
      ...base,
      buffer: buf,
      mime: "audio/wav",
      cached: false,
      engine: "sapi",
      ms: Date.now() - started,
    };
  }
}

/**
 * Pre-render the stock phrases for every preset. Real turns always carry a
 * preset, and the preset is part of the cache key, so warming without one
 * would fill the cache with files no transmission ever asks for.
 */
export async function warmCache() {
  for (const voicePreset of VOICE_PRESET_IDS) {
    for (const phrase of STOCK) {
      try {
        await synthesize(phrase, { voicePreset, environment: { weather: "clear" } });
      } catch (err) {
        console.warn("[tts] warm failed:", voicePreset, phrase, err.message);
      }
    }
  }
  // Open one socket per voice so no first transmission pays the handshake
  // (about 7 s cold). Cached phrases alone never open a connection.
  const voices = new Set([
    DEFAULT_VOICE,
    ...VOICE_PRESET_IDS.map((id) => VOICE_PRESETS[id].voice),
  ]);
  for (const voice of voices) {
    try {
      await edgeSynthesize("ROGER, OVER.", voice);
    } catch (err) {
      console.warn("[tts] warm connection failed:", voice, err.message);
    }
  }
}
