/**
 * Strict voice-procedure format checking for MASTER mode.
 *
 * The strict shape is:
 *
 *     CALLSIGN + PROWORD + READBACK
 *
 *  - CALLSIGN: the transmission must open with the station being called.
 *  - PROWORD:  it must contain radio procedure words and close with OVER/OUT.
 *  - READBACK: when the operator has sent figures or asked for a report, the
 *              player must repeat those figures before acting on them.
 *
 * The validator is deliberately deterministic. In master mode the server,
 * not the language model, decides whether a transmission was acceptable, so
 * a failure always produces the same exact list of mistakes for the debrief.
 */

export const STRICT_FORMAT = "CALLSIGN + PROWORD + READBACK";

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

const DIGIT_SET = new Set(DIGITS);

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

const NATO_SET = new Set(NATO);

/** Spoken-number spellings and common STT variants. */
const WORD_ALIASES = {
  ALFA: "ALPHA",
  JULIET: "JULIETT",
  WHISKY: "WHISKEY",
  XRAY: "XRAY",
  "X-RAY": "XRAY",
  ONE: "WUN",
  WON: "WUN",
  TWO: "TOO",
  TOO: "TOO",
  THREE: "TREE",
  TREE: "TREE",
  FOUR: "FOWER",
  FOWER: "FOWER",
  FIVE: "FIFE",
  FIFE: "FIFE",
  EIGHT: "AIT",
  AIT: "AIT",
  NINE: "NINER",
  NINER: "NINER",
  ZERO: "ZERO",
  OH: "ZERO",
};

/** Single-word prowords. Multi-word ones are listed separately below. */
const PROWORDS = new Set([
  "ROGER",
  "WILCO",
  "OVER",
  "OUT",
  "CORRECTION",
  "WRONG",
  "STANDBY",
  "DISREGARD",
  "FIGURES",
  "BREAK",
  "MESSAGE",
  "SILENCE",
  "NEGATIVE",
  "AFFIRM",
  "AUTHENTICATE",
  "SEND",
  "CLEARED",
  "WAIT",
  "SPELL",
  "CHECK",
  "RADIO",
  "SAY",
  "AGAIN",
  "READ",
  "BACK",
]);

const PROWORD_SEQUENCES = [
  ["OVER", "AND", "OUT"],
  ["I", "READ", "BACK"],
  ["READ", "BACK"],
  ["SAY", "AGAIN"],
  ["I", "SAY", "AGAIN"],
  ["RADIO", "CHECK"],
  ["MORE", "TO", "FOLLOW"],
  ["WAIT", "OUT"],
  ["I", "SPELL"],
  ["I", "AUTHENTICATE"],
  ["CLEARED", "TO", "MOVE"],
  ["STAND", "BY"],
];

/**
 * Split speech into canonical radio tokens: punctuation gone, digits spoken
 * as words, and the common "two/too" style variants folded together so an
 * operator callsign compares correctly against a speech transcript.
 */
export function tokenizeTransmission(text) {
  const upper = String(text ?? "")
    .toUpperCase()
    .replace(/DAY[\s-]*SEE[\s-]*MAL/g, " DAY SEE MAL ")
    .replace(/[^A-Z0-9]+/g, " ");

  const out = [];
  for (const raw of upper.split(/\s+/).filter(Boolean)) {
    let token = raw;
    if (/^\d+$/.test(token)) {
      out.push(...[...token].map((d) => DIGITS[Number(d)]));
      continue;
    }
    token = WORD_ALIASES[token] || token;
    out.push(token);
  }
  return out;
}

function sequenceAt(tokens, seq, at) {
  if (!seq.length || at < 0 || at + seq.length > tokens.length) return false;
  for (let i = 0; i < seq.length; i += 1) {
    if (tokens[at + i] !== seq[i]) return false;
  }
  return true;
}

function containsSequence(tokens, seq) {
  if (!seq.length) return false;
  for (let i = 0; i <= tokens.length - seq.length; i += 1) {
    if (sequenceAt(tokens, seq, i)) return true;
  }
  return false;
}

function startsWithSequence(tokens, seq) {
  return sequenceAt(tokens, seq, 0);
}

/** Remove every occurrence of a callsign so its digits are not read back. */
function removeSequence(tokens, seq) {
  if (!seq.length) return [...tokens];
  const out = [];
  for (let i = 0; i < tokens.length;) {
    if (sequenceAt(tokens, seq, i)) {
      i += seq.length;
      continue;
    }
    out.push(tokens[i]);
    i += 1;
  }
  return out;
}

/** Maximal runs of spoken digits, e.g. a grid or a time group. */
export function figureRuns(tokens) {
  const runs = [];
  let current = [];
  for (const token of tokens) {
    if (DIGIT_SET.has(token)) {
      current.push(token);
    } else if (current.length) {
      runs.push(current);
      current = [];
    }
  }
  if (current.length) runs.push(current);
  return runs;
}

function allFigures(tokens) {
  return tokens.filter((t) => DIGIT_SET.has(t));
}

function hasAnyProword(tokens) {
  if (tokens.some((t) => PROWORDS.has(t))) return true;
  return PROWORD_SEQUENCES.some((seq) => containsSequence(tokens, seq));
}

function closingWord(tokens) {
  for (let i = tokens.length - 1; i >= 0; i -= 1) {
    if (tokens[i] === "OVER" || tokens[i] === "OUT") return tokens[i];
  }
  return null;
}

function quoteTokens(tokens, max = 8) {
  const shown = tokens.slice(0, max).join(" ");
  return shown || "(nothing)";
}

/**
 * Does this operator transmission oblige the player to read figures back?
 * A plain radio check does not; a move order, a grid, a report request or an
 * explicit READ BACK does.
 */
export function expectsReadback(text) {
  const upper = String(text ?? "").toUpperCase();
  if (/\bREAD\s*BACK\b/.test(upper)) return true;

  // A request for the player to supply information always carries a
  // readback/verbal-copy obligation, even when the figures are their own.
  if (/\b(SEND|PASS|REPORT|PROVIDE|CONFIRM)\b/.test(upper)) {
    return !/\b(RADIO CHECK|AUTHENTICATE|SPELL|SAY AGAIN|STANDBY|WAIT OUT)\b/.test(upper);
  }

  // An order to move carries figures (grid, time, frequency) that must be
  // copied back. Mentioning a known grid while ordering an adjustment does
  // not: the adjustment, not the old grid, is the traffic.
  if (/\b(MOVE|ADVANCE|WITHDRAW)\b/.test(upper)) {
    return figureRuns(tokenizeTransmission(text)).length > 0;
  }

  return false;
}

function expectedReadbackRuns(context = {}) {
  if (Array.isArray(context.expectedReadback) && context.expectedReadback.length) {
    return context.expectedReadback
      .map((item) =>
        Array.isArray(item) ? item.map(String) : tokenizeTransmission(item),
      )
      .filter((run) => run.length);
  }

  if (!context.lastOperatorMessage) return [];

  let tokens = tokenizeTransmission(context.lastOperatorMessage);
  // Callsigns are not traffic: their digits must never be required back.
  if (context.operatorCallsign) {
    tokens = removeSequence(tokens, tokenizeTransmission(context.operatorCallsign));
  }
  if (context.playerCallsign) {
    tokens = removeSequence(tokens, tokenizeTransmission(context.playerCallsign));
  }
  return figureRuns(tokens);
}

function expectedTransmission(context, runs) {
  const call = context.operatorCallsign || "<CALLSIGN>";
  const me = context.playerCallsign || "<YOUR CALLSIGN>";
  const figures = runs.map((run) => run.join(" ")).join(", ");
  const readback = figures ? `, I READ BACK ${figures}` : "";
  return `${call}, THIS IS ${me}, ROGER${readback}, OVER`;
}

/**
 * Validate one player transmission against the master format.
 *
 * @param {string} transcript
 * @param {object} [context]
 * @param {string} [context.operatorCallsign] the station being called
 * @param {string} [context.playerCallsign]   the station transmitting
 * @param {boolean} [context.expectReadback]  figures must be repeated
 * @param {string} [context.lastOperatorMessage] source of the figures
 * @param {Array<string|string[]>} [context.expectedReadback] override figures
 * @returns {{
 *   ok: boolean,
 *   expected: string,
 *   actual: string,
 *   reason: string|null,
 *   mistakes: string[],
 *   exactMistakes: string[],
 *   details: Array<{ segment: string, expected: string, actual: string, reason: string }>
 * }}
 */
export function validateRadioFormat(transcript, context = {}) {
  const actual = String(transcript ?? "").trim();
  const tokens = tokenizeTransmission(actual);
  const details = [];

  const add = (segment, reason, expected, got) => {
    details.push({
      segment,
      expected: expected ?? "",
      actual: got ?? "",
      reason,
    });
  };

  if (!tokens.length) {
    add(
      "CALLSIGN",
      "no transmission was received",
      context.operatorCallsign || "a callsign",
      "(silence)",
    );
  } else {
    // ---------------------------------------------------------- CALLSIGN
    const operatorSeq = tokenizeTransmission(context.operatorCallsign || "");
    const playerSeq = tokenizeTransmission(context.playerCallsign || "");

    if (operatorSeq.length) {
      if (!startsWithSequence(tokens, operatorSeq)) {
        if (playerSeq.length && startsWithSequence(tokens, playerSeq)) {
          add(
            "CALLSIGN",
            "you opened with your own callsign instead of calling the other station",
            context.operatorCallsign,
            context.playerCallsign,
          );
        } else {
          add(
            "CALLSIGN",
            `the transmission must open with ${context.operatorCallsign}`,
            context.operatorCallsign,
            quoteTokens(tokens),
          );
        }
      }

      // Strict identification: the player's own callsign must follow THIS IS.
      if (playerSeq.length) {
        const selfIntro = ["THIS", "IS", ...playerSeq];
        if (!containsSequence(tokens, selfIntro)) {
          const hasOwn = containsSequence(tokens, playerSeq);
          add(
            "CALLSIGN",
            hasOwn
              ? `your own callsign must be introduced with THIS IS (${context.playerCallsign})`
              : `the transmission must identify you with THIS IS ${context.playerCallsign}`,
            `THIS IS ${context.playerCallsign}`,
            hasOwn ? context.playerCallsign : quoteTokens(tokens, 10),
          );
        }
      }
    } else if (!NATO_SET.has(tokens[0]) && !DIGIT_SET.has(tokens[0])) {
      // No operator callsign was supplied (rare, e.g. a builder preview), so
      // fall back to requiring a callsign-like first word.
      add(
        "CALLSIGN",
        "the transmission must open with the station callsign",
        "a callsign",
        quoteTokens(tokens),
      );
    }

    // ----------------------------------------------------------- PROWORD
    const overAndOut = containsSequence(tokens, ["OVER", "AND", "OUT"]);
    if (overAndOut) {
      add(
        "PROWORD",
        "you used OVER AND OUT; OUT already closes the net and must never follow OVER",
        "OVER or OUT, never both",
        "OVER AND OUT",
      );
    }

    const last = tokens[tokens.length - 1];
    if (last !== "OVER" && last !== "OUT") {
      add(
        "PROWORD",
        "every transmission must end with OVER or OUT",
        "OVER or OUT at the end",
        last || "(nothing)",
      );
    }

    if (!hasAnyProword(tokens)) {
      add(
        "PROWORD",
        "no radio proword was used",
        "ROGER, WILCO, OVER, OUT, SAY AGAIN or a similar proword",
        quoteTokens(tokens),
      );
    }

    // ---------------------------------------------------------- READBACK
    const mustReadBack =
      context.expectReadback === undefined
        ? Boolean(
            context.lastOperatorMessage && expectsReadback(context.lastOperatorMessage),
          )
        : Boolean(context.expectReadback);

    if (mustReadBack && !overAndOut) {
      const asksRepeat = containsSequence(tokens, ["SAY", "AGAIN"]);
      // Callsign digits are not traffic. Remove both callsigns before asking
      // whether the player actually passed any figures back.
      let trafficTokens = tokens;
      if (context.operatorCallsign) {
        trafficTokens = removeSequence(
          trafficTokens,
          tokenizeTransmission(context.operatorCallsign),
        );
      }
      if (context.playerCallsign) {
        trafficTokens = removeSequence(
          trafficTokens,
          tokenizeTransmission(context.playerCallsign),
        );
      }

      const explicitReadback =
        (Array.isArray(context.expectedReadback) &&
          context.expectedReadback.length > 0) ||
        /\bREAD\s*BACK\b/.test(String(context.lastOperatorMessage || "").toUpperCase());
      const runs = explicitReadback ? expectedReadbackRuns(context) : [];
      if (asksRepeat) {
        // Requesting a repeat is a correct response to an unreadable message:
        // there is nothing to read back until the message is heard again.
      } else if (runs.length) {
        const missing = runs.filter((run) => !containsSequence(trafficTokens, run));
        if (missing.length) {
          const wanted = missing.map((run) => run.join(" ")).join("; ");
          add(
            "READBACK",
            `the readback is missing ${wanted} from the last message`,
            wanted,
            allFigures(trafficTokens).join(" ") || "(no figures read back)",
          );
        }
      } else {
        const marker =
          containsSequence(trafficTokens, ["READ", "BACK"]) ||
          containsSequence(trafficTokens, ["I", "READ", "BACK"]);
        if (!marker && allFigures(trafficTokens).length === 0) {
          add(
            "READBACK",
            "no readback of the message was given",
            "repeat the figures from the last message before you act",
            quoteTokens(tokens, 12),
          );
        }
      }
    }
  }

  const mistakes = details.map((d) => `${d.segment}: ${d.reason}`);
  const explicitReadback =
    (Array.isArray(context.expectedReadback) && context.expectedReadback.length > 0) ||
    /\bREAD\s*BACK\b/.test(String(context.lastOperatorMessage || "").toUpperCase());
  const runs = explicitReadback ? expectedReadbackRuns(context) : [];

  return {
    ok: details.length === 0,
    expected: expectedTransmission(context, runs),
    actual,
    reason: mistakes[0] || null,
    // `mistakes` is the debrief-facing list of exact wrong or missing items.
    mistakes,
    exactMistakes: mistakes,
    details,
    strictFormat: STRICT_FORMAT,
  };
}

export default validateRadioFormat;
