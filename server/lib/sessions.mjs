import crypto from "node:crypto";
import { STRICT_FORMAT, expectsReadback, tokenizeTransmission } from "./comm-format.mjs";

const PWORD_RE =
  /\b(ROGER|WILCO|OVER|OUT|SAY AGAIN|I SAY AGAIN|READ BACK|CORRECTION|WRONG|STANDBY|WAIT OUT|DISREGARD|FIGURES|I SPELL|BREAK|MESSAGE|SILENCE|NEGATIVE|AFFIRM|RADIO CHECK|MORE TO FOLLOW)\b/g;

const ALPHA_RE =
  /\b(ALPHA|BRAVO|CHARLIE|DELTA|ECHO|FOXTROT|GOLF|HOTEL|INDIA|JULIETT|KILO|LIMA|MIKE|NOVEMBER|OSCAR|PAPA|QUEBEC|ROMEO|SIERRA|TANGO|UNIFORM|VICTOR|WHISKEY|XRAY|YANKEE|ZULU)\b/g;

/** Words that carry no procedural meaning when comparing a tutorial reply. */
const TUTORIAL_STOP = new Set([
  "THIS",
  "IS",
  "THE",
  "A",
  "AN",
  "AND",
  "OF",
  "TO",
  "AT",
  "ON",
  "I",
  "MY",
  "YOUR",
  "YOU",
  "PLEASE",
  "THANKS",
  "OKAY",
  "OK",
]);

/** Steps such as "No reply. OUT closes the net." need no transmission. */
function expectsSilence(expectedReply) {
  const text = String(expectedReply || "");
  return /^\s*no reply\b/i.test(text) || /\bno reply\b/i.test(text);
}

/** Local, deterministic metrics. The LLM debrief narrates on top of these. */
export function analyse(text) {
  const upper = text.toUpperCase();
  const words = upper.split(/\s+/).filter(Boolean);

  return {
    words: words.length,
    over: /\bOVER\b/.test(upper),
    out: /\bOUT\b/.test(upper),
    overAndOut: /(?<!NEVER\s)(?<!NOT\s)OVER\s+AND\s+OUT/.test(upper),
    noClosing: !/\b(OVER|OUT)\s*[.!]?\s*$/.test(upper),
    long: words.length > 25,
    numeralsAsDigits: /(^|\s)\d+(\s|$)/.test(upper),
    alphabet: [...new Set(upper.match(ALPHA_RE) || [])],
    prowords: [...new Set(upper.match(PWORD_RE) || [])],
    readback: /\bREAD BACK\b/.test(upper) || /\bI READ BACK\b/.test(upper),
    question: /\?$/.test(text.trim()),
  };
}

/**
 * Tutorial answers are compared by content, not by exact string. A player who
 * says "BRAVO TWO ONE, ALPHA WUN WUN, RADIO CHECK, OVER" has answered the
 * example correctly even without THIS IS. Coverage of the expected content
 * words is the measure; OVER AND OUT always fails.
 */
export function compareTutorialReply(expected, actual) {
  const wanted = tokenizeTransmission(expected);
  const said = tokenizeTransmission(actual);
  const key = wanted.filter((token) => !TUTORIAL_STOP.has(token));
  const pool = [...said];
  const missing = [];

  for (const token of key) {
    const i = pool.indexOf(token);
    if (i >= 0) pool.splice(i, 1);
    else missing.push(token);
  }

  const coverage = key.length ? (key.length - missing.length) / key.length : 1;
  const overAndOut = /OVER\s+AND\s+OUT/i.test(String(actual || ""));
  const empty = said.length === 0;

  // If the model reply closes with OVER or OUT, the player must too.
  const expectedClosing =
    wanted[wanted.length - 1] === "OVER" || wanted[wanted.length - 1] === "OUT"
      ? wanted[wanted.length - 1]
      : null;
  const closingOk = !expectedClosing || said.includes(expectedClosing);

  return {
    matched: !empty && !overAndOut && closingOk && coverage >= 0.7,
    coverage: Number(coverage.toFixed(2)),
    missing,
    overAndOut,
    empty,
  };
}

export class Session {
  constructor(mission, run, options = {}) {
    this.id = crypto.randomUUID();
    this.mission = mission;
    this.mode = options.mode || run.mode || "standard";
    this.variant = run.variant || this.mode;
    this.callsign = run.callsign;
    this.details = run.details;
    this.scenario = run.scenario;
    this.packet = run.packet || null;
    this.environment = run.environment || mission.environment;
    this.tutorial = run.tutorial ||
      mission.modes?.tutorial || { enabled: false, steps: [] };
    this.voicePreset = options.voicePreset || mission.voicePresets?.[0] || "calm-male";
    this.voice = options.voice || run.voice || this.scenario?.stations?.ai?.voice;
    this.dashboardOpen = false;
    this.history = [];
    this.created = Date.now();
    this.lastSeen = this.created;
    this.turns = 0;
    this.completed = false;
    this.failed = null;
    this.restartRequired = false;

    this.tutorialStepIndex = 0;
    this.tutorialLog = [];

    this.master = {
      expectReadback: false,
      lastOperatorMessage: "",
      checks: [],
      failure: null,
    };

    this.stats = {
      transmissions: 0,
      overAndOut: 0,
      noClosing: 0,
      long: 0,
      numeralsAsDigits: 0,
      alphabet: new Set(),
      prowords: new Set(),
      readbacks: 0,
      corrections: 0,
      protocolErrors: [],
    };
  }

  /* ------------------------------------------------------------- metadata */

  metadata() {
    return {
      mode: this.mode,
      voicePreset: this.voicePreset,
      environment: this.environment,
      dashboardOpen: this.dashboardOpen,
    };
  }

  setDashboardOpen(open) {
    this.dashboardOpen = Boolean(open);
  }

  /* -------------------------------------------------------------- metrics */

  recordPlayer(text) {
    const a = analyse(text);
    this.stats.transmissions += 1;
    if (a.overAndOut) this.stats.overAndOut += 1;
    if (a.noClosing) this.stats.noClosing += 1;
    if (a.long) this.stats.long += 1;
    if (a.numeralsAsDigits) this.stats.numeralsAsDigits += 1;
    if (a.readback) this.stats.readbacks += 1;
    a.alphabet.forEach((l) => this.stats.alphabet.add(l));
    a.prowords.forEach((p) => this.stats.prowords.add(p));

    if (a.overAndOut) this.stats.protocolErrors.push("Used OVER AND OUT");
    if (a.long) this.stats.protocolErrors.push(`Transmission of ${a.words} words`);
    if (a.numeralsAsDigits) this.stats.protocolErrors.push("Spoke a numeral as a digit");
    if (a.noClosing) this.stats.protocolErrors.push("No OVER or OUT at the end");

    this.history.push({ role: "player", text, at: Date.now(), analysis: a });
    return a;
  }

  recordOperator(reply) {
    this.history.push({
      role: "ai",
      say: reply.say,
      expect: reply.expect,
      signal: reply.signal,
      errors: reply.errors || [],
      at: Date.now(),
      ms: reply.ms,
    });
    if (reply.errors?.length) {
      this.stats.protocolErrors.push(...reply.errors);
    }
    if (reply.complete) this.completed = true;
    if (/\b(WRONG|SAY AGAIN|GARBLED)\b/i.test(reply.say)) {
      this.stats.corrections += 1;
    }

    if (this.mode === "master" && reply.say) {
      this.master.lastOperatorMessage = reply.say;
      this.master.expectReadback = reply.expect === "reply" && expectsReadback(reply.say);
    }

    this.turns += 1;
  }

  /* ------------------------------------------------------------- tutorial */

  get tutorialSteps() {
    return this.tutorial?.steps || [];
  }

  currentTutorialStep() {
    const step = this.tutorialSteps[this.tutorialStepIndex];
    if (!step) return null;
    return {
      radioMessage: step.radioMessage,
      expectedReply: step.expectedReply,
      explanation: step.explanation,
      hint: step.hint,
    };
  }

  get tutorialFinished() {
    return this.tutorialStepIndex >= this.tutorialSteps.length;
  }

  /**
   * Compare the player's transmission with the scripted expected reply.
   * A correct answer advances to the next step; a wrong one repeats the
   * current step so the player can try again with the explanation in hand.
   */
  submitTutorial(text) {
    const step = this.currentTutorialStep();
    if (!step) {
      return {
        matched: false,
        finished: true,
        feedback: {
          explanation: "The tutorial is already complete.",
          expectedReply: "",
          hint: "",
          matched: false,
          missing: [],
        },
        next: null,
      };
    }

    const silent = expectsSilence(step.expectedReply);
    const comparison = silent
      ? {
          matched: true,
          coverage: 1,
          missing: [],
          overAndOut: /OVER\s+AND\s+OUT/i.test(text),
          empty: false,
        }
      : compareTutorialReply(step.expectedReply, text);
    this.tutorialLog.push({
      index: this.tutorialStepIndex,
      expectedReply: step.expectedReply,
      actual: text,
      matched: comparison.matched,
      missing: comparison.missing,
    });

    if (comparison.matched) this.tutorialStepIndex += 1;
    if (this.tutorialFinished) this.completed = true;

    const missingNote = comparison.missing.length
      ? ` Missing from your reply: ${comparison.missing.join(" ")}.`
      : "";
    const overAndOutNote = comparison.overAndOut
      ? " Never use OVER AND OUT; use OUT to close the net."
      : "";
    // A "no reply" step is informational. The player still has to send
    // something to advance the walkthrough, so it cannot be failed.
    const silentNote = expectsSilence(step.expectedReply)
      ? " No reply is required here; the net closes."
      : "";

    return {
      matched: comparison.matched,
      finished: this.tutorialFinished,
      feedback: {
        explanation:
          `${step.explanation}${overAndOutNote}${missingNote}${silentNote}`.trim(),
        expectedReply: step.expectedReply,
        hint: step.hint,
        matched: comparison.matched,
        missing: comparison.missing,
      },
      next: this.currentTutorialStep(),
    };
  }

  /** Exact list of tutorial answers that were missed, for the final debrief. */
  tutorialMistakes() {
    return this.tutorialLog
      .filter((entry) => !entry.matched)
      .map(
        (entry) =>
          `Step ${entry.index + 1}: expected "${entry.expectedReply}", you transmitted "${entry.actual}".`,
      );
  }

  /* --------------------------------------------------------------- master */

  /**
   * End a master run on a format failure and produce the exact debrief the
   * UI shows before offering a restart.
   */
  failMaster(validation) {
    const mistakes =
      validation.mistakes?.length > 0
        ? [...validation.mistakes]
        : [validation.reason || `transmission did not match ${STRICT_FORMAT}`];

    const summary = [
      `Master run ended on transmission ${this.stats.transmissions}.`,
      `Strict format is ${STRICT_FORMAT}.`,
      `${mistakes.length} format error${mistakes.length === 1 ? "" : "s"} found.`,
      "Restart and send the transmission again in the correct format.",
    ].join(" ");

    this.failed = {
      expected: validation.expected,
      actual: validation.actual,
      reason: validation.reason || mistakes[0],
      mistakes,
    };
    this.master.failure = this.failed;
    this.restartRequired = true;

    this.history.push({
      role: "system",
      text: `MASTER FORMAT FAILURE: ${mistakes.join(" | ")}`,
      at: Date.now(),
    });

    return {
      ok: false,
      reply: "NEGATIVE, TRANSMISSION FORMAT INCORRECT. STAND BY FOR DEBRIEF.",
      failed: {
        expected: this.failed.expected,
        actual: this.failed.actual,
        reason: this.failed.reason,
      },
      debrief: {
        summary,
        exactMistakes: mistakes,
      },
      restartRequired: true,
    };
  }

  /* --------------------------------------------------------------- scores */

  get scores() {
    const s = this.stats;
    // The operator flags `complete` only once every objective has actually been
    // demonstrated. A tidy-sounding net that never passed the traffic is a
    // failed run, so unfinished work is penalised and capped, not ignored.
    const penalty =
      s.overAndOut * 8 +
      s.noClosing * 4 +
      s.long * 3 +
      s.numeralsAsDigits * 3 +
      s.corrections * 5 +
      (this.completed ? 0 : 25) +
      Math.max(0, s.protocolErrors.length - s.transmissions) * 2;
    const raw = Math.max(0, this.failed ? 0 : Math.min(100, 100 - penalty));
    const score = this.failed ? 0 : this.completed ? raw : Math.min(raw, 74);
    return {
      score,
      completed: Boolean(this.completed),
      failed: Boolean(this.failed),
      mode: this.mode,
      grade:
        score >= 90
          ? "EXCELLENT"
          : score >= 75
            ? "COMPETENT"
            : score >= 60
              ? "NEEDS WORK"
              : "UNSATISFACTORY",
      transmissions: s.transmissions,
      alphabet: [...s.alphabet].sort(),
      prowords: [...s.prowords].sort(),
      readbacks: s.readbacks,
      corrections: s.corrections,
      overAndOut: s.overAndOut,
      noClosing: s.noClosing,
      long: s.long,
      numeralsAsDigits: s.numeralsAsDigits,
      protocolErrors: s.protocolErrors.slice(-12),
    };
  }

  transcript() {
    return this.history.map((h) =>
      h.role === "player"
        ? `PLAYER: ${h.text}`
        : h.role === "system"
          ? `SYSTEM: ${h.text}`
          : `OPERATOR: ${h.say}`,
    );
  }

  /** The turn-response debrief for a finished run. */
  completionDebrief() {
    const scores = this.scores;
    if (this.failed) {
      return {
        summary: this.failed.reason,
        exactMistakes: this.failed.mistakes,
      };
    }
    if (this.mode === "tutorial") {
      return {
        summary: `Tutorial complete. ${scores.grade} (${scores.score}/100). You can now run the mission in standard or master mode.`,
        exactMistakes: this.tutorialMistakes(),
      };
    }
    if (this.mode === "master") {
      return {
        summary: `Master run passed with ${scores.score}/100 (${scores.grade}). Strict format ${STRICT_FORMAT} held for ${scores.transmissions} transmissions.`,
        exactMistakes: [],
      };
    }
    return {
      summary: `Mission complete. ${scores.grade} (${scores.score}/100).`,
      exactMistakes: scores.protocolErrors,
    };
  }
}

const sessions = new Map();
const IDLE_MS = 1000 * 60 * 90;
const MAX_SESSIONS = Number(process.env.MAX_SESSIONS || 500);

/** Drop every session idle for longer than IDLE_MS. Returns how many went. */
export function sweepSessions(now = Date.now()) {
  let dropped = 0;
  for (const [id, s] of sessions) {
    if (now - s.lastSeen > IDLE_MS) {
      sessions.delete(id);
      dropped += 1;
    }
  }
  return dropped;
}

// Abandoned tabs never call back, so idle sessions are swept on a timer
// rather than only when someone asks for them.
setInterval(sweepSessions, 1000 * 60 * 5).unref();

export function newSession(mission, run, options = {}) {
  if (sessions.size >= MAX_SESSIONS) {
    sweepSessions();
    // Still full: evict the least recently used. Map order is insertion
    // order, and getSession re-inserts, so the first entry is the stalest.
    if (sessions.size >= MAX_SESSIONS) sessions.delete(sessions.keys().next().value);
  }
  const s = new Session(mission, run, options);
  sessions.set(s.id, s);
  return s;
}

/** Look up a live session. Any lookup counts as activity. */
export function getSession(id) {
  const s = sessions.get(id);
  if (!s) return null;
  const now = Date.now();
  if (now - s.lastSeen > IDLE_MS) {
    sessions.delete(id);
    return null;
  }
  s.lastSeen = now;
  sessions.delete(id);
  sessions.set(id, s);
  return s;
}

export function dropSession(id) {
  sessions.delete(id);
}

export function sessionCount() {
  return sessions.size;
}
