/**
 * Mission soundscapes: one catalogue shared by the browser (effects.js) and
 * the server (missions.mjs, prompt.mjs). Pure data and functions, no DOM.
 *
 * A mission describes what can be heard in its `environment` block:
 *
 *   "environment": {
 *     "preset": "contact",                       // or ["forest-patrol", "contact"]
 *     "weather": "rain",                         // clear | rain | storm | wind | snow
 *     "radio": { "strength": 3, "stutter": "light", "static": "light", "fading": true },
 *     "ambience": ["wind", { "sound": "engine", "level": 0.5, "on": "net" }],
 *     "events": [{ "sound": "suppressed", "rate": "occasional", "distance": "near" }]
 *   }
 *
 * Every field is optional. Presets apply in order, then the mission's own
 * fields on top. The older shape (weather + hazards + boolean radio flags) is
 * still understood. resolveSoundscape() turns any of it into one canonical
 * object; validateSoundscape() lists what an author got wrong.
 */

/** Continuous sounds. */
export const BEDS = Object.freeze({
  rain: { label: "Rain" },
  "heavy-rain": { label: "Heavy rain" },
  wind: { label: "Wind" },
  fire: { label: "Fire" },
  engine: { label: "Vehicle engine" },
  rotor: { label: "Helicopter" },
});

/** One-shot sounds that recur at random intervals. */
export const EVENTS = Object.freeze({
  gunfire: { label: "Rifle fire" },
  burst: { label: "Automatic fire" },
  suppressed: { label: "Suppressed fire" },
  artillery: { label: "Artillery" },
  mortar: { label: "Mortar" },
  explosion: { label: "Explosion" },
  thunder: { label: "Thunder" },
});

export const WEATHER = Object.freeze(["clear", "rain", "storm", "wind", "snow"]);
export const LEVELS = Object.freeze(["none", "light", "heavy"]);
export const DISTANCES = Object.freeze(["near", "mid", "distant"]);
export const SCOPES = Object.freeze(["local", "net"]);

/** Seconds between repeats of an event, as [min, max]. */
export const RATES = Object.freeze({
  rare: [28, 55],
  occasional: [11, 26],
  frequent: [4, 10],
});

/** What each weather adds by itself, so "weather": "rain" is enough to hear rain. */
const WEATHER_SOUND = {
  rain: [{ sound: "rain" }],
  storm: [{ sound: "heavy-rain" }, { sound: "wind", level: 0.6 }],
  wind: [{ sound: "wind" }],
  snow: [{ sound: "wind", level: 0.35 }],
};
const WEATHER_EVENTS = {
  storm: [{ sound: "thunder", rate: "occasional", distance: "distant" }],
};

/**
 * Named bundles. A mission names one or more and adjusts from there; the
 * catalogue below is what the briefing and the docs list.
 */
export const PRESETS = Object.freeze({
  quiet: {
    label: "Quiet net",
    description: "Analog channel only: faint hiss and the odd crackle.",
  },
  "forest-patrol": {
    label: "Forest patrol",
    description: "Wind in the trees around you.",
    weather: "wind",
    ambience: [{ sound: "wind", level: 0.45 }],
  },
  "rain-patrol": {
    label: "Rain patrol",
    description: "Steady rain, a slightly weaker net.",
    weather: "rain",
    radio: { strength: 4, static: "light" },
  },
  storm: {
    label: "Storm",
    description: "Heavy rain, gusting wind and thunder; static on the net.",
    weather: "storm",
    radio: { strength: 3, static: "heavy", stutter: "light" },
  },
  contact: {
    label: "Contact",
    description: "A firefight nearby: rifle fire and automatic bursts.",
    events: [
      { sound: "gunfire", rate: "frequent", distance: "mid" },
      { sound: "burst", rate: "occasional", distance: "mid" },
    ],
  },
  "suppressed-raid": {
    label: "Suppressed raid",
    description: "Close, quiet work: suppressed shots near you.",
    events: [{ sound: "suppressed", rate: "occasional", distance: "near" }],
  },
  "artillery-zone": {
    label: "Artillery zone",
    description: "Shells and mortar rounds landing at a distance.",
    events: [
      { sound: "artillery", rate: "occasional", distance: "distant" },
      { sound: "mortar", rate: "rare", distance: "mid" },
    ],
  },
  "weak-net": {
    label: "Weak net",
    description: "Bad reception: the signal fades, breaks up and hisses.",
    radio: { strength: 2, stutter: "heavy", static: "heavy", fading: true },
  },
  vehicle: {
    label: "In a vehicle",
    description: "An idling engine under every transmission.",
    ambience: [{ sound: "engine", level: 0.55 }],
  },
  "operator-under-fire": {
    label: "Operator under fire",
    description: "The far station is in contact: you hear their fight through the radio.",
    events: [
      { sound: "burst", rate: "frequent", distance: "mid", on: "net" },
      { sound: "explosion", rate: "occasional", distance: "mid", on: "net" },
    ],
  },
});

/** The channel every mission gets unless it opts out with "analog": false. */
export const DEFAULT_RADIO = Object.freeze({
  strength: 5,
  analog: true,
  stutter: "none",
  static: "none",
  fading: false,
});

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const asArray = (v) => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);
const key = (v) =>
  String(v ?? "")
    .trim()
    .toLowerCase()
    .replace(/[_\s]+/g, "-");

const ALIASES = {
  bombs: "artillery",
  bomb: "artillery",
  shelling: "artillery",
  shells: "artillery",
  explosions: "explosion",
  rifle: "gunfire",
  shots: "gunfire",
  "small-arms": "gunfire",
  automatic: "burst",
  mg: "burst",
  "machine-gun": "burst",
  silenced: "suppressed",
  "suppressed-fire": "suppressed",
  helicopter: "rotor",
  vehicle: "engine",
  truck: "engine",
  storm: "heavy-rain",
  flames: "fire",
  burning: "fire",
};

const soundId = (v) => {
  const k = key(v);
  return ALIASES[k] || k;
};

/** Booleans from the old schema map onto levels: true is heavy, false is none. */
function level(value, fallback) {
  if (value === true) return "heavy";
  if (value === false) return "none";
  const k = key(value);
  return LEVELS.includes(k) ? k : fallback;
}

function strengthOf(value, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  // Old callers pass 0..1; missions use the 1..5 readability scale.
  const five = n <= 1 && n > 0 && !Number.isInteger(n) ? 1 + n * 4 : n;
  return Math.max(1, Math.min(5, Math.round(five)));
}

function bedOf(item) {
  const raw = isObject(item) ? item : { sound: item };
  const sound = soundId(raw.sound);
  const lvl = Number(raw.level);
  return {
    sound,
    level: Number.isFinite(lvl) ? Math.max(0, Math.min(1, lvl)) : 0.6,
    on: SCOPES.includes(raw.on) ? raw.on : "local",
  };
}

function eventOf(item) {
  const raw = isObject(item) ? item : { sound: item };
  const sound = soundId(raw.sound);
  let every = RATES[key(raw.rate)] || RATES.occasional;
  if (Array.isArray(raw.every) && raw.every.length === 2) {
    const [a, b] = raw.every.map(Number);
    if (Number.isFinite(a) && Number.isFinite(b) && a > 0 && b >= a) every = [a, b];
  }
  const lvl = Number(raw.level);
  return {
    sound,
    every: [...every],
    distance: DISTANCES.includes(key(raw.distance)) ? key(raw.distance) : "mid",
    level: Number.isFinite(lvl) ? Math.max(0, Math.min(1, lvl)) : 1,
    on: SCOPES.includes(raw.on) ? raw.on : "local",
  };
}

/** Later entries of the same sound replace earlier ones (a mission overrides its preset). */
function mergeBySound(list) {
  const out = new Map();
  for (const item of list) out.set(`${item.sound}:${item.on}`, item);
  return [...out.values()];
}

/**
 * Any environment block -> the canonical soundscape:
 *   { presets, weather, radio: { strength 1-5, analog, stutter, static, fading },
 *     ambience: [{ sound, level, on }], events: [{ sound, every, distance, level, on }] }
 */
export function resolveSoundscape(environment) {
  const env = isObject(environment) ? environment : {};
  if (env.resolved === true) return env;
  if (isObject(env.soundscape) && env.soundscape.resolved === true) return env.soundscape;
  const presets = asArray(env.preset ?? env.presets)
    .map(key)
    .filter((p) => PRESETS[p]);
  const layers = [...presets.map((p) => PRESETS[p]), env];

  let weather = "clear";
  const radio = { ...DEFAULT_RADIO };
  let ambience = [];
  let events = [];

  for (const layer of layers) {
    if (layer.weather !== undefined) {
      const w = key(layer.weather);
      weather = WEATHER.includes(w)
        ? w
        : /rain|shower|drizzle/.test(w)
          ? "rain"
          : weather;
    }
    if (isObject(layer.radio)) {
      const r = layer.radio;
      if (r.strength !== undefined)
        radio.strength = strengthOf(r.strength, radio.strength);
      if (r.analog !== undefined) radio.analog = r.analog !== false;
      if (r.stutter !== undefined) radio.stutter = level(r.stutter, radio.stutter);
      if (r.static !== undefined) radio.static = level(r.static, radio.static);
      if (r.fading !== undefined) radio.fading = r.fading === true;
    }
    ambience = ambience.concat(asArray(layer.ambience).map(bedOf));
    events = events.concat(asArray(layer.events).map(eventOf));

    // The old schema: hazards stood for both a bed and recurring events.
    for (const hazard of asArray(layer.hazards).map(soundId)) {
      if (hazard === "fire") ambience.push(bedOf("fire"));
      else if (EVENTS[hazard])
        events.push(eventOf({ sound: hazard, distance: "distant" }));
    }
  }

  // Weather is heard unless the mission already placed that sound itself.
  const placed = new Set(ambience.map((b) => b.sound));
  const weatherBeds = (WEATHER_SOUND[weather] || [])
    .map(bedOf)
    .filter((b) => !placed.has(b.sound));
  const placedEvents = new Set(events.map((e) => e.sound));
  const weatherEvents = (WEATHER_EVENTS[weather] || [])
    .map(eventOf)
    .filter((e) => !placedEvents.has(e.sound));

  return {
    resolved: true,
    presets,
    weather,
    radio,
    ambience: mergeBySound([...weatherBeds, ...ambience]).filter((b) => BEDS[b.sound]),
    events: mergeBySound([...weatherEvents, ...events]).filter((e) => EVENTS[e.sound]),
  };
}

/** Problems an author should fix, as plain sentences. Empty means valid. */
export function validateSoundscape(environment) {
  const env = isObject(environment) ? environment : {};
  const errors = [];
  for (const p of asArray(env.preset ?? env.presets)) {
    if (!PRESETS[key(p)]) {
      errors.push(`unknown preset "${p}"; use one of ${Object.keys(PRESETS).join(", ")}`);
    }
  }
  if (env.weather !== undefined && !WEATHER.includes(key(env.weather))) {
    errors.push(`weather must be one of ${WEATHER.join(", ")}`);
  }
  if (env.radio !== undefined && !isObject(env.radio)) {
    errors.push("radio must be an object");
  } else if (isObject(env.radio)) {
    const r = env.radio;
    if (r.strength !== undefined && !Number.isFinite(Number(r.strength))) {
      errors.push("radio.strength must be a number from 1 to 5");
    }
    for (const field of ["stutter", "static"]) {
      const v = r[field];
      if (v !== undefined && typeof v !== "boolean" && !LEVELS.includes(key(v))) {
        errors.push(`radio.${field} must be one of ${LEVELS.join(", ")}`);
      }
    }
  }
  for (const item of asArray(env.ambience)) {
    const id = soundId(isObject(item) ? item.sound : item);
    if (!BEDS[id]) {
      errors.push(`unknown ambience "${id}"; use one of ${Object.keys(BEDS).join(", ")}`);
    }
  }
  for (const item of asArray(env.events)) {
    const raw = isObject(item) ? item : { sound: item };
    const id = soundId(raw.sound);
    if (!EVENTS[id]) {
      errors.push(`unknown event "${id}"; use one of ${Object.keys(EVENTS).join(", ")}`);
    }
    if (raw.rate !== undefined && !RATES[key(raw.rate)]) {
      errors.push(`event "${id}" rate must be one of ${Object.keys(RATES).join(", ")}`);
    }
    if (raw.distance !== undefined && !DISTANCES.includes(key(raw.distance))) {
      errors.push(`event "${id}" distance must be one of ${DISTANCES.join(", ")}`);
    }
  }
  return errors;
}

/** True when the mission adds nothing beyond the default analog channel. */
export function isDefaultSoundscape(scape) {
  const r = scape.radio;
  return (
    scape.weather === "clear" &&
    !scape.ambience.length &&
    !scape.events.length &&
    r.strength >= 5 &&
    r.stutter === "none" &&
    r.static === "none" &&
    !r.fading
  );
}

/** Sounds that come from the scene (used for map and briefing summaries). */
export function soundsOf(scape) {
  return [...scape.ambience.map((b) => b.sound), ...scape.events.map((e) => e.sound)];
}
