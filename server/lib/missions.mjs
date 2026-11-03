import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./prompt.mjs";
import { generateDetails } from "./details.mjs";
import { callsignDetails, safeCallsign } from "./callsign.mjs";
import { STRICT_FORMAT } from "./comm-format.mjs";

const DIR = path.join(ROOT, "missions");

export { STRICT_FORMAT };

export const MODES = ["standard", "tutorial", "master"];

export const VOICE_PRESETS = [
  "calm-male",
  "tense-female",
  "field-radio",
  "drill-instructor",
];

/** Neural voices used when a preset reaches the TTS layer. */
export const VOICE_PRESET_VOICES = {
  "calm-male": "en-US-GuyNeural",
  "tense-female": "en-US-JennyNeural",
  "field-radio": "en-US-EricNeural",
  "drill-instructor": "en-US-ChristopherNeural",
};

export const WEATHER = ["clear", "rain"];
export const HAZARDS = ["fire", "bombs"];

/** Identifiers the browser effects layer understands. */
export const ENVIRONMENT_IDS = [
  "clear",
  "rain",
  "fire",
  "bombs",
  "radio-strength",
  "stutters",
];

export const CATEGORIES = [
  {
    id: "starter",
    label: "Starter missions",
    blurb: "The three procedures every net runs on. Master these before anything else.",
    map: { city: "Riga", country: "Latvia", lat: 56.9496, lng: 24.1052 },
  },
  {
    id: "advanced",
    label: "Field conditions",
    blurb: "Rain, fire, explosions and a failing radio. Same procedure, worse night.",
    map: { city: "Jēkabpils", country: "Latvia", lat: 56.4972, lng: 25.857 },
  },
];

const DEFAULT_OPERATOR = "BRAVO TWO ONE";
const DEFAULT_OPERATOR_VOICE = "en-US-GuyNeural";
const DEFAULT_ENVIRONMENT = {
  weather: "clear",
  hazards: [],
  radio: { strength: 5, stutter: false, static: false },
};

/* ------------------------------------------------------------------ helpers */

const isObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const isNonEmpty = (v) => typeof v === "string" && v.trim().length > 0;
const asString = (v) => (typeof v === "string" ? v : v == null ? "" : String(v));
const asArray = (v) => (Array.isArray(v) ? v : []);

function warn(...args) {
  console.warn("[missions]", ...args);
}

function hasSchema(raw) {
  return isObject(raw?.briefing) && isObject(raw?.modes);
}

function isLegacy(raw) {
  return !hasSchema(raw) && isObject(raw?.base) && isObject(raw?.variants);
}

/**
 * The mission builder keeps a legacy base/variants block alongside the new
 * schema so randomisation still works. Values in `variables` may be plain
 * values or builder descriptors such as { source, value, description }.
 */
function declaredVariables(raw, call = {}) {
  const out = {};
  for (const [key, def] of Object.entries(isObject(raw) ? raw : {})) {
    if (isObject(def) && ("source" in def || "description" in def)) {
      if (def.value !== undefined) out[key] = def.value;
      else if (def.source === "player") out[key] = call.player_callsign;
      // `source: "variant"` values arrive through generated details.
    } else {
      out[key] = def;
    }
  }
  return out;
}

/** Replace {{placeholders}} in strings, arrays and object values. */
export function interpolate(value, details) {
  if (typeof value === "string") {
    return value.replace(/\{\{(\w+)\}\}/g, (_, key) =>
      details?.[key] !== undefined ? String(details[key]) : "",
    );
  }
  if (Array.isArray(value)) return value.map((v) => interpolate(v, details));
  if (isObject(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, interpolate(v, details)]),
    );
  }
  return value;
}

/* ------------------------------------------------------- environment schema */

function weatherId(value, fallback = "clear") {
  const raw = asString(value || fallback).toLowerCase();
  if (/rain|drizzle|mist|shower|storm|snow|thunder/.test(raw)) return "rain";
  return "clear";
}

export function normaliseEnvironment(environment, fallbackWeather = "clear") {
  const env = isObject(environment) ? environment : {};
  const weather = WEATHER.includes(env.weather)
    ? env.weather
    : weatherId(env.weather || fallbackWeather);

  const hazards = asArray(env.hazards)
    .map((h) => asString(h).toLowerCase())
    .filter((h, i, all) => HAZARDS.includes(h) && all.indexOf(h) === i);

  const radioRaw = isObject(env.radio) ? env.radio : {};
  const strengthValue = Number(radioRaw.strength);
  const strength = Number.isFinite(strengthValue)
    ? Math.max(0, Math.min(5, Math.round(strengthValue)))
    : DEFAULT_ENVIRONMENT.radio.strength;

  const radio = {
    strength,
    stutter: radioRaw.stutter === true,
    static: radioRaw.static === true,
  };

  const effects = [];
  effects.push(weather === "rain" ? "rain" : "clear");
  if (hazards.includes("fire")) effects.push("fire");
  if (hazards.includes("bombs")) effects.push("bombs");
  if (radio.strength <= 2) effects.push("radio-strength");
  if (radio.stutter) effects.push("stutters");

  return {
    weather,
    hazards,
    radio,
    effects,
    identifiers: [...effects],
  };
}

/* -------------------------------------------------------------- validation */

/**
 * Structural validation for the shared mission schema. Legacy mission files
 * (base + variants) are accepted so the server can load either generation
 * while the content is migrated.
 *
 * Missions that fail validation are still loaded when they have an id and a
 * title: a missing optional block should degrade a mission, not empty the
 * whole catalogue.
 */
export function validateMission(raw) {
  const errors = [];
  if (!isObject(raw)) return { ok: false, errors: ["mission must be a JSON object"] };
  if (!isNonEmpty(raw.id)) errors.push("id must be a non-empty string");
  if (!isNonEmpty(raw.title)) errors.push("title must be a non-empty string");

  if (isLegacy(raw)) return { ok: errors.length === 0, errors, legacy: true };

  if (!isObject(raw.briefing)) {
    errors.push("briefing is required");
  } else {
    if (typeof raw.briefing.overview !== "string") {
      errors.push("briefing.overview must be a string");
    }
    if (!Array.isArray(raw.briefing.expect)) {
      errors.push("briefing.expect must be an array");
    }
    if (!Array.isArray(raw.briefing.radioExamples)) {
      errors.push("briefing.radioExamples must be an array");
    } else {
      raw.briefing.radioExamples.forEach((example, i) => {
        if (!isObject(example)) {
          errors.push(`briefing.radioExamples[${i}] must be an object`);
          return;
        }
        if (typeof example.prompt !== "string") {
          errors.push(`briefing.radioExamples[${i}].prompt must be a string`);
        }
        if (typeof example.reply !== "string") {
          errors.push(`briefing.radioExamples[${i}].reply must be a string`);
        }
        if (typeof example.explain !== "string") {
          errors.push(`briefing.radioExamples[${i}].explain must be a string`);
        }
      });
    }
  }

  if (!isObject(raw.modes)) {
    errors.push("modes is required");
  } else {
    if (!isObject(raw.modes.standard)) {
      errors.push("modes.standard must be an object");
    }

    if (!isObject(raw.modes.tutorial)) {
      errors.push("modes.tutorial is required");
    } else {
      if (typeof raw.modes.tutorial.enabled !== "boolean") {
        errors.push("modes.tutorial.enabled must be a boolean");
      }
      if (!Array.isArray(raw.modes.tutorial.steps)) {
        errors.push("modes.tutorial.steps must be an array");
      } else {
        raw.modes.tutorial.steps.forEach((step, i) => {
          if (!isObject(step)) {
            errors.push(`modes.tutorial.steps[${i}] must be an object`);
            return;
          }
          for (const key of ["radioMessage", "expectedReply", "explanation", "hint"]) {
            if (typeof step[key] !== "string") {
              errors.push(`modes.tutorial.steps[${i}].${key} must be a string`);
            }
          }
        });
      }
    }

    if (!isObject(raw.modes.master)) {
      errors.push("modes.master is required");
    } else {
      if (typeof raw.modes.master.enabled !== "boolean") {
        errors.push("modes.master.enabled must be a boolean");
      }
      if (raw.modes.master.strictFormat !== STRICT_FORMAT) {
        errors.push(`modes.master.strictFormat must be "${STRICT_FORMAT}"`);
      }
      if (typeof raw.modes.master.restartOnFailure !== "boolean") {
        errors.push("modes.master.restartOnFailure must be a boolean");
      }
    }
  }

  if (!isObject(raw.variables)) errors.push("variables must be an object");

  if (!Array.isArray(raw.missionPlan)) {
    errors.push("missionPlan must be an array");
  } else {
    raw.missionPlan.forEach((step, i) => {
      if (!isObject(step)) {
        errors.push(`missionPlan[${i}] must be an object`);
        return;
      }
      if (typeof step.id !== "string")
        errors.push(`missionPlan[${i}].id must be a string`);
      if (typeof step.instruction !== "string") {
        errors.push(`missionPlan[${i}].instruction must be a string`);
      }
      if (typeof step.checkpoint !== "boolean") {
        errors.push(`missionPlan[${i}].checkpoint must be a boolean`);
      }
    });
  }

  if (!isObject(raw.environment)) {
    errors.push("environment is required");
  } else {
    if (!WEATHER.includes(raw.environment.weather)) {
      errors.push(`environment.weather must be one of ${WEATHER.join(", ")}`);
    }
    if (!Array.isArray(raw.environment.hazards)) {
      errors.push("environment.hazards must be an array");
    } else if (raw.environment.hazards.some((h) => !HAZARDS.includes(h))) {
      errors.push(`environment.hazards may only contain ${HAZARDS.join(", ")}`);
    }
    if (!isObject(raw.environment.radio)) {
      errors.push("environment.radio must be an object");
    } else {
      if (typeof raw.environment.radio.strength !== "number") {
        errors.push("environment.radio.strength must be a number");
      }
      if (typeof raw.environment.radio.stutter !== "boolean") {
        errors.push("environment.radio.stutter must be a boolean");
      }
      if (typeof raw.environment.radio.static !== "boolean") {
        errors.push("environment.radio.static must be a boolean");
      }
    }
  }

  if (!Array.isArray(raw.voicePresets)) {
    errors.push("voicePresets must be an array");
  } else if (raw.voicePresets.some((v) => !VOICE_PRESETS.includes(v))) {
    errors.push(`voicePresets may only contain ${VOICE_PRESETS.join(", ")}`);
  }

  return { ok: errors.length === 0, errors, legacy: false };
}

/* --------------------------------------------------------------- normalise */

function normaliseTutorial(raw) {
  const tutorial = isObject(raw) ? raw : {};
  const steps = asArray(tutorial.steps)
    .map((step) => ({
      radioMessage: asString(step?.radioMessage),
      expectedReply: asString(step?.expectedReply),
      explanation: asString(step?.explanation),
      hint: asString(step?.hint),
    }))
    .filter((step) => step.radioMessage || step.expectedReply);

  return {
    enabled: tutorial.enabled === true,
    ...(typeof tutorial.title === "string" ? { title: tutorial.title } : {}),
    ...(typeof tutorial.closing === "string" ? { closing: tutorial.closing } : {}),
    steps,
  };
}

function normalisePlan(raw) {
  return asArray(raw)
    .map((step, i) => ({
      id: isNonEmpty(step?.id) ? step.id : `step-${i + 1}`,
      instruction: asString(step?.instruction),
      checkpoint: step?.checkpoint !== false,
    }))
    .filter((step) => step.instruction);
}

function normaliseNew(raw) {
  const briefing = isObject(raw.briefing) ? raw.briefing : {};
  const overview = asString(briefing.overview);

  return {
    ...raw,
    id: raw.id,
    order: Number.isFinite(raw.order) ? raw.order : 99,
    category: isNonEmpty(raw.category) ? raw.category : "starter",
    title: raw.title,
    summary: isNonEmpty(raw.summary) ? raw.summary : overview,
    teaches: asArray(raw.teaches).map(asString).filter(Boolean),
    difficulty: isNonEmpty(raw.difficulty) ? raw.difficulty : "operator",
    briefing: {
      ...briefing,
      overview,
      expect: asArray(briefing.expect).map(asString).filter(Boolean),
      radioExamples: asArray(briefing.radioExamples)
        .map((example) => ({
          prompt: asString(example?.prompt),
          reply: asString(example?.reply),
          explain: asString(example?.explain),
        }))
        .filter((example) => example.prompt),
    },
    modes: {
      standard: isObject(raw.modes?.standard) ? raw.modes.standard : {},
      tutorial: normaliseTutorial(raw.modes?.tutorial),
      master: {
        enabled: raw.modes?.master?.enabled !== false,
        strictFormat: STRICT_FORMAT,
        restartOnFailure: raw.modes?.master?.restartOnFailure !== false,
      },
    },
    variables: isObject(raw.variables) ? raw.variables : {},
    missionPlan: normalisePlan(raw.missionPlan),
    environment: normaliseEnvironment(raw.environment),
    voicePresets: asArray(raw.voicePresets).filter((v) => VOICE_PRESETS.includes(v))
      .length
      ? asArray(raw.voicePresets).filter((v) => VOICE_PRESETS.includes(v))
      : [...VOICE_PRESETS],
    _legacy: isObject(raw.base) && isObject(raw.variants) ? raw : null,
  };
}

function normaliseLegacy(raw) {
  const base = raw.base || {};
  const variants = raw.variants || {};
  const drill = variants.drill || {};
  const live = variants.live || {};
  const objectives = asArray(base.objectives).map(asString).filter(Boolean);
  const opening = asString(base.opening);
  const exampleOpening = asString(base.example_opening);

  return {
    ...raw,
    id: raw.id,
    order: Number.isFinite(raw.order) ? raw.order : 99,
    category: isNonEmpty(raw.category) ? raw.category : "starter",
    title: raw.title,
    summary: isNonEmpty(raw.summary) ? raw.summary : asString(base.brief),
    teaches: asArray(raw.teaches).map(asString).filter(Boolean),
    difficulty: isNonEmpty(raw.difficulty) ? raw.difficulty : "operator",
    briefing: {
      overview: asString(base.brief),
      expect: objectives,
      radioExamples: exampleOpening
        ? [
            {
              prompt: exampleOpening,
              reply: "",
              explain:
                "Open the net with the receiving station's callsign first, then THIS IS and your own callsign.",
            },
          ]
        : [],
      opening,
    },
    modes: {
      standard: {
        label: "STANDARD",
        tagline: live.tagline || "Randomised details every run.",
        randomised: Boolean(live.fields),
        strictness: base.strictness || "OPERATOR",
      },
      tutorial: { enabled: false, steps: [] },
      master: {
        enabled: true,
        strictFormat: STRICT_FORMAT,
        restartOnFailure: true,
      },
    },
    variables: isObject(base.fixed_details) ? { ...base.fixed_details } : {},
    missionPlan: objectives.map((instruction, i) => ({
      id: `step-${i + 1}`,
      instruction,
      checkpoint: true,
    })),
    environment: normaliseEnvironment(
      {
        weather: weatherId(drill.details?.weather),
        hazards: [],
        radio: { strength: 5, stutter: false, static: false },
      },
      drill.details?.weather,
    ),
    voicePresets: [...VOICE_PRESETS],
    _legacy: raw,
  };
}

export function normaliseMission(raw) {
  return isLegacy(raw) ? normaliseLegacy(raw) : normaliseNew(raw);
}

/* ------------------------------------------------------------------- load */

export function loadMissions() {
  let files = [];
  try {
    files = fs.readdirSync(DIR).filter((f) => f.toLowerCase().endsWith(".json"));
  } catch (err) {
    warn("could not read missions directory:", err.message);
    return [];
  }

  const missions = [];
  for (const file of files) {
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(DIR, file), "utf8"));
      if (!isNonEmpty(raw?.id) || !isNonEmpty(raw?.title)) {
        warn(`${file}: skipped, missing id or title`);
        continue;
      }
      const validation = validateMission(raw);
      if (!validation.ok) {
        warn(
          `${file}: ${validation.errors.length} schema warning(s): ${validation.errors.join("; ")}`,
        );
      }
      missions.push(normaliseMission(raw));
    } catch (err) {
      warn(`${file}: skipped, ${err.message}`);
    }
  }

  return missions.sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
}

export function findMission(id) {
  return loadMissions().find((m) => m.id === id) || null;
}

/* --------------------------------------------------------------- catalogue */

function resolveStations(mission, details, callsign) {
  const legacy = mission._legacy?.base;
  const std = mission.modes?.standard || {};

  const pick = (...values) => {
    for (const value of values) {
      if (isNonEmpty(value)) return interpolate(value, details);
    }
    return "";
  };

  const rawNet = legacy?.net ||
    (isObject(mission.net) ? mission.net : null) ||
    (isObject(std.net) ? std.net : null) || {
      name: "TRAINING NET",
      channel: "CHARLIE TWO",
    };
  const net = interpolate(rawNet, details);

  const aiCallsign = pick(
    legacy?.stations?.ai?.callsign,
    mission.stations?.ai?.callsign,
    std.operatorCallsign,
    std.aiCallsign,
    mission.operatorCallsign,
    details.operator_callsign,
    details.operatorCallsign,
    details.hq_callsign,
    DEFAULT_OPERATOR,
  );

  return {
    net,
    terrain: pick(
      legacy?.terrain,
      mission.terrain,
      std.terrain,
      mission.briefing?.terrain,
    ),
    ai: {
      callsign: aiCallsign || DEFAULT_OPERATOR,
      role: pick(
        legacy?.stations?.ai?.role,
        mission.stations?.ai?.role,
        std.role,
        "duty radio operator",
      ),
      personality: pick(
        legacy?.stations?.ai?.personality,
        mission.stations?.ai?.personality,
        std.personality,
        "clipped, procedural and precise. Has other stations to service.",
      ),
      voice: pick(
        legacy?.stations?.ai?.voice,
        mission.stations?.ai?.voice,
        std.voice,
        mission.voice,
        DEFAULT_OPERATOR_VOICE,
      ),
    },
    player: {
      callsign,
      role: pick(
        legacy?.stations?.player?.role,
        mission.stations?.player?.role,
        std.playerRole,
        "patrol commander",
      ),
    },
  };
}

function publicTutorial(tutorial, details) {
  const t = tutorial || { enabled: false, steps: [] };
  return {
    enabled: Boolean(t.enabled),
    ...(t.title ? { title: interpolate(t.title, details) } : {}),
    ...(t.closing ? { closing: interpolate(t.closing, details) } : {}),
    stepCount: t.steps?.length || 0,
    steps: interpolate(t.steps || [], details),
  };
}

/**
 * The browser-safe view of a mission. Secret *answers* live in the tutorial
 * steps and variables; the UI needs the steps to run the walkthrough, and the
 * briefing already gives the player their own figures, so both are included.
 */
export function publicMission(
  mission,
  callsign = safeCallsign(),
  detailsOverride = null,
) {
  const call = callsignDetails(callsign);
  const fixed = mission._legacy?.base?.fixed_details || {};
  const drill = mission._legacy?.variants?.drill?.details || {};
  const declared = declaredVariables(mission.variables, call);
  const seed = { ...fixed, ...declared, ...drill, ...call };
  const details = detailsOverride
    ? { ...seed, ...detailsOverride }
    : interpolate(seed, seed);
  const stations = resolveStations(mission, details, call.player_callsign);
  const briefing = mission.briefing || { overview: "", expect: [], radioExamples: [] };

  const examples = interpolate(briefing.radioExamples || [], details);
  const category = CATEGORIES.find((c) => c.id === mission.category);

  return {
    id: mission.id,
    order: mission.order,
    category: mission.category,
    title: mission.title,
    summary: interpolate(mission.summary || briefing.overview || "", details),
    teaches: interpolate(mission.teaches || [], details),
    difficulty: mission.difficulty,
    briefing: {
      overview: interpolate(briefing.overview || "", details),
      expect: interpolate(briefing.expect || [], details),
      radioExamples: examples,
    },
    modes: {
      standard: interpolate(mission.modes?.standard || {}, details),
      tutorial: publicTutorial(mission.modes?.tutorial, details),
      master: {
        enabled: mission.modes?.master?.enabled !== false,
        strictFormat: STRICT_FORMAT,
        restartOnFailure: mission.modes?.master?.restartOnFailure !== false,
      },
    },
    variables: details,
    missionPlan: interpolate(mission.missionPlan || [], details),
    environment: mission.environment || normaliseEnvironment(),
    voicePresets:
      mission.voicePresets?.length > 0 ? mission.voicePresets : [...VOICE_PRESETS],

    // Compatibility fields consumed by the previous UI and by scripts.
    brief: interpolate(briefing.overview || "", details),
    objectives: interpolate(briefing.expect || [], details),
    exampleOpening: examples[0]?.prompt || "",
    net: stations.net,
    terrain: stations.terrain,
    playerCallsign: call.player_callsign,
    operatorCallsign: stations.ai.callsign,
    location: category?.map?.city || null,
    map: mission.map || null,
    variants: mission._legacy
      ? Object.entries(mission._legacy.variants || {}).map(([id, v]) => ({
          id,
          label: v.label,
          tagline: v.tagline,
        }))
      : [
          {
            id: "standard",
            label: "STANDARD",
            tagline: "Randomised details, full radio procedure.",
          },
          {
            id: "tutorial",
            label: "TUTORIAL",
            tagline: "Every message explained before you answer.",
          },
          {
            id: "master",
            label: "MASTER",
            tagline: `Strict ${STRICT_FORMAT}. One format error restarts the run.`,
          },
        ],
  };
}

export function publicMissions(callsign = safeCallsign()) {
  const missions = loadMissions().map((mission) => publicMission(mission, callsign));
  const used = new Set(missions.map((m) => m.category));

  return {
    callsign,
    missions,
    // Pack metadata (name, blurb, map point) travels with the list so the map
    // can draw more than one pack without guessing.
    categories: CATEGORIES.filter((c) => used.has(c.id)).map(
      ({ id, label, blurb, map }) => ({
        id,
        label,
        blurb,
        map,
      }),
    ),
  };
}

/** Kept for the older grouped mission browser and its scripts. */
export function catalogue(callsign = safeCallsign()) {
  const missions = loadMissions();
  return CATEGORIES.map((c) => ({
    ...c,
    missions: missions
      .filter((m) => m.category === c.id)
      .map((m) => publicMission(m, callsign)),
  })).filter((c) => c.missions.length);
}

/* -------------------------------------------------------------- run build */

function quotedTransmission(text, details) {
  const rendered = interpolate(asString(text), details);
  const quoted = [...rendered.matchAll(/["'“]([^"'”]+)["'”]/g)]
    .map((match) => match[1].trim())
    .filter((line) => /\b(OVER|OUT)\s*[.!]?\s*$/i.test(line));
  return quoted[0] || null;
}

function openingTransmission(mission, details, stations) {
  const std = mission.modes?.standard || {};
  const candidates = [
    std.firstMessage,
    std.first_message,
    std.opening,
    mission.briefing?.firstMessage,
    mission.briefing?.opening,
    mission._legacy?.base?.opening,
  ];

  for (const candidate of candidates) {
    if (!isNonEmpty(candidate)) continue;
    const quoted = quotedTransmission(candidate, details);
    if (quoted) return quoted;
    if (/\b(OVER|OUT)\s*[.!]?\s*$/i.test(candidate.trim())) {
      return interpolate(candidate, details).trim();
    }
  }

  return `${stations.player.callsign}, THIS IS ${stations.ai.callsign}, RADIO CHECK, OVER.`;
}

function legacyVariantFor(mission, mode, requested) {
  if (!mission._legacy) return null;
  const variants = mission._legacy.variants || {};
  if (requested && variants[requested]) return requested;
  if (mode === "tutorial" && variants.drill) return "drill";
  if (variants.live?.fields) return "live";
  if (variants.drill) return "drill";
  return Object.keys(variants)[0] || null;
}

/**
 * Build one concrete run. Standard and master randomise details when the
 * mission declares generated fields; tutorial stays deterministic so the
 * scripted steps match what the player hears.
 */
export async function buildRun(
  mission,
  modeOrVariant = "standard",
  callsign = safeCallsign(),
  options = {},
) {
  const requestedVariant =
    (options.variant && ["drill", "live"].includes(options.variant)
      ? options.variant
      : null) || (["drill", "live"].includes(modeOrVariant) ? modeOrVariant : null);

  const mode = MODES.includes(modeOrVariant) ? modeOrVariant : "standard";
  const legacyVariant = legacyVariantFor(mission, mode, requestedVariant);

  const call = callsignDetails(callsign);
  const fixed = mission._legacy?.base?.fixed_details || {};
  const declared = declaredVariables(mission.variables, call);
  const seed = { ...fixed, ...declared, ...call };
  const variables = interpolate(interpolate(seed, seed), { ...seed, ...call });

  let generated = {};

  if (mission._legacy) {
    const variant = mission._legacy.variants?.[legacyVariant] || {};
    if (variant.fields) {
      generated = await generateDetails(variant.fields);
    } else {
      generated = { ...(variant.details || {}) };
    }
  } else if (mode !== "tutorial") {
    const fields = mission.modes?.standard?.fields || mission.fields;
    if (isObject(fields) && Object.keys(fields).length) {
      generated = await generateDetails(fields);
    }
  }

  const details = interpolate(
    { ...variables, ...generated, ...call },
    { ...variables, ...generated, ...call },
  );
  const stations = resolveStations(mission, details, call.player_callsign);
  const environment = mission.environment || normaliseEnvironment();
  const plan = interpolate(mission.missionPlan || [], details);
  const briefing = interpolate(mission.briefing || {}, details);
  const tutorialSource = mission.modes?.tutorial || { enabled: false, steps: [] };
  const tutorial = {
    enabled: Boolean(tutorialSource.enabled),
    ...(tutorialSource.title
      ? { title: interpolate(tutorialSource.title, details) }
      : {}),
    closing: interpolate(tutorialSource.closing || "ROGER, OUT.", details),
    steps: interpolate(tutorialSource.steps || [], details),
  };

  const objectives =
    asArray(briefing.expect).length > 0
      ? briefing.expect
      : plan.map((step) => step.instruction);

  const checkpoints = plan
    .filter((step) => step.checkpoint)
    .map((step) => step.instruction);

  const legacyBase = mission._legacy?.base;
  const groundTruth = legacyBase
    ? interpolate(legacyBase.ground_truth_template || [], details)
    : [
        ...Object.entries(details)
          .filter(
            ([key]) =>
              ![
                "player_callsign",
                "board_callsign",
                "operator_callsign",
                "operatorCallsign",
              ].includes(key),
          )
          .map(
            ([key, value]) =>
              `${key.replaceAll("_", " ")}: ${
                typeof value === "string" ? value : JSON.stringify(value)
              }`,
          ),
        ...plan.map((step) => `mission plan ${step.id}: ${step.instruction}`),
      ];

  const strictness =
    mode === "master"
      ? "EVALUATOR"
      : mode === "tutorial"
        ? "RECRUIT"
        : legacyBase?.strictness || "OPERATOR";

  const opening = legacyBase
    ? interpolate(legacyBase.opening || "", details)
    : asString(mission.modes?.standard?.opening || "");

  const scenario = {
    id: mission.id,
    title: mission.title,
    strictness,
    mode,
    net: stations.net,
    stations,
    terrain: stations.terrain,
    setting: {
      terrain: stations.terrain,
      time: details.time || "",
      weather: environment.weather,
    },
    environment,
    briefing,
    plan,
    variables: details,
    opening,
    objectives,
    completion:
      checkpoints.length > 0
        ? checkpoints
        : asArray(briefing.expect).length
          ? briefing.expect
          : objectives,
    common_errors: legacyBase
      ? asArray(legacyBase.common_errors)
      : asArray(mission.modes?.standard?.commonErrors),
    ground_truth: groundTruth,
  };

  const intel = legacyBase
    ? interpolate(legacyBase.player_intel_template || {}, details)
    : details;

  return {
    mode,
    variant: legacyVariant || mode,
    callsign: call.player_callsign,
    details,
    scenario,
    environment,
    tutorial,
    voice: stations.ai.voice,
    firstMessage: openingTransmission(mission, details, stations),
    packet: {
      intel,
      time: details.time || "",
      weather: environment.weather,
      variables: details,
      missionPlan: plan,
    },
  };
}

/** Resolve a preset to a neural voice, falling back to the mission's voice. */
export function voiceForPreset(preset, fallback = DEFAULT_OPERATOR_VOICE) {
  return VOICE_PRESET_VOICES[preset] || fallback || DEFAULT_OPERATOR_VOICE;
}

export function resolveVoicePreset(mission, requested) {
  const allowed =
    mission?.voicePresets?.length > 0 ? mission.voicePresets : VOICE_PRESETS;
  if (requested && VOICE_PRESETS.includes(requested)) return requested;
  return allowed[0] || VOICE_PRESETS[0];
}
