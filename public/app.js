import { MissionMap } from "./map.js";
import { t, getLang, setLang, applyStatic } from "./i18n.js";
import { resolveSoundscape, isDefaultSoundscape } from "./soundscape.js";
import { splitStage, spokenText } from "./stage.js";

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

const VOICE_PRESETS = ["calm-male", "tense-female", "field-radio", "drill-instructor"];

const MODES = ["standard", "tutorial", "master"];

/** Missions finished on this device. Marked on the map. */
function readDone() {
  try {
    return new Set(JSON.parse(localStorage.getItem("pb-done") || "[]"));
  } catch {
    return new Set();
  }
}

function markDone(id) {
  const done = readDone();
  if (done.has(id)) return;
  done.add(id);
  try {
    localStorage.setItem("pb-done", JSON.stringify([...done]));
  } catch {
    /* storage may be blocked */
  }
}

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
      return { ok: false, error: t("modal.callsignUnread", { token }) };
    }
  }
  if (!out.length) return { ok: false, error: t("modal.callsignEmpty") };
  if (out.length > 6) return { ok: false, error: t("modal.callsignMax") };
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
  logOn: readLogPref(),
  view: "viewMissions",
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

const clock = () => {
  const d = new Date();
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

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

/** Any environment from the server or a mission file -> the resolved soundscape. */
function normalizeEnvironment(env = {}) {
  return resolveSoundscape(env);
}

/** Pack names in the interface language when the interface knows the pack. */
function categoryName(id, fallback) {
  const key = `category.${id}`;
  return t(key) !== key ? t(key) : fallback || categoryLabel(id);
}

function categoryLabel(id) {
  if (id === "starter") return "Starter missions";
  const text = String(id || "missions")
    .replace(/[._-]+/g, " ")
    .trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "Missions";
}

/** Theory text is written by hand, but the API may omit any of its fields. */
function theoryStrings(value) {
  return Array.isArray(value)
    ? value
        .filter((item) => item !== null && item !== undefined && item !== "")
        .map(String)
    : [];
}

/** A pinned theory: the command's meaning, shape and worked examples. */
function adaptTheory(raw, index) {
  const source = raw && typeof raw === "object" ? raw : {};
  const cases = Array.isArray(source.useCases)
    ? source.useCases
    : Array.isArray(source.use_cases)
      ? source.use_cases
      : [];

  return {
    id: String(source.id || `theory-${index + 1}`),
    title: String(source.title || "Theory"),
    family: String(source.family || ""),
    summary: String(source.summary || ""),
    whatItIs: String(source.whatItIs || source.what_it_is || ""),
    whyItMatters: String(source.whyItMatters || source.why_it_matters || ""),
    whenToUse: theoryStrings(source.whenToUse ?? source.when_to_use),
    structure: theoryStrings(source.structure),
    prowords: theoryStrings(source.prowords),
    useCases: cases
      .filter((item) => item && typeof item === "object")
      .slice(0, 3)
      .map((item) => ({
        title: String(item.title || ""),
        situation: String(item.situation || ""),
        transmission: String(item.transmission || ""),
        outcome: String(item.outcome || ""),
      })),
    pitfalls: theoryStrings(source.pitfalls),
    related: theoryStrings(source.related),
  };
}

function adaptTheories(value) {
  return Array.isArray(value)
    ? value.filter((item) => item && typeof item === "object").map(adaptTheory)
    : [];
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
    // Theories are pinned by the API per mission. Older payloads simply have
    // none, so the briefing and the in-mission Brief stay unchanged.
    theories: adaptTheories(m.theories ?? briefing.theories),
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
        label: categoryName(id, source.label),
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

  const done = readDone();
  const missions = list.map((m, i) => {
    const mission = adaptMission(m, i);
    mission.done = done.has(mission.id);
    return mission;
  });
  return {
    missions,
    categories: buildCategories(metaCategories, missions),
    callsign: data && !Array.isArray(data) ? data.callsign : null,
  };
}

/* ------------------------------------------------------------------ status */

function setLink(on) {
  $("linkText").dataset.i18n = on ? "app.online" : "app.offline";
  $("linkText").textContent = t($("linkText").dataset.i18n);
  $("link")?.classList.toggle("off", !on);
}

const LCD_CODES = {
  "radio.netOpen": "NET OK",
  "radio.tx": "TX",
  "radio.rx": "RX",
  "radio.wait": "STANDBY",
  "radio.mic": "MIC",
  "radio.restart": "RESTART",
};

/** Radio state shown on the handset's screen, its LED and the net bar. */
function setRadioStatus(key, kind = "") {
  state.statusKey = key;
  state.statusKind = kind;
  // The handset screen is small: it shows the radio code; the line under the
  // handset spells the state out, or the push-to-talk hint when idle.
  $("status").textContent = LCD_CODES[key] || t(key);
  $("pttHint").textContent = kind ? t(key) : t("radio.holdKey");
  const cls = kind === "tx" ? "tx" : kind === "rx" ? "rx" : kind === "wait" ? "wait" : "";
  $("led").className = "led" + (cls ? ` ${cls}` : "");
  const handset = $("ptt");
  handset.classList.toggle("rx", cls === "rx");
  handset.classList.toggle("wait", cls === "wait");
}

function setLatency(timing) {
  if (!timing || (!timing.stt && !timing.llm)) return ($("latency").textContent = "");
  const bits = [];
  if (timing.stt) bits.push(`STT ${(timing.stt / 1000).toFixed(1)}s`);
  if (timing.llm) bits.push(`NET ${(timing.llm / 1000).toFixed(1)}s`);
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

/** Wake the sound engine from inside a tap, once it has loaded. */
function unlockEffects() {
  try {
    effectsApi()?.unlock?.();
  } catch {
    /* optional layer */
  }
}

/** Mission exit: everything goes quiet, the analog hiss included. */
function silenceEffects() {
  state.environment = null;
  renderEnvChip();
  try {
    effectsApi()?.setEnvironment?.(null);
  } catch {
    /* optional layer */
  }
}

function soundLabel(id) {
  const key = `sound.${id}`;
  return t(key) === key ? humanizeKey(id) : t(key);
}

/** Short words for the collar chip; the default analog channel adds nothing. */
function environmentBits(scape) {
  if (!scape || isDefaultSoundscape(scape)) return [];
  const bits = [];
  if (scape.weather !== "clear") bits.push(t(`weather.${scape.weather}`));
  const seen = new Set();
  for (const s of [...scape.ambience, ...scape.events]) {
    if (s.sound === "rain" || s.sound === "heavy-rain" || s.sound === "wind") continue;
    if (!seen.has(s.sound)) bits.push(soundLabel(s.sound));
    seen.add(s.sound);
  }
  const r = scape.radio;
  if (r.static !== "none") bits.push(t("env.chip.static"));
  if (r.stutter !== "none") bits.push(t("env.chip.stutter"));
  if (r.fading) bits.push(t("env.chip.fading"));
  if (r.strength < 4) bits.push(t("env.chip.signal", { n: r.strength }));
  return bits;
}

function renderEnvChip() {
  const chip = $("envChip");
  if (!chip) return;
  const bits = environmentBits(state.environment);
  // The collar names the four loudest facts; the Brief panel has the full list.
  const shown = bits.length > 4 ? [...bits.slice(0, 4), `+${bits.length - 4}`] : bits;
  chip.textContent = shown.join(" · ");
  chip.title = bits.join(", ");
  chip.classList.toggle("hidden", !bits.length);
}

/* ------------------------------------------------------------------ modal */

function modal(title, bodyHtml, actions = [{ label: t("modal.close") }]) {
  $("modalTitle").textContent = title;
  $("modalBody").innerHTML = bodyHtml;

  const host = $("modalActions");
  host.innerHTML = "";
  for (const a of actions) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn" + (a.primary ? " primary" : "");
    b.textContent = a.label;
    b.onclick = () => {
      closeModal();
      a.onClick?.();
    };
    host.appendChild(b);
  }
  $("overlay").classList.remove("hidden");
  host.querySelector(".primary")?.focus();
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

/** Permission before the net opens; a refusal is explained once the radio is up. */
async function requestMicEarly() {
  if (state.micReady || !navigator.mediaDevices?.getUserMedia) return;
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
  } catch {
    state.micDenied = true;
  }
}

async function ensureMic() {
  if (state.micReady) return true;
  setRadioStatus("radio.mic", "wait");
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
    setRadioStatus("radio.netOpen");
    modal(t("modal.micTitle"), `<p>${esc(t("modal.micBody"))}</p>`, [
      { label: t("modal.close") },
      { label: t("modal.typeInstead"), primary: true, onClick: () => openTypeForm() },
    ]);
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
    const time = document.createElement("span");
    time.className = "time";
    time.textContent = clock();
    wrap.appendChild(time);

    const meta = document.createElement("span");
    meta.className = "meta";
    meta.textContent = who;
    wrap.appendChild(meta);

    const body = document.createElement("span");
    body.className = "txt";
    // A bracketed note ("static hisses over the first word") is heard as
    // sound, not said: show it apart from the transmission.
    const { say, note } = splitStage(text);
    body.textContent = say;
    if (note) {
      const n = document.createElement("span");
      n.className = "stage";
      n.textContent = note;
      body.appendChild(n);
    }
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
    addLog({ type: "sys", text: t("proto.overAndOut") });
  } else if (analysis.noClosing) {
    addLog({ type: "sys", text: t("proto.noClosing") });
  } else if (analysis.numeralsAsDigits) {
    addLog({ type: "sys", text: t("proto.digits") });
  } else if (analysis.long) {
    addLog({ type: "sys", text: t("proto.long", { n: analysis.words }) });
  }
}

/* ------------------------------------------------------------------ views */

function show(viewId) {
  for (const id of ["viewMissions", "viewBriefing", "viewRadio"]) {
    $(id).classList.toggle("hidden", id !== viewId);
  }
  $("back").classList.toggle("hidden", viewId === "viewMissions");
  state.view = viewId;

  if (viewId !== "viewRadio" && state.dashboardOpen) closeDashboard();

  // The map may have been hidden (and possibly resized) while away.
  if (viewId === "viewMissions") requestAnimationFrame(() => map?.resize());
}

async function loadMissions() {
  const res = await fetch(`/api/missions?callsign=${encodeURIComponent(state.callsign)}`);
  if (!res.ok) throw new Error(t("fatal.list"));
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
      showFatal(err, t("fatal.map"));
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
      <h2>${esc(note || t("fatal.title"))}</h2>
      <p>${esc(err?.message || "")}</p>
      <button class="primary" id="fatalReload" type="button">${esc(t("fatal.reload"))}</button>
    </div>`;
  $("fatalReload").onclick = () => location.reload();
}

/* --------------------------------------------------------------- callsign */

function openCallsignEditor() {
  modal(
    t("modal.callsignTitle"),
    `<input class="csfld" id="csInput" value="${esc(state.callsign)}" aria-label="${esc(
      t("modal.callsignTitle"),
    )}"
            autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" maxlength="40">
     <div class="cspreview" id="csPreview" aria-live="polite">${esc(state.callsign)}</div>
     <p class="cshint">${esc(t("modal.callsignHint"))}</p>`,
    [
      { label: t("modal.cancel") },
      { label: t("modal.save"), primary: true, onClick: saveCallsign },
    ],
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
    modal(t("modal.callsignTitle"), `<p class="cshint">${esc(parsed.error)}</p>`, [
      { label: t("modal.close"), primary: true },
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

function missionVoicePresets() {
  const list = state.mission?.voicePresets;
  return Array.isArray(list) && list.length ? list : VOICE_PRESETS;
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
      const key = `voice.${id}`;
      const label = t(key) === key ? humanizeKey(id) : t(key);
      return `<option value="${esc(id)}"${id === selectedId ? " selected" : ""}>${esc(
        label,
      )}</option>`;
    })
    .join("");
}

function voiceSectionHtml(selectId) {
  return `<section class="section">
      <label class="lbl" for="${selectId}">${esc(t("brief.voice"))}</label>
      <select id="${selectId}" class="voiceselect">
        ${voiceOptionsHtml(state.voicePreset)}
      </select>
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
  const key = `mode.${id}`;
  return t(key) === key ? humanizeKey(id) : t(key);
}

function modeDescription(id) {
  if (!modeEnabled(id)) return t("mode.unavailable");
  if (id === "tutorial") return t("mode.tutorial.desc", { n: tutorialSteps().length });
  if (id === "master") {
    const cfg = state.mission?.modes?.master || {};
    return t("mode.master.desc", {
      rule: t(
        cfg.restartOnFailure !== false ? "brief.strictRestart" : "brief.strictRecord",
      ),
    });
  }
  return t("mode.standard.desc");
}

/** Three modes as one segmented control, with the chosen mode's line under it. */
function modesHtml() {
  const buttons = MODES.map((id) => {
    const enabled = modeEnabled(id);
    const selected = state.mode === id;
    return `<button type="button" class="mode${selected ? " on" : ""}${
      enabled ? "" : " off"
    }" data-mode="${id}" aria-pressed="${selected}" ${enabled ? "" : "disabled"}>${esc(
      modeMetaLabel(id),
    )}</button>`;
  }).join("");
  return `<div class="segmented" role="group" aria-label="${esc(t("brief.mode"))}">${buttons}</div>
    <p class="modedesc">${esc(modeDescription(state.mode))}</p>`;
}

function expectHtml() {
  const items = state.mission?.briefing?.expect || [];
  if (!items.length) return "";
  return `<section class="section">
      <h2>${esc(t("brief.expect"))}</h2>
      <ol class="list expectlist">${items
        .map((item) => `<li>${esc(interpolateText(item))}</li>`)
        .join("")}</ol>
    </section>`;
}

function exampleHtml(ex) {
  return `<div class="rex">
      <div class="rexline">
        <span class="rexwho">${esc(t("brief.theySay"))}</span>
        <span class="rextext">${esc(interpolateText(ex.prompt))}</span>
      </div>
      <div class="rexline you">
        <span class="rexwho">${esc(t("brief.youReply"))}</span>
        <span class="rextext">${esc(interpolateText(ex.reply))}</span>
      </div>
      ${
        ex.explain
          ? `<details class="rexwhy"><summary>${esc(t("tut.why"))}</summary><p class="rexexplain">${esc(
              interpolateText(ex.explain),
            )}</p></details>`
          : ""
      }
    </div>`;
}

/** Two examples up front; the rest fold away so the briefing stays short. */
function examplesHtml({ all = false } = {}) {
  const examples = state.mission?.briefing?.radioExamples || [];
  if (!examples.length) return "";
  const first = all ? examples : examples.slice(0, 2);
  const rest = all ? [] : examples.slice(2);
  return `<section class="section">
      <h2>${esc(t("brief.examples"))}</h2>
      <div class="radioexamples">${first.map(exampleHtml).join("")}</div>
      ${
        rest.length
          ? `<details class="moreex"><summary><span class="more">${esc(
              t("brief.moreExamples", { n: rest.length }),
            )}</span></summary><div class="radioexamples">${rest
              .map(exampleHtml)
              .join("")}</div></details>`
          : ""
      }
    </section>`;
}

/** Theory headings are English until the interface supplies its own labels. */
function theoryLabel(key, fallback) {
  const id = `theory.${key}`;
  return t(id) === id ? fallback : t(id);
}

function theoryUseCaseHtml(useCase, index) {
  const title = useCase.title
    ? `<h4>${esc(interpolateText(useCase.title))}</h4>`
    : `<h4>${esc(theoryLabel("useCase", "Use case"))} ${index + 1}</h4>`;
  const field = (label, value, cls = "") =>
    value
      ? `<p class="theorycasep${cls ? ` ${cls}` : ""}"><span class="theorycasek">${esc(
          label,
        )}</span>${esc(interpolateText(value))}</p>`
      : "";

  return `<div class="theorycase">
      ${title}
      ${field(theoryLabel("situation", "Situation"), useCase.situation)}
      ${field(theoryLabel("transmission", "Transmission"), useCase.transmission, "theorytx")}
      ${field(theoryLabel("outcome", "Outcome"), useCase.outcome, "theoryoutcome")}
    </div>`;
}

/** One collapsed theory card; opening it reveals the whole command. */
function theoryCardHtml(theory) {
  const family = theory.family
    ? `<span class="theoryfam">${esc(interpolateText(theory.family))}</span>`
    : "";
  const summary = theory.summary
    ? `<span class="theorysummary">${esc(interpolateText(theory.summary))}</span>`
    : "";

  const block = (label, body, cls = "") =>
    body
      ? `<section class="theoryblock ${cls}">
          <h3 class="theoryh">${esc(label)}</h3>
          ${body}
        </section>`
      : "";

  const list = (items, cls = "") =>
    items.length
      ? `<ul class="theorylist${cls ? ` ${cls}` : ""}">${items
          .map((item) => `<li>${esc(interpolateText(item))}</li>`)
          .join("")}</ul>`
      : "";

  const steps = theory.structure.length
    ? `<ol class="theorysteps">${theory.structure
        .map((item) => `<li>${esc(interpolateText(item))}</li>`)
        .join("")}</ol>`
    : "";

  const prowords = theory.prowords.length
    ? `<div class="theoryprows">${theory.prowords
        .map((word) => `<span class="prowchip">${esc(interpolateText(word))}</span>`)
        .join("")}</div>`
    : "";

  const cases = theory.useCases.length
    ? `<div class="theorycases">${theory.useCases.map(theoryUseCaseHtml).join("")}</div>`
    : "";

  return `<details class="theory" data-theory-id="${esc(theory.id)}">
      <summary class="theorysum">
        <span class="theorytitle">${esc(interpolateText(theory.title))}</span>
        ${family}
        ${summary}
      </summary>
      <div class="theorybody">
        ${block(
          theoryLabel("whatItIs", "WHAT IT IS"),
          theory.whatItIs
            ? `<p class="theoryp">${esc(interpolateText(theory.whatItIs))}</p>`
            : "",
        )}
        ${block(
          theoryLabel("whyItMatters", "WHY IT MATTERS"),
          theory.whyItMatters
            ? `<p class="theoryp">${esc(interpolateText(theory.whyItMatters))}</p>`
            : "",
        )}
        ${block(theoryLabel("whenToUse", "WHEN TO USE"), list(theory.whenToUse))}
        ${block(theoryLabel("structure", "STRUCTURE"), steps)}
        ${block(theoryLabel("prowords", "PROWORDS"), prowords)}
        ${block(theoryLabel("useCases", "USE CASES"), cases)}
        ${block(theoryLabel("pitfalls", "PITFALLS"), list(theory.pitfalls, "pitfalls"))}
      </div>
    </details>`;
}

function theoriesHtml() {
  const theories = state.mission?.theories || [];
  if (!theories.length) return "";
  return `<section class="section theorysection">
      <h2>${esc(theoryLabel("section", "THEORY"))}</h2>
      <div class="theorycards">${theories.map(theoryCardHtml).join("")}</div>
    </section>`;
}

function planHtml() {
  const plan = state.mission?.missionPlan || [];
  if (!plan.length) return "";
  return `<section class="section">
      <h2>${esc(t("brief.plan"))}</h2>
      <ol class="planlist">
        ${plan
          .map(
            (point, i) => `<li${point.checkpoint ? ' class="checkpoint"' : ""}>
              <span class="planmark">${i + 1}</span>
              <span class="plantext">${esc(interpolateText(point.instruction))}${
                point.checkpoint
                  ? `<span class="plantag">${esc(t("brief.checkpoint"))}</span>`
                  : ""
              }</span>
            </li>`,
          )
          .join("")}
      </ol>
    </section>`;
}

function environmentHtml(env, label = t("brief.conditions"), { sample = false } = {}) {
  const scape = normalizeEnvironment(env || {});
  if (isDefaultSoundscape(scape)) return "";

  const list = (items) => [...new Set(items.map((s) => soundLabel(s.sound)))].join(", ");
  const around = [...scape.ambience, ...scape.events].filter((s) => s.on === "local");
  const overNet = [...scape.ambience, ...scape.events].filter((s) => s.on === "net");
  const r = scape.radio;

  const rows = [[t("env.weather"), t(`weather.${scape.weather}`)]];
  if (around.length) rows.push([t("env.around"), list(around)]);
  if (overNet.length) rows.push([t("env.overNet"), list(overNet)]);
  const radio = [t("env.signal", { n: r.strength })];
  if (r.static !== "none") radio.push(t(`env.static.${r.static}`));
  if (r.stutter !== "none") radio.push(t(`env.stutter.${r.stutter}`));
  if (r.fading) radio.push(t("env.fading"));
  rows.push([t("env.radio"), radio.join(", ")]);

  return `<section class="section">
      <h2>${esc(label)}</h2>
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
      ${
        sample
          ? `<button type="button" class="btn sample" id="sampleBtn">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9z" /><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" /></svg>
              <span>${esc(t("brief.sample"))}</span>
            </button>`
          : ""
      }
    </section>`;
}

/** Briefing "Play sample": nine seconds of the mission's sound, then quiet. */
async function playSample(button) {
  if (!state.mission || button.disabled) return;
  button.disabled = true;
  button.querySelector("span").textContent = t("brief.sampling");
  try {
    const mod = await loadEffects();
    await (mod?.preview || effectsApi()?.preview)?.(state.mission.environment, 9);
  } finally {
    button.disabled = false;
    button.querySelector("span").textContent = t("brief.sample");
  }
}

function prowordsHtml() {
  const prowords = [
    "ROGER",
    "WILCO",
    "OVER",
    "OUT",
    "SAY AGAIN",
    "READ BACK",
    "I SPELL",
    "FIGURES",
  ];
  return `<section class="section">
      <h2>${esc(t("prow.title"))}</h2>
      <div class="ref">
        ${prowords
          .map((p) => `<div><span>${p}</span>${esc(t(`prow.${p}`))}</div>`)
          .join("")}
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
          <strong>${esc(t("brief.strict"))}: ${esc(masterCfg.strictFormat)}</strong>
          <p>${esc(t(masterCfg.restartOnFailure ? "brief.strictRestart" : "brief.strictRecord"))}</p>
        </div>`
      : "";

  const meta = [
    t("brief.mission", { n: pad(m.order) }),
    t(`level.${m.difficulty}`) === `level.${m.difficulty}`
      ? humanizeKey(m.difficulty)
      : t(`level.${m.difficulty}`),
    m.location,
    m.done || readDone().has(m.id) ? t("map.done") : "",
  ]
    .filter(Boolean)
    .join(" · ");

  body.innerHTML = `
    <article class="brief">
      <div class="briefmargin" aria-hidden="true">
        <span>${esc(gridRef(m.map))}</span><span>${esc(state.callsign)}</span>
      </div>
      <div class="briefhead">
        <h1>${esc(m.title)}</h1>
        <p class="briefmeta">${esc(meta)}</p>
        <details class="briefoverview">
          <summary><span class="lead">${esc(interpolateText(m.briefing.overview))}</span><span class="more">${esc(
            t("brief.readMore"),
          )}</span></summary>
        </details>
      </div>

      ${expectHtml()}
      ${examplesHtml()}
      ${theoriesHtml()}
      ${prowordsHtml()}
      ${planHtml()}
      ${environmentHtml(m.environment, t("brief.conditions"), { sample: true })}

      <section class="section">
        <h2>${esc(t("brief.mode"))}</h2>
        ${modesHtml()}
        ${masterWarning}
      </section>

      ${voiceSectionHtml("briefVoice")}
      <p class="pnote section">${esc(t("brief.packetNote"))}</p>
    </article>

    <div class="startbar">
      <button class="primary" id="startBtn" type="button" ${state.preparing ? "disabled" : ""}>
        ${esc(t(state.preparing ? "brief.preparing" : "brief.start"))}
      </button>
    </div>`;

  for (const btn of body.querySelectorAll("[data-mode]")) {
    btn.onclick = () => chooseMode(btn.dataset.mode);
  }

  const voice = $("briefVoice");
  if (voice) voice.onchange = () => setVoicePreset(voice.value);

  const start = $("startBtn");
  if (start) start.onclick = () => startSession();

  const sample = $("sampleBtn");
  if (sample) sample.onclick = () => playSample(sample);
}

/** The mission's position, written like a sheet's margin reference. */
function gridRef(point) {
  if (!point) return "";
  const dm = (v, pos, neg) => {
    const abs = Math.abs(v);
    const deg = Math.floor(abs);
    const min = Math.round((abs - deg) * 60);
    return `${deg}\u00b0${pad(min)}\u2032${v >= 0 ? pos : neg}`;
  };
  return `${dm(point.lat, "N", "S")} ${dm(point.lng, "E", "W")}`;
}

function chooseMode(id) {
  if (state.preparing || !modeEnabled(id)) return;
  const scroll = $("viewBriefing").scrollTop;
  const open = $("briefBody").querySelector(".briefoverview")?.open;
  state.mode = id;
  renderBriefing();
  if (open) $("briefBody").querySelector(".briefoverview").open = true;
  $("viewBriefing").scrollTop = scroll;
  $("briefBody").querySelector(`[data-mode="${id}"]`)?.focus();
}

async function startSession() {
  if (state.preparing || !state.mission) return;
  const requestMode = state.mode;
  state.preparing = true;
  renderBriefing();

  // First thing, inside the tap: the scene sound has its own audio context.
  unlockEffects();

  // This tap is the user gesture the browser needs: unlock audio and ask for
  // the microphone now, so the first press of the handset just transmits.
  await initAudio().catch(() => {});
  await requestMicEarly();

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
    modal(t("modal.openFailed"), `<p>${esc(err.message)}</p>`, [
      { label: t("modal.back"), primary: true },
    ]);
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

/** The transmission on the net right now, at full size above the log. */
/** The plan as legend symbols; progress is shown only where it is known. */
function renderLegend() {
  const host = $("legend");
  const plan = state.mission?.missionPlan || [];
  if (!plan.length || state.view !== "viewRadio") {
    host.classList.add("hidden");
    return;
  }
  const steps = tutorialSteps();
  const tracked = state.mode === "tutorial" && steps.length === plan.length;
  const at = currentTutorialStep().index;
  host.innerHTML = `<span class="lgtitle">${esc(t("brief.plan"))}</span>${plan
    .map((p, i) => {
      const cls = [
        p.checkpoint ? "cp" : "",
        tracked && i < at ? "done" : "",
        tracked && i === at ? "here" : "",
      ]
        .filter(Boolean)
        .join(" ");
      return `<li class="${cls}" title="${esc(interpolateText(p.instruction))}">${i + 1}</li>`;
    })
    .join("")}<span class="lgkey">${esc(t("legend.key"))}</span>`;
  host.classList.remove("hidden");
}

/** The transcript is opt-in: on a real net no text appears, so it starts hidden. */
function readLogPref() {
  try {
    return localStorage.getItem("pb-log") === "1";
  } catch {
    return false;
  }
}

function applyLog() {
  const on = state.logOn;
  $("log").classList.toggle("hidden", !on);
  $("viewRadio").classList.toggle("log-on", on);
  $("logToggle").setAttribute("aria-pressed", String(on));
  if (on) $("log").lastElementChild?.scrollIntoView({ block: "end" });
}

function toggleLog() {
  state.logOn = !state.logOn;
  try {
    localStorage.setItem("pb-log", state.logOn ? "1" : "0");
  } catch {
    /* storage may be blocked */
  }
  applyLog();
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
    return;
  }
  addLog({
    type: "op",
    who: state.mission.operatorCallsign,
    text: interpolateText(firstMessage),
  });
  loadEffects()
    .then(() => speakLocal(spokenText(interpolateText(firstMessage))))
    .catch(() => {});
}

function enterRadio(firstMessage) {
  $("log").innerHTML = "";
  $("viewRadio").classList.toggle("tutorial", state.mode === "tutorial");
  $("netWho").textContent = netLabel();
  $("modeChip").textContent = modeMetaLabel(state.mode);
  $("modeChip").classList.remove("hidden");
  $("netGrid").textContent = gridRef(state.mission?.map);
  setLatency(null);
  applyLog();
  closeTypeForm();
  show("viewRadio");
  setRadioStatus("radio.netOpen");
  closeDashboard();

  if (firstMessage) {
    if (state.mode !== "tutorial") {
      logOperatorOpening(firstMessage);
    }
  }

  renderTutorial();
  renderMasterPanel();
  renderEnvChip();
  renderLegend();
  initAudio().catch(() => {});
}

/** Keep recording this long after the key comes up, so the last word is not clipped. */
const PTT_TAIL_MS = 320;

async function pressStart() {
  if (
    state.busy ||
    state.transmitting ||
    state.tailing ||
    state.restartRequired ||
    !state.sessionId
  )
    return;
  state.keyHeld = true;
  unlockEffects();
  await initAudio();
  if (!(await ensureMic())) return;
  // The key may have come up while the browser was asking for the mic:
  // starting now would leave the radio transmitting with no finger on it.
  if (!state.keyHeld) return;

  stopLocalSpeech();
  // The server's whisper model knows radio speech; the browser's dictation
  // ("Bro 21", "two flower") is only used when the server has no model.
  if (!state.serverStt) startRecognition();
  try {
    startCapture();
  } catch {
    addLog({ type: "sys", text: t("radio.captureFailed") });
    return;
  }

  state.transmitting = true;
  state.txStart = Date.now();
  $("ptt").classList.add("active");
  squelch("open");
  setRadioStatus("radio.tx", "tx");
}

async function pressEnd() {
  state.keyHeld = false;
  if (!state.transmitting) return;
  state.transmitting = false;
  $("ptt").classList.remove("active");
  const held = Date.now() - state.txStart;
  // People let go as they say OVER: record a beat longer than the key.
  state.tailing = true;
  await new Promise((resolve) => setTimeout(resolve, PTT_TAIL_MS));
  state.tailing = false;
  squelch("close");
  const samples = stopCapture();
  const transcript = await stopRecognition();

  if ((!samples || held < 350) && !transcript) {
    setRadioStatus("radio.netOpen");
    addLog({ type: "sys", text: t("radio.tooShort") });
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
  setRadioStatus("radio.netOpen");
}

async function sendTurn({
  text = "",
  audioBase64 = null,
  silent = false,
  typed = false,
} = {}) {
  if (state.busy || state.restartRequired || !state.sessionId) return;

  const transcript = String(text || "").trim();
  if (!transcript && !audioBase64) return;

  state.busy = true;
  $("ptt").disabled = true;
  setRadioStatus("radio.wait", "wait");
  const turnSession = state.sessionId;

  if (state.mode === "tutorial") {
    state.tutorialFeedback = null;
    renderTutorial();
    if (state.dashboardOpen) renderDashboard({ preserveScroll: true });
  }

  try {
    const payload = {
      transcript,
      source: audioBase64 ? "speech" : typed ? "typed" : "speech",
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

    if (!res.ok) throw new Error(data.error || t("radio.linkFailure"));
    if (state.sessionId !== turnSession) return;

    const said = data.playerText || transcript || data.transcript || "";
    if (silent) {
      addLog({ type: "sys", text: t("radio.noReplySent") });
    } else {
      if (said) addLog({ type: "me", who: t("radio.you"), text: said });
      noteProtocol(data.analysis);
    }

    if (data.reply) {
      setRadioStatus("radio.rx", "rx");
      addLog({
        type: "op",
        who: state.mission.operatorCallsign || "OPERATOR",
        text: interpolateText(data.reply),
        tag: data.signal ? String(data.signal).toUpperCase() : null,
        // Coaching belongs to the tutorial; standard and master run without hints.
        hint: state.mode === "tutorial" ? data.instructor || data.hint || null : null,
      });
      setLatency(data.timing || null);
      await speakOperator({
        audio: data.audio,
        text: spokenText(interpolateText(data.reply)),
      });
      setRadioStatus("radio.netOpen");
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
    // Tutorial is practice; a mission counts as completed on a real run.
    if (data.complete && !data.failed && state.mission && state.mode !== "tutorial") {
      markDone(state.mission.id);
      state.mission.done = true;
      const listed = state.missions.find((m) => m.id === state.mission.id);
      if (listed) listed.done = true;
    }

    if (state.dashboardOpen) renderDashboard({ preserveScroll: true });

    if (data.debrief && (!data.failed || data.restartRequired)) {
      showDebrief(data.debrief);
    } else if (data.complete && !data.debrief) {
      addLog({ type: "sys", text: t("radio.completeNoDebrief") });
    }
  } catch (err) {
    addLog({ type: "sys", text: err.message || t("radio.linkFailure") });
    setRadioStatus("radio.netOpen");
  } finally {
    state.busy = false;
    $("ptt").disabled = Boolean(state.restartRequired);
    if (!state.restartRequired) setRadioStatus("radio.netOpen");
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

function tutorialStepBlock(step) {
  if (!step) return "";
  const noReply = /^\s*no reply\b/i.test(String(step.expectedReply || ""));
  return `<div class="tutstep">
      <div class="tutrow first">
        <p class="tutradio">${esc(splitStage(interpolateText(step.radioMessage)).say)}</p>
        ${
          splitStage(step.radioMessage).note
            ? `<p class="stage">${esc(splitStage(interpolateText(step.radioMessage)).note)}</p>`
            : ""
        }
      </div>
      ${
        noReply
          ? ""
          : `<div class="tutrow model" role="note" aria-label="${esc(t("tut.model"))}">
              <p>${esc(interpolateText(step.expectedReply))}</p>
            </div>`
      }
      <div class="tutrow">
        <p>${esc(interpolateText(step.explanation))}</p>
      </div>
      ${
        step.hint
          ? `<div class="tutrow hint">
              <p><strong>${esc(t("tut.hint"))}:</strong> ${esc(interpolateText(step.hint))}</p>
            </div>`
          : ""
      }
      ${
        noReply
          ? `<div class="tutnoreply">
              <p class="pnote">${esc(t("tut.noKey"))}</p>
              <button type="button" class="tutbutton" data-tut-silence>${esc(t("tut.noReply"))}</button>
            </div>`
          : ""
      }
    </div>`;
}

function tutorialFeedbackBlock(feedback) {
  if (!feedback) return "";
  const status =
    typeof feedback.matched === "boolean"
      ? `<span class="tutstatus ${feedback.matched ? "ok" : "bad"}">${esc(
          t(feedback.matched ? "tut.correct" : "tut.again"),
        )}</span>`
      : "";
  return `<div class="tutfeedback">
      <div class="tutfeedbackhead">
        <span class="tutkey">${esc(t("tut.after"))}</span>
        ${status}
      </div>
      <p>${esc(interpolateText(feedback.explanation || ""))}</p>
      ${
        feedback.expectedReply && feedback.matched !== true
          ? `<div class="tutmodel">
              <span class="tutkey">${esc(t("tut.expected"))}</span>
              <p>${esc(interpolateText(feedback.expectedReply))}</p>
            </div>`
          : ""
      }
    </div>`;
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
  if (total) {
    $("modeChip").textContent =
      `${modeMetaLabel(state.mode)} ${Math.min(index + 1, total)}/${total}`;
  }
  renderLegend();
  card.innerHTML = `
    ${tutorialFeedbackBlock(feedback)}
    ${tutorialStepBlock(step, index, total)}
    ${complete ? `<div class="tutcomplete">${esc(t("tut.complete"))}</div>` : ""}`;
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
      <span>${esc(t(restart ? "master.restart" : "master.correction"))}</span>
    </div>
    ${
      failure
        ? `<div class="masterrows">
            <div><span>${esc(t("master.expected"))}</span><p class="tx">${esc(interpolateText(failure.expected) || "—")}</p></div>
            <div><span>${esc(t("master.said"))}</span><p class="tx">${esc(interpolateText(failure.actual) || "—")}</p></div>
            <div><span>${esc(t("master.why"))}</span><p>${esc(
              interpolateText(failure.reason) || t("master.defaultWhy"),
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
        ? `<button class="primary" id="restartBtn" type="button">${esc(t("master.restartBtn"))}</button>`
        : ""
    }`;
  panel.classList.remove("hidden");

  if (restart) {
    setRadioStatus("radio.restart", "wait");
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
    if (!res.ok) throw new Error(data.error || t("radio.linkFailure"));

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
      text: t(state.mode === "master" ? "radio.restarted" : "radio.reopened"),
    });
    if (data.firstMessage) {
      if (state.mode !== "tutorial") {
        logOperatorOpening(data.firstMessage);
      }
    }
    renderTutorial();
    if (state.dashboardOpen) renderDashboard();
    $("ptt").disabled = false;
    setRadioStatus("radio.netOpen");
  } catch (err) {
    addLog({ type: "sys", text: err.message || t("radio.linkFailure") });
  }
}

/* -------------------------------------------------------------- dashboard */

/** Packet fields that are instructions, or repeat the net details above. */
const BRIEF_SKIP = new Set([
  "note",
  "radio_note",
  "callsign_spelling",
  "authentication_pairs",
]);

function rowsHtml(rows) {
  return `<div class="packet">${rows
    .filter(([, value]) => value)
    .map(
      ([key, value]) => `<div class="prow">
          <span class="k">${esc(key)}</span>
          <span class="v">${esc(value)}</span>
        </div>`,
    )
    .join("")}</div>`;
}

function intelLabel(key) {
  const k = `intel.${key}`;
  return t(k) === k ? humanizeKey(key) : t(k);
}

/** Callsigns, net and time: who is on this net and when. */
function netHtml() {
  const m = state.mission;
  return `<section class="section">
      <h2>${esc(t("brief.net"))}</h2>
      ${rowsHtml([
        [t("brief.you"), state.callsign],
        [t("brief.station"), m.operatorCallsign],
        [t("brief.netName"), m.net?.name],
        [t("brief.channel"), m.net?.channel],
        [t("brief.time"), interpolateText(state.packet?.time || "")],
      ])}
    </section>`;
}

/** The authentication table, when the run has one. */
function authHtml(intel) {
  const pairs = intel?.authentication_pairs;
  if (!pairs || typeof pairs !== "object") return "";
  const rows = Object.entries(pairs).map(
    ([challenge, reply]) =>
      `<div class="authrow"><span>${esc(interpolateText(challenge))}</span><span>${esc(
        interpolateText(reply),
      )}</span></div>`,
  );
  return `<section class="section">
      <h2>${esc(t("brief.auth"))}</h2>
      <div class="authtable">
        <div class="authrow head"><span>${esc(t("packet.ifChallenged"))}</span><span>${esc(
          t("packet.reply"),
        )}</span></div>
        ${rows.join("")}
      </div>
    </section>`;
}

/** Grids, strengths and figures from the player's packet, never the operator's. */
function figuresHtml(intel) {
  const rows = Object.entries(intel || {})
    .filter(([key, value]) => !BRIEF_SKIP.has(key) && typeof value !== "object")
    .map(([key, value]) => [intelLabel(key), interpolateText(value)]);
  if (!rows.length) return "";
  return `<section class="section">
      <h2>${esc(t("packet.title"))}</h2>
      ${rowsHtml(rows)}
    </section>`;
}

function buildDashboardHtml() {
  const m = state.mission;
  if (!m) return "";
  const intel = state.packet?.intel || {};

  return `
    <div class="dashmission">
      <h3>${esc(m.title)}</h3>
    </div>
    ${theoriesHtml()}
    ${netHtml()}
    ${authHtml(intel)}
    ${figuresHtml(intel)}
    ${environmentHtml(state.environment || m.environment)}
    ${voiceSectionHtml("dashVoice")}
    <section class="section">
      <label class="lbl" for="vol">${esc(t("radio.volume"))}</label>
      <div class="volrow">
        <input id="vol" type="range" min="0" max="1" step="0.01"
               value="${localStorage.getItem("pb-vol") || 0.85}">
      </div>
      <label class="lbl" for="bgVol">${esc(t("radio.background"))}</label>
      <div class="volrow">
        <input id="bgVol" type="range" min="0" max="1" step="0.01"
               value="${localStorage.getItem("pb-bg") ?? 0.8}">
      </div>
    </section>`;
}

function renderDashboard({ preserveScroll = false } = {}) {
  const body = $("dashBody");
  if (!body) return;
  const scroll = preserveScroll ? body.scrollTop : 0;
  // A live reply must not fold a theory the player is reading.
  const openTheories = new Set(
    [...body.querySelectorAll("details.theory[open]")].map((el) => el.dataset.theoryId),
  );
  body.innerHTML = buildDashboardHtml();
  for (const el of body.querySelectorAll("details.theory")) {
    if (openTheories.has(el.dataset.theoryId)) el.open = true;
  }
  body.scrollTop = scroll;
  bindTutorialActions(body);

  const voice = $("dashVoice");
  if (voice) voice.onchange = () => setVoicePreset(voice.value);

  const bgVol = $("bgVol");
  if (bgVol)
    bgVol.oninput = () => effectsApi()?.setBackgroundVolume?.(Number(bgVol.value));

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
  $("sideTabLabel").dataset.i18n = "radio.closeBrief";
  $("sideTabLabel").textContent = t("radio.closeBrief");
  $("sideTab").setAttribute("aria-expanded", "true");
  $("viewRadio").classList.add("brief-open");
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
  $("sideTabLabel").dataset.i18n = "radio.brief";
  $("sideTabLabel").textContent = t("radio.brief");
  $("sideTab").setAttribute("aria-expanded", "false");
  $("viewRadio").classList.remove("brief-open");
  renderTutorial();
}

function openTypeForm() {
  $("typeForm").classList.remove("hidden");
  $("typeToggle").setAttribute("aria-expanded", "true");
  $("typeInput").focus();
}

function closeTypeForm() {
  $("typeForm").classList.add("hidden");
  $("typeToggle").setAttribute("aria-expanded", "false");
}

function toggleDashboard() {
  if (state.dashboardOpen) closeDashboard();
  else openDashboard();
}

/* ---------------------------------------------------------------- debrief */

function showDebrief(data = state.lastDebrief) {
  if (!data) {
    modal(t("debrief.title"), `<p>${esc(t("debrief.none"))}</p>`, [
      { label: t("modal.close"), primary: true },
    ]);
    return;
  }

  const mistakes = Array.isArray(data.exactMistakes) ? data.exactMistakes : [];
  const failure = state.masterFailure;

  const html = `
    <div class="debrieftext">${esc(interpolateText(data.summary || t("debrief.closed")))}</div>
    ${
      mistakes.length
        ? `<span class="lbl">${esc(t("debrief.mistakes"))}</span>
           <ul class="statlist">${mistakes
             .map((item) => `<li class="bad">${esc(interpolateText(item))}</li>`)
             .join("")}</ul>`
        : ""
    }
    ${
      failure
        ? `<span class="lbl">${esc(t("debrief.lastCheck"))}</span>
           <div class="failurebox">
             <div><span>${esc(t("master.expected"))}</span><p class="tx">${esc(
               interpolateText(failure.expected) || "—",
             )}</p></div>
             <div><span>${esc(t("master.said"))}</span><p class="tx">${esc(
               interpolateText(failure.actual) || "—",
             )}</p></div>
             <div><span>${esc(t("master.why"))}</span><p>${esc(interpolateText(failure.reason) || "")}</p></div>
           </div>`
        : ""
    }
    ${
      state.mode === "master"
        ? `<p class="pnote">${esc(
            t("master.judged", {
              format:
                state.mission?.modes?.master?.strictFormat ||
                "CALLSIGN + PROWORD + READBACK",
            }),
          )}</p>`
        : ""
    }`;

  modal(t("debrief.title"), html, [
    { label: t("debrief.missions"), onClick: () => backToMissions() },
    {
      label: t(state.mode === "master" ? "master.restartBtn" : "debrief.again"),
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
  silenceEffects();
  closeTypeForm();
  ensureMap();
  show("viewMissions");
  requestAnimationFrame(() => map?.resize());
}

/* ---------------------------------------------------------------- wiring */

function bindPTT() {
  const btn = $("ptt");

  btn.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    if (state.restartRequired) return;
    try {
      btn.setPointerCapture?.(e.pointerId);
    } catch {
      /* some browsers refuse capture; the press still counts */
    }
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

function confirmEnd() {
  modal(t("modal.endTitle"), `<p>${esc(t("modal.endBody"))}</p>`, [
    { label: t("modal.stay") },
    { label: t("modal.end"), primary: true, onClick: () => backToMissions() },
  ]);
}

/* ---------------------------------------------------------- theme, lang */

function currentTheme() {
  const set = document.documentElement.dataset.theme;
  if (set === "light" || set === "dark") return set;
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function syncThemeButton() {
  $("themeBtn").setAttribute(
    "aria-label",
    t(currentTheme() === "dark" ? "app.theme.light" : "app.theme.dark"),
  );
}

function toggleTheme() {
  const next = currentTheme() === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  try {
    localStorage.setItem("pb-theme", next);
  } catch {
    /* storage may be blocked */
  }
  syncThemeButton();
}

function syncLangButton() {
  const other = getLang() === "lv" ? "EN" : "LV";
  $("langBtn").textContent = other;
  $("langBtn").setAttribute("aria-label", t("app.lang"));
}

/** Switch language and redraw whatever is on screen. */
function toggleLang() {
  setLang(getLang() === "lv" ? "en" : "lv");
  syncLangButton();
  syncThemeButton();
  map?.relabel();
  // Pack names are set when the map is built, so rebuild it in the new language.
  loadMissions().catch(() => {});
  if (state.view === "viewBriefing") renderBriefing();
  if (state.view === "viewRadio") {
    $("modeChip").textContent = modeMetaLabel(state.mode);
    if (state.statusKey) setRadioStatus(state.statusKey, state.statusKind);
    renderEnvChip();
    renderTutorial();
    renderMasterPanel();
    if (state.dashboardOpen) renderDashboard({ preserveScroll: true });
  }
}

async function boot() {
  applyStatic();
  syncLangButton();
  syncThemeButton();
  $("themeBtn").onclick = toggleTheme;
  $("langBtn").onclick = toggleLang;
  matchMedia("(prefers-color-scheme: dark)").addEventListener?.(
    "change",
    syncThemeButton,
  );

  bindPTT();
  await loadMissions();

  $("sideTab").onclick = toggleDashboard;
  $("logToggle").onclick = toggleLog;
  $("dashClose").onclick = closeDashboard;

  $("debriefBtn").onclick = () => showDebrief();
  $("exitBtn").onclick = confirmEnd;

  $("typeToggle").onclick = () => {
    if ($("typeForm").classList.contains("hidden")) openTypeForm();
    else closeTypeForm();
  };

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !$("overlay").classList.contains("hidden")) closeModal();
  });
  $("overlay").addEventListener("click", (e) => {
    if (e.target === $("overlay")) closeModal();
  });

  $("typeForm").onsubmit = (e) => {
    e.preventDefault();
    const value = $("typeInput").value.trim();
    if (!value || state.busy || state.transmitting || state.restartRequired) return;
    $("typeInput").value = "";
    sendTurn({ text: value, typed: true });
  };

  $("idBtn").onclick = openCallsignEditor;
  $("back").onclick = () => {
    if (state.preparing) return;
    if (!$("viewRadio").classList.contains("hidden")) confirmEnd();
    else show("viewMissions");
  };

  // Loading the FX module is optional: the radio must work without it.
  loadEffects();

  try {
    const health = await fetch("/api/health").then((r) => r.json());
    setLink(true);
    state.serverStt = Boolean(health.stt);
    if (!health.stt && !recognitionCtor()) {
      addLog({ type: "sys", text: t("radio.noVoice") });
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

boot().catch((err) => showFatal(err, t("fatal.title")));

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
