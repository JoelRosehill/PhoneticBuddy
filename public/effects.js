/**
 * The radio's sound world: the analog channel, the scene around the player
 * and the scene heard through the radio, all synthesised with Web Audio.
 *
 * What plays is decided by public/soundscape.js; this module only renders a
 * resolved soundscape. Nothing is loaded from the network.
 *
 *   import { createRadioEffects } from "./effects.js";
 *   const fx = createRadioEffects({ container: "#environment-effects" });
 *   fx.setEnvironment(mission.environment);   // null stops everything
 *   await fx.speakWithEffects({ text: say, audio: dataUrl });
 *   await fx.preview(mission.environment, 9); // briefing "Play sample"
 *   fx.setBackgroundVolume(0.6);
 *
 * Buses:
 *   local beds/events -> bg (background volume) -> master
 *   net beds/events   -> netBg (background volume) -> netGate (open only while
 *                        receiving) -> the speech chain, so they sound like
 *                        they came through the radio
 *   speech            -> band-pass, soft clip, strength, fading, stutter -> master
 *   channel hiss      -> master
 */

import { resolveSoundscape, isDefaultSoundscape } from "./soundscape.js";

/**
 * Voice presets used by the browser SpeechSynthesis fallback. The server's
 * tts module owns the Edge voices.
 */
export const VOICE_PRESETS = Object.freeze({
  "calm-male": Object.freeze({
    id: "calm-male",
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
    rate: 1,
    pitch: 0.95,
    volume: 1,
    voiceHints: ["Microsoft Eric", "Microsoft Guy", "Daniel", "David", "male"],
  }),
  "drill-instructor": Object.freeze({
    id: "drill-instructor",
    rate: 0.86,
    pitch: 0.78,
    volume: 1,
    voiceHints: ["Microsoft Christopher", "Microsoft David", "Daniel", "Alex", "male"],
  }),
});

export const VOICE_PRESET_IDS = Object.freeze(Object.keys(VOICE_PRESETS));

export function normalizeVoicePreset(value) {
  if (!value) return null;
  const k = String(value)
    .trim()
    .toLowerCase()
    .replace(/[_\s]+/g, "-");
  return VOICE_PRESETS[k] ? k : null;
}

/** Kept for callers of the old API: any environment -> resolved soundscape. */
export const normalizeEnvironment = resolveSoundscape;

/* ------------------------------------------------------------------ utils */

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const rand = (a, b) => a + Math.random() * (b - a);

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
  for (let i = 0; i < size; i++) curve[i] = Math.tanh(((i * 2) / size - 1) * 2.1);
  return curve;
}

/* How far away a sound is: quieter, duller, with more echo. */
const DISTANCE = {
  near: { gain: 1, cutoff: 9000, echo: 0.12 },
  mid: { gain: 0.55, cutoff: 3200, echo: 0.28 },
  distant: { gain: 0.28, cutoff: 1100, echo: 0.42 },
};

/* Chance that a net event lands inside one received transmission. */
const NET_CHANCE = (every) => clamp(9 / ((every[0] + every[1]) / 2), 0.12, 0.85);

const CSS = `
.pbr-fx{position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:30;display:none;border-radius:inherit;contain:layout paint}
.pbr-fx[data-state="on"]{display:block}
.pbr-fx.pbr-fx-fixed{position:fixed}
.pbr-rain,.pbr-fire,.pbr-flash,.pbr-bolt{position:absolute;inset:0;opacity:0;transition:opacity .8s ease}
.pbr-fx.pbr-rain-on .pbr-rain{opacity:1}
.pbr-rain i{position:absolute;top:-30%;width:1px;height:16%;border-radius:1px;background:linear-gradient(180deg,transparent 0%,rgba(120,150,185,.55) 45%,rgba(120,150,185,.15) 100%);animation:pbr-rain-fall linear infinite;will-change:transform}
@keyframes pbr-rain-fall{from{transform:translate3d(0,-40%,0)}to{transform:translate3d(-18px,780%,0)}}
.pbr-fire{background:radial-gradient(120% 72% at 50% 116%,rgba(255,112,24,.3),rgba(255,58,0,.1) 46%,transparent 72%)}
.pbr-fx.pbr-fire-on .pbr-fire{opacity:1;animation:pbr-fire-flicker 2.6s ease-in-out infinite alternate}
@keyframes pbr-fire-flicker{from{opacity:.3}to{opacity:.7}}
.pbr-flash{background:radial-gradient(circle at 50% 54%,rgba(255,247,214,.5),rgba(255,152,44,.16) 44%,transparent 72%)}
.pbr-flash.pbr-boom{animation:pbr-boom-flash .95s ease-out}
@keyframes pbr-boom-flash{0%{opacity:0}7%{opacity:.85}18%{opacity:.2}34%{opacity:.55}60%{opacity:.1}100%{opacity:0}}
.pbr-bolt{background:rgba(235,240,255,.55)}
.pbr-bolt.pbr-strike{animation:pbr-strike .7s steps(1)}
@keyframes pbr-strike{0%{opacity:.9}8%{opacity:0}16%{opacity:.6}24%{opacity:0}100%{opacity:0}}
@media (prefers-reduced-motion:reduce){
  .pbr-rain i{animation:none;opacity:.16}
  .pbr-fx.pbr-fire-on .pbr-fire{animation:none;opacity:.45}
  .pbr-flash.pbr-boom,.pbr-bolt.pbr-strike{animation:none;opacity:0}
}
`;
const STYLE_ID = "pbr-effects-style";

/* ------------------------------------------------------------------ factory */

export function createRadioEffects({
  container = null,
  environment = null,
  voicePreset = "calm-male",
} = {}) {
  const isBrowser = typeof window !== "undefined" && typeof document !== "undefined";
  const host = resolveHost(container);

  let preset = normalizeVoicePreset(voicePreset) || "calm-male";
  let scape = null; // null: the effects are off (no mission running)
  let destroyed = false;
  let audio = null;
  let overlay = null;
  let cachedVoices = [];
  let activeSource = null;
  let speechTimer = null;
  let bgVolume = readVolume();
  const timers = new Set();

  if (isBrowser && window.speechSynthesis) {
    refreshVoices();
    window.speechSynthesis.addEventListener?.("voiceschanged", refreshVoices);
  }
  if (isBrowser) document.addEventListener("visibilitychange", onVisibility);

  /* -------------------------------------------------------------- timers */

  function later(fn, ms) {
    const id = setTimeout(
      () => {
        timers.delete(id);
        if (!destroyed) {
          try {
            fn();
          } catch (err) {
            // An effect must never break the call site, but it must not fail silently.
            console.warn("[effects]", err);
          }
        }
      },
      Math.max(0, ms),
    );
    timers.add(id);
    return id;
  }

  function wait(ms) {
    return new Promise((resolve) => later(() => resolve(true), ms));
  }

  function clearTimers() {
    for (const id of timers) clearTimeout(id);
    timers.clear();
  }

  function readVolume() {
    try {
      const v = Number(localStorage.getItem("pb-bg"));
      return Number.isFinite(v) && localStorage.getItem("pb-bg") !== null
        ? clamp(v, 0, 1)
        : 0.8;
    } catch {
      return 0.8;
    }
  }

  function onVisibility() {
    if (!audio) return;
    if (document.hidden) audio.ctx.suspend?.().catch(() => {});
    else if (scape) audio.ctx.resume?.().catch(() => {});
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
    const list = cachedVoices.length
      ? cachedVoices
      : window.speechSynthesis?.getVoices?.() || [];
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

  function ensureOverlay() {
    if (!host || !isBrowser) return null;
    if (overlay) return overlay;
    if (!document.getElementById(STYLE_ID)) {
      const style = document.createElement("style");
      style.id = STYLE_ID;
      style.textContent = CSS;
      (document.head || document.documentElement).appendChild(style);
    }
    const el = document.createElement("div");
    el.className = "pbr-fx";
    el.dataset.state = "idle";
    el.setAttribute("aria-hidden", "true");
    const rain = document.createElement("div");
    rain.className = "pbr-rain";
    for (let i = 0; i < 26; i++) {
      const drop = document.createElement("i");
      const r = Math.random();
      drop.style.left = `${(r * 100).toFixed(2)}%`;
      drop.style.height = `${(11 + r * 12).toFixed(2)}%`;
      drop.style.opacity = `${(0.14 + r * 0.3).toFixed(2)}`;
      drop.style.animationDuration = `${(0.7 + r * 0.7).toFixed(2)}s`;
      drop.style.animationDelay = `${(-r * 2).toFixed(2)}s`;
      rain.appendChild(drop);
    }
    const fire = document.createElement("div");
    fire.className = "pbr-fire";
    const flash = document.createElement("div");
    flash.className = "pbr-flash";
    const bolt = document.createElement("div");
    bolt.className = "pbr-bolt";
    el.append(rain, fire, flash, bolt);
    host.appendChild(el);
    overlay = { el, rain, fire, flash, bolt };
    return overlay;
  }

  function renderOverlay() {
    const rainOn = Boolean(
      scape?.ambience.some((b) => b.sound === "rain" || b.sound === "heavy-rain"),
    );
    const fireOn = Boolean(scape?.ambience.some((b) => b.sound === "fire"));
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

  function pulse(kind) {
    const o = ensureOverlay();
    if (!o) return;
    const node = kind === "bolt" ? o.bolt : o.flash;
    const cls = kind === "bolt" ? "pbr-strike" : "pbr-boom";
    o.el.dataset.state = "on";
    node.classList.remove(cls);
    void node.offsetWidth;
    node.classList.add(cls);
    later(() => {
      node.classList.remove(cls);
      renderOverlay();
    }, 1000);
  }

  /* -------------------------------------------------------------- audio graph */

  function ensureAudio() {
    if (!isBrowser || destroyed) return null;
    if (audio) {
      if (audio.ctx.state === "suspended" && !document.hidden)
        audio.ctx.resume().catch(() => {});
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

    const bg = ctx.createGain();
    bg.gain.value = bgVolume;
    bg.connect(master);

    /* Speech chain. Net sounds join it after speechIn, so they share its sound. */
    const speechIn = ctx.createGain();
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
    const fadeGain = ctx.createGain();
    const stutterGain = ctx.createGain();
    speechIn.connect(speechHp);
    speechHp
      .connect(speechLp)
      .connect(shaper)
      .connect(radioGain)
      .connect(fadeGain)
      .connect(stutterGain)
      .connect(master);

    const netBg = ctx.createGain();
    netBg.gain.value = bgVolume;
    const netGate = ctx.createGain();
    netGate.gain.value = 0;
    netBg.connect(netGate).connect(speechHp);

    /* Channel hiss: a quiet bed while idle, louder while receiving. */
    const hissSrc = ctx.createBufferSource();
    hissSrc.buffer = noise;
    hissSrc.loop = true;
    const hissBp = ctx.createBiquadFilter();
    hissBp.type = "bandpass";
    hissBp.frequency.value = 1400;
    hissBp.Q.value = 0.6;
    const idleHiss = ctx.createGain();
    idleHiss.gain.value = 0;
    const rxHiss = ctx.createGain();
    rxHiss.gain.value = 0;
    hissSrc.connect(hissBp);
    hissBp.connect(idleHiss).connect(master);
    hissBp.connect(rxHiss).connect(master);
    hissSrc.start();

    audio = {
      ctx,
      master,
      noise,
      brown,
      bg,
      netBg,
      netGate,
      speechIn,
      speechHp,
      speechLp,
      radioGain,
      fadeGain,
      stutterGain,
      idleHiss,
      rxHiss,
      hissSrc,
      beds: [],
      loops: [],
    };
    return audio;
  }

  function setTarget(param, value, seconds = 0.3) {
    if (!audio) return;
    const now = audio.ctx.currentTime;
    try {
      param.cancelScheduledValues(now);
      param.setTargetAtTime(value, now, Math.max(0.01, seconds / 3));
    } catch {
      /* detached during teardown */
    }
  }

  const strength01 = () => ((scape?.radio.strength ?? 5) - 1) / 4;

  function idleHissLevel() {
    if (!scape) return 0;
    const r = scape.radio;
    const base = r.analog ? 0.004 : 0;
    const stat = { none: 0, light: 0.012, heavy: 0.03 }[r.static];
    return base + stat + (1 - strength01()) * 0.012;
  }

  function rxHissLevel() {
    if (!scape) return 0;
    const r = scape.radio;
    const base = r.analog ? 0.018 : 0;
    const stat = { none: 0, light: 0.045, heavy: 0.1 }[r.static];
    return Math.min(0.3, base + stat + (1 - strength01()) * 0.12);
  }

  function applyChannel() {
    const a = audio;
    if (!a) return;
    const s = strength01();
    setTarget(a.speechHp.frequency, 300 + (1 - s) * 550, 0.4);
    setTarget(a.speechLp.frequency, 2900 - (1 - s) * 1400, 0.4);
    setTarget(a.radioGain.gain, 0.62 + 0.38 * s, 0.4);
    setTarget(a.idleHiss.gain, idleHissLevel(), 0.6);
  }

  /* ---------------------------------------------------------------- beds */

  function busFor(on) {
    return on === "net" ? audio.netBg : audio.bg;
  }

  function loopSource(buffer) {
    const src = audio.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.loopStart = Math.random();
    return src;
  }

  function filter(type, frequency, q = 0.7) {
    const f = audio.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = frequency;
    f.Q.value = q;
    return f;
  }

  /** Each bed returns its output gain, its sources and an optional timer to stop. */
  const BED_BUILDERS = {
    rain(out, level) {
      const src = loopSource(audio.noise);
      src
        .connect(filter("highpass", 700, 0.5))
        .connect(filter("lowpass", 7200, 0.4))
        .connect(out);
      out.gain.value = 0.12 * level;
      return [src];
    },
    "heavy-rain"(out, level) {
      const hiss = loopSource(audio.noise);
      hiss
        .connect(filter("highpass", 400, 0.5))
        .connect(filter("lowpass", 9000, 0.4))
        .connect(out);
      const roar = loopSource(audio.brown);
      const roarGain = audio.ctx.createGain();
      roarGain.gain.value = 0.5;
      roar.connect(filter("lowpass", 260)).connect(roarGain).connect(out);
      out.gain.value = 0.2 * level;
      return [hiss, roar];
    },
    wind(out, level, bed) {
      const src = loopSource(audio.brown);
      const bp = filter("bandpass", 480, 0.8);
      src.connect(bp).connect(out);
      out.gain.value = 0.08 * level;
      // Gusts: wander the level and the pitch of the wind every few seconds.
      const gust = () => {
        if (!audio || bed.stopped) return;
        setTarget(out.gain, rand(0.04, 0.18) * level, rand(1.5, 3.5));
        setTarget(bp.frequency, rand(280, 950), rand(2, 4));
        bed.timer = later(gust, rand(2200, 5200));
      };
      gust();
      return [src];
    },
    fire(out, level, bed) {
      const src = loopSource(audio.brown);
      src.connect(filter("highpass", 55)).connect(filter("lowpass", 480)).connect(out);
      out.gain.value = 0.09 * level;
      const crackle = () => {
        if (!audio || bed.stopped) return;
        if (Math.random() < 0.72) {
          burst(
            out,
            audio.ctx.currentTime,
            rand(0.02, 0.07),
            rand(0.15, 0.45),
            rand(900, 3100),
            2.4,
          );
        }
        bed.timer = later(crackle, 170);
      };
      crackle();
      return [src];
    },
    engine(out, level) {
      const ctx = audio.ctx;
      const lp = filter("lowpass", 260, 0.9);
      const sources = [];
      for (const [freq, gain] of [
        [34, 1],
        [68, 0.5],
        [102, 0.2],
      ]) {
        const osc = ctx.createOscillator();
        osc.type = "sawtooth";
        osc.frequency.value = freq;
        const g = ctx.createGain();
        g.gain.value = gain;
        osc.connect(g).connect(lp);
        sources.push(osc);
      }
      const wobble = ctx.createOscillator();
      wobble.frequency.value = 0.7;
      const depth = ctx.createGain();
      depth.gain.value = 1.2;
      wobble.connect(depth);
      for (const osc of sources) depth.connect(osc.frequency);
      sources.push(wobble);
      const rumble = loopSource(audio.brown);
      rumble.connect(filter("lowpass", 180)).connect(lp);
      sources.push(rumble);
      lp.connect(out);
      out.gain.value = 0.06 * level;
      return sources;
    },
    rotor(out, level) {
      const ctx = audio.ctx;
      const src = loopSource(audio.brown);
      const am = ctx.createGain();
      am.gain.value = 0.25;
      src.connect(filter("lowpass", 650)).connect(am).connect(out);
      // Blade slap: amplitude modulation at the rotor's beat.
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 5.3;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 0.22;
      lfo.connect(lfoGain).connect(am.gain);
      out.gain.value = 0.32 * level;
      return [src, lfo];
    },
  };

  function startBeds() {
    stopBeds();
    for (const b of scape.ambience) {
      const build = BED_BUILDERS[b.sound];
      if (!build) continue;
      const out = audio.ctx.createGain();
      out.connect(busFor(b.on));
      const bed = { out, sources: [], timer: null, stopped: false };
      bed.sources = build(out, b.level, bed);
      for (const src of bed.sources) src.start();
      audio.beds.push(bed);
    }
  }

  function stopBeds() {
    if (!audio) return;
    for (const bed of audio.beds) {
      bed.stopped = true;
      if (bed.timer) clearTimeout(bed.timer);
      setTarget(bed.out.gain, 0, 0.5);
      const t = audio.ctx.currentTime + 0.8;
      for (const src of bed.sources) {
        try {
          src.stop(t);
        } catch {
          /* already stopped */
        }
      }
    }
    audio.beds = [];
  }

  /* -------------------------------------------------------------- one-shots */

  /** A filtered noise transient. */
  function burst(
    dest,
    start,
    duration,
    gainValue,
    band,
    q = 1,
    type = "bandpass",
    buffer,
  ) {
    const ctx = audio.ctx;
    const src = ctx.createBufferSource();
    src.buffer = buffer || audio.noise;
    src.loopStart = 0;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(band, start);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gainValue), start + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    src.connect(f).connect(g).connect(dest);
    src.start(start, Math.random() * 1.5);
    src.stop(start + duration + 0.05);
  }

  /** A falling sine: the body of a shot or a blast. */
  function thump(dest, start, from, to, duration, gainValue) {
    const ctx = audio.ctx;
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(from, start);
    osc.frequency.exponentialRampToValueAtTime(to, start + duration);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gainValue), start + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(g).connect(dest);
    osc.start(start);
    osc.stop(start + duration + 0.05);
  }

  /** The output a single event writes into: distance shapes level and tone. */
  function eventOut(ev) {
    const d = DISTANCE[ev.distance] || DISTANCE.mid;
    const lp = filter("lowpass", d.cutoff, 0.5);
    const g = audio.ctx.createGain();
    g.gain.value = d.gain * ev.level;
    lp.connect(g).connect(busFor(ev.on));
    later(() => {
      try {
        lp.disconnect();
        g.disconnect();
      } catch {
        /* already gone */
      }
    }, 9000);
    return { dest: lp, d };
  }

  function shot(dest, t, d, scale = 1) {
    burst(dest, t, 0.09, 0.5 * scale, 1800, 0.8);
    thump(dest, t, 120, 48, 0.09, 0.32 * scale);
    // Distance adds the slap back off the treeline.
    burst(dest, t + 0.26, 0.14, 0.5 * d.echo * scale, 1300, 0.7);
    if (d.echo > 0.3) burst(dest, t + 0.62, 0.2, 0.25 * d.echo * scale, 900, 0.6);
  }

  function boom(dest, t, scale, d) {
    thump(dest, t, 72, 27, 1.1, 0.42 * scale);
    burst(dest, t, 0.75, 0.27 * scale, 700, 0.5, "lowpass");
    if (d && d.echo > 0.3) thump(dest, t + 0.5, 50, 25, 1.4, 0.12 * scale);
  }

  const EVENT_PLAYERS = {
    gunfire(ev) {
      const { dest, d } = eventOut(ev);
      let t = audio.ctx.currentTime + 0.02;
      const n = 1 + Math.floor(Math.random() * 3);
      for (let i = 0; i < n; i++) {
        shot(dest, t, d, rand(0.8, 1.1));
        t += rand(0.35, 1.1);
      }
    },
    burst(ev) {
      const { dest, d } = eventOut(ev);
      let t = audio.ctx.currentTime + 0.02;
      const n = 5 + Math.floor(Math.random() * 7);
      for (let i = 0; i < n; i++) {
        shot(dest, t, d, rand(0.7, 1));
        t += 0.085 + rand(-0.008, 0.008);
      }
    },
    suppressed(ev) {
      const { dest } = eventOut(ev);
      let t = audio.ctx.currentTime + 0.02;
      const n = 1 + Math.floor(Math.random() * 3);
      for (let i = 0; i < n; i++) {
        // A muffled pop, then the bolt cycling.
        burst(dest, t, 0.05, 0.32, 700, 0.6, "lowpass");
        thump(dest, t, 170, 80, 0.04, 0.2);
        burst(dest, t + 0.05, 0.006, 0.12, 3800, 0.9, "highpass");
        burst(dest, t + 0.09, 0.005, 0.07, 3200, 0.9, "highpass");
        t += rand(0.35, 0.8);
      }
    },
    artillery(ev) {
      const { dest, d } = eventOut(ev);
      const t = audio.ctx.currentTime + 0.02;
      boom(dest, t, rand(0.7, 1), d);
      if (ev.distance !== "distant" && ev.on === "local") pulse("flash");
    },
    mortar(ev) {
      const { dest, d } = eventOut(ev);
      const t = audio.ctx.currentTime + 0.02;
      if (ev.distance !== "distant") {
        const osc = audio.ctx.createOscillator();
        osc.type = "sine";
        osc.frequency.setValueAtTime(1400, t);
        osc.frequency.exponentialRampToValueAtTime(560, t + 1.3);
        const g = audio.ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.035, t + 0.3);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 1.32);
        osc.connect(g).connect(dest);
        osc.start(t);
        osc.stop(t + 1.4);
      }
      boom(dest, t + 1.35, 0.7, d);
      if (ev.distance === "near" && ev.on === "local") later(() => pulse("flash"), 1350);
    },
    explosion(ev) {
      const { dest, d } = eventOut(ev);
      const t = audio.ctx.currentTime + 0.02;
      boom(dest, t, 1, d);
      burst(dest, t, 0.4, 0.35, 2400, 0.4);
      for (let i = 0; i < 6; i++)
        burst(dest, t + rand(0.3, 1.4), rand(0.02, 0.06), 0.05, rand(1500, 4000), 2);
      if (ev.on === "local") pulse("flash");
    },
    thunder(ev) {
      const { dest, d } = eventOut(ev);
      const t = audio.ctx.currentTime + 0.05;
      if (ev.on === "local") pulse("bolt");
      const delay = ev.distance === "near" ? 0.1 : ev.distance === "mid" ? 1.2 : 3;
      if (ev.distance === "near") burst(dest, t, 0.05, 0.3, 1800, 0.6, "highpass");
      const src = audio.ctx.createBufferSource();
      src.buffer = audio.brown;
      src.loop = true;
      const lp = audio.ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(220, t + delay);
      lp.frequency.exponentialRampToValueAtTime(80, t + delay + 4.5);
      const g = audio.ctx.createGain();
      const peak = 0.45 * (d.gain + 0.3);
      g.gain.setValueAtTime(0.0001, t + delay);
      g.gain.exponentialRampToValueAtTime(peak, t + delay + 0.35);
      g.gain.exponentialRampToValueAtTime(peak * 0.4, t + delay + 1.4);
      g.gain.exponentialRampToValueAtTime(peak * 0.7, t + delay + 2);
      g.gain.exponentialRampToValueAtTime(0.0001, t + delay + 5);
      src.connect(lp).connect(g).connect(dest);
      src.start(t + delay);
      src.stop(t + delay + 5.2);
    },
  };

  function playEvent(ev) {
    if (!audio || document.hidden) return;
    EVENT_PLAYERS[ev.sound]?.(ev);
  }

  /** Local events recur on their own clock; net events wait for a transmission. */
  function startLoops() {
    stopLoops();
    for (const ev of scape.events) {
      if (ev.on === "net") continue;
      const loop = { stopped: false, timer: null };
      const tick = () => {
        if (loop.stopped || !audio) return;
        playEvent(ev);
        loop.timer = later(tick, rand(ev.every[0], ev.every[1]) * 1000);
      };
      // First one comes early so the scene is established, not after a minute.
      loop.timer = later(tick, rand(2, Math.min(10, ev.every[0])) * 1000);
      audio.loops.push(loop);
    }
    if (scape.radio.analog) {
      const loop = { stopped: false, timer: null };
      const tick = () => {
        if (loop.stopped || !audio) return;
        if (!document.hidden) {
          burst(audio.master, audio.ctx.currentTime, 0.006, 0.02, rand(1800, 3200), 1.5);
        }
        loop.timer = later(tick, rand(5000, 14000));
      };
      loop.timer = later(tick, rand(3000, 8000));
      audio.loops.push(loop);
    }
  }

  function stopLoops() {
    if (!audio) return;
    for (const loop of audio.loops) {
      loop.stopped = true;
      if (loop.timer) clearTimeout(loop.timer);
    }
    audio.loops = [];
  }

  /* -------------------------------------------------------------- environment */

  function setEnvironment(next) {
    if (destroyed) return null;
    if (next === null || next === undefined) {
      scape = null;
      renderOverlay();
      if (audio) {
        stopLoops();
        stopBeds();
        setTarget(audio.idleHiss.gain, 0, 0.3);
      }
      return null;
    }
    scape = resolveSoundscape(next.soundscape ? next.soundscape : next);
    renderOverlay();
    const a = ensureAudio();
    if (!a) return scape;
    applyChannel();
    startBeds();
    startLoops();
    return scape;
  }

  function setBackgroundVolume(value) {
    bgVolume = clamp(Number(value) || 0, 0, 1);
    try {
      localStorage.setItem("pb-bg", String(bgVolume));
    } catch {
      /* storage may be blocked */
    }
    if (audio) {
      setTarget(audio.bg.gain, bgVolume, 0.15);
      setTarget(audio.netBg.gain, bgVolume, 0.15);
    }
  }

  /* -------------------------------------------------------------- transmission */

  /** Everything a received transmission does to the channel, scheduled up front. */
  function scheduleTransmission(a, start, duration, text, presetId) {
    const r = scape?.radio || {
      analog: true,
      stutter: "none",
      static: "none",
      fading: false,
      strength: 5,
    };
    const end = start + Math.max(0.2, duration);
    const rnd = mulberry32(hashString(`${presetId}:${text}`) + r.strength * 997);

    // Squelch: the carrier opens with a short rush and closes with a tail.
    if (r.analog) {
      burst(a.master, start - 0.03, 0.07, 0.09, 2200, 1.1);
      burst(a.master, end + 0.02, 0.12, 0.06, 900, 1.1);
    }

    const hiss = rxHissLevel();
    if (hiss > 0.001) {
      const g = a.rxHiss.gain;
      g.cancelScheduledValues(start);
      g.setValueAtTime(0.0001, start);
      g.linearRampToValueAtTime(hiss, start + 0.08);
      g.setValueAtTime(hiss, Math.max(start + 0.1, end - 0.2));
      g.linearRampToValueAtTime(0.0001, end + 0.05);
    }

    // The far station's surroundings come through only while it transmits.
    const gate = a.netGate.gain;
    gate.cancelScheduledValues(start);
    gate.setValueAtTime(0, start);
    gate.linearRampToValueAtTime(1, start + 0.06);
    gate.setValueAtTime(1, end);
    gate.linearRampToValueAtTime(0, end + 0.08);
    for (const ev of scape?.events || []) {
      if (ev.on !== "net" || rnd() > NET_CHANCE(ev.every)) continue;
      const at = rnd() * Math.max(0.2, duration - 1);
      later(() => playEvent(ev), (start - a.ctx.currentTime + at) * 1000);
    }

    // Fading: the signal swells and sinks, and the hiss rises as it sinks.
    const fade = a.fadeGain.gain;
    fade.cancelScheduledValues(start);
    fade.setValueAtTime(1, start);
    if (r.fading) {
      for (let t = start + 0.3; t < end; t += 0.25 + rnd() * 0.35) {
        fade.linearRampToValueAtTime(0.3 + rnd() * 0.7, t);
      }
    }
    fade.linearRampToValueAtTime(1, end + 0.05);

    // Stutter: the analog channel drops now and then; heavy stutter often.
    const g = a.stutterGain.gain;
    g.cancelScheduledValues(start);
    g.setValueAtTime(1, start);
    const drops =
      r.stutter === "heavy"
        ? Math.max(1, Math.min(4, Math.round(duration / 2)))
        : r.stutter === "light"
          ? Math.round(duration / 4) + (rnd() < 0.5 ? 1 : 0)
          : r.analog && rnd() < 0.45
            ? 1
            : 0;
    if (duration > 0.8) {
      for (let i = 0; i < drops; i++) {
        const at = start + 0.25 + rnd() * Math.max(0.15, duration - 0.6);
        const heavy = r.stutter === "heavy";
        const len = heavy ? 0.04 + rnd() * 0.06 : 0.015 + rnd() * 0.02;
        const depth = heavy ? 0.05 : 0.3;
        g.setValueAtTime(1, at);
        g.linearRampToValueAtTime(depth, at + 0.008);
        g.setValueAtTime(depth, at + len);
        g.linearRampToValueAtTime(1, at + len + 0.02);
        burst(a.master, at + len * 0.4, 0.02, heavy ? 0.05 : 0.02, 1150 + rnd() * 900, 2);
      }
    }
    g.setValueAtTime(1, end + 0.1);
  }

  function endTransmission(a) {
    if (!a || destroyed) return;
    const now = a.ctx.currentTime;
    try {
      for (const p of [a.stutterGain.gain, a.fadeGain.gain]) {
        p.cancelScheduledValues(now);
        p.setValueAtTime(1, now);
      }
      a.rxHiss.gain.cancelScheduledValues(now);
      a.rxHiss.gain.setTargetAtTime(0.0001, now, 0.05);
      a.netGate.gain.cancelScheduledValues(now);
      a.netGate.gain.setTargetAtTime(0, now, 0.03);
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
    const start = a.ctx.currentTime + 0.08;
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
    await wait(160); // let the squelch tail finish
    endTransmission(a);
    return true;
  }

  function browserSpeak(text, presetId) {
    return new Promise((resolve) => {
      const synth = window.speechSynthesis;
      const Utterance = window.SpeechSynthesisUtterance;
      if (!synth || !Utterance) return resolve(false);
      const cfg = VOICE_PRESETS[presetId] || VOICE_PRESETS["field-radio"];
      const utterance = new Utterance(text);
      const voice = pickBrowserVoice(presetId);
      utterance.voice = voice || null;
      utterance.lang = voice?.lang || "en-US";
      utterance.rate = cfg.rate;
      utterance.pitch = cfg.pitch;
      utterance.volume = cfg.volume;
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        if (speechTimer) clearTimeout(speechTimer);
        speechTimer = null;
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
    try {
      window.speechSynthesis?.cancel();
    } catch {
      /* nothing queued */
    }
    if (speechTimer) clearTimeout(speechTimer);
    speechTimer = null;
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
    return typeof AudioBuffer !== "undefined" && value instanceof AudioBuffer;
  }

  /**
   * Speak one transmission through the radio: server audio when given, the
   * browser voice otherwise.
   */
  async function speakWithEffects(input, extra = {}) {
    if (destroyed) return false;
    const opts =
      input && typeof input === "object" && !isMedia(input)
        ? { ...input, ...extra }
        : { text: input, ...extra };
    const text = String(opts.text ?? opts.say ?? "").trim();
    const media = opts.audio ?? (isMedia(input) ? input : null);
    const presetId = normalizeVoicePreset(opts.voicePreset ?? opts.preset) || preset;

    stopCurrent();
    const a = ensureAudio();
    if (media) {
      try {
        return await playThroughChain(media, text, presetId);
      } catch {
        // Bad or unsupported audio: use the local voice rather than drop it.
      }
    }
    if (!text) return false;
    if (a) {
      const estimate = Math.max(1.4, Math.min(45, text.length * 0.078));
      scheduleTransmission(a, a.ctx.currentTime + 0.05, estimate, text, presetId);
    }
    try {
      return await browserSpeak(text, presetId);
    } finally {
      endTransmission(a);
    }
  }

  /* -------------------------------------------------------------- preview */

  /**
   * Play a short sample of an environment: the beds, one of each event, and
   * one burst of received static so the channel can be heard. Restores the
   * previous environment when done. Used by the briefing's "Play sample".
   */
  async function preview(environment, seconds = 9) {
    if (destroyed) return false;
    const previous = scape;
    const sample = setEnvironment(environment);
    const a = audio;
    if (!a || !sample) return false;
    stopLoops(); // the sample plays each event once instead of on its clock
    const events = sample.events;
    events.forEach((ev, i) => {
      later(
        () => {
          if (ev.on === "net") {
            const t = a.ctx.currentTime;
            a.netGate.gain.cancelScheduledValues(t);
            a.netGate.gain.setValueAtTime(1, t);
            a.netGate.gain.setValueAtTime(1, t + 2.5);
            a.netGate.gain.linearRampToValueAtTime(0, t + 2.6);
          }
          playEvent(ev);
        },
        600 + i * Math.max(1200, ((seconds - 2) * 1000) / Math.max(1, events.length)),
      );
    });
    // A two-second empty transmission: squelch, hiss, fading and drops.
    later(
      () => scheduleTransmission(a, a.ctx.currentTime + 0.05, 2, "sample", preset),
      300,
    );
    await wait(seconds * 1000);
    endTransmission(a);
    setEnvironment(previous ? { soundscape: previous } : null);
    return true;
  }

  /** Back-compat: play a named cue once. */
  function playEffect(name) {
    if (destroyed || !ensureAudio()) return Promise.resolve(false);
    const id = String(name || "").toLowerCase();
    const ev = {
      sound: id === "bombs" ? "artillery" : id,
      distance: "mid",
      level: 1,
      on: "local",
      every: [10, 20],
    };
    if (EVENT_PLAYERS[ev.sound]) {
      playEvent(ev);
      return wait(1500);
    }
    if (id === "stutters" || id === "radio-strength") {
      scheduleTransmission(audio, audio.ctx.currentTime + 0.05, 1.5, id, preset);
      return wait(1700).then(() => (endTransmission(audio), true));
    }
    return Promise.resolve(false);
  }

  /* -------------------------------------------------------------- teardown */

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    stopCurrent();
    clearTimers();
    if (isBrowser) {
      document.removeEventListener("visibilitychange", onVisibility);
      window.speechSynthesis?.removeEventListener?.("voiceschanged", refreshVoices);
    }
    if (audio) {
      stopLoops();
      stopBeds();
      try {
        audio.hissSrc.stop();
        audio.ctx.close();
      } catch {
        /* already closed */
      }
      audio = null;
    }
    overlay?.el.remove();
    overlay = null;
  }

  if (environment) setEnvironment(environment);

  /**
   * Create and resume the audio context. Call it inside a tap: iPhone keeps a
   * context created anywhere else silent.
   */
  function unlock() {
    return Boolean(ensureAudio());
  }

  return {
    unlock,
    setEnvironment,
    setBackgroundVolume,
    preview,
    playEffect,
    speakWithEffects,
    destroy,
    get soundscape() {
      return scape;
    },
    isQuiet: () => !scape || isDefaultSoundscape(scape),
  };
}

/* ------------------------------------------------------------------ singleton */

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

export const unlock = () => getRadioEffects().unlock();
export const setEnvironment = (environment) =>
  getRadioEffects().setEnvironment(environment);
export const setBackgroundVolume = (value) =>
  getRadioEffects().setBackgroundVolume(value);
export const preview = (environment, seconds) =>
  getRadioEffects().preview(environment, seconds);
export const playEffect = (name) => getRadioEffects().playEffect(name);
export const speakWithEffects = (input, options = {}) =>
  getRadioEffects().speakWithEffects(input, options);

export function destroyRadioEffects() {
  if (defaultEffects) {
    defaultEffects.destroy();
    defaultEffects = null;
  }
}

export const destroy = destroyRadioEffects;
export default createRadioEffects;
