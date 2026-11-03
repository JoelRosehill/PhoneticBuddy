/**
 * Callsign handling.
 *
 * Players think in letters ("JR", "J R"), the net speaks in phonetic words
 * ("JULIETT ROMEO"), and every mission template needs the same canonical
 * string. This module is the single place that conversion happens.
 */

export const NATO = [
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

export const DIGITS = [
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

const LETTER_WORD = Object.fromEntries(
  NATO.map((w, i) => [String.fromCharCode(65 + i), w]),
);

const DIGIT_WORD = Object.fromEntries(DIGITS.map((w, i) => [String(i), w]));

/** Speech spellings that differ from the written alphabet. */
const ALIASES = {
  ALFA: "ALPHA",
  JULIET: "JULIETT",
  "X-RAY": "XRAY",
  XRAY: "XRAY",
  WHISKY: "WHISKEY",
  WUN: "WUN",
  ONE: "WUN",
  TWO: "TOO",
  THREE: "TREE",
  FOUR: "FOWER",
  FIVE: "FIFE",
  EIGHT: "AIT",
  NINE: "NINER",
  ZERO: "ZERO",
  OH: "ZERO",
};

export const DEFAULT_CALLSIGN = "ALPHA WUN WUN";

const BY_WORD = new Set(NATO);
const BY_DIGIT = new Set(DIGITS);

function canonicalToken(token) {
  if (BY_WORD.has(token) || BY_DIGIT.has(token)) return token;
  if (ALIASES[token]) return ALIASES[token];
  return null;
}

/**
 * Accepts "JR", "J R", "juliett romeo", "ALPHA 11" and returns the spoken
 * form. Returns { ok:false, error } with a message fit for the UI.
 */
export function parseCallsign(raw) {
  const input = String(raw ?? "")
    .trim()
    .toUpperCase();
  if (!input) return { ok: false, error: "Enter a callsign." };

  // Keep hyphens so "X-RAY" survives. Anything else outside the radio
  // alphabet is a typo worth surfacing rather than silently dropping.
  if (/[^A-Z0-9\s-]/.test(input)) {
    return { ok: false, error: "Use letters, digits, spaces or hyphens only." };
  }
  const cleaned = input;

  const out = [];
  for (const token of cleaned.split(/[\s]+/).filter(Boolean)) {
    const direct = canonicalToken(token);
    if (direct) {
      out.push(direct);
      continue;
    }

    // A run of letters that is not a proword is the player typing their
    // initials: "JR" -> JULIETT ROMEO.
    if (/^[A-Z]{2,4}$/.test(token)) {
      out.push(...[...token].map((c) => LETTER_WORD[c]));
      continue;
    }

    // "ALPHA 11" -> ALPHA WUN WUN.
    if (/^\d{1,3}$/.test(token)) {
      out.push(...[...token].map((d) => DIGIT_WORD[d]));
      continue;
    }

    if (/^[A-Z]$/.test(token)) {
      out.push(LETTER_WORD[token]);
      continue;
    }

    return {
      ok: false,
      error: `Cannot read "${token}". Use letters, digits or NATO words.`,
    };
  }

  if (!out.length) return { ok: false, error: "Enter a callsign." };
  if (out.length > 6) {
    return { ok: false, error: "Keep it to six words or fewer." };
  }

  return { ok: true, value: out.join(" "), tokens: out };
}

/** Canonical value, or the default when the input is unusable. */
export function safeCallsign(raw) {
  const parsed = parseCallsign(raw);
  return parsed.ok ? parsed.value : DEFAULT_CALLSIGN;
}

/**
 * The wrong callsign for HQ's board in the spelling mission. It changes one
 * word only, so the player has to correct a single detail rather than guess
 * the whole thing.
 */
export function boardCallsign(callsign) {
  const tokens = String(callsign).split(" ").filter(Boolean);
  for (let i = 0; i < tokens.length; i++) {
    const nato = NATO.indexOf(tokens[i]);
    if (nato >= 0) {
      const next = [...tokens];
      next[i] = NATO[(nato + 7) % NATO.length];
      return next.join(" ");
    }
    const digit = DIGITS.indexOf(tokens[i]);
    if (digit >= 0) {
      const next = [...tokens];
      next[i] = DIGITS[(digit + 3) % DIGITS.length];
      return next.join(" ");
    }
  }
  return callsign;
}

/** Placeholders every mission template can rely on. */
export function callsignDetails(callsign) {
  return {
    player_callsign: callsign,
    board_callsign: boardCallsign(callsign),
  };
}
