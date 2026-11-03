import { MissionMap } from "./map.js";

const $ = (id) => document.getElementById(id);

const NATO = [
  "ALPHA",
  "BRAVO",
  "CHARLIE",
  "DELTA",
  "ECHO",
  "FOXTROT",
  "GOLF",
  "HOTEL",
  "INDIA",
  "JULIETT",
  "KILO",
  "LIMA",
  "MIKE",
  "NOVEMBER",
  "OSCAR",
  "PAPA",
  "QUEBEC",
  "ROMEO",
  "SIERRA",
  "TANGO",
  "UNIFORM",
  "VICTOR",
  "WHISKEY",
  "XRAY",
  "YANKEE",
  "ZULU",
];
const DIGITS = [
  "ZERO",
  "WUN",
  "TOO",
  "TREE",
  "FOWER",
  "FIFE",
  "SIX",
  "SEVEN",
  "AIT",
  "NINER",
];

const ALIASES = {
  ALFA: "ALPHA",
  JULIET: "JULIETT",
  "X-RAY": "XRAY",
  WHISKY: "WHISKEY",
  ONE: "WUN",
  TWO: "TOO",
  THREE: "TREE",
  FOUR: "FOWER",
  FIVE: "FIFE",
  EIGHT: "AIT",
  NINE: "NINER",
  OH: "ZERO",
};

const DEFAULT_CALLSIGN = "ALPHA WUN WUN";

const VOICE_PRESETS = [
  { id: "calm-male", label: "Calm male", desc: "Steady, unhurried net controller." },
  {
    id: "tense-female",
    label: "Tense female",
    desc: "Clipped and urgent, as under contact.",
  },
  {
    id: "field-radio",
    label: "Field radio",
    desc: "Close-miked, tired and slightly muffled.",
  },
  {
    id: "drill-instructor",
    label: "Drill instructor",
    desc: "Loud, exacting, no patience for sloppy procedure.",
  },
];

const MODE_META = {
  standard: {
    label: "STANDARD",
    tag: "RUN AS BRIEFED",
    desc: "The operator expects the radio procedure from the briefing. No prompts or model answers.",
  },
  tutorial: {
    label: "TUTORIAL",
    tag: "GUIDED",
    desc: "Every operator message is explained before you answer, with a hint and a model reply.",
  },
  master: {
    label: "MASTER",
    tag: "STRICT FORMAT",
    desc: "Callsign, proword and readback must be exact. Any format miss restarts the mission.",
  },
};

/**
 * Preview conversion only. The server re-parses and validates on save, so this
 * can stay forgiving: it exists so the player sees what their initials sound
 * like before committing.
 */
function previewCallsign(raw) {
  const words = new Set([...NATO, ...DIGITS]);
  const out = [];
  for (const token of String(raw).toUpperCase().split(/\s+/).filter(Boolean)) {
    const t = ALIASES[token] || token;
    if (words.has(t)) {
      out.push(t);
    } else if (/^[A-Z]{1,4}$/.test(t)) {
      for (const ch of t) out.push(NATO[ch.charCodeAt(0) - 65]);
    } else if (/^\d{1,3}$/.test(t)) {
      for (const ch of t) out.push(DIGITS[Number(ch)]);
    } else {
      return { ok: false, error: `Cannot read "${token}"` };
    }
  }
  if (!out.length) return { ok: false, error: "Enter a callsign" };
  if (out.length > 6) return { ok: false, error: "Six words maximum" };
  return { ok: true, value: out.join(" ") };
}

const state = {
  callsign: localStorage.getItem("pb-callsign") || DEFAULT_CALLSIGN,
  categories: [],
  missions: [],
  mission: null,
  mode: "standard",
  voicePreset: localStorage.getItem("pb.voicePreset") || "calm-male",
  sessionId: null,
  busy: false,
  transmitting: false,
  micReady: false,
  stream: null,
  preparing: false,
  packet: null,
  tutorialStep: null,
  tutorialIndex: 0,
  tutorialFeedback: null,
  dashboardOpen: false,
  environment: null,
  lastDebrief: null,
  masterFailure: null,
  masterMistakes: [],
  restartRequired: false,
  locked: false,
};

let ctx = null;
let capture = null;
let pcm = [];
let playChain = null;
let noiseNode = null;
let map = null;
let recognizer = null;
let heard = "";
let effectsLoad = null;
let effectsModule = null;

const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );

const pad = (n) => String(n).padStart(2, "0");

async function readJson(res) {
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { error: text.slice(0, 200) };
  }
}

function humanizeKey(key) {
  const text = String(key || "")
    .replace(/[._-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "";
}

/* --------------------------------------------------------- mission shape */

function normalizeEnvironment(env = {}) {
  const source = env && typeof env === "object" ? env : {};
  const radio = source.radio && typeof source.radio === "object" ? source.radio : {};
  const raw = Number(radio.strength);
  const strength = Number.isFinite(raw)
    ? Math.max(0, Math.min(5, Math.round(raw <= 1 ? raw * 5 : raw)))
    : 5;

  return {
    ...source,
    weather: source.weather === "rain" ? "rain" : "clear",
    hazards: Array.isArray(source.hazards) ? source.hazards.map(String) : [],
    radio: {
      ...radio,
      strength,
      stutter: Boolean(radio.stutter),
      static: Boolean(radio.static),
    },
  };
}

function categoryLabel(id) {
  if (id === "starter") return "Starter missions";
  const text = String(id || "missions")
    .replace(/[._-]+/g, " ")
    .trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "Missions";
}

function adaptMission(raw, index) {
  const m = raw && typeof raw === "object" ? raw : {};
  const briefing = m.briefing && typeof m.briefing === "object" ? m.briefing : {};
  const legacy = m.base && typeof m.base === "object" ? m.base : {};
  const ai = legacy.stations?.ai || {};
  const modes = m.modes && typeof m.modes === "object" ? m.modes : {};
  const tutorial =
    modes.tutorial && typeof modes.tutorial === "object" ? modes.tutorial : {};
  const master = modes.master && typeof modes.master === "object" ? modes.master : {};
  const steps = Array.isArray(tutorial.steps) ? tutorial.steps : [];
  const expect = Array.isArray(briefing.expect)
    ? briefing.expect
    : Array.isArray(m.objectives)
      ? m.objectives
      : Array.isArray(legacy.objectives)
        ? legacy.objectives
        : [];
  const planSource = Array.isArray(m.missionPlan)
    ? m.missionPlan
    : expect.map((instruction, i) => ({
        id: `plan-${i + 1}`,
        instruction,
        checkpoint: i === 0,
      }));
  const variables =
    m.variables && typeof m.variables === "object" ? m.variables : m.packet?.intel || {};

  let examples = Array.isArray(briefing.radioExamples)
    ? briefing.radioExamples.slice()
    : [];
  if (!examples.length && m.exampleOpening) {
    examples = [
      {
        prompt: m.exampleOpening,
        reply: "(the operator answers on the net)",
        explain:
          "Open with the station you are calling, then THIS IS, then your own callsign.",
      },
    ];
  }

  const net = m.net || legacy.net || null;
  const mapPoint =
    m.map && Number.isFinite(Number(m.map.lat)) && Number.isFinite(Number(m.map.lng))
      ? { lat: Number(m.map.lat), lng: Number(m.map.lng) }
      : null;

  return {
    ...m,
    id: String(m.id || `mission-${index + 1}`),
    order: Number.isFinite(Number(m.order)) ? Number(m.order) : index + 1,
    category: m.category || "starter",
    title: String(m.title || "Untitled mission"),
    difficulty: m.difficulty || "training",
    location: m.location || "",
    briefing: {
      overview: String(
        briefing.overview ||
          m.brief ||
          m.summary ||
          "No briefing has been filed for this mission.",
      ),
      expect: expect.filter(Boolean).map(String),
      radioExamples: examples.filter(Boolean).map((ex) => ({
        prompt: String(ex.prompt || ""),
        reply: String(ex.reply || ""),
        explain: String(ex.explain || ""),
      })),
    },
    modes: {
      standard:
        modes.standard && typeof modes.standard === "object" ? modes.standard : {},
      tutorial: {
        enabled:
          tutorial.enabled === true || (tutorial.enabled !== false && steps.length > 0),
        steps: steps.filter(Boolean).map((s) => ({
          radioMessage: String(s.radioMessage || ""),
          expectedReply: String(s.expectedReply || ""),
          explanation: String(s.explanation || ""),
          hint: String(s.hint || ""),
        })),
      },
      master: {
        enabled:
          master.enabled === true ||
          (master.enabled !== false &&
            (Boolean(master.strictFormat) || master.restartOnFailure !== undefined)),
        strictFormat: String(master.strictFormat || "CALLSIGN + PROWORD + READBACK"),
        restartOnFailure: master.restartOnFailure !== false,
      },
    },
    variables,
    missionPlan: planSource.filter(Boolean).map((p, i) => ({
      id: String(p.id || `plan-${i + 1}`),
      instruction: String(p.instruction || ""),
      checkpoint: Boolean(p.checkpoint),
    })),
    environment: normalizeEnvironment(m.environment),
    voicePresets:
      Array.isArray(m.voicePresets) && m.voicePresets.length
        ? m.voicePresets.map(String)
        : VOICE_PRESETS.map((v) => v.id),
    map: mapPoint,
    operatorCallsign: String(m.operatorCallsign || ai.callsign || "CONTROL"),
    playerCallsign: String(m.playerCallsign || state.callsign),
    net: net
      ? { name: String(net.name || ""), channel: String(net.channel || "") }
      : null,
  };
}

function buildCategories(metaCategories, missions) {
  const meta = new Map(
    (Array.isArray(metaCategories) ? metaCategories : []).map((c) => [c.id, c]),
  );
  const groups = new Map();

  for (const mission of missions) {
    const id = mission.category || "starter";
    if (!groups.has(id)) {
      const source = meta.get(id) || {};
      const sourceMap = source.map || {};
      const hasPoint =
        Number.isFinite(Number(sourceMap.lat)) && Number.isFinite(Number(sourceMap.lng));
      groups.set(id, {
        id,
        label: source.label || categoryLabel(id),
        blurb: source.blurb || "",
        map: hasPoint
          ? {
              city: sourceMap.city || "",
              country: sourceMap.country || "",
              lat: Number(sourceMap.lat),
              lng: Number(sourceMap.lng),
            }
          : null,
        missions: [],
      });
    }
    groups.get(id).missions.push(mission);
  }

  const categories = [...groups.values()];

  // The existing SVG map renders one mission pack. The public catalogue is a
  // flat Mission[] with no category artwork, so when several category ids
  // arrive without metadata, fold them into one Riga pack instead of drawing
  // overlapping packs the map cannot focus.
  if (categories.length > 1 && !categories.some((cat) => cat.map)) {
    categories.length = 0;
    categories.push({
      id: "all",
      label: "RIGA MISSIONS",
      blurb: "Every mission currently loaded on the Riga net.",
      map: null,
      missions: missions.slice().sort((a, b) => a.order - b.order),
    });
  }

  for (const cat of categories) {
    if (!cat.map) {
      cat.map = { city: "Riga", country: "Latvia", lat: 56.9496, lng: 24.1052 };
    }
    cat.missions.forEach((mission, i) => {
      if (!mission.map) {
        // The map is the only way into a mission. If a pack has no coordinates
        // of its own, spread its missions around the pack instead of hiding them.
        const angle = (i / Math.max(cat.missions.length, 1)) * Math.PI * 2;
        mission.map = {
          lat: cat.map.lat + Math.sin(angle) * 0.032,
          lng: cat.map.lng + Math.cos(angle) * 0.046,
        };
      }
    });
  }

  return categories;
}

function normalizeMissionPayload(data) {
  let list = [];
  let metaCategories = [];

  if (Array.isArray(data)) {
    list = data;
  } else if (data && typeof data === "object") {
    if (Array.isArray(data.categories)) metaCategories = data.categories;
    if (Array.isArray(data.missions)) {
      list = data.missions;
    } else if (Array.isArray(data.categories)) {
      list = data.categories.flatMap((cat) =>
        (Array.isArray(cat.missions) ? cat.missions : []).map((m) => ({
          ...m,
          category: m.category || cat.id,
          map: m.map || cat.map || null,
        })),
      );
    }
  }

  const missions = list.map((m, i) => adaptMission(m, i));
  return {
    missions,
    categories: buildCategories(metaCategories, missions),
    callsign: data && !Array.isArray(data) ? data.callsign : null,
  };
}

/* ------------------------------------------------------------------ status */

function setLink(on) {
  $("linkText").textContent = on ? "ONLINE" : "OFFLINE";
  $("link")?.classList.toggle("off", !on);
}

function setRadioStatus(text, kind = "") {
  $("status").textContent = text;
  $("status").className = "status " + kind;
  $("led").className =
    "led" +
    (kind === "tx" ? " tx" : kind === "rx" ? " rx" : kind === "wait" ? " wait" : "");
}

function setLatency(t) {
  if (!t || (!t.stt && !t.llm)) return ($("latency").textContent = "");
  const bits = [];
  if (t.stt) bits.push(`STT ${(t.stt / 1000).toFixed(1)}s`);
  if (t.llm) bits.push(`NET ${(t.llm / 1000).toFixed(1)}s`);
  $("latency").textContent = bits.join(" · ");
}

/* ------------------------------------------------------- environment / FX */

function effectsApi() {
  if (window.PhoneticBuddyEffects) return window.PhoneticBuddyEffects;
  if (!effectsModule) return null;
  // effects.js exports named helpers and a factory as the default export.
  // Prefer the module namespace so setEnvironment()/playEffect() hit the
  // singleton, not the factory function.
  if (
    typeof effectsModule.setEnvironment === "function" ||
    typeof effectsModule.playEffect === "function"
  ) {
    return effectsModule;
  }
  return effectsModule.default || effectsModule;
}

function loadEffects() {
  if (!effectsLoad) {
    effectsLoad = import("./effects.js")
      .then((mod) => {
        effectsModule = mod;
        if (mod && !window.PhoneticBuddyEffects) {
          window.PhoneticBuddyEffects = mod;
        }
        return mod;
      })
      .catch(() => null);
  }
  return effectsLoad;
}

function applyEnvironment(env) {
  state.environment = normalizeEnvironment(env);
  renderEnvChip();

  const api = effectsApi();
  if (api && typeof api.setEnvironment === "function") {
    try {
      api.setEnvironment(state.environment);
    } catch (err) {
      console.warn("[effects] setEnvironment failed", err);
    }
  }
}

function playEffect(name) {
  if (!name) return;
  const api = effectsApi();
  if (!api || typeof api.playEffect !== "function") return;
  try {
    api.playEffect(String(name));
  } catch (err) {
    console.warn("[effects] playEffect failed", err);
  }
}

function effectsForTurn() {
  const env = state.environment;
  if (!env) return;

  // Ambient rain, fire and bombs are driven by setEnvironment(). These are
  // occasional one-shot cues layered on top, never required for the radio.
  if (env.radio.strength <= 2 && Math.random() < 0.22) playEffect("radio-strength");
  if (env.radio.stutter && Math.random() < 0.22) playEffect("stutters");
  if (env.hazards.length && Math.random() < 0.3) {
    playEffect(env.hazards[Math.floor(Math.random() * env.hazards.length)]);
  }
}

function environmentBits(env) {
  if (!env) return [];
  const bits = [];
  if (env.weather === "rain") bits.push("RAIN");
  for (const hazard of env.hazards) bits.push(String(hazard).toUpperCase());
  if (env.radio.static) bits.push("STATIC");
  if (env.radio.stutter) bits.push("STUTTER");
  if (env.radio.strength < 4) bits.push(`SIG ${env.radio.strength}/5`);
  return bits;
}

function renderEnvChip() {
  const chip = $("envChip");
  if (!chip) return;
  const bits = environmentBits(state.environment);
  chip.textContent = bits.join(" · ");
  chip.classList.toggle("hidden", !bits.length);
}

/* ------------------------------------------------------------------ modal */

function modal(title, bodyHtml, actions = [{ label: "CLOSE" }]) {
  $("modalTitle").textContent = title;
  $("modalBody").innerHTML = bodyHtml;

  // Fade the bottom edge only while there is more to scroll.
  const body = $("modalBody");
  const sync = () =>
    body.classList.toggle(
      "at-end",
      body.scrollHeight - body.scrollTop - body.clientHeight < 8,
    );
  body.onscroll = sync;
  requestAnimationFrame(sync);

  const host = $("modalActions");
  host.innerHTML = "";
  for (const a of actions) {
    const b = document.createElement("button");
    b.className = "btn" + (a.primary ? " primary" : "");
    b.textContent = a.label;
    b.onclick = () => {
      closeModal();
      a.onClick?.();
    };
    host.appendChild(b);
  }
  $("overlay").classList.remove("hidden");
}

function closeModal() {
  $("overlay").classList.add("hidden");
}

/* ------------------------------------------------------------------ audio */

async function initAudio() {
  if (ctx) {
    if (ctx.state === "suspended") await ctx.resume();
    return;
  }
  ctx = new (window.AudioContext || window.webkitAudioContext)();

  const hp = ctx.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.value = 320;
  hp.Q.value = 0.7;

  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 2750;
  lp.Q.value = 0.9;

  const shaper = ctx.createWaveShaper();
  const n = 1024;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = Math.tanh(x * 2.1);
  }
  shaper.curve = curve;
  shaper.oversample = "2x";

  const voice = ctx.createGain();
  voice.gain.value = Number(localStorage.getItem("pb-vol") || 0.85);

  hp.connect(lp);
  lp.connect(shaper);
  shaper.connect(voice);
  voice.connect(ctx.destination);

  playChain = { input: hp, voice };

  const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = nb.getChannelData(0);
  let last = 0;
  for (let i = 0; i < d.length; i++) {
    last = 0.85 * last + 0.15 * (Math.random() * 2 - 1);
    d[i] = last;
  }
  noiseNode = ctx.createBufferSource();
  noiseNode.buffer = nb;
  noiseNode.loop = true;

  const nf = ctx.createBiquadFilter();
  nf.type = "bandpass";
  nf.frequency.value = 1300;
  nf.Q.value = 0.5;

  const ng = ctx.createGain();
  ng.gain.value = 0;
  const noiseAmount = Number(localStorage.getItem("pb-noise") || 0.35) * 0.22;

  noiseNode.connect(nf);
  nf.connect(ng);
  ng.connect(ctx.destination);
  noiseNode.start();
  playChain.noiseGain = ng;
  playChain.noiseAmount = noiseAmount;
}

function squelch(kind = "open") {
  if (!ctx) return;
  const dur = 0.07;
  const b = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) {
    d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2.2);
  }
  const src = ctx.createBufferSource();
  src.buffer = b;
  const f = ctx.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.value = kind === "open" ? 2200 : 900;
  f.Q.value = 1.1;
  const g = ctx.createGain();
  g.gain.value = kind === "open" ? 0.3 : 0.18;
  src.connect(f);
  f.connect(g);
  g.connect(ctx.destination);
  src.start();
}

async function ensureMic() {
  if (state.micReady) return true;
  setRadioStatus("REQUESTING MIC", "wait");
  try {
    state.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
    });
    state.micReady = true;
    return true;
  } catch {
    setRadioStatus("NET OPEN");
    openDashboard();
    modal(
      "MICROPHONE BLOCKED",
      "The browser refused access. Allow the microphone for this site, or type transmissions from the instructions dashboard.",
      [
        { label: "TYPE INSTEAD", primary: true, onClick: () => $("typeToggle").click() },
        { label: "CLOSE" },
      ],
    );
    return false;
  }
}

function startCapture() {
  const src = ctx.createMediaStreamSource(state.stream);
  const proc = ctx.createScriptProcessor(4096, 1, 1);
  pcm = [];
  proc.onaudioprocess = (e) =>
    pcm.push(new Float32Array(e.inputBuffer.getChannelData(0)));
  const sink = ctx.createGain();
  sink.gain.value = 0;
  src.connect(proc);
  proc.connect(sink);
  sink.connect(ctx.destination);
  capture = { src, proc, sink };
}

function stopCapture() {
  if (!capture) return null;
  capture.proc.onaudioprocess = null;
  try {
    capture.src.disconnect();
    capture.proc.disconnect();
    capture.sink.disconnect();
  } catch {
    /* already torn down */
  }
  const chunks = pcm;
  pcm = [];
  capture = null;

  const total = chunks.reduce((a, c) => a + c.length, 0);
  if (!total) return null;
  const all = new Float32Array(total);
  let off = 0;
  for (const c of chunks) {
    all.set(c, off);
    off += c.length;
  }
  return all;
}

function encodeWav(samples, sampleRate, target = 16000) {
  const ratio = sampleRate / target;
  const len = Math.max(1, Math.floor(samples.length / ratio));
  const out = new Int16Array(len);

  for (let i = 0; i < len; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(Math.floor((i + 1) * ratio), samples.length);
    let sum = 0;
    for (let j = start; j < end; j++) sum += samples[j];
    out[i] = Math.max(-1, Math.min(1, end > start ? sum / (end - start) : 0)) * 0x7fff;
  }

  const buf = new ArrayBuffer(44 + out.length * 2);
  const v = new DataView(buf);
  const str = (o, s) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i));
  };
  str(0, "RIFF");
  v.setUint32(4, 36 + out.length * 2, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, target, true);
  v.setUint32(28, target * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, out.length * 2, true);
  new Int16Array(buf, 44).set(out);
  return new Uint8Array(buf);
}

function toBase64(u8) {
  let s = "";
  const chunk = 0x8000;
  for (let i = 0; i < u8.length; i += chunk)
    s += String.fromCharCode.apply(null, u8.subarray(i, i + chunk));
  return btoa(s);
}

function playAudio(url) {
  stopLocalSpeech();
  return new Promise((resolve) => {
    if (!url || !ctx) return resolve();

    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(guard);
      resolve();
    };
    const guard = setTimeout(() => {
      if (playChain) playChain.noiseGain.gain.value = 0;
      finish();
    }, 20000);

    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    const ng = playChain.noiseGain;
    squelch("open");
    ng.gain.cancelScheduledValues(ctx.currentTime);
    ng.gain.setValueAtTime(0, ctx.currentTime);
    ng.gain.linearRampToValueAtTime(playChain.noiseAmount, ctx.currentTime + 0.08);

    fetch(url)
      .then((r) => r.arrayBuffer())
      .then((ab) => ctx.decodeAudioData(ab))
      .then((buf) => {
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(playChain.input);
        src.onended = () => {
          ng.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.06);
          squelch("close");
          finish();
        };
        src.start();
      })
      .catch(() => {
        ng.gain.value = 0;
        finish();
      });
  });
}

/**
 * Last-resort local voice. The server normally returns an MP3; if TTS failed
 * (or there is no audio for the opening line), the effects layer can speak
 * through the same radio filter with a browser voice.
 */
async function speakLocal(text) {
  const body = String(text || "").trim();
  if (!body) return false;
  const api = effectsApi();
  if (!api || typeof api.speakWithEffects !== "function") return false;
  try {
    return await api.speakWithEffects({
      text: body,
      voicePreset: state.voicePreset,
    });
  } catch {
    return false;
  }
}

/** Stop any local browser speech before the mic or a server clip takes over. */
function stopLocalSpeech() {
  const api = effectsApi();
  if (!api || typeof api.speakWithEffects !== "function") return;
  try {
    // speakWithEffects() calls stopCurrent() before it decides there is no text.
    api.speakWithEffects({ text: "" });
  } catch {
    /* optional path */
  }
}

/**
 * Received audio goes through the radio chain so weak-signal filtering,
 * static and stutter are audible. Falls back to plain playback, then to the
 * browser voice, so a missing effects module never silences the operator.
 */
async function speakOperator({ audio, text }) {
  const api = effectsApi();
  if (api && typeof api.speakWithEffects === "function") {
    try {
      const played = await api.speakWithEffects({
        text: text || "",
        audio: audio || undefined,
        voicePreset: state.voicePreset,
      });
      if (played !== false) return true;
    } catch {
      /* fall through to plain playback */
    }
  }

  if (audio) {
    await playAudio(audio);
    return true;
  }
  return speakLocal(text);
}

/* ---------------------------------------------------- browser dictation */

function recognitionCtor() {
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

function startRecognition() {
  heard = "";
  const SR = recognitionCtor();
  if (!SR) return;
  try {
    recognizer = new SR();
    recognizer.lang = "en-US";
    recognizer.continuous = true;
    recognizer.interimResults = true;
    recognizer.maxAlternatives = 1;
    recognizer.onresult = (event) => {
      let finalText = "";
      let interimText = "";
      for (let i = 0; i < event.results.length; i++) {
        const text = event.results[i][0]?.transcript || "";
        if (event.results[i].isFinal) finalText += text + " ";
        else interimText += text + " ";
      }
      heard = (finalText + interimText).replace(/\s+/g, " ").trim();
    };
    recognizer.onerror = () => {};
    recognizer.start();
  } catch {
    recognizer = null;
  }
}

function stopRecognition() {
  return new Promise((resolve) => {
    const current = recognizer;
    recognizer = null;
    if (!current) return resolve(heard.trim());

    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve(heard.trim());
    };
    try {
      current.onend = finish;
      current.onerror = finish;
      current.stop();
    } catch {
      finish();
    }
    setTimeout(finish, 1400);
  });
}

/* -------------------------------------------------------------------- log */

function addLog({ type, who, text, tag, hint }) {
  $("log").querySelector(".idle")?.remove();

  const wrap = document.createElement("div");
  wrap.className = `m ${type}`;

  if (type === "sys") {
    wrap.textContent = text;
  } else {
    const meta = document.createElement("span");
    meta.className = "meta";
    meta.textContent = who;
    wrap.appendChild(meta);

    const body = document.createElement("span");
    body.className = "txt";
    body.textContent = text;
    if (tag) {
      const t = document.createElement("span");
      t.className = "tag";
      t.textContent = tag;
      body.appendChild(t);
    }
    wrap.appendChild(body);

    if (hint) {
      const h = document.createElement("span");
      h.className = "hint";
      h.textContent = hint;
      wrap.appendChild(h);
    }
  }

  $("log").appendChild(wrap);
  requestAnimationFrame(() => wrap.scrollIntoView({ behavior: "smooth", block: "end" }));
  return wrap;
}

function noteProtocol(analysis) {
  if (!analysis) return;
  if (analysis.overAndOut) {
    addLog({ type: "sys", text: "Protocol — never say OVER AND OUT" });
  } else if (analysis.noClosing) {
    addLog({ type: "sys", text: "Protocol — end with OVER or OUT" });
  } else if (analysis.numeralsAsDigits) {
    addLog({ type: "sys", text: "Protocol — speak digits as words" });
  } else if (analysis.long) {
    addLog({ type: "sys", text: `Protocol — ${analysis.words} words is a long burst` });
  }
}

/* ------------------------------------------------------------------ views */

function show(viewId) {
  for (const id of ["viewMissions", "viewBriefing", "viewRadio"]) {
    $(id).classList.toggle("hidden", id !== viewId);
  }
  $("back").classList.toggle("hidden", viewId === "viewMissions");
  $("sideTab").classList.toggle("hidden", viewId !== "viewRadio");

  if (viewId !== "viewRadio" && state.dashboardOpen) closeDashboard();

  // The map may have been hidden (and possibly resized) while away.
  if (viewId === "viewMissions") requestAnimationFrame(() => map?.resize());
}

async function loadMissions() {
  const res = await fetch(`/api/missions?callsign=${encodeURIComponent(state.callsign)}`);
  if (!res.ok) throw new Error("The mission list could not be loaded");
  const data = await readJson(res);
  const normalized = normalizeMissionPayload(data);

  state.missions = normalized.missions;
  state.categories = normalized.categories;
  if (normalized.callsign) state.callsign = normalized.callsign;
  $("idValue").textContent = state.callsign;
  ensureMap();
}

/* -------------------------------------------------------------------- map */

function ensureMap() {
  if (!map) {
    try {
      map = new MissionMap($("mapHost"), {
        onMission: (mission) => openBriefing(mission.id),
      });
    } catch (err) {
      // A map failure must not take the whole app down with it.
      console.error("[map] could not start", err);
      map = null;
      showFatal(err, "The map could not start.");
      return null;
    }
  }
  map.setData(state.categories);
  return map;
}

function showFatal(err, note) {
  console.error("[boot]", err);
  const main = $("main");
  if (!main) return;

  main.innerHTML = `
    <div class="fatal">
      <span class="fatal-kicker">NET NOT OPEN</span>
      <h2>${esc(note || "The app could not start.")}</h2>
      <p>${esc(err?.message || "Unknown error")}</p>
      <button class="primary" id="fatalReload" type="button">RELOAD</button>
    </div>`;
  $("fatalReload").onclick = () => location.reload();
}

/* --------------------------------------------------------------- callsign */

function openCallsignEditor() {
  modal(
    "YOUR CALLSIGN",
    `<input class="csfld" id="csInput" value="${esc(state.callsign)}"
            autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" maxlength="40">
     <div class="cspreview" id="csPreview">${esc(state.callsign)}</div>
     <p class="cshint">Type letters, digits, or NATO words. <code>JR</code> or <code>J R</code> becomes
     <code>JULIETT ROMEO</code>. Used for every mission on this device.</p>`,
    [{ label: "CANCEL" }, { label: "SAVE", primary: true, onClick: saveCallsign }],
  );

  const input = $("csInput");
  const draw = () => {
    const preview = previewCallsign(input.value);
    const box = $("csPreview");
    box.textContent = preview.ok ? preview.value : preview.error;
    box.classList.toggle("bad", !preview.ok);
  };
  input.oninput = draw;
  draw();
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
}

async function saveCallsign() {
  const parsed = previewCallsign($("csInput")?.value ?? "");
  if (!parsed.ok) {
    modal("YOUR CALLSIGN", `<p class="cshint">${esc(parsed.error)}</p>`, [
      { label: "CLOSE", primary: true },
    ]);
    return;
  }

  state.callsign = parsed.value;
  localStorage.setItem("pb-callsign", state.callsign);

  try {
    await loadMissions();
  } catch {
    /* the list will refresh on the next boot */
  }

  if (state.mission && !state.sessionId) {
    const fresh = state.missions.find((m) => m.id === state.mission.id);
    if (fresh) {
      state.mission = fresh;
      renderBriefing();
    } else {
      show("viewMissions");
    }
  }
}

/* --------------------------------------------------------------- mission */

function missionVars() {
  const out = {
    player_callsign: state.callsign,
    callsign: state.callsign,
  };
  for (const [key, value] of flattenVariables(state.mission?.variables || {})) {
    out[key] = value;
  }
  for (const [key, value] of flattenVariables(state.packet?.variables || {})) {
    out[key] = value;
  }
  return out;
}

function interpolateText(value) {
  if (value === null || value === undefined) return "";
  const vars = missionVars();
  return String(value).replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (_, key) =>
    vars[key] !== undefined ? String(vars[key]) : "",
  );
}

function flattenVariables(value, prefix = "", out = []) {
  if (value === null || value === undefined) return out;
  if (Array.isArray(value)) {
    out.push([
      prefix || "Value",
      value
        .map((v) => (v && typeof v === "object" ? JSON.stringify(v) : String(v)))
        .join(" / "),
    ]);
    return out;
  }
  if (typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      flattenVariables(child, prefix ? `${prefix} · ${key}` : key, out);
    }
    return out;
  }
  out.push([prefix || "Value", String(value)]);
  return out;
}

function voiceLabel(id) {
  const preset = VOICE_PRESETS.find((v) => v.id === id);
  return preset ? preset.label : humanizeKey(id);
}

function missionVoicePresets() {
  const list = state.mission?.voicePresets;
  return Array.isArray(list) && list.length ? list : VOICE_PRESETS.map((v) => v.id);
}

function ensureVoicePreset() {
  const presets = missionVoicePresets();
  if (!presets.includes(state.voicePreset)) {
    state.voicePreset = presets[0] || "calm-male";
    localStorage.setItem("pb.voicePreset", state.voicePreset);
  }
}

function voiceOptionsHtml(selectedId) {
  return missionVoicePresets()
    .map((id) => {
      const preset = VOICE_PRESETS.find((v) => v.id === id);
      const label = preset ? preset.label : humanizeKey(id);
      return `<option value="${esc(id)}"${id === selectedId ? " selected" : ""}>${esc(
        label,
      )}</option>`;
    })
    .join("");
}

function voiceSectionHtml(selectId) {
  return `<section class="section">
      <span class="lbl">Radio operator voice</span>
      <div class="voicerow">
        <select id="${selectId}" class="voiceselect" aria-label="Radio operator voice preset">
          ${voiceOptionsHtml(state.voicePreset)}
        </select>
      </div>
      <p class="pnote">Presets change the operator's delivery. Your choice is saved on this device and sent with each transmission.</p>
    </section>`;
}

function setVoicePreset(id) {
  if (!id) return;
  state.voicePreset = id;
  localStorage.setItem("pb.voicePreset", state.voicePreset);
}

function tutorialEnabled() {
  return Boolean(state.mission?.modes?.tutorial?.enabled);
}

function tutorialSteps() {
  return state.mission?.modes?.tutorial?.steps || [];
}

function masterEnabled() {
  return Boolean(state.mission?.modes?.master?.enabled);
}

function modeEnabled(id) {
  if (id === "standard") return true;
  if (id === "tutorial") return tutorialEnabled() && tutorialSteps().length > 0;
  if (id === "master") return masterEnabled();
  return false;
}

function modeMetaLabel(id) {
  return MODE_META[id]?.label || String(id || "").toUpperCase();
}

function modeDescription(id) {
  if (id === "standard") {
    const cfg = state.mission?.modes?.standard || {};
    return cfg.description || cfg.tagline || MODE_META.standard.desc;
  }
  if (id === "tutorial") {
    if (!tutorialEnabled()) return "Not available for this mission.";
    const count = tutorialSteps().length;
    return `${count} guided exchange${count === 1 ? "" : "s"}. Each operator message is explained before you answer.`;
  }
  if (id === "master") {
    if (!masterEnabled()) return "Not available for this mission.";
    const cfg = state.mission?.modes?.master || {};
    const format = cfg.strictFormat || "CALLSIGN + PROWORD + READBACK";
    return `Strict format: ${format}. ${
      cfg.restartOnFailure !== false
        ? "One miss restarts the mission."
        : "Every miss is recorded in the debrief."
    }`;
  }
  return "";
}

function modesHtml() {
  return ["standard", "tutorial", "master"]
    .map((id) => {
      const enabled = modeEnabled(id);
      const selected = state.mode === id;
      const meta = MODE_META[id];
      return `<button type="button" class="mode${selected ? " on" : ""}${
        enabled ? "" : " off"
      }" data-mode="${id}" aria-pressed="${selected}" ${enabled ? "" : "disabled"}>
        <span class="modetop">
          <span class="modelabel">${esc(meta.label)}</span>
          <span class="modetag">${enabled ? esc(meta.tag) : "NOT AVAILABLE"}</span>
        </span>
        <span class="modedesc">${esc(modeDescription(id))}</span>
      </button>`;
    })
    .join("");
}

function expectHtml() {
  const items = state.mission?.briefing?.expect || [];
  if (!items.length) return "";
  return `<section class="section">
      <span class="lbl">What to expect</span>
      <ul class="list expectlist">${items
        .map((item) => `<li>${esc(interpolateText(item))}</li>`)
        .join("")}</ul>
    </section>`;
}

function examplesHtml() {
  const examples = state.mission?.briefing?.radioExamples || [];
  if (!examples.length) return "";
  return `<section class="section">
      <span class="lbl">How a transmission sounds</span>
      <div class="radioexamples">
        ${examples
          .map(
            (ex) => `<div class="rex">
              <div class="rexline">
                <span class="rexwho">THEY SAY</span>
                <span class="rextext mono">${esc(interpolateText(ex.prompt))}</span>
              </div>
              <div class="rexline you">
                <span class="rexwho">YOU REPLY</span>
                <span class="rextext mono">${esc(interpolateText(ex.reply))}</span>
              </div>
              ${
                ex.explain
                  ? `<p class="rexexplain">${esc(interpolateText(ex.explain))}</p>`
                  : ""
              }
            </div>`,
          )
          .join("")}
      </div>
    </section>`;
}

function planHtml() {
  const plan = state.mission?.missionPlan || [];
  if (!plan.length) return "";
  return `<section class="section">
      <span class="lbl">Mission plan</span>
      <ol class="planlist">
        ${plan
          .map(
            (point, i) => `<li${point.checkpoint ? ' class="checkpoint"' : ""}>
              <span class="planmark">${point.checkpoint ? "◆" : pad(i + 1)}</span>
              <span class="plantext">${esc(interpolateText(point.instruction))}</span>
              ${point.checkpoint ? '<span class="plantag">CHECKPOINT</span>' : ""}
            </li>`,
          )
          .join("")}
      </ol>
    </section>`;
}

function variablesHtml(variables, label = "Your packet", note = "") {
  const vars = variables && typeof variables === "object" ? variables : {};
  const authRows = [];

  if (vars.challenge && vars.reply) {
    authRows.push([String(vars.challenge), String(vars.reply)]);
  }
  if (vars.decoy_challenge && vars.decoy_reply) {
    authRows.push([String(vars.decoy_challenge), String(vars.decoy_reply)]);
  }
  if (
    vars.authentication_pairs &&
    typeof vars.authentication_pairs === "object" &&
    !Array.isArray(vars.authentication_pairs)
  ) {
    for (const [challenge, reply] of Object.entries(vars.authentication_pairs)) {
      authRows.push([String(challenge), String(reply)]);
    }
  }

  const skip = new Set();
  if (authRows.length) {
    skip.add("challenge");
    skip.add("reply");
    skip.add("decoy_challenge");
    skip.add("decoy_reply");
    skip.add("authentication_pairs");
  }
  const rest = Object.fromEntries(Object.entries(vars).filter(([key]) => !skip.has(key)));
  const rows = flattenVariables(rest);

  if (!rows.length && !authRows.length && !note) return "";

  return `<section class="section">
      <span class="lbl">${esc(label)}</span>
      ${
        rows.length
          ? `<div class="packet">
        ${rows
          .map(
            ([key, value]) => `<div class="prow">
              <span class="k">${esc(humanizeKey(key))}</span>
              <span class="v">${esc(interpolateText(value))}</span>
            </div>`,
          )
          .join("")}
      </div>`
          : ""
      }
      ${
        authRows.length
          ? `<div class="authtable">
              <div class="authrow head"><span>If challenged</span><span>Reply</span></div>
              ${authRows
                .map(
                  ([challenge, reply]) =>
                    `<div class="authrow"><span>${esc(
                      interpolateText(challenge),
                    )}</span><span>${esc(interpolateText(reply))}</span></div>`,
                )
                .join("")}
            </div>`
          : ""
      }
      ${note ? `<p class="pnote">${esc(interpolateText(note))}</p>` : ""}
    </section>`;
}

function environmentHtml(env, label = "Conditions") {
  const normalized = normalizeEnvironment(env || {});
  const meaningful =
    normalized.weather === "rain" ||
    normalized.hazards.length > 0 ||
    normalized.radio.static ||
    normalized.radio.stutter ||
    normalized.radio.strength < 4;
  if (!meaningful) return "";

  const rows = [
    ["Weather", normalized.weather === "rain" ? "Rain, reduced visibility" : "Clear"],
  ];
  if (normalized.hazards.length) {
    rows.push(["Hazards", normalized.hazards.map((h) => h.toUpperCase()).join(" · ")]);
  }
  const radio = [`Signal ${normalized.radio.strength}/5`];
  if (normalized.radio.static) radio.push("static");
  if (normalized.radio.stutter) radio.push("stutters");
  rows.push(["Radio", radio.join(" · ")]);

  return `<section class="section">
      <span class="lbl">${esc(label)}</span>
      <div class="packet">
        ${rows
          .map(
            ([key, value]) => `<div class="prow">
              <span class="k">${esc(key)}</span>
              <span class="v">${esc(value)}</span>
            </div>`,
          )
          .join("")}
      </div>
    </section>`;
}

function prowordsHtml() {
  const prowords = [
    ["ROGER", "received"],
    ["WILCO", "will comply"],
    ["OVER", "reply expected"],
    ["OUT", "no reply"],
    ["SAY AGAIN", "repeat"],
    ["READ BACK", "repeat to me"],
    ["I SPELL", "letters follow"],
    ["FIGURES", "numbers follow"],
  ];
  return `<section class="section">
      <span class="lbl">Prowords</span>
      <div class="ref">
        ${prowords.map(([p, d]) => `<div><span>${p}</span>${d}</div>`).join("")}
      </div>
    </section>`;
}

/* --------------------------------------------------------------- briefing */

function openBriefing(id) {
  const mission = state.missions.find((m) => m.id === id);
  if (!mission) return;

  state.mission = mission;
  state.sessionId = null;
  state.mode = "standard";
  state.packet = null;
  state.tutorialStep = null;
  state.tutorialIndex = 0;
  state.tutorialFeedback = null;
  state.lastDebrief = null;
  state.masterFailure = null;
  state.masterMistakes = [];
  state.restartRequired = false;
  state.locked = false;
  ensureVoicePreset();

  renderBriefing();
  show("viewBriefing");
  $("viewBriefing").scrollTop = 0;
}

function renderBriefing() {
  const m = state.mission;
  if (!m) return;
  const body = $("briefBody");

  if (!modeEnabled(state.mode)) state.mode = "standard";

  const masterCfg = m.modes.master;
  const masterWarning =
    state.mode === "master" && masterCfg.enabled
      ? `<div class="masterwarn">
          <span class="masterwarn-k">STRICT FORMAT</span>
          <strong>${esc(masterCfg.strictFormat)}</strong>
          <p>${
            masterCfg.restartOnFailure
              ? "One format miss and the operator restarts the whole mission."
              : "Every format miss is recorded in the after-action report."
          }</p>
        </div>`
      : "";

  body.innerHTML = `
    <div class="briefhead">
      <span class="kicker">Mission ${pad(m.order)} · ${esc(m.difficulty)}${
        m.location ? ` · ${esc(m.location)}` : ""
      }</span>
      <h1>${esc(m.title)}</h1>
      <p class="briefoverview">${esc(interpolateText(m.briefing.overview))}</p>
      <div class="youare">Operating as <strong>${esc(state.callsign)}</strong></div>
    </div>

    ${expectHtml()}
    ${examplesHtml()}
    ${planHtml()}
    ${environmentHtml(m.environment, "Mission conditions")}
    <p class="pnote briefhint">Your packet — grids, authentication pairs and the operator's figures — appears in the in-mission BRIEF panel once the net opens. The panel stays open while you talk.</p>

    <section class="section">
      <span class="lbl">Run mode</span>
      <div class="modes">${modesHtml()}</div>
    </section>

    ${masterWarning}

    ${voiceSectionHtml("briefVoice")}

    <div class="startbar">
      <button class="primary" id="startBtn" type="button" ${state.preparing ? "disabled" : ""}>
        ${state.preparing ? "Preparing the net…" : "Start transmission"}
      </button>
    </div>`;

  for (const btn of body.querySelectorAll("[data-mode]")) {
    btn.onclick = () => chooseMode(btn.dataset.mode);
  }

  const voice = $("briefVoice");
  if (voice) voice.onchange = () => setVoicePreset(voice.value);

  const start = $("startBtn");
  if (start) start.onclick = () => startSession();
}

function chooseMode(id) {
  if (state.preparing || !modeEnabled(id)) return;
  const scroll = $("viewBriefing").scrollTop;
  state.mode = id;
  renderBriefing();
  $("viewBriefing").scrollTop = scroll;
}

async function startSession() {
  if (state.preparing || !state.mission) return;
  const requestMode = state.mode;
  state.preparing = true;
  renderBriefing();

  try {
    const res = await fetch("/api/session/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        missionId: state.mission.id,
        mode: requestMode,
        voicePreset: state.voicePreset,
        callsign: state.callsign,
      }),
    });
    const data = await readJson(res);
    if (!res.ok) throw new Error(data.error || "Could not start the mission");
    if (!data.sessionId) throw new Error("The operator did not open a session");

    state.sessionId = data.sessionId;
    state.tutorialStep = data.tutorialStep || null;
    state.tutorialIndex = 0;
    state.tutorialFeedback = null;
    state.lastDebrief = null;
    state.masterFailure = null;
    state.masterMistakes = [];
    state.restartRequired = false;
    state.locked = false;

    if (data.callsign) {
      state.callsign = data.callsign;
      $("idValue").textContent = state.callsign;
    }
    if (data.mode) state.mode = data.mode;
    else state.mode = requestMode;
    if (data.voicePreset) state.voicePreset = data.voicePreset;
    state.packet = data.packet || null;

    if (data.mission) {
      const index = Math.max(
        0,
        state.missions.findIndex((m) => m.id === state.mission.id),
      );
      state.mission = adaptMission(data.mission, index);
    }

    if (data.environment)
      state.mission.environment = normalizeEnvironment(data.environment);
    state.environment = normalizeEnvironment(state.mission.environment);
    renderEnvChip();
    loadEffects().then(() => applyEnvironment(state.environment));

    enterRadio(data.firstMessage || "");
  } catch (err) {
    modal(
      "COULD NOT OPEN THE NET",
      `<p class="pnote" style="margin-top:0">${esc(err.message)}</p>`,
      [{ label: "BACK", primary: true }],
    );
  } finally {
    state.preparing = false;
    if (!$("viewBriefing").classList.contains("hidden")) renderBriefing();
  }
}

/* ----------------------------------------------------------------- radio */

function netLabel() {
  const m = state.mission;
  if (!m) return "—";
  const channel = m.net?.channel;
  return `${m.operatorCallsign}${channel ? ` · CH ${channel}` : ""}`;
}

/**
 * The server's firstMessage is also the "if the player stays silent" prompt.
 * When the briefing says the player opens the net, label it as a prompt rather
 * than letting it read like a normal opening transmission.
 */
function missionExpectsPlayerFirst() {
  const m = state.mission;
  if (!m) return false;
  const text = [m.briefing?.overview, m.summary, ...(m.briefing?.expect || [])]
    .join(" ")
    .toLowerCase();
  return /you transmit first|player transmits first|you are the calling station|open the net yourself|you check in first|you open the net/.test(
    text,
  );
}

function logOperatorOpening(firstMessage) {
  if (!firstMessage) return;
  if (missionExpectsPlayerFirst()) {
    // The briefing says the player opens the net, so the server's fallback
    // line is guidance, not traffic. Never show or speak it as the operator.
    addLog({ type: "sys", text: "NET SILENT · YOU ARE THE CALLING STATION" });
    return;
  }
  addLog({
    type: "op",
    who: state.mission.operatorCallsign,
    text: interpolateText(firstMessage),
    tag: "NET OPEN",
  });
  loadEffects()
    .then(() => speakLocal(interpolateText(firstMessage)))
    .catch(() => {});
}

function enterRadio(firstMessage) {
  $("log").innerHTML = "";
  $("netWho").textContent = netLabel();
  $("modeChip").textContent = modeMetaLabel(state.mode);
  $("modeChip").classList.remove("hidden");
  setLatency(null);
  show("viewRadio");
  setRadioStatus("NET OPEN");
  closeDashboard();

  addLog({ type: "sys", text: `${modeMetaLabel(state.mode)} · NET OPEN` });
  if (firstMessage) {
    if (state.mode === "tutorial") {
      addLog({ type: "sys", text: "TUTORIAL · READ THE GUIDANCE ABOVE" });
    } else {
      logOperatorOpening(firstMessage);
    }
  }

  renderTutorial();
  renderMasterPanel();
  renderEnvChip();
  initAudio().catch(() => {});
}

async function pressStart() {
  if (state.busy || state.transmitting || state.restartRequired || !state.sessionId)
    return;
  await initAudio();
  if (!(await ensureMic())) return;

  stopLocalSpeech();
  startRecognition();
  try {
    startCapture();
  } catch {
    addLog({ type: "sys", text: "Audio capture failed" });
    return;
  }

  state.transmitting = true;
  state.txStart = Date.now();
  $("ptt").classList.add("active");
  setRadioStatus("TRANSMITTING", "tx");
}

async function pressEnd() {
  if (!state.transmitting) return;
  state.transmitting = false;
  $("ptt").classList.remove("active");
  const held = Date.now() - state.txStart;
  const samples = stopCapture();
  const transcript = await stopRecognition();

  if ((!samples || held < 350) && !transcript) {
    setRadioStatus("NET OPEN");
    addLog({ type: "sys", text: "Too short — hold while you speak" });
    return;
  }

  const wav =
    samples && held >= 350 && ctx ? toBase64(encodeWav(samples, ctx.sampleRate)) : null;

  await sendTurn({ text: transcript, audioBase64: wav });
}

function abortTransmission() {
  if (!state.transmitting) return;
  state.transmitting = false;
  $("ptt")?.classList.remove("active");
  stopCapture();
  stopRecognition();
  setRadioStatus("NET OPEN");
}

async function sendTurn({ text = "", audioBase64 = null, silent = false } = {}) {
  if (state.busy || state.restartRequired || !state.sessionId) return;

  const transcript = String(text || "").trim();
  if (!transcript && !audioBase64) return;

  state.busy = true;
  $("ptt").disabled = true;
  setRadioStatus("WAITING FOR OPERATOR", "wait");
  const turnSession = state.sessionId;

  if (state.mode === "tutorial") {
    state.tutorialFeedback = null;
    renderTutorial();
    if (state.dashboardOpen) renderDashboard({ preserveScroll: true });
  }

  try {
    const payload = {
      transcript,
      dashboardOpen: state.dashboardOpen,
      voicePreset: state.voicePreset,
    };
    if (audioBase64) payload.audioBase64 = audioBase64;

    const res = await fetch(`/api/session/${encodeURIComponent(state.sessionId)}/turn`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await readJson(res);

    if (!res.ok) throw new Error(data.error || "Transmission failed");
    if (state.sessionId !== turnSession) return;

    const said = transcript || data.transcript || data.playerText || "";
    if (silent) {
      addLog({ type: "sys", text: "NO REPLY · LET THE OPERATOR CLOSE THE NET" });
    } else {
      if (said) addLog({ type: "me", who: "You", text: said });
      noteProtocol(data.analysis);
    }

    if (data.reply) {
      setRadioStatus("RECEIVING", "rx");
      addLog({
        type: "op",
        who: state.mission.operatorCallsign || "OPERATOR",
        text: interpolateText(data.reply),
        tag: data.signal ? String(data.signal).toUpperCase() : null,
        hint: data.instructor || data.hint || null,
      });
      setLatency(data.timing || null);
      await speakOperator({ audio: data.audio, text: interpolateText(data.reply) });
      setRadioStatus("NET OPEN");
    }

    if (state.mode === "tutorial") advanceTutorial(data);

    if (state.mode === "master") {
      if (data.failed) state.masterFailure = data.failed;
      else if (!data.restartRequired) {
        state.masterFailure = null;
        state.masterMistakes = [];
      }
      if (
        Array.isArray(data.debrief?.exactMistakes) &&
        data.debrief.exactMistakes.length
      ) {
        state.masterMistakes = data.debrief.exactMistakes;
      }
      if (data.restartRequired) {
        state.restartRequired = true;
        state.locked = true;
      }
      renderMasterPanel();
    }

    if (data.debrief) {
      state.lastDebrief = data.debrief;
    }

    effectsForTurn();
    if (state.dashboardOpen) renderDashboard({ preserveScroll: true });

    if (data.debrief && (!data.failed || data.restartRequired)) {
      showDebrief(data.debrief);
    } else if (data.complete && !data.debrief) {
      addLog({
        type: "sys",
        text: "Mission complete — open BRIEF for your instructions and debrief",
      });
    }
  } catch (err) {
    addLog({
      type: "sys",
      text: String(err.message || "Link failure — check the connection").toUpperCase(),
    });
    setRadioStatus("NET OPEN");
  } finally {
    state.busy = false;
    $("ptt").disabled = Boolean(state.restartRequired);
    if (!state.restartRequired) setRadioStatus("NET OPEN");
  }
}

/* --------------------------------------------------------------- tutorial */

function normText(value) {
  return String(value || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();
}

function findStepIndex(steps, step) {
  if (!step) return -1;
  const target = normText(interpolateText(step.radioMessage));
  return steps.findIndex((s) => normText(interpolateText(s.radioMessage)) === target);
}

function matchTutorialStep(reply, steps) {
  const replyText = normText(interpolateText(reply));
  if (!replyText || !steps.length) return -1;

  const replyWords = new Set(replyText.split(" ").filter((w) => w.length > 2));
  let best = -1;
  let bestScore = 0;

  steps.forEach((step, i) => {
    const messageWords = normText(interpolateText(step.radioMessage))
      .split(" ")
      .filter((w) => w.length > 2);
    if (!messageWords.length) return;

    let hits = 0;
    for (const word of messageWords) if (replyWords.has(word)) hits += 1;
    const score = hits / messageWords.length;
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  });

  return bestScore >= 0.34 ? best : -1;
}

function currentTutorialStep() {
  const steps = tutorialSteps();
  const index = Math.max(0, Math.min(state.tutorialIndex, steps.length));
  const step = state.tutorialStep || steps[index] || null;
  return { step, index, total: steps.length };
}

function advanceTutorial(data) {
  if (data.tutorialFeedback) state.tutorialFeedback = data.tutorialFeedback;

  const steps = tutorialSteps();
  if (data.tutorialStep) {
    state.tutorialStep = data.tutorialStep;
    const index = findStepIndex(steps, data.tutorialStep);
    if (index >= 0) state.tutorialIndex = index;
  } else {
    state.tutorialStep = null;
    const index = matchTutorialStep(data.reply, steps);
    if (index >= 0) state.tutorialIndex = index;
    else if (state.tutorialIndex < steps.length) state.tutorialIndex += 1;
  }

  renderTutorial();
}

function tutorialStepBlock(step, index, total) {
  if (!step) return "";
  const noReply = /^\s*no reply\b/i.test(String(step.expectedReply || ""));
  return `<div class="tutstep">
      <div class="tutmeta">
        <span class="tutlabel">STEP ${index + 1}${total ? ` OF ${total}` : ""}</span>
        <span class="tuthinttag">READ FIRST</span>
      </div>
      <div class="tutrow">
        <span class="tutkey">ON THE NET</span>
        <p class="tutradio mono">${esc(interpolateText(step.radioMessage))}</p>
      </div>
      <div class="tutrow">
        <span class="tutkey">WHY</span>
        <p>${esc(interpolateText(step.explanation))}</p>
      </div>
      <div class="tutrow model">
        <span class="tutkey">MODEL REPLY</span>
        <p class="mono">${esc(interpolateText(step.expectedReply))}</p>
      </div>
      <div class="tutrow hint">
        <span class="tutkey">HINT</span>
        <p>${esc(interpolateText(step.hint))}</p>
      </div>
      ${
        noReply
          ? `<div class="tutnoreply">
              <p class="pnote">You do not key the microphone on this step.</p>
              <button type="button" class="tutbutton" data-tut-silence>NO REPLY · CLOSE THE NET</button>
            </div>`
          : ""
      }
    </div>`;
}

function tutorialFeedbackBlock(feedback) {
  if (!feedback) return "";
  const status =
    typeof feedback.matched === "boolean"
      ? `<span class="tutstatus ${feedback.matched ? "ok" : "bad"}">${
          feedback.matched ? "CORRECT" : "TRY AGAIN"
        }</span>`
      : "";
  return `<div class="tutfeedback">
      <div class="tutfeedbackhead">
        <span class="tutkey">AFTER YOUR REPLY</span>
        ${status}
      </div>
      <p>${esc(interpolateText(feedback.explanation || ""))}</p>
      ${
        feedback.expectedReply
          ? `<div class="tutmodel">
              <span class="tutkey">EXPECTED REPLY</span>
              <p class="mono">${esc(interpolateText(feedback.expectedReply))}</p>
            </div>`
          : ""
      }
    </div>`;
}

function tutorialDashboardHtml() {
  const { step, index, total } = currentTutorialStep();
  const feedback = state.tutorialFeedback;
  if (!step && !feedback) return "";
  const complete = !step && total > 0 && index >= total;
  return `<section class="section">
      <span class="lbl">Tutorial</span>
      <div class="tutdash">
        ${tutorialFeedbackBlock(feedback)}
        ${tutorialStepBlock(step, index, total)}
        ${
          complete
            ? `<p class="pnote">Tutorial complete. The operator will keep the net open until the mission is closed.</p>`
            : ""
        }
      </div>
    </section>`;
}

function renderTutorial() {
  const card = $("tutorialCard");
  if (!card) return;

  const visible =
    state.mode === "tutorial" && Boolean(state.mission) && !state.dashboardOpen;
  const { step, index, total } = currentTutorialStep();
  const feedback = state.tutorialFeedback;

  if (!visible || (!step && !feedback)) {
    card.classList.add("hidden");
    card.innerHTML = "";
    return;
  }

  const complete = !step && total > 0 && index >= total;
  card.innerHTML = `
    ${tutorialFeedbackBlock(feedback)}
    ${tutorialStepBlock(step, index, total)}
    ${
      complete
        ? `<div class="tutcomplete">Tutorial complete. Keep the net discipline to the end.</div>`
        : ""
    }`;
  card.classList.remove("hidden");
  bindTutorialActions(card);
}

function bindTutorialActions(container) {
  const button = container.querySelector("[data-tut-silence]");
  if (button) button.onclick = () => sendTutorialSilence();
}

function sendTutorialSilence() {
  if (state.busy || state.restartRequired || !state.sessionId) return;
  // The server advances a "no reply" tutorial step on any non-empty turn.
  // This synthetic marker keeps the transcript valid without the player
  // keying the microphone; it is never shown as a player transmission.
  sendTurn({ text: "NO REPLY, OUT", silent: true });
}

/* ----------------------------------------------------------------- master */

function renderMasterPanel() {
  const panel = $("masterPanel");
  if (!panel) return;

  const failure = state.masterFailure;
  const restart = state.restartRequired;
  if (!failure && !restart) {
    panel.classList.add("hidden");
    panel.innerHTML = "";
    return;
  }

  panel.innerHTML = `
    <div class="masterhead">
      <span>${restart ? "RESTART REQUIRED" : "FORMAT CORRECTION"}</span>
      <span class="mastertag">MASTER</span>
    </div>
    ${
      failure
        ? `<div class="masterrows">
            <div><span>EXPECTED</span><p class="mono">${esc(interpolateText(failure.expected) || "—")}</p></div>
            <div><span>YOU SAID</span><p class="mono">${esc(interpolateText(failure.actual) || "—")}</p></div>
            <div><span>WHY</span><p>${esc(
              interpolateText(failure.reason) ||
                "The transmission did not match the strict format.",
            )}</p></div>
          </div>`
        : ""
    }
    ${
      state.masterMistakes.length
        ? `<ul class="statlist masterlist">${state.masterMistakes
            .map((item) => `<li class="bad">${esc(interpolateText(item))}</li>`)
            .join("")}</ul>`
        : ""
    }
    ${
      restart
        ? `<button class="primary" id="restartBtn" type="button">RESTART MISSION</button>`
        : ""
    }`;
  panel.classList.remove("hidden");

  if (restart) {
    setRadioStatus("RESTART REQUIRED", "wait");
    $("restartBtn").onclick = () => restartSession();
  }
}

async function restartSession() {
  if (!state.sessionId) return backToMissions();

  try {
    const res = await fetch(
      `/api/session/${encodeURIComponent(state.sessionId)}/restart`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      },
    );
    const data = await readJson(res);
    if (!res.ok) throw new Error(data.error || "Could not restart the mission");

    if (data.sessionId) state.sessionId = data.sessionId;
    if (data.mode) state.mode = data.mode;
    if (data.voicePreset) state.voicePreset = data.voicePreset;
    if (data.callsign) {
      state.callsign = data.callsign;
      $("idValue").textContent = state.callsign;
    }
    state.packet = data.packet || state.packet;
    if (data.mission) {
      const index = Math.max(
        0,
        state.missions.findIndex((m) => m.id === state.mission?.id),
      );
      state.mission = adaptMission(data.mission, index);
    }
    if (data.environment) applyEnvironment(data.environment);

    state.restartRequired = false;
    state.locked = false;
    state.masterFailure = null;
    state.masterMistakes = [];
    state.lastDebrief = null;
    state.tutorialIndex = 0;
    state.tutorialStep = data.tutorialStep || null;
    state.tutorialFeedback = null;

    $("log").innerHTML = "";
    setLatency(null);
    renderMasterPanel();
    addLog({
      type: "sys",
      text:
        state.mode === "master" ? "MISSION RESTARTED · STRICT FORMAT" : "NET REOPENED",
    });
    if (data.firstMessage) {
      if (state.mode === "tutorial") {
        addLog({ type: "sys", text: "TUTORIAL · READ THE GUIDANCE ABOVE" });
      } else {
        logOperatorOpening(data.firstMessage);
      }
    }
    renderTutorial();
    if (state.dashboardOpen) renderDashboard();
    $("ptt").disabled = false;
    setRadioStatus("NET OPEN");
  } catch (err) {
    addLog({
      type: "sys",
      text: String(err.message || "Could not restart the mission").toUpperCase(),
    });
  }
}

/* -------------------------------------------------------------- dashboard */

function buildDashboardHtml() {
  const m = state.mission;
  if (!m) return "";

  return `
    <div class="dashmission">
      <span class="dashkick">MISSION ${pad(m.order)}</span>
      <h3>${esc(m.title)}<span class="vchip">${esc(modeMetaLabel(state.mode))}</span></h3>
      <p class="pnote dash-overview">${esc(interpolateText(m.briefing.overview))}</p>
    </div>
    ${planHtml()}
    ${state.mode === "tutorial" ? tutorialDashboardHtml() : ""}
    ${variablesHtml(
      state.packet?.variables || state.packet?.intel || m.variables,
      "Your packet",
      state.packet?.intel?.note || "",
    )}
    ${expectHtml()}
    ${examplesHtml()}
    ${environmentHtml(state.environment || m.environment, "Conditions")}
    ${prowordsHtml()}
    ${voiceSectionHtml("dashVoice")}
    <section class="section">
      <span class="lbl">Volume</span>
      <div class="volrow">
        <input id="vol" type="range" min="0" max="1" step="0.01"
               value="${localStorage.getItem("pb-vol") || 0.85}">
      </div>
    </section>`;
}

function renderDashboard({ preserveScroll = false } = {}) {
  const body = $("dashBody");
  if (!body) return;
  const scroll = preserveScroll ? body.scrollTop : 0;
  body.innerHTML = buildDashboardHtml();
  body.scrollTop = scroll;
  bindTutorialActions(body);

  const voice = $("dashVoice");
  if (voice) voice.onchange = () => setVoicePreset(voice.value);

  const vol = $("vol");
  if (vol) {
    vol.oninput = () => {
      localStorage.setItem("pb-vol", vol.value);
      if (playChain) playChain.voice.gain.value = Number(vol.value);
    };
  }
}

function openDashboard() {
  if (!state.sessionId) return;
  state.dashboardOpen = true;
  const drawer = $("dashboard");
  drawer.classList.remove("hidden");
  drawer.setAttribute("aria-hidden", "false");
  $("sideTab").textContent = "CLOSE";
  $("sideTab").setAttribute("aria-expanded", "true");
  renderDashboard();
  renderTutorial();
}

function closeDashboard() {
  state.dashboardOpen = false;
  const drawer = $("dashboard");
  if (drawer) {
    drawer.classList.add("hidden");
    drawer.setAttribute("aria-hidden", "true");
  }
  $("sideTab").textContent = "BRIEF";
  $("sideTab").setAttribute("aria-expanded", "false");
  renderTutorial();
}

function toggleDashboard() {
  if (state.dashboardOpen) closeDashboard();
  else openDashboard();
}

/* ---------------------------------------------------------------- debrief */

function showDebrief(data = state.lastDebrief) {
  if (!data) {
    modal(
      "AFTER ACTION",
      `<p class="pnote" style="margin-top:0">No debrief has been filed yet. When the operator closes the net, the after-action report appears here.</p>`,
      [{ label: "CLOSE", primary: true }],
    );
    return;
  }

  const mistakes = Array.isArray(data.exactMistakes) ? data.exactMistakes : [];
  const failure = state.masterFailure;

  const html = `
    <div class="debrieftext">${esc(interpolateText(data.summary || "Mission closed."))}</div>
    ${
      mistakes.length
        ? `<span class="lbl">Exact mistakes</span>
           <ul class="statlist">${mistakes
             .map((item) => `<li class="bad">${esc(interpolateText(item))}</li>`)
             .join("")}</ul>`
        : ""
    }
    ${
      failure
        ? `<span class="lbl">Last format check</span>
           <div class="failurebox">
             <div><span>EXPECTED</span><p class="mono">${esc(
               interpolateText(failure.expected) || "—",
             )}</p></div>
             <div><span>YOU SAID</span><p class="mono">${esc(
               interpolateText(failure.actual) || "—",
             )}</p></div>
             <div><span>WHY</span><p>${esc(interpolateText(failure.reason) || "")}</p></div>
           </div>`
        : ""
    }
    ${
      state.mode === "master"
        ? `<p class="pnote">Master runs are judged on the exact format: ${esc(
            state.mission?.modes?.master?.strictFormat || "CALLSIGN + PROWORD + READBACK",
          )}.</p>`
        : ""
    }`;

  modal("AFTER ACTION", html, [
    { label: "MISSIONS", onClick: () => backToMissions() },
    {
      label: state.mode === "master" ? "RESTART MISSION" : "RUN AGAIN",
      primary: true,
      onClick: () => restartSession(),
    },
  ]);
}

function backToMissions() {
  abortTransmission();
  try {
    state.stream?.getTracks().forEach((track) => track.stop());
  } catch {
    /* the stream may already be closed */
  }
  state.stream = null;
  state.micReady = false;
  closeModal();
  closeDashboard();
  state.sessionId = null;
  state.mission = null;
  state.mode = "standard";
  state.packet = null;
  state.tutorialStep = null;
  state.tutorialIndex = 0;
  state.tutorialFeedback = null;
  state.lastDebrief = null;
  state.masterFailure = null;
  state.masterMistakes = [];
  state.restartRequired = false;
  state.locked = false;
  state.environment = null;
  applyEnvironment({});
  show("viewMissions");
  requestAnimationFrame(() => map?.resize());
}

/* ---------------------------------------------------------------- wiring */

function bindPTT() {
  const btn = $("ptt");

  btn.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    if (state.restartRequired) return;
    btn.setPointerCapture?.(e.pointerId);
    pressStart();
  });

  const end = (e) => {
    e.preventDefault();
    pressEnd();
  };
  btn.addEventListener("pointerup", end);
  btn.addEventListener("pointercancel", end);
  btn.addEventListener("lostpointercapture", () => pressEnd());
  btn.addEventListener("contextmenu", (e) => e.preventDefault());

  const blockedFocus = () => {
    const active = document.activeElement;
    if (active === btn) return false;
    const tag = active?.tagName;
    return ["INPUT", "TEXTAREA", "SELECT", "BUTTON"].includes(tag);
  };

  window.addEventListener("keydown", (e) => {
    if (e.code !== "Space" || e.repeat) return;
    if (blockedFocus()) return;
    if ($("viewRadio").classList.contains("hidden")) return;
    if (!$("overlay").classList.contains("hidden")) return;
    if (state.restartRequired) return;
    e.preventDefault();
    pressStart();
  });
  window.addEventListener("keyup", (e) => {
    if (e.code !== "Space") return;
    if (blockedFocus()) return;
    if ($("viewRadio").classList.contains("hidden")) return;
    e.preventDefault();
    pressEnd();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) pressEnd();
  });
}

async function boot() {
  bindPTT();
  await loadMissions();

  $("sideTab").onclick = toggleDashboard;
  $("dashClose").onclick = closeDashboard;

  $("debriefBtn").onclick = () => showDebrief();
  $("exitBtn").onclick = () => {
    modal("END MISSION", "Leave this net and go back to the mission list?", [
      { label: "STAY" },
      { label: "END", primary: true, onClick: () => backToMissions() },
    ]);
  };

  $("typeToggle").onclick = () => {
    const form = $("typeForm");
    form.classList.toggle("hidden");
    if (!form.classList.contains("hidden")) $("typeInput").focus();
  };

  $("typeForm").onsubmit = (e) => {
    e.preventDefault();
    const value = $("typeInput").value.trim();
    if (!value || state.busy || state.transmitting || state.restartRequired) return;
    $("typeInput").value = "";
    sendTurn({ text: value });
  };

  $("briefBack").onclick = () => {
    if (state.preparing) return;
    show("viewMissions");
  };
  $("idBtn").onclick = openCallsignEditor;
  $("back").onclick = () => {
    if (state.preparing) return;
    if (!$("viewRadio").classList.contains("hidden")) {
      modal("END MISSION", "Leave this net and go back to the mission list?", [
        { label: "STAY" },
        { label: "END", primary: true, onClick: () => backToMissions() },
      ]);
    } else {
      show("viewMissions");
    }
  };

  // Loading the FX module is optional: the radio must work without it.
  loadEffects();

  try {
    const health = await fetch("/api/health").then((r) => r.json());
    setLink(true);
    if (!health.stt && !recognitionCtor()) {
      addLog({ type: "sys", text: "Voice input unavailable — use TYPE" });
    }
  } catch {
    setLink(false);
  }

  const params = new URLSearchParams(location.search);
  const deep = params.get("mission");
  const requestedMode = params.get("mode");
  if (deep) {
    openBriefing(deep);
    if (requestedMode && modeEnabled(requestedMode)) {
      state.mode = requestedMode;
      renderBriefing();
    }
  }
}

boot().catch((err) => showFatal(err, "The app could not start."));

// Debug surface for the screenshot harness.
window.PB = {
  sendTurn,
  showDebrief,
  openBriefing,
  startSession,
  restartSession,
  chooseMode,
  enterRadio,
  openDashboard,
  closeDashboard,
  openCallsignEditor,
  previewCallsign,
  getMap: () => map,
  state,
};
