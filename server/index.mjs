import express from "express";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { ROOT, systemPrompt, scenarioBlock } from "./lib/prompt.mjs";
import { operatorTurn, debrief, deepseekConfigured } from "./lib/deepseek.mjs";
import { synthesize, warmCache } from "./lib/tts.mjs";
import {
  transcribe,
  sttAvailable,
  sttModel,
  normaliseTranscript,
  radioPrompt,
} from "./lib/stt.mjs";
import { correctRadioText } from "./lib/radiotext.mjs";
import {
  publicMissions,
  publicMission,
  findMission,
  buildRun,
  voiceForPreset,
  resolveVoicePreset,
  VOICE_PRESETS,
  MODES,
} from "./lib/missions.mjs";
import { parseCallsign, safeCallsign, DEFAULT_CALLSIGN } from "./lib/callsign.mjs";
import { newSession, getSession, dropSession, sessionCount } from "./lib/sessions.mjs";
import { validateRadioFormat, tokenizeTransmission } from "./lib/comm-format.mjs";
import { rateLimit } from "./lib/rate-limit.mjs";
import { splitStage, spokenText, isTransmission } from "../public/stage.js";

if (!deepseekConfigured()) {
  console.error("DEEPSEEK_API_KEY missing — put it in .env (see .env.example)");
  process.exit(1);
}

const PORT = Number(process.env.PORT || 4321);
const HOST = process.env.HOST || "0.0.0.0";
const app = express();

app.disable("x-powered-by");
// Caddy proxies from this machine. Trusting only loopback stops a client that
// reaches the port directly from spoofing X-Forwarded-For past the limiter.
app.set("trust proxy", "loopback");
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  next();
});
app.use(express.json({ limit: "12mb" }));

// Every route that reaches DeepSeek, whisper or TTS. RATE_LIMIT_PER_MIN=0 disables.
const limitCostly = rateLimit({ max: Number(process.env.RATE_LIMIT_PER_MIN ?? 40) });

const LOG = path.join(ROOT, "logs", "sessions.jsonl");
fs.mkdirSync(path.dirname(LOG), { recursive: true });
const logStream = fs.createWriteStream(LOG, { flags: "a" });
logStream.on("error", (err) => console.warn("[log] write failed:", err.message));

const PUBLIC = path.join(ROOT, "public");

/**
 * Asset cache-busting without a build step. The stamp is derived from the
 * mtimes of the files the browser loads, so a restart after a deploy gives
 * every asset a new URL. This is what stops Safari pairing a stale app.js
 * with a fresh index.html.
 */
function assetVersion() {
  const files = ["app.js", "effects.js", "map.js", "styles.css", "geo/baltics.json"];
  const stamp = files
    .map((f) => {
      try {
        return fs.statSync(path.join(PUBLIC, f)).mtimeMs;
      } catch {
        return 0;
      }
    })
    .join(":");
  return crypto.createHash("sha1").update(stamp).digest("hex").slice(0, 8);
}

const VERSION = assetVersion();

function indexHtml() {
  const raw = fs.readFileSync(path.join(PUBLIC, "index.html"), "utf8");
  return raw.replaceAll("__V__", VERSION);
}

function log(entry) {
  try {
    logStream.write(JSON.stringify({ at: new Date().toISOString(), ...entry }) + "\n");
  } catch {
    /* logging must never break a transmission */
  }
}

/* ------------------------------------------------------------------ shared */

function fail(status, error, detail) {
  return { status, body: detail ? { error, detail } : { error } };
}

function resolveCallsign(raw) {
  if (raw === undefined) return { ok: true, value: DEFAULT_CALLSIGN };
  const parsed = parseCallsign(raw);
  return parsed.ok
    ? { ok: true, value: parsed.value }
    : { ok: false, status: 400, body: { error: parsed.error } };
}

function resolvePreset(mission, requested) {
  const wanted =
    typeof requested === "string" ? requested.trim().toLowerCase() : requested;
  if (
    wanted !== undefined &&
    wanted !== null &&
    wanted !== "" &&
    !VOICE_PRESETS.includes(wanted)
  ) {
    return {
      ok: false,
      status: 400,
      body: { error: "unknown voice preset", allowed: VOICE_PRESETS },
    };
  }
  return { ok: true, value: resolveVoicePreset(mission, wanted) };
}

async function speak(text, session) {
  try {
    // Stage directions such as "(static swallows the last word)" belong on
    // screen, not in the synthesiser. Strip them before speaking.
    const spoken = spokenText(text);
    if (!spoken) return { audio: null, tts: 0, effects: null };

    const voice =
      session.voice || session.scenario?.stations?.ai?.voice || "en-US-GuyNeural";
    const out = await Promise.race([
      synthesize(spoken, voice, {
        voicePreset: session.voicePreset,
        environment: session.environment,
      }),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("tts timeout")), 8000),
      ),
    ]);
    return {
      audio: `data:${out.mime};base64,${out.buffer.toString("base64")}`,
      tts: out.ms,
      effects: out.effects || null,
    };
  } catch (err) {
    log({ event: "tts_error", sessionId: session.id, message: err.message });
    return { audio: null, tts: 0, effects: null };
  }
}

function lastAnalysis(session) {
  for (let i = session.history.length - 1; i >= 0; i -= 1) {
    if (session.history[i].role === "player") return session.history[i].analysis;
  }
  return null;
}

/** Allow the player to switch operator preset mid-net from the UI. */
function applyVoicePreset(session, requested) {
  if (typeof requested !== "string") return;
  const wanted = requested.trim().toLowerCase();
  if (!VOICE_PRESETS.includes(wanted)) return;
  session.voicePreset = wanted;
  session.voice = voiceForPreset(wanted, session.scenario?.stations?.ai?.voice);
}

/** Shared session-start body so /start, /restart and the legacy route agree. */
async function prepareSession(mission, { mode, voicePreset, callsign, variant }) {
  const requestedMode = String(mode || "standard").toLowerCase();
  const resolvedMode = MODES.includes(requestedMode) ? requestedMode : null;
  if (!resolvedMode)
    return fail(400, "unknown mode", `mode must be one of ${MODES.join(", ")}`);

  if (resolvedMode === "tutorial") {
    const tutorial = mission.modes?.tutorial;
    if (!tutorial?.enabled || !tutorial.steps?.length) {
      return fail(400, "tutorial not available for this mission");
    }
  }
  if (resolvedMode === "master" && mission.modes?.master?.enabled === false) {
    return fail(400, "master mode not available for this mission");
  }

  const call = resolveCallsign(callsign);
  if (!call.ok) return fail(call.status, call.body.error);

  const preset = resolvePreset(mission, voicePreset);
  if (!preset.ok) return fail(preset.status, preset.body.error, preset.body.allowed);

  let run;
  try {
    run = await buildRun(mission, resolvedMode, call.value, { variant });
  } catch (err) {
    log({
      event: "run_error",
      missionId: mission.id,
      mode: resolvedMode,
      message: err.message,
    });
    return fail(502, "could not prepare the mission", err.message);
  }

  const session = newSession(mission, run, {
    mode: resolvedMode,
    voicePreset: preset.value,
    voice: voiceForPreset(preset.value, run.voice),
  });

  const step = resolvedMode === "tutorial" ? session.currentTutorialStep() : null;
  const firstMessage = step ? step.radioMessage : run.firstMessage;

  session.recordOperator({
    say: firstMessage,
    expect: /OVER\s*[.!]?\s*$/i.test(firstMessage) ? "reply" : "none",
    signal: null,
    errors: [],
    complete: false,
  });

  log({
    event: "session_start",
    sessionId: session.id,
    mission: mission.id,
    mode: resolvedMode,
    voicePreset: preset.value,
    callsign: run.callsign,
  });

  return {
    status: 200,
    session,
    firstMessage,
    step,
    mission,
    mode: resolvedMode,
    voicePreset: preset.value,
    callsign: run.callsign,
  };
}

function sessionBody(prepared) {
  const { session, firstMessage, step, mission, mode, voicePreset, callsign } = prepared;
  return {
    sessionId: session.id,
    firstMessage,
    ...(step ? { tutorialStep: step } : {}),
    mode,
    variant: session.variant,
    voicePreset,
    callsign,
    environment: session.environment,
    metadata: session.metadata(),
    mission: publicMission(mission, callsign, session.details),
    packet: session.packet,
  };
}

/* -------------------------------------------------------------- turn logic */

async function handleTurn(
  session,
  transcript,
  { dashboardOpen = false, sttMs = 0 } = {},
) {
  session.setDashboardOpen(dashboardOpen);

  if (session.restartRequired && session.failed) {
    return {
      ok: false,
      reply: "RESTART REQUIRED. This master run has ended.",
      restartRequired: true,
      failed: {
        expected: session.failed.expected,
        actual: session.failed.actual,
        reason: session.failed.reason,
      },
      debrief: {
        summary: session.failed.reason,
        exactMistakes: session.failed.mistakes,
      },
      metadata: session.metadata(),
      mode: session.mode,
      voicePreset: session.voicePreset,
      environment: session.environment,
    };
  }

  session.recordPlayer(transcript);
  const analysis = lastAnalysis(session);

  /* ------------------------------------------------------------- tutorial */
  if (session.mode === "tutorial") {
    const step = session.currentTutorialStep();
    if (!step) {
      return {
        ok: true,
        reply: "ROGER, OUT.",
        complete: true,
        debrief: session.completionDebrief(),
        metadata: session.metadata(),
        mode: session.mode,
        voicePreset: session.voicePreset,
        environment: session.environment,
        playerText: transcript,
        analysis,
      };
    }

    const result = session.submitTutorial(transcript);
    const next = result.next;
    const closing = session.tutorial?.closing || "ROGER, OUT.";
    const reply = result.matched
      ? next
        ? next.radioMessage
        : closing
      : step.radioMessage;
    // A line cut off by static ("ADJ—") leaves the player to ask for a repeat.
    const said = splitStage(reply).say;
    const expect =
      /\bOVER\s*[.!]?\s*$/i.test(said) || spokenText(reply) !== said ? "reply" : "none";

    session.recordOperator({
      say: reply,
      expect,
      signal: null,
      errors: [],
      complete: result.finished,
    });

    // Narration ("Rain hammers the ground...") is read, not spoken; every
    // transmission is spoken even when a stage direction follows it.
    const { audio, tts, effects } = isTransmission(reply)
      ? await speak(reply, session)
      : { audio: null, tts: 0, effects: null };

    return {
      ok: true,
      reply,
      say: reply,
      expect,
      complete: result.finished,
      tutorialFeedback: result.feedback,
      ...(next ? { tutorialStep: next } : {}),
      ...(result.finished ? { debrief: session.completionDebrief() } : {}),
      playerText: transcript,
      analysis,
      audio,
      effects,
      timing: { stt: sttMs, llm: 0, tts },
      metadata: session.metadata(),
      mode: session.mode,
      voicePreset: session.voicePreset,
      environment: session.environment,
    };
  }

  /* --------------------------------------------------------------- master */
  if (session.mode === "master") {
    const validation = validateRadioFormat(transcript, {
      operatorCallsign: session.scenario.stations.ai.callsign,
      playerCallsign: session.scenario.stations.player.callsign,
      expectReadback: session.master.expectReadback,
      lastOperatorMessage: session.master.lastOperatorMessage,
    });
    session.master.checks.push(validation);

    log({
      event: "master_check",
      sessionId: session.id,
      ok: validation.ok,
      reason: validation.reason,
      mistakes: validation.mistakes,
    });

    if (!validation.ok) {
      const failure = session.failMaster(validation);
      return {
        ...failure,
        playerText: transcript,
        analysis,
        audio: null,
        effects: null,
        timing: { stt: sttMs, llm: 0, tts: 0 },
        metadata: session.metadata(),
        mode: session.mode,
        voicePreset: session.voicePreset,
        environment: session.environment,
      };
    }
  }

  /* ------------------------------------------------- standard and master LLM */
  let reply;
  try {
    reply = await operatorTurn({
      system: systemPrompt(),
      scenario: scenarioBlock({
        ...session.scenario,
        mode: session.mode,
        dashboardOpen: session.dashboardOpen,
      }),
      history: session.history.slice(0, -1),
      playerText: transcript,
    });
  } catch (err) {
    log({ event: "llm_error", sessionId: session.id, message: err.message });
    const e = new Error("operator did not answer");
    e.status = 502;
    e.detail = err.message;
    throw e;
  }

  session.recordOperator(reply);
  const { audio, tts, effects } = await speak(reply.say, session);

  log({
    event: "turn",
    sessionId: session.id,
    mission: session.mission.id,
    mode: session.mode,
    variant: session.variant,
    player: transcript,
    operator: reply.say,
    expect: reply.expect,
    complete: reply.complete,
    sttMs,
    llmMs: reply.ms,
    ttsMs: tts,
    usage: reply.usage,
  });

  return {
    ok: true,
    reply: reply.say,
    say: reply.say,
    expect: reply.expect,
    signal: reply.signal,
    instructor: reply.instructor,
    complete: Boolean(reply.complete),
    playerText: transcript,
    analysis,
    audio,
    effects,
    timing: { stt: sttMs, llm: reply.ms, tts },
    ...(reply.complete ? { debrief: session.completionDebrief() } : {}),
    metadata: session.metadata(),
    mode: session.mode,
    voicePreset: session.voicePreset,
    environment: session.environment,
  };
}

/** The stations on this net, as the corrector should expect to hear them. */
function netCallsigns(session) {
  return [
    session?.scenario?.stations?.ai?.callsign,
    session?.scenario?.stations?.player?.callsign,
  ]
    .filter(Boolean)
    .map((written) => ({ said: tokenizeTransmission(written).join(" "), written }));
}

/**
 * What the player transmitted. Recorded audio goes to whisper first: the
 * browser's own dictation is generic English ("Bro 21", "two flower") and is
 * only a fallback when whisper hears nothing. Speech is then corrected
 * against the radio vocabulary; typed text is taken exactly as written.
 */
async function readPlayerText(body, session) {
  const typed = String(body?.text ?? "").trim();
  const dictated = String(body?.transcript ?? "").trim();
  const callsigns = netCallsigns(session);
  let sttMs = 0;
  let heard = "";

  if (body?.audioBase64 && sttAvailable()) {
    try {
      // The net's own callsigns, spoken the way they are written on the radio,
      // prime the model for the words it is most likely to get wrong.
      const out = await transcribe(Buffer.from(body.audioBase64, "base64"), {
        prompt: radioPrompt(callsigns.map((c) => c.said)),
      });
      heard = out.text;
      sttMs = out.ms;
    } catch (err) {
      log({ event: "stt_error", sessionId: session?.id, message: err.message });
    }
  }

  const speech = heard || (body?.source === "typed" ? "" : dictated);
  if (speech) {
    return {
      ok: true,
      text: correctRadioText(normaliseTranscript(speech), { callsigns }),
      raw: speech,
      sttMs,
    };
  }
  const text = typed || dictated;
  if (!text) {
    return {
      ok: false,
      status: 422,
      body: { error: "nothing heard: hold the key while you speak" },
    };
  }
  return { ok: true, text, sttMs };
}

/* ----------------------------------------------------------------- routes */

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    build: VERSION,
    stt: sttAvailable(),
    sttModel: sttModel(),
    deepseek: deepseekConfigured(),
    sessions: sessionCount(),
    model: process.env.DEEPSEEK_MODEL || "deepseek-chat",
    voice: process.env.OPERATOR_VOICE || "en-US-GuyNeural",
    host: process.env.PUBLIC_HOST || null,
    modes: MODES,
    voicePresets: VOICE_PRESETS,
  });
});

/** Contract: GET /api/missions -> Mission[] */
app.get("/api/missions", (req, res) => {
  res.json(publicMissions(safeCallsign(req.query.callsign)));
});

app.get("/api/missions/:id", (req, res) => {
  const mission = findMission(req.params.id);
  if (!mission) return res.status(404).json({ error: "mission not found" });
  res.json(publicMission(mission, safeCallsign(req.query.callsign)));
});

/** Shared body of both turn routes: transcribe if needed, then run the turn. */
async function respondTurn(session, req, res) {
  if (!session) return res.status(404).json({ error: "session expired, start again" });

  const input = await readPlayerText(req.body || {}, session);
  if (!input.ok) return res.status(input.status).json(input.body);
  if (input.raw) {
    // What the recogniser heard and what the corrector made of it, for tuning.
    log({
      event: "heard",
      sessionId: session.id,
      raw: input.raw,
      text: input.text,
      sttMs: input.sttMs,
    });
  }

  applyVoicePreset(session, req.body?.voicePreset);

  try {
    const body = await handleTurn(session, input.text, {
      dashboardOpen: req.body?.dashboardOpen === true,
      sttMs: input.sttMs,
    });
    res.json(body);
  } catch (err) {
    log({ event: "turn_error", sessionId: session.id, message: err.message });
    res.status(err.status || 502).json({
      error: err.message || "operator did not answer",
      ...(err.detail ? { detail: err.detail } : {}),
    });
  }
}

app.use(["/api/session", "/api/turn", "/api/debrief", "/api/reset"], (req, res, next) =>
  req.method === "POST" ? limitCostly(req, res, next) : next(),
);

/** Contract: POST /api/session/start */
app.post("/api/session/start", async (req, res) => {
  const body = req.body || {};
  const mission = findMission(body.missionId);
  if (!mission) return res.status(404).json({ error: "mission not found" });

  const prepared = await prepareSession(mission, {
    mode: body.mode || "standard",
    voicePreset: body.voicePreset,
    callsign: body.callsign,
  });
  if (prepared.status !== 200) {
    return res.status(prepared.status).json(prepared.body);
  }
  res.json(sessionBody(prepared));
});

/** Contract: POST /api/session/:id/turn */
app.post("/api/session/:id/turn", (req, res) =>
  respondTurn(getSession(req.params.id), req, res),
);

/** Contract: POST /api/session/:id/restart */
app.post("/api/session/:id/restart", async (req, res) => {
  const old = getSession(req.params.id);
  if (!old) return res.status(404).json({ error: "session expired, start again" });

  const mission = findMission(old.mission.id) || old.mission;
  const prepared = await prepareSession(mission, {
    mode: old.mode,
    voicePreset: old.voicePreset,
    callsign: old.callsign,
  });
  if (prepared.status !== 200) {
    return res.status(prepared.status).json(prepared.body);
  }

  dropSession(old.id);
  log({
    event: "session_restart",
    oldSessionId: old.id,
    sessionId: prepared.session.id,
    mission: mission.id,
    mode: old.mode,
  });
  res.json(sessionBody(prepared));
});

/* -------------------------------------------------- legacy v2 API (scripts) */

app.post("/api/session", async (req, res) => {
  const body = req.body || {};
  const mission = findMission(body.missionId);
  if (!mission) return res.status(404).json({ error: "mission not found" });

  const prepared = await prepareSession(mission, {
    mode: "standard",
    voicePreset: body.voicePreset,
    callsign: body.callsign,
    variant: body.variant,
  });
  if (prepared.status !== 200) {
    return res.status(prepared.status).json(prepared.body);
  }
  res.json(sessionBody(prepared));
});

app.post("/api/turn", (req, res) =>
  respondTurn(getSession(req.body?.sessionId), req, res),
);

function formatDebrief(payload) {
  return [
    `AFTER ACTION: ${payload.summary}`,
    ...(payload.exactMistakes || []).map((line) => `- ${line}`),
    "Practice the correct format, then run the mission again.",
  ].join("\n");
}

app.post("/api/debrief", async (req, res) => {
  const session = getSession(req.body?.sessionId);
  if (!session) return res.status(404).json({ error: "session expired, start again" });

  if (session.failed || session.completed) {
    const payload = session.completionDebrief();
    log({ event: "debrief", sessionId: session.id, scores: session.scores });
    return res.json({ text: formatDebrief(payload), ...payload, scores: session.scores });
  }

  const scores = session.scores;
  let text = "";
  try {
    text = await debrief({
      scenario: {
        title: `${session.mission.title} (${session.mode.toUpperCase()})`,
        objectives: session.scenario.objectives,
      },
      transcript: session.transcript(),
      scores,
    });
  } catch (err) {
    log({ event: "debrief_error", sessionId: session.id, message: err.message });
    text =
      "WHAT WORKED: the net stayed open and you passed traffic.\n" +
      "PROTOCOL ERRORS: see the measured list below.\n" +
      "CORRECT FORM: end every transmission with OVER or OUT, never OVER AND OUT.\n" +
      "PRACTISE NEXT: repeat this mission and keep every transmission under twenty words.";
  }

  log({ event: "debrief", sessionId: session.id, scores });
  res.json({ text, scores });
});

app.post("/api/reset", async (req, res) => {
  const old = getSession(req.body?.sessionId);
  const mission = old?.mission || findMission(req.body?.missionId);
  if (!mission) return res.status(404).json({ error: "mission not found" });

  const prepared = await prepareSession(mission, {
    mode: old?.mode || "standard",
    voicePreset: old?.voicePreset,
    callsign: old?.callsign || safeCallsign(req.body?.callsign),
    variant: old?.variant || req.body?.variant,
  });
  if (prepared.status !== 200) {
    return res.status(prepared.status).json(prepared.body);
  }

  if (old) dropSession(old.id);
  log({
    event: "session_reset",
    sessionId: prepared.session.id,
    mission: mission.id,
    mode: prepared.mode,
  });
  res.json(sessionBody(prepared));
});

/* ---------------------------------------------------------------- static */

app.use(
  express.static(PUBLIC, {
    index: false,
    etag: true,
    lastModified: true,
    maxAge: 0,
    setHeaders(res) {
      // Header-cache nothing: the URL stamp is the cache buster, and a
      // revalidation costs one tiny 304.
      res.setHeader("Cache-Control", "no-cache");
    },
  }),
);

app.use((req, res) => {
  if (req.path.startsWith("/api/")) return res.status(404).json({ error: "not found" });
  res.setHeader("Cache-Control", "no-cache");
  res.type("html").send(indexHtml());
});

// Anything thrown past a route (bad JSON, an unexpected bug) still answers in
// JSON, so the radio UI shows an error instead of choking on an HTML page.
app.use((err, req, res, _next) => {
  const status = err.status || err.statusCode || 500;
  if (status >= 500) {
    log({ event: "server_error", path: req.path, message: err.message });
    console.error("[server]", req.method, req.path, err);
  }
  res.status(status).json({
    error: status >= 500 ? "internal error" : err.expose ? err.message : "bad request",
  });
});

const server = app.listen(PORT, HOST, () => {
  console.log(`PhoneticBuddy on http://${HOST}:${PORT}`);
  console.log(`  stt: ${sttAvailable() ? "ready" : "missing binary or model"}`);
  console.log(`  host: ${process.env.PUBLIC_HOST || "(direct)"}`);
  warmCache()
    .then(() => console.log("  tts cache warm"))
    .catch((err) => console.warn("  tts warm failed:", err.message));
});

server.on("error", (err) => {
  console.error(
    err.code === "EADDRINUSE" ? `Port ${PORT} is already in use.` : err.message,
  );
  process.exit(1);
});

function shutdown(signal) {
  console.log(`${signal}: closing`);
  server.close(() => logStream.end(() => process.exit(0)));
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
