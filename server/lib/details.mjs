import { callDeepSeek } from "./deepseek.mjs";

export const DIGIT_WORDS = [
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

export const NATO_WORDS = [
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

const WEATHER = [
  "steady rain, low cloud",
  "rain easing",
  "clear, first light",
  "drizzle and mist",
  "broken cloud, gusting wind",
  "cold, light snow",
  "hot and still",
  "thunder moving east",
];

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const digits = (n) =>
  String(n)
    .padStart(2, "0")
    .split("")
    .map((d) => DIGIT_WORDS[Number(d)])
    .join(" ");

function grid() {
  return Array.from({ length: 6 }, () => pick(DIGIT_WORDS)).join(" ");
}

function time() {
  const h = Math.floor(Math.random() * 24);
  const m = pick([0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55]);
  return `${digits(h)} ${digits(m)} ZULU`;
}

function frequency() {
  return `${pick(DIGIT_WORDS)} ${pick(DIGIT_WORDS)} DAY-SEE-MAL ${pick(DIGIT_WORDS)}`;
}

function callsign() {
  return `${pick(NATO_WORDS)} ${pick(DIGIT_WORDS)} ${pick(DIGIT_WORDS)}`;
}

function auth() {
  return `${pick(NATO_WORDS)} ${pick(["TOO", "TREE", "FOWER", "FIFE", "SIX", "SEVEN", "AIT", "NINER"])}`;
}

function localValue(type) {
  switch (type) {
    case "grid":
      return grid();
    case "time":
      return time();
    case "frequency":
      return frequency();
    case "callsign":
      return callsign();
    case "auth":
      return auth();
    case "digit":
      return pick(["TOO", "TREE", "FOWER", "FIFE", "SIX", "SEVEN", "AIT", "NINER"]);
    case "weather":
      return pick(WEATHER);
    default:
      return pick(WEATHER);
  }
}

/**
 * Examples are regenerated per call. A fixed example string gets copied
 * verbatim by the model, which would make LIVE runs repeat themselves.
 */
function example(type) {
  switch (type) {
    case "auth":
      return `"${localValue("auth")}"`;
    case "grid":
      return `"${grid()}"`;
    case "time":
      return `"${time()}"`;
    case "frequency":
      return `"${frequency()}"`;
    case "callsign":
      return `"${callsign()}"`;
    case "digit":
      return `"${localValue("digit")}"`;
    default:
      return '"light rain, gusting wind"';
  }
}

function normalise(value) {
  return String(value ?? "")
    .toUpperCase()
    .replace(/\d/g, (d) => ` ${DIGIT_WORDS[Number(d)]} `)
    .replace(/[^A-Z\- ]/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function isValidDetail(type, raw) {
  const v = normalise(raw);
  const t = v.split(" ").filter(Boolean);

  switch (type) {
    case "auth":
      return t.length === 2 && NATO_WORDS.includes(t[0]) && DIGIT_WORDS.includes(t[1]);
    case "grid":
      return t.length === 6 && t.every((x) => DIGIT_WORDS.includes(x));
    case "time":
      return (
        t.length === 5 &&
        t[4] === "ZULU" &&
        t.slice(0, 4).every((x) => DIGIT_WORDS.includes(x))
      );
    case "frequency": {
      // Accept both "TOO SEVEN DAY SEE MAL FIFE" and the hyphenated speech form
      // "TOO SEVEN DAY-SEE-MAL FIFE"; the prompt prefers the latter.
      const tail =
        t.length === 4 && t[2] === "DAY-SEE-MAL"
          ? [t[0], t[1], t[2], t[3]]
          : t.length === 6 && t[2] === "DAY" && t[3] === "SEE" && t[4] === "MAL"
            ? [t[0], t[1], "DAY-SEE-MAL", t[5]]
            : null;
      return Boolean(
        tail &&
        DIGIT_WORDS.includes(tail[0]) &&
        DIGIT_WORDS.includes(tail[1]) &&
        DIGIT_WORDS.includes(tail[3]),
      );
    }
    case "callsign":
      return (
        t.length === 3 &&
        NATO_WORDS.includes(t[0]) &&
        DIGIT_WORDS.includes(t[1]) &&
        DIGIT_WORDS.includes(t[2])
      );
    case "digit":
      return t.length === 1 && DIGIT_WORDS.includes(t[0]);
    case "weather":
      return t.length >= 1 && t.length <= 8;
    default:
      return false;
  }
}

async function aiDetails(fields) {
  const types = [...new Set(Object.values(fields))];
  const keys = Object.entries(fields)
    .map(([name, type]) => `${name} (${type}, shape e.g. ${example(type)})`)
    .join("\n");

  const system = `You generate exercise data for a NATO radio training simulator.
Reply with a single JSON object, no prose.
Use ONLY these digit words: ${DIGIT_WORDS.join(" ")}.
Use ONLY NATO phonetic words for letters: ${NATO_WORDS.join(" ")}.
Invent every value fresh. Never copy an example string.`;

  const user = `Produce exactly these keys:
${keys}

Rules:
- auth values are a NATO word then a digit word, two tokens only.
- grid values are six digit words.
- time values are four digit words then ZULU.
- frequency values are two digit words, DAY-SEE-MAL, then one digit word.
- callsign values are a NATO word then two digit words.
- weather is a short phrase of at most six words.
- challenge and reply must be different. decoy_challenge and decoy_reply must differ from the real pair and from each other.
- The shapes above are format only, not content. Return different words. Plain JSON values, no quotes inside.`;

  const data = await callDeepSeek({
    model: process.env.DEEPSEEK_MODEL || "deepseek-chat",
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    response_format: { type: "json_object" },
    temperature: 1.1,
    max_tokens: 260,
  });

  const content = data?.choices?.[0]?.message?.content || "{}";
  try {
    return JSON.parse(content);
  } catch {
    return {};
  }
}

/**
 * Builds the per-run detail set. The AI provides the variety; anything it
 * returns that breaks the radio format is replaced locally rather than
 * reaching the operator as a malformed grid.
 */
export async function generateDetails(fields) {
  let ai = {};
  try {
    ai = await aiDetails(fields);
  } catch (err) {
    console.warn("[details] ai generation failed, using local values:", err.message);
  }

  const details = {};
  const used = new Set();

  for (const [name, type] of Object.entries(fields)) {
    let value = normalise(ai?.[name]);
    if (!isValidDetail(type, value) || used.has(value)) {
      do {
        value = localValue(type);
      } while (used.has(value));
    }
    used.add(value);
    details[name] = value;
  }

  return details;
}
