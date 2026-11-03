/**
 * Radio environment effects: rain, fire, bombs, weak signal and analog stutter.
 *
 * Self-contained. Owns its CSS layer and its own AudioContext, has no
 * dependencies, and stays completely silent for a clear, strong, hazard-free
 * environment (the starter mission pack).
 *
 * Usage:
 *
 *   import { createRadioEffects } from "./effects.js";
 *
 *   const fx = createRadioEffects({
 *     container: document.getElementById("viewRadio"),
 *     environment: mission.environment,       // optional
 *     voicePreset: "field-radio",             // optional
 *   });
 *
 *   fx.setEnvironment({
 *     weather: "rain",
 *     hazards: ["fire", "bombs"],
 *     radio: { strength: 0.55, stutter: true, static: true },
 *   });
 *
 *   await fx.playEffect("bombs");
 *   await fx.speakWithEffects("ROGER, OVER.");
 *   // Server TTS audio goes through the same radio chain:
 *   await fx.speakWithEffects({ text: say, audio: dataUrl });
 *   fx.destroy();
 *
 * Environment identifiers: clear, rain, fire, bombs, radio-strength, stutters.
 */

export const ENVIRONMENT_IDS = Object.freeze([
  "clear",
  "rain",
  "fire",
  "bombs",
  "radio-strength",
  "stutters",
]);

/**
 * Voice presets used by the operator picker. `voiceHints` are browser
 * SpeechSynthesis name fragments; the server tts module owns the Edge voices.
 */
export const VOICE_PRESETS = Object.freeze({
  "calm-male": Object.freeze({
    id: "calm-male",
    label: "Calm male",
    description: "Slow, level delivery. Good for learning the procedure.",
    rate: 0.94,
    pitch: 0.92,
    volume: 1,
    voiceHints: [
      "Microsoft Guy",
      "Google UK English Male",
      "Daniel",
      "Alex",
      "David",
      "male",
    ],
  }),
  "tense-female": Object.freeze({
    id: "tense-female",
    label: "Tense female",
    description: "Faster and higher. Sounds like a busy net under pressure.",
    rate: 1.07,
    pitch: 1.12,
    volume: 1,
    voiceHints: [
      "Microsoft Jenny",
      "Microsoft Aria",
      "Google UK English Female",
      "Samantha",
      "Karen",
      "Zira",
      "female",
    ],
  }),
  "field-radio": Object.freeze({
    id: "field-radio",
    label: "Field radio",
    description: "Clipped and flat. The default voice for line traffic.",
    rate: 1,
    pitch: 0.95,
    volume: 1,
    voiceHints: [
      "Microsoft Brian",
      "Microsoft Steffan",
      "Microsoft Guy",
      "Daniel",
      "David",
      "male",
    ],
  }),
  "drill-instructor": Object.freeze({
    id: "drill-instructor",
    label: "Drill instructor",
    description: "Low, slow and loud. Every word lands like an order.",
    rate: 0.86,
    pitch: 0.78,
    volume: 1,
    voiceHints: ["Microsoft Christopher", "Microsoft David", "Daniel", "Alex", "male"],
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

/** Fold any spelling of an effect name to one of ENVIRONMENT_IDS. */
export function effectId(name) {
  if (!name) return null;
  const key = String(name)
    .trim()
    .toLowerCase()
    .replace(/[_\s]+/g, "-");
  if (ENVIRONMENT_IDS.includes(key)) return key;
  return EFFECT_ALIASES[key] || null;
}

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

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const clamp01 = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? clamp(n, 0, 1) : 0;
};

/**
 * Missions store radio strength on the 1-5 scale (5 is a clean link). Older
 * callers pass 0..1. Accept both and return 0..1 for the audio graph.
 */
function normalizeStrength(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 1;
  if (n <= 1) return clamp01(n);
  return clamp01((n - 1) / 4);
}

/**
 * Canonical environment shape:
 *   { weather: "clear" | "rain",
 *     hazards: ("fire" | "bombs")[],
 *     radio: { strength: 0..1, stutter: boolean, static: boolean } }
 *
 * Also accepts the builder shorthand { effects: ["rain", "fire"] } and the
 * legacy flat form { rain: true, fire: true, strength: 0.5 }.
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
    stutter = Boolean(radioRaw.stutter ?? radioRaw.stutters);
    staticNoise = Boolean(radioRaw.static ?? radioRaw.staticNoise ?? radioRaw.noise);
  }

  if (raw.strength !== undefined) strength = raw.strength;
  if (raw.signal !== undefined) strength = raw.signal;
  strength = normalizeStrength(strength);

  stutter = Boolean(stutter || raw.stutter === true || effects.has("stutters"));
  staticNoise = Boolean(
    staticNoise || raw.static === true || effects.has("radio-strength"),
  );

  // A bare "radio-strength" cue means a weak net, not just a static overlay.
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

/** True for the starter case: clear sky, no hazards, full-strength clean net. */
export function isSilentEnvironment(environment) {
  const env = normalizeEnvironment(environment);
  return (
    env.weather === "clear" &&
    env.hazards.length === 0 &&
    env.radio.strength >= 0.999 &&
    !env.radio.stutter &&
    !env.radio.static
  );
}

/* ------------------------------------------------------------------ utils */

function hashString(value) {
  let h = 2166136261;
  const text = String(value ?? "");
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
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

function makeNoiseBuffer(ctx, seconds, brown = false) {
  const buffer = ctx.createBuffer(
    1,
    Math.max(1, Math.floor(ctx.sampleRate * seconds)),
    ctx.sampleRate,
  );
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < data.length; i++) {
    const white = Math.random() * 2 - 1;
    if (brown) {
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.5;
    } else {
      data[i] = white;
    }
  }
  return buffer;
}

function makeSoftClipCurve(size = 1024) {
  const curve = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    const x = (i * 2) / size - 1;
    curve[i] = Math.tanh(x * 2.1);
  }
  return curve;
}

const CSS = `
.pbr-fx{position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:30;display:none;border-radius:inherit;contain:layout paint}
.pbr-fx[data-state="on"]{display:block}
.pbr-fx.pbr-fx-fixed{position:fixed}
.pbr-rain,.pbr-fire,.pbr-flash{position:absolute;inset:0;opacity:0;transition:opacity .8s ease}
.pbr-fx.pbr-rain-on .pbr-rain{opacity:1}
.pbr-rain i{position:absolute;top:-30%;width:1px;height:16%;border-radius:1px;background:linear-gradient(180deg,transparent 0%,rgba(190,220,255,.55) 45%,rgba(190,220,255,.15) 100%);animation:pbr-rain-fall linear infinite;will-change:transform}
@keyframes pbr-rain-fall{from{transform:translate3d(0,-40%,0)}to{transform:translate3d(-18px,780%,0)}}
.pbr-fire{background:radial-gradient(120% 72% at 50% 116%,rgba(255,112,24,.36),rgba(255,58,0,.12) 46%,transparent 72%)}
.pbr-fx.pbr-fire-on .pbr-fire{opacity:1;animation:pbr-fire-flicker 2.6s ease-in-out infinite alternate}
@keyframes pbr-fire-flicker{from{opacity:.34}to{opacity:.78}}
.pbr-flash{background:radial-gradient(circle at 50% 54%,rgba(255,247,214,.55),rgba(255,152,44,.18) 44%,transparent 72%)}
.pbr-flash.pbr-boom{animation:pbr-boom-flash .95s ease-out}
@keyframes pbr-boom-flash{0%{opacity:0}7%{opacity:.92}18%{opacity:.22}34%{opacity:.62}60%{opacity:.12}100%{opacity:0}}
@media (prefers-reduced-motion:reduce){
  .pbr-rain i{animation:none;opacity:.16}
  .pbr-fx.pbr-fire-on .pbr-fire{animation:none;opacity:.48}
  .pbr-flash.pbr-boom{animation:none;opacity:.35;transition:opacity .4s ease}
}
`;

const STYLE_ID = "pbr-effects-style";

/* ------------------------------------------------------------------ factory */

/**
 * @param {object} [options]
 * @param {Element|string|null} [options.container] Element the CSS weather
 *        layer is clipped to. Audio works without it.
 * @param {object} [options.environment] Canonical environment (see above).
 * @param {string} [options.voicePreset] One of VOICE_PRESET_IDS.
 */
export function createRadioEffects({
  container = null,
  environment = null,
  voicePreset = "calm-male",
} = {}) {
  const isBrowser = typeof window !== "undefined" && typeof document !== "undefined";
  const host = resolveHost(container);

  let preset = normalizeVoicePreset(voicePreset) || "calm-male";
  let env = normalizeEnvironment(environment);
  let destroyed = false;
  let audio = null;
  let overlay = null;
  let cachedVoices = [];
  let voicesListener = null;
  let activeSource = null;
  let speechTimer = null;
  const timers = new Map();

  if (isBrowser && window.speechSynthesis) {
    refreshVoices();
    voicesListener = refreshVoices;
    try {
      window.speechSynthesis.addEventListener?.("voiceschanged", voicesListener);
    } catch {
      /* older browsers expose only onvoiceschanged */
    }
  }

  /* -------------------------------------------------------------- timers */

  function later(fn, ms) {
    const id = setTimeout(
      () => {
        timers.delete(id);
        if (!destroyed) {
          try {
            fn();
          } catch {
            /* an effect callback must never break the call site */
          }
        }
      },
      Math.max(0, ms),
    );
    timers.set(id, null);
    return id;
  }

  function wait(ms) {
    return new Promise((resolve) => {
      const id = setTimeout(
        () => {
          timers.delete(id);
          resolve(!destroyed);
        },
        Math.max(0, ms),
      );
      timers.set(id, resolve);
    });
  }

  function clearTimers() {
    for (const [id, resolve] of timers) {
      clearTimeout(id);
      if (typeof resolve === "function") resolve(false);
    }
    timers.clear();
  }

  /* -------------------------------------------------------------- voices */

  function refreshVoices() {
    try {
      cachedVoices = window.speechSynthesis?.getVoices?.() || [];
    } catch {
      cachedVoices = [];
    }
  }

  function pickBrowserVoice(presetId) {
    const cfg = VOICE_PRESETS[presetId] || VOICE_PRESETS["field-radio"];
    let list = cachedVoices;
    try {
      if (!list.length) list = window.speechSynthesis?.getVoices?.() || [];
    } catch {
      list = [];
    }
    if (!list.length) return null;

    const english = list.filter((v) =>
      String(v.lang || "")
        .toLowerCase()
        .startsWith("en"),
    );
    const pool = english.length ? english : list;

    for (const hint of cfg.voiceHints) {
      const needle = hint.toLowerCase();
      const found = pool.find((voice) => {
        const name = String(voice.name || "").toLowerCase();
        if (needle === "male") return name.includes("male") && !name.includes("female");
        if (needle === "female") return name.includes("female");
        return name.includes(needle);
      });
      if (found) return found;
    }
    return pool[0] || null;
  }

  /* -------------------------------------------------------------- graphics */

  function resolveHost(value) {
    if (!value || !isBrowser) return null;
    try {
      if (typeof value === "string") return document.querySelector(value);
      return value.nodeType === 1 ? value : null;
    } catch {
      return null;
    }
  }

  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = CSS;
    (document.head || document.documentElement).appendChild(style);
  }

  function ensureOverlay() {
    if (!host || !isBrowser) return null;
    if (overlay) return overlay;
    ensureStyle();

    const el = document.createElement("div");
    el.className = "pbr-fx";
    el.dataset.state = "idle";
    el.setAttribute("aria-hidden", "true");

    const rain = document.createElement("div");
    rain.className = "pbr-rain";
    for (let i = 0; i < 26; i++) {
      const drop = document.createElement("i");
      const rnd = Math.random();
      drop.style.left = `${(rnd * 100).toFixed(2)}%`;
      drop.style.height = `${(11 + rnd * 12).toFixed(2)}%`;
      drop.style.opacity = `${(0.14 + rnd * 0.3).toFixed(2)}`;
      drop.style.animationDuration = `${(0.7 + rnd * 0.7).toFixed(2)}s`;
      drop.style.animationDelay = `${(-rnd * 2).toFixed(2)}s`;
      rain.appendChild(drop);
    }

    const fire = document.createElement("div");
    fire.className = "pbr-fire";

    const flash = document.createElement("div");
    flash.className = "pbr-flash";

    el.append(rain, fire, flash);

    let positionPatched = false;
    let previousPosition = "";
    const isBody = host === document.body;
    if (isBody) {
      el.classList.add("pbr-fx-fixed");
    } else {
      try {
        if (getComputedStyle(host).position === "static") {
          previousPosition = host.style.position;
          host.style.position = "relative";
          positionPatched = true;
        }
      } catch {
        /* host may be detached */
      }
    }

    host.appendChild(el);
    overlay = { el, rain, fire, flash, host, positionPatched, previousPosition };
    return overlay;
  }

  function renderOverlay() {
    const rainOn = env.weather === "rain";
    const fireOn = env.hazards.includes("fire");

    if (!rainOn && !fireOn) {
      if (overlay) overlay.el.dataset.state = "idle";
      return;
    }

    const o = ensureOverlay();
    if (!o) return;
    o.el.dataset.state = "on";
    o.el.classList.toggle("pbr-rain-on", rainOn);
    o.el.classList.toggle("pbr-fire-on", fireOn);
  }

  function flashBoom() {
    const o = ensureOverlay();
    if (!o) return;
    o.el.dataset.state = "on";
    o.flash.classList.remove("pbr-boom");
    // Force a reflow so the animation restarts on a second bomb.
    void o.flash.offsetWidth;
    o.flash.classList.add("pbr-boom");
    later(() => {
      if (!overlay) return;
      overlay.flash.classList.remove("pbr-boom");
      if (env.weather !== "rain" && !env.hazards.includes("fire")) {
        overlay.el.dataset.state = "idle";
      }
    }, 1000);
  }

  /* -------------------------------------------------------------- audio */

  function ensureAudio() {
    if (!isBrowser || destroyed) return null;
    if (audio) {
      if (audio.ctx.state === "suspended") audio.ctx.resume().catch(() => {});
      return audio;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;

    let ctx;
    try {
      ctx = new AudioCtx();
      if (ctx.state === "suspended") ctx.resume().catch(() => {});
    } catch {
      return null;
    }

    const master = ctx.createGain();
    master.gain.value = 0.85;
    master.connect(ctx.destination);

    const noise = makeNoiseBuffer(ctx, 2, false);
    const brown = makeNoiseBuffer(ctx, 2, true);

    /* Ambient rain. */
    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = noise;
    rainSrc.loop = true;
    const rainHp = ctx.createBiquadFilter();
    rainHp.type = "highpass";
    rainHp.frequency.value = 700;
    rainHp.Q.value = 0.5;
    const rainLp = ctx.createBiquadFilter();
    rainLp.type = "lowpass";
    rainLp.frequency.value = 7200;
    rainLp.Q.value = 0.4;
    const rainGain = ctx.createGain();
    rainGain.gain.value = 0;
    rainSrc.connect(rainHp).connect(rainLp).connect(rainGain).connect(master);

    /* Ambient fire bed. */
    const fireSrc = ctx.createBufferSource();
    fireSrc.buffer = brown;
    fireSrc.loop = true;
    const fireHp = ctx.createBiquadFilter();
    fireHp.type = "highpass";
    fireHp.frequency.value = 55;
    const fireLp = ctx.createBiquadFilter();
    fireLp.type = "lowpass";
    fireLp.frequency.value = 480;
    const fireGain = ctx.createGain();
    fireGain.gain.value = 0;
    fireSrc.connect(fireHp).connect(fireLp).connect(fireGain).connect(master);

    /* Idle static from an explicitly noisy net. */
    const staticSrc = ctx.createBufferSource();
    staticSrc.buffer = noise;
    staticSrc.loop = true;
    const staticBp = ctx.createBiquadFilter();
    staticBp.type = "bandpass";
    staticBp.frequency.value = 1350;
    staticBp.Q.value = 0.6;
    const staticGain = ctx.createGain();
    staticGain.gain.value = 0;
    staticSrc.connect(staticBp).connect(staticGain).connect(master);

    /* Static that is only present while a transmission is being received. */
    const rxBp = ctx.createBiquadFilter();
    rxBp.type = "bandpass";
    rxBp.frequency.value = 1550;
    rxBp.Q.value = 0.55;
    const rxStaticGain = ctx.createGain();
    rxStaticGain.gain.value = 0;
    staticSrc.connect(rxBp).connect(rxStaticGain).connect(master);

    /* The voice path: band-limited, soft-clipped, weak-signal gain, stutter gate. */
    const speechIn = ctx.createGain();
    speechIn.gain.value = 1;
    const speechHp = ctx.createBiquadFilter();
    speechHp.type = "highpass";
    speechHp.frequency.value = 300;
    speechHp.Q.value = 0.7;
    const speechLp = ctx.createBiquadFilter();
    speechLp.type = "lowpass";
    speechLp.frequency.value = 2900;
    speechLp.Q.value = 0.9;
    const shaper = ctx.createWaveShaper();
    shaper.curve = makeSoftClipCurve();
    shaper.oversample = "2x";
    const radioGain = ctx.createGain();
    radioGain.gain.value = 1;
    const stutterGain = ctx.createGain();
    stutterGain.gain.value = 1;

    speechIn
      .connect(speechHp)
      .connect(speechLp)
      .connect(shaper)
      .connect(radioGain)
      .connect(stutterGain)
      .connect(master);

    rainSrc.start();
    fireSrc.start();
    staticSrc.start();

    audio = {
      ctx,
      master,
      noise,
      brown,
      rainGain,
      fireGain,
      staticGain,
      rxStaticGain,
      speechIn,
      speechHp,
      speechLp,
      radioGain,
      stutterGain,
      rainSrc,
      fireSrc,
      staticSrc,
      crackleTimer: null,
      bombTimer: null,
    };

    setAmbientLevels(audio);
    startAmbientTimers(audio);
    return audio;
  }

  function setTarget(param, value, now, seconds = 0.2) {
    try {
      param.cancelScheduledValues(now);
      param.setTargetAtTime(value, now, Math.max(0.01, seconds / 3));
    } catch {
      /* parameter may be detached during teardown */
    }
  }

  function setAmbientLevels(a) {
    const now = a.ctx.currentTime;
    const strength = env.radio.strength;
    setTarget(a.rainGain.gain, env.weather === "rain" ? 0.12 : 0, now, 0.8);
    setTarget(a.fireGain.gain, env.hazards.includes("fire") ? 0.09 : 0, now, 0.8);
    setTarget(a.staticGain.gain, env.radio.static ? 0.035 : 0, now, 0.5);
    setTarget(a.speechHp.frequency, 300 + (1 - strength) * 550, now, 0.4);
    setTarget(a.speechLp.frequency, 2900 - (1 - strength) * 1400, now, 0.4);
    setTarget(a.radioGain.gain, 0.62 + 0.38 * strength, now, 0.4);
  }

  function startAmbientTimers(a) {
    if (env.hazards.includes("fire") && !a.crackleTimer) a.crackleTimer = startCrackle(a);
    if (env.hazards.includes("bombs") && !a.bombTimer) a.bombTimer = startBombs(a);
  }

  function stopAmbientTimers(a) {
    if (!a) return;
    if (a.crackleTimer) {
      clearInterval(a.crackleTimer);
      a.crackleTimer = null;
    }
    if (a.bombTimer) {
      clearTimeout(a.bombTimer);
      a.bombTimer = null;
    }
  }

  function startCrackle(a) {
    return setInterval(() => {
      if (destroyed || !audio || document.hidden) return;
      if (!env.hazards.includes("fire")) return;
      if (Math.random() < 0.72) crackle(a, 0.35 + Math.random() * 0.65);
    }, 170);
  }

  function startBombs(a) {
    const tick = () => {
      if (destroyed || !audio) return;
      if (!env.hazards.includes("bombs")) {
        a.bombTimer = null;
        return;
      }
      if (!document.hidden) boom(a, 0.35 + Math.random() * 0.35);
      a.bombTimer = setTimeout(tick, 9000 + Math.random() * 15000);
    };
    return setTimeout(tick, 3200 + Math.random() * 5000);
  }

  function noiseBurst(a, start, duration, gainValue, band, q = 1) {
    const ctx = a.ctx;
    const src = ctx.createBufferSource();
    src.buffer = a.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(band, start);
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, gainValue), start + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    src.connect(filter).connect(gain).connect(a.master);
    src.start(start);
    src.stop(start + duration + 0.05);
  }

  function crackle(a, level = 1) {
    const start = a.ctx.currentTime + Math.random() * 0.02;
    noiseBurst(
      a,
      start,
      0.02 + Math.random() * 0.05,
      0.028 * level,
      900 + Math.random() * 2200,
      2.4,
    );
  }

  function boom(a, scale = 1) {
    const ctx = a.ctx;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(72, t);
    osc.frequency.exponentialRampToValueAtTime(27, t + 0.9);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, t);
    og.gain.exponentialRampToValueAtTime(Math.max(0.02, 0.42 * scale), t + 0.025);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 1.15);
    osc.connect(og).connect(a.master);
    osc.start(t);
    osc.stop(t + 1.25);

    const src = ctx.createBufferSource();
    src.buffer = a.noise;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(700, t);
    lp.frequency.exponentialRampToValueAtTime(180, t + 0.7);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.exponentialRampToValueAtTime(Math.max(0.02, 0.27 * scale), t + 0.02);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.75);
    src.connect(lp).connect(ng).connect(a.master);
    src.start(t);
    src.stop(t + 0.8);

    flashBoom();
  }

  function beep(a, at, frequency, level = 0.045) {
    const ctx = a.ctx;
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(frequency, at);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(level, at + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.08);
    osc.connect(g).connect(a.master);
    osc.start(at);
    osc.stop(at + 0.1);
  }

  /* -------------------------------------------------------------- environment */

  function syncAmbience() {
    renderOverlay();
    const silent = isSilentEnvironment(env);
    if (silent && !audio) return;

    const a = ensureAudio();
    if (!a) return;

    stopAmbientTimers(a);
    setAmbientLevels(a);
    if (!silent) startAmbientTimers(a);
  }

  function setEnvironment(next) {
    env = normalizeEnvironment(next);
    if (!destroyed) syncAmbience();
    return { weather: env.weather, hazards: [...env.hazards], radio: { ...env.radio } };
  }

  /* -------------------------------------------------------------- transmission */

  function scheduleTransmission(a, start, duration, text, presetId) {
    const strength = env.radio.strength;
    const staticLevel = Math.min(
      0.32,
      (env.radio.static ? 0.07 : 0) + (1 - strength) * 0.22,
    );

    if (staticLevel > 0.002) {
      const g = a.rxStaticGain.gain;
      g.cancelScheduledValues(start);
      g.setValueAtTime(0.0001, start);
      g.linearRampToValueAtTime(staticLevel, start + 0.08);
      g.setValueAtTime(staticLevel, start + Math.max(0.12, duration - 0.25));
      g.linearRampToValueAtTime(0.0001, start + Math.max(0.18, duration));
    }

    if (env.radio.stutter && duration > 0.7) {
      const g = a.stutterGain.gain;
      g.cancelScheduledValues(start);
      g.setValueAtTime(1, start);
      const rnd = mulberry32(
        hashString(`${presetId}:${text}`) + Math.round(strength * 997),
      );
      const count = Math.max(1, Math.min(3, Math.round(duration / 2.4)));
      for (let i = 0; i < count; i++) {
        const at = start + 0.25 + rnd() * Math.max(0.15, duration - 0.7);
        const drop = 0.04 + rnd() * 0.05;
        g.setValueAtTime(1, at);
        g.linearRampToValueAtTime(0.06, at + 0.012);
        g.setValueAtTime(0.06, at + drop);
        g.linearRampToValueAtTime(1, at + drop + 0.035);
        noiseBurst(a, at + drop * 0.5, 0.028, 0.03, 1150 + rnd() * 900, 2);
      }
      g.setValueAtTime(1, start + duration + 0.1);
    }
  }

  function endTransmission(a) {
    if (!a || destroyed) return;
    const now = a.ctx.currentTime;
    try {
      a.stutterGain.gain.cancelScheduledValues(now);
      a.stutterGain.gain.setValueAtTime(1, now);
      a.rxStaticGain.gain.cancelScheduledValues(now);
      a.rxStaticGain.gain.setTargetAtTime(0.0001, now, 0.05);
    } catch {
      /* context may be closing */
    }
  }

  async function decodeMedia(ctx, media) {
    if (typeof AudioBuffer !== "undefined" && media instanceof AudioBuffer) return media;
    if (typeof ArrayBuffer !== "undefined" && media instanceof ArrayBuffer) {
      return ctx.decodeAudioData(media.slice(0));
    }
    if (typeof Blob !== "undefined" && media instanceof Blob) {
      return ctx.decodeAudioData(await media.arrayBuffer());
    }
    if (media && typeof media === "object" && typeof media.currentSrc === "string") {
      media = media.currentSrc || media.src;
    }
    if (typeof media === "string") {
      const res = await fetch(media);
      if (!res.ok) throw new Error(`audio fetch failed: ${res.status}`);
      return ctx.decodeAudioData(await res.arrayBuffer());
    }
    throw new Error("unsupported audio source");
  }

  async function playThroughChain(media, text, presetId) {
    const a = ensureAudio();
    if (!a) return false;

    const buffer = await decodeMedia(a.ctx, media);
    const src = a.ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(a.speechIn);
    const start = a.ctx.currentTime + 0.04;
    activeSource = src;

    scheduleTransmission(a, start, buffer.duration, text || "", presetId);

    const ended = new Promise((resolve) => {
      src.onended = () => resolve();
      wait(Math.ceil((buffer.duration + 2) * 1000)).then(resolve);
    });
    src.start(start);
    await ended;

    try {
      src.stop();
    } catch {
      /* already ended */
    }
    if (activeSource === src) activeSource = null;
    endTransmission(a);
    return true;
  }

  function browserSpeak(text, presetId) {
    return new Promise((resolve) => {
      const synth = typeof window !== "undefined" ? window.speechSynthesis : null;
      const Utterance =
        typeof window !== "undefined" ? window.SpeechSynthesisUtterance : null;
      if (!synth || !Utterance) return resolve(false);

      const cfg = VOICE_PRESETS[presetId] || VOICE_PRESETS["field-radio"];
      const utterance = new Utterance(text);
      const voice = pickBrowserVoice(presetId);
      if (voice) {
        utterance.voice = voice;
        utterance.lang = voice.lang || "en-US";
      } else {
        utterance.lang = "en-US";
      }
      utterance.rate = cfg.rate;
      utterance.pitch = cfg.pitch;
      utterance.volume = cfg.volume;

      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        if (speechTimer) {
          clearTimeout(speechTimer);
          speechTimer = null;
        }
        resolve(true);
      };

      utterance.onend = finish;
      utterance.onerror = finish;
      speechTimer = setTimeout(finish, Math.max(4000, text.length * 140));

      try {
        synth.cancel();
        synth.speak(utterance);
      } catch {
        finish();
      }
    });
  }

  function stopCurrent() {
    if (activeSource) {
      try {
        activeSource.stop();
      } catch {
        /* already stopped */
      }
      activeSource = null;
    }
    if (typeof window !== "undefined" && window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        /* nothing queued */
      }
    }
    if (speechTimer) {
      clearTimeout(speechTimer);
      speechTimer = null;
    }
  }

  function isMedia(value) {
    if (typeof value === "string") {
      return (
        /^(data:|blob:|https?:|file:)/i.test(value) ||
        /\.(mp3|wav|ogg|m4a|aac)(\?|#|$)/i.test(value)
      );
    }
    if (typeof Blob !== "undefined" && value instanceof Blob) return true;
    if (typeof ArrayBuffer !== "undefined" && value instanceof ArrayBuffer) return true;
    if (typeof AudioBuffer !== "undefined" && value instanceof AudioBuffer) return true;
    return Boolean(
      value && typeof value === "object" && typeof value.currentSrc === "string",
    );
  }

  function speakOptions(input, extra) {
    if (input && typeof input === "object" && !isMedia(input)) {
      return { ...input, ...(extra || {}) };
    }
    return { text: input, ...(extra || {}) };
  }

  /**
   * Speak one transmission through the radio.
   * Accepts plain text (browser SpeechSynthesis) or server TTS audio:
   *   speakWithEffects("ROGER, OVER.")
   *   speakWithEffects({ text: say, audio: dataUrl })
   *   speakWithEffects({ text: say, audio: "/api/audio/123.mp3" })
   */
  async function speakWithEffects(input, extra = {}) {
    if (destroyed) return false;

    const opts = speakOptions(input, extra);
    const text = String(opts.text ?? opts.say ?? "").trim();
    const media = opts.audio ?? opts.url ?? opts.src ?? (isMedia(input) ? input : null);
    const presetId = normalizeVoicePreset(opts.voicePreset ?? opts.preset) || preset;

    stopCurrent();
    const a = ensureAudio();

    if (media) {
      try {
        return await playThroughChain(media, text, presetId);
      } catch {
        // Bad or unsupported audio: fall back to the local voice rather than
        // dropping the transmission.
      }
    }

    if (!text) return false;

    const estimate = Math.max(1.4, Math.min(45, text.length * 0.078));
    if (a) {
      const start = a.ctx.currentTime + 0.03;
      scheduleTransmission(a, start, estimate, text, presetId);
    }

    try {
      return await browserSpeak(text, presetId);
    } finally {
      endTransmission(a);
    }
  }

  /* -------------------------------------------------------------- one-shots */

  function burstRain() {
    const a = ensureAudio();
    if (!a) return Promise.resolve(false);
    const ctx = a.ctx;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = a.noise;
    src.loop = true;
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 800;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 6800;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.16, t + 0.5);
    g.gain.setValueAtTime(0.16, t + 1.9);
    g.gain.linearRampToValueAtTime(0.0001, t + 2.9);
    src.connect(hp).connect(lp).connect(g).connect(a.master);
    src.start(t);
    src.stop(t + 3);
    return wait(3000);
  }

  function burstFire() {
    const a = ensureAudio();
    if (!a) return Promise.resolve(false);
    const ctx = a.ctx;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = a.brown;
    src.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 520;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.08, t + 0.25);
    g.gain.setValueAtTime(0.08, t + 1.7);
    g.gain.linearRampToValueAtTime(0.0001, t + 2.3);
    src.connect(lp).connect(g).connect(a.master);
    src.start(t);
    src.stop(t + 2.4);

    for (let i = 0; i < 8; i++) {
      later(
        () => {
          if (audio) crackle(audio, 0.6 + Math.random() * 0.5);
        },
        120 + i * 260 + Math.random() * 150,
      );
    }
    return wait(2500);
  }

  function burstBombs() {
    const a = ensureAudio();
    if (!a) return Promise.resolve(false);
    boom(a, 1);
    later(
      () => {
        if (audio) boom(audio, 0.45);
      },
      780 + Math.random() * 400,
    );
    return wait(1900);
  }

  function burstRadioStrength() {
    const a = ensureAudio();
    if (!a) return Promise.resolve(false);
    const ctx = a.ctx;
    const t = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = a.noise;
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.value = 5;
    bp.frequency.setValueAtTime(380, t);
    bp.frequency.exponentialRampToValueAtTime(2800, t + 1.45);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.2, t + 0.12);
    g.gain.setValueAtTime(0.2, t + 1);
    g.gain.linearRampToValueAtTime(0.0001, t + 1.5);
    src.connect(bp).connect(g).connect(a.master);
    src.start(t);
    src.stop(t + 1.6);

    beep(a, t + 1.48, 900);
    beep(a, t + 1.62, 1240);
    return wait(1900);
  }

  function burstStutters() {
    const a = ensureAudio();
    if (!a) return Promise.resolve(false);
    const t = a.ctx.currentTime;
    for (let i = 0; i < 6; i++) {
      noiseBurst(a, t + i * 0.13, 0.045, 0.07, 950 + Math.random() * 900, 2.2);
    }
    return wait(1100);
  }

  function burstClear() {
    const a = ensureAudio();
    if (!a) return Promise.resolve(false);
    noiseBurst(a, a.ctx.currentTime, 0.08, 0.08, 2200, 1.2);
    return wait(180);
  }

  /**
   * Play a named environment cue once. Ambient states (rain/fire) are normally
   * driven by setEnvironment; this is the builder/preview path.
   */
  function playEffect(name) {
    if (destroyed) return Promise.resolve(false);
    const id = effectId(name);
    switch (id) {
      case "rain":
        return burstRain();
      case "fire":
        return burstFire();
      case "bombs":
        return burstBombs();
      case "radio-strength":
        return burstRadioStrength();
      case "stutters":
        return burstStutters();
      case "clear":
        return burstClear();
      default:
        return Promise.resolve(false);
    }
  }

  /* -------------------------------------------------------------- teardown */

  function destroy() {
    if (destroyed) return;
    destroyed = true;

    stopCurrent();
    clearTimers();

    if (voicesListener && typeof window !== "undefined" && window.speechSynthesis) {
      try {
        window.speechSynthesis.removeEventListener?.("voiceschanged", voicesListener);
      } catch {
        /* nothing to remove */
      }
    }
    voicesListener = null;

    if (audio) {
      stopAmbientTimers(audio);
      for (const src of [audio.rainSrc, audio.fireSrc, audio.staticSrc]) {
        try {
          src.stop();
        } catch {
          /* already stopped */
        }
      }
      try {
        audio.ctx.close();
      } catch {
        /* already closed */
      }
      audio = null;
    }

    if (overlay) {
      const { el, host: overlayHost, positionPatched, previousPosition } = overlay;
      try {
        el.remove();
      } catch {
        /* detached */
      }
      if (positionPatched && overlayHost) {
        try {
          overlayHost.style.position = previousPosition;
        } catch {
          /* detached */
        }
      }
      overlay = null;
    }
  }

  return { setEnvironment, playEffect, speakWithEffects, destroy };
}

/* ------------------------------------------------------------------ singleton */

/**
 * Module-level facade for callers (including the in-flight app shell) that do
 * not want to hold the factory result themselves. It lazily creates one
 * effects layer clipped to #environment-effects (or the page body).
 */
let defaultEffects = null;

export function getRadioEffects(options = {}) {
  if (!defaultEffects) {
    const container =
      options.container ??
      (typeof document !== "undefined"
        ? document.getElementById("environment-effects") || document.body
        : null);
    defaultEffects = createRadioEffects({ ...options, container });
  }
  return defaultEffects;
}

export function setEnvironment(environment) {
  return getRadioEffects().setEnvironment(environment);
}

export function playEffect(name) {
  return getRadioEffects().playEffect(name);
}

export function speakWithEffects(input, options = {}) {
  return getRadioEffects().speakWithEffects(input, options);
}

export function destroyRadioEffects() {
  if (defaultEffects) {
    defaultEffects.destroy();
    defaultEffects = null;
  }
}

/** Alias so a module-namespace caller can treat the facade like an instance. */
export const destroy = destroyRadioEffects;

export default createRadioEffects;
