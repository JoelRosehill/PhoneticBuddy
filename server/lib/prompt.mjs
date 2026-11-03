import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

let cachedPrompt = null;

/** The operator role spec lives in prompts/radio-operator.md inside a fenced block. */
export function systemPrompt() {
  if (cachedPrompt) return cachedPrompt;
  const md = fs.readFileSync(path.join(ROOT, "prompts/radio-operator.md"), "utf8");
  const m = md.match(/```\r?\n([\s\S]*?)\r?\n```/);
  if (!m) throw new Error("system prompt block not found in radio-operator.md");
  cachedPrompt = m[1].trim();
  return cachedPrompt;
}

/** What the exercise mode means for the operator's behaviour. */
export function modeInstructions(mode) {
  switch (mode) {
    case "tutorial":
      return [
        "TUTORIAL MODE: the server runs a scripted walkthrough and explains each",
        "exchange before the player answers. If you are asked to speak, stay in",
        "character, keep every transmission short, and do not add praise or",
        "lectures: teach through the procedure itself.",
      ].join("\n");
    case "master":
      return [
        "MASTER MODE: the player must use the strict format CALLSIGN + PROWORD +",
        "READBACK on every transmission: the called station, then THIS IS and the",
        "player's own callsign, then the action proword, then any figures read back,",
        "then OVER or OUT. The server validates each transmission and ends the run",
        "on a format error. You do not warn, coach, or grade during the run: stay in",
        "character and let the server handle failures.",
      ].join("\n");
    default:
      return [
        "STANDARD MODE: the player runs the mission at full radio speed. Be",
        "realistic and in character. Correct genuine procedure errors inside the",
        "radio role, never as a tutor.",
      ].join("\n");
  }
}

/** True when the link itself is poor, not just noisy around the stations. */
function degraded(environment) {
  const radio = environment.radio || {};
  return Boolean(
    environment.weather === "rain" ||
    (environment.hazards || []).length ||
    (radio.strength ?? 5) <= 2 ||
    radio.stutter ||
    radio.static ||
    environment.soundscape?.radio?.fading,
  );
}

function environmentLines(environment) {
  if (!environment) return [];
  const radio = environment.radio || {};
  const lines = [
    `WEATHER: ${environment.weather || "clear"}`,
    `HAZARDS: ${
      Array.isArray(environment.hazards) && environment.hazards.length
        ? environment.hazards.join(", ")
        : "none"
    }`,
    `RADIO QUALITY: strength ${radio.strength ?? 5} of 5` +
      `${radio.stutter ? ", stutter present" : ""}` +
      `${radio.static ? ", static present" : ""}`,
  ];
  // What the two stations can hear, so the operator can react in role (for
  // example by reporting contact). "Local" is the player's side of the net.
  const scape = environment.soundscape;
  if (scape) {
    const named = (list) =>
      list.map((s) => `${s.sound} (${s.distance || "steady"})`).join(", ");
    const near = [...scape.ambience, ...scape.events].filter((s) => s.on === "local");
    const far = [...scape.ambience, ...scape.events].filter((s) => s.on === "net");
    if (near.length) lines.push(`AUDIBLE AT THE PLAYER'S POSITION: ${named(near)}`);
    if (far.length) {
      lines.push(
        `AUDIBLE AT YOUR POSITION (the player hears it behind your voice): ${named(far)}`,
      );
    }
    if (scape.radio.fading) lines.push("RADIO: the signal fades in and out");
    if ((near.length || far.length) && !degraded(environment)) {
      // Background sound on a clean link is scenery: it must not make the
      // operator invent a garbled figure the player sent correctly.
      lines.push(
        "These sounds do not affect readability. Every transmission is received clearly; never ask for a repeat because of them.",
      );
    }
  }
  if (degraded(environment)) {
    lines.push(
      "The net is degraded. Let the conditions intrude on the traffic: ask for",
      "a repeat when a figure is lost, acknowledge a weak signal, and never",
      "invent a figure the interference swallowed.",
    );
  }
  return ["ENVIRONMENT:", ...lines.map((line) => `- ${line}`)];
}

/**
 * The per-turn scenario block. Everything here is fact for the operator:
 * the run's callsigns, the mission plan, the conditions, and what the player
 * is being trained on.
 */
export function scenarioBlock(sc) {
  const gt = Array.isArray(sc.ground_truth)
    ? sc.ground_truth
    : Object.entries(sc.ground_truth || {}).map(
        ([k, v]) =>
          `${k.replaceAll("_", " ")}: ${typeof v === "string" ? v : JSON.stringify(v)}`,
      );

  const plan = Array.isArray(sc.plan) ? sc.plan : [];
  const examples = sc.briefing?.radioExamples || [];
  const dashboardOpen = Boolean(sc.dashboardOpen);

  const lines = [
    "# SCENARIO",
    `ID: ${sc.id}`,
    `TITLE: ${sc.title}`,
    `MODE: ${sc.mode || "standard"}`,
    `STRICTNESS: ${sc.strictness}`,
    "",
    modeInstructions(sc.mode),
    "",
    `YOUR CALLSIGN: ${sc.stations.ai.callsign} (${sc.stations.ai.role})`,
    `YOUR MANNER: ${sc.stations.ai.personality}`,
    `PLAYER CALLSIGN: ${sc.stations.player.callsign} (${sc.stations.player.role})`,
    "Digit words and plain numbers are the same figures: WUN = ONE, TOO = TWO, TREE = THREE, FOWER = FOUR, FIFE = FIVE, AIT = EIGHT, NINER = NINE. BRAVO TOO WUN is BRAVO TWO ONE; never call that a wrong callsign.",
    `NET: ${sc.net.name}, CHANNEL ${sc.net.channel}`,
    `TIME: ${sc.setting.time}  WEATHER: ${sc.setting.weather}`,
    `TERRAIN: ${sc.setting.terrain}`,
    "",
  ];

  if (sc.briefing?.overview) {
    lines.push(
      "BRIEFING GIVEN TO THE PLAYER (do not read it back to them):",
      sc.briefing.overview,
      "",
    );
  }

  if (plan.length) {
    lines.push("MISSION PLAN — drive the player through these in order:");
    plan.forEach((step, i) => {
      lines.push(
        `${i + 1}. [${step.checkpoint ? "CHECKPOINT" : "optional"}] ${step.instruction}`,
      );
    });
    lines.push("");
  }

  if (examples.length) {
    lines.push(
      "BRIEFING EXAMPLES — the shape of a correct exchange, not a script:",
      ...examples.map(
        (example) =>
          `- Prompt: ${example.prompt}  Reply: ${example.reply}${
            example.explain ? `  (${example.explain})` : ""
          }`,
      ),
      "",
    );
  }

  lines.push(...environmentLines(sc.environment), "");

  lines.push(
    "INSTRUCTIONS DASHBOARD:",
    dashboardOpen
      ? "The player currently has the mission instructions dashboard open. This is allowed. They can still transmit and must be answered normally. Never ask them to close it and never treat it as a protocol error."
      : "The player has the instructions dashboard closed.",
    "",
    "GROUND TRUTH — you know this. Never volunteer it; reveal only when the",
    "player asks for it correctly, and never contradict it:",
    ...gt.map((line) => `- ${line}`),
    "",
    "OPENING BEHAVIOUR:",
    sc.opening ||
      "The server has already sent the opening transmission. Continue from it.",
    "",
    "WHAT THE PLAYER IS BEING TRAINED ON:",
    ...(sc.objectives || []).map((o) => `- ${o}`),
    "",
    "SET complete=true ONLY WHEN ALL OF THESE HAVE HAPPENED:",
    ...(sc.completion || ["every objective above has been demonstrated"]).map(
      (o) => `- ${o}`,
    ),
    "",
    "ERRORS TO WATCH FOR (do not list these to the player):",
    ...(sc.common_errors || []).map((o) => `- ${o}`),
  );

  return lines.join("\n");
}
