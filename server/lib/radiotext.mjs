/**
 * Turn a speech-to-text transcript into what was most likely said on the net.
 *
 * Speech engines know English, not radio: they hear "Bro 21", "Julie Romeo",
 * "grid two flower 6137". This pass knows the radio vocabulary and the
 * stations on this net, and corrects only what sounds alike. A genuinely
 * wrong word ("Charlie" for "Bravo") is left alone, so real procedure errors
 * still reach the operator and the debrief.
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

const PROWORDS = [
  "THIS",
  "IS",
  "OVER",
  "OUT",
  "ROGER",
  "WILCO",
  "SAY",
  "AGAIN",
  "I",
  "SPELL",
  "AUTHENTICATE",
  "GRID",
  "LOCATION",
  "MY",
  "RADIO",
  "CHECK",
  "LOUD",
  "AND",
  "CLEAR",
  "READ",
  "BACK",
  "SEND",
  "MESSAGE",
  "CONTACT",
  "REPORT",
  "ENEMY",
  "STRENGTH",
  "FIRE",
  "MISSION",
  "REQUEST",
  "ADJUST",
  "LEFT",
  "RIGHT",
  "ADD",
  "DROP",
  "SHOT",
  "CORRECTION",
  "WRONG",
  "NEGATIVE",
  "AFFIRMATIVE",
  "STANDBY",
  "WAIT",
  "DISREGARD",
  "FIGURES",
  "MOVE",
  "TO",
  "AT",
  "ON",
  "FREQUENCY",
  "DAY",
  "SEE",
  "MAL",
  "HEAR",
  "YOU",
  "GOOD",
  "WEAK",
  "STRONG",
  "READABLE",
  "UNREADABLE",
  "INFANTRY",
  "IN",
  "THE",
  "OPEN",
  "BREAK",
  "ALL",
  "AFTER",
  "BEFORE",
  "UNKNOWN",
  "STATION",
  "CALLSIGN",
  "YOUR",
  "POSITION",
  "TIME",
  "SILENCE",
  "NOTHING",
  "HEARD",
  "CLEARED",
  "READBACK",
  "CORRECT",
];

/** Words the engines produce instead of the radio word, whatever the context. */
const ALIASES = {
  // NATO letters
  ALFA: "ALPHA",
  ALFAH: "ALPHA",
  BRO: "BRAVO",
  BROW: "BRAVO",
  BRAVA: "BRAVO",
  BROVO: "BRAVO",
  BRAVE: "BRAVO",
  BRAVOS: "BRAVO",
  CHARLY: "CHARLIE",
  CHARLEY: "CHARLIE",
  ECHOES: "ECHO",
  JULIE: "JULIETT",
  JULIA: "JULIETT",
  JULIET: "JULIETT",
  JULIETTE: "JULIETT",
  JULIAN: "JULIETT",
  JOLIET: "JULIETT",
  KEELO: "KILO",
  KILLO: "KILO",
  KEYLOW: "KILO",
  LEEMA: "LIMA",
  LEMA: "LIMA",
  OSKAR: "OSCAR",
  KEBEC: "QUEBEC",
  QUEBECK: "QUEBEC",
  KABECK: "QUEBEC",
  ROMIO: "ROMEO",
  ROMERO: "ROMEO",
  ROMAN: "ROMEO",
  SIERA: "SIERRA",
  CIERRA: "SIERRA",
  WHISKY: "WHISKEY",
  "X-RAY": "XRAY",
  EXRAY: "XRAY",
  YANKY: "YANKEE",
  // digits
  ONE: "WUN",
  WON: "WUN",
  WAN: "WUN",
  TWO: "TOO",
  THREE: "TREE",
  FOUR: "FOWER",
  FLOWER: "FOWER",
  FLOUR: "FOWER",
  FOWLER: "FOWER",
  FOWLE: "FOWER",
  FIVE: "FIFE",
  FIFTH: "FIFE",
  EIGHT: "AIT",
  NINE: "NINER",
  NINA: "NINER",
  NINAH: "NINER",
  NAINER: "NINER",
  // prowords
  OVA: "OVER",
  OVR: "OVER",
  ROGERS: "ROGER",
  RODGER: "ROGER",
  AUTHENTICATED: "AUTHENTICATE",
  AUTHENTICATES: "AUTHENTICATE",
  AUTHENTICATING: "AUTHENTICATE",
  DECIMAL: "DAY-SEE-MAL",
  DESIMAL: "DAY-SEE-MAL",
  DAYSEEMAL: "DAY-SEE-MAL",
  SAND: "SEND",
  SENT: "SEND",
  OFFENTICATE: "AUTHENTICATE",
  OFTENICATE: "AUTHENTICATE",
  OFTENTICATE: "AUTHENTICATE",
  AUTHENTICKATE: "AUTHENTICATE",
  OTHENTICATE: "AUTHENTICATE",
  SPELLED: "SPELL",
  SPELT: "SPELL",
};

/** Ordinary words that are digits when they sit among figures. */
const CONTEXT_DIGITS = {
  TO: "TOO",
  FOR: "FOWER",
  ATE: "AIT",
  OH: "ZERO",
  O: "ZERO",
  WANT: "WUN",
};

/** Words after which figures follow. */
const FIGURE_LEADS = new Set([
  "GRID",
  "AUTHENTICATE",
  "FREQUENCY",
  "STRENGTH",
  "TIME",
  "AT",
  "ADD",
  "DROP",
  "LEFT",
  "RIGHT",
]);

const VOCAB = new Set([...NATO, ...DIGITS, ...PROWORDS, "DAY-SEE-MAL"]);

/** Levenshtein distance between two strings. */
function distance(a, b) {
  const m = a.length;
  const n = b.length;
  const row = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= n; j++) {
      const tmp = row[j];
      row[j] = Math.min(
        row[j] + 1,
        row[j - 1] + 1,
        prev + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      prev = tmp;
    }
  }
  return row[n];
}

/** 1 for the same word, 0 for nothing in common. */
export function similarity(a, b) {
  if (a === b) return 1;
  return 1 - distance(a, b) / Math.max(a.length, b.length, 1);
}

const isDigitWord = (t) => DIGITS.includes(t);
const isLetterWord = (t) => NATO.includes(t);

/** The closest vocabulary word for an unknown one, if it is close enough. */
function nearestWord(token, vocab) {
  if (token.length < 4) return null;
  let best = null;
  let score = 0;
  let rank = -Infinity;
  for (const word of vocab) {
    const s = similarity(token, word);
    // Between equally close words, prefer one that starts the same and is
    // about as long: SAND is SEND, not AND.
    const r =
      s + (word[0] === token[0] ? 0.05 : 0) - Math.abs(word.length - token.length) * 0.01;
    if (r > rank) {
      rank = r;
      score = s;
      best = word;
    }
  }
  return score >= 0.75 ? best : null;
}

/**
 * Replace a run of tokens that sounds like one of the known callsigns with
 * that callsign. Substitutions must sound alike; a stray leading ZERO ("Bro
 * 021") may be dropped. CHARLIE never becomes BRAVO.
 */
function snapCallsigns(items, callsigns) {
  const out = [...items];
  for (const callsign of callsigns) {
    const said = callsign.said.split(" ");
    const written = callsign.written.split(" ");
    for (let start = 0; start < out.length; start++) {
      for (const len of [said.length, said.length + 1]) {
        const window = out.slice(start, start + len);
        if (window.length !== len) continue;
        const words = window.map((x) => x.w);
        const exact = words.join(" ") === callsign.said;
        if (!exact && matchCost(words, said) > 0.75) continue;
        // Write the station the way the mission writes it, and keep only the
        // punctuation that came after it ("BRAVO TOO. WUN" is one callsign).
        const tail = window[window.length - 1].g;
        out.splice(
          start,
          len,
          ...written.map((w, i) => ({ w, g: i === written.length - 1 ? tail : "" })),
        );
        start += written.length - 1;
        break;
      }
    }
  }
  return out;
}

/** Edit cost between token runs: sound-alike swaps are cheap, a ZERO is cheap to drop. */
function matchCost(said, target) {
  const m = said.length;
  const n = target.length;
  const d = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(Infinity));
  d[0][0] = 0;
  for (let i = 0; i <= m; i++) {
    for (let j = 0; j <= n; j++) {
      if (i < m)
        d[i + 1][j] = Math.min(d[i + 1][j], d[i][j] + (said[i] === "ZERO" ? 0.5 : 9));
      if (i < m && j < n) {
        const s = similarity(said[i], target[j]);
        const sub = said[i] === target[j] ? 0 : s >= 0.6 ? 1 - s : 9;
        d[i + 1][j + 1] = Math.min(d[i + 1][j + 1], d[i][j] + sub);
      }
    }
  }
  // The first word must be right or sound like it: that is what identifies the station.
  if (similarity(said[0], target[0]) < 0.6) return Infinity;
  return d[m][n];
}

/* ------------------------------------------------------------ sound-alikes */

/** Consonants that are easy to confuse collapse to one class (D/T, B/P, G/K...). */
const SOUND_CLASS = { B: "P", D: "T", G: "K", C: "K", Q: "K", Z: "S", V: "F", M: "N" };

/**
 * A rough spelling-independent shape of a word: its consonants in order, with
 * sound-alike consonants merged and vowels dropped. JULIOUS and JULIETT come
 * out as JLS and JLT, one step apart.
 */
export function soundSkeleton(word) {
  let s = String(word)
    .toUpperCase()
    .replace(/[^A-Z]/g, "")
    .replace(/PH/g, "F")
    .replace(/CK/g, "K")
    .replace(/QU/g, "K")
    .replace(/^KN/, "N")
    .replace(/^WR/, "R")
    .replace(/C(?=[EIY])/g, "S")
    .replace(/X/g, "KS")
    .replace(/TH/g, "T")
    .replace(/SH/g, "X")
    .replace(/GH/g, "");
  if (!s) return "";
  s = (/[AEIOU]/.test(s[0]) ? "A" : s[0]) + s.slice(1).replace(/[AEIOUYHW]/g, "");
  return [...s]
    .map((c) => SOUND_CLASS[c] || c)
    .join("")
    .replace(/(.)\1+/g, "$1");
}

/** How alike two words sound, 0 to 1: consonant shape first, spelling second. */
export function soundSimilarity(a, b) {
  const x = String(a).toUpperCase();
  const y = String(b).toUpperCase();
  if (x === y) return 1;
  return 0.55 * similarity(soundSkeleton(x), soundSkeleton(y)) + 0.45 * similarity(x, y);
}

const LEXICON = [...NATO, ...DIGITS];

/**
 * The NATO or digit word a token most likely was, or null. It has to be
 * clearly the best candidate, not merely a candidate.
 */
export function nearestLexiconWord(token, { min = 0.58, margin = 0.08 } = {}) {
  const ranked = LEXICON.map((word) => ({
    word,
    score: soundSimilarity(token, word),
  })).sort((p, q) => q.score - p.score);
  const [best, second] = ranked;
  return best.score >= min && best.score - (second?.score ?? 0) >= margin
    ? best.word
    : null;
}

/** Words that introduce a run of NATO or digit words. */
const RUN_LEADS = new Set([
  "SPELL",
  "AUTHENTICATE",
  "GRID",
  "STRENGTH",
  "FREQUENCY",
  "TIME",
  "ADD",
  "DROP",
  "LEFT",
  "RIGHT",
  "AT",
]);

/**
 * Where only a NATO or digit word can stand: the stations around THIS IS,
 * the figures after GRID or I SPELL, and the words next to a NATO word. An
 * unknown word there is a misheard NATO or digit word, so it is replaced by
 * the one it sounds most like. Anything already in the vocabulary, or that
 * sounds like nothing in particular, is left alone.
 */
export function snapRunWords(items, isKnown, { called = 3, own = 3 } = {}) {
  const slots = new Set();

  const k = items.findIndex((it, i) => it.w === "THIS" && items[i + 1]?.w === "IS");
  if (k >= 0) {
    // The called station ends where THIS IS begins, and our own callsign is
    // exactly as long as the callsign we hold on this net: nothing beyond
    // that is a callsign (COPY THAT, SORRY, ...).
    for (let i = Math.max(0, k - called); i < k; i++) slots.add(i);
    for (let i = k + 2; i < Math.min(items.length, k + 2 + own); i++) slots.add(i);
  }

  items.forEach((it, i) => {
    if (!RUN_LEADS.has(it.w)) return;
    for (let j = i + 1; j < Math.min(items.length, i + 9); j++) {
      const w = items[j].w;
      // A run ends at the first ordinary word: OVER, ON, MY, ...
      if (isKnown(w) && !NATO.includes(w) && !DIGITS.includes(w) && !CONTEXT_DIGITS[w])
        break;
      slots.add(j);
    }
  });

  // Carry each word's slot flag with it, so a join cannot shift later words
  // onto the wrong flag.
  const flagged = items.map((it, i) => ({
    it,
    slot: slots.has(i) ? "strong" : null,
  }));
  const out = [];
  for (let i = 0; i < flagged.length; i++) {
    const { it, slot } = flagged[i];
    const next = flagged[i + 1];
    if (
      slot === "strong" &&
      next?.slot === "strong" &&
      !isKnown(it.w) &&
      !isKnown(next.it.w)
    ) {
      const word = it.w + next.it.w;
      const whole =
        ALIASES[word] ||
        (LEXICON.includes(word) ? word : nearestLexiconWord(word, { min: 0.8 }));
      if (whole) {
        out.push({ it: { w: whole, g: next.it.g }, slot: "strong" });
        i += 1;
        continue;
      }
    }
    out.push({ it, slot });
  }

  return out.map(({ it, slot }) => {
    if (!slot || isKnown(it.w) || CONTEXT_DIGITS[it.w] || it.w.length < 3) return it;
    const snapped = nearestLexiconWord(it.w);
    return snapped ? { ...it, w: snapped } : it;
  });
}

/**
 * Correct one transcript.
 * @param {string} text      already upper-cased, digits already spoken as words
 * @param {object} [context]
 * @param {string[]} [context.callsigns] stations on this net, as NATO/digit words
 */
export function correctRadioText(text, { callsigns = [] } = {}) {
  const stations = callsigns.map((c) =>
    typeof c === "string"
      ? { said: c, written: c }
      : { said: c.said, written: c.written || c.said },
  );
  const raw = String(text || "")
    .toUpperCase()
    .replace(/DAY[\s-]*SEE[\s-]*MAL/g, "DAY-SEE-MAL")
    .replace(/[^A-Z0-9\s,.'-]/g, " ");

  // Each word carries the punctuation the engine put after it (commas, a
  // full stop), so the log reads naturally; the format checker ignores it.
  let items = [];
  for (const part of raw.split(/(\s+|,|\.)/)) {
    if (part === "," || part === ".") {
      if (items.length) items[items.length - 1].g += part;
    } else if (part && part.trim()) {
      items.push({ w: part.replace(/^'+|'+$/g, ""), g: "" });
    }
  }

  const vocab = new Set([...VOCAB, ...stations.flatMap((c) => c.said.split(" "))]);
  const prowords = new Set(
    PROWORDS.filter((w) => !NATO.includes(w) && !DIGITS.includes(w)),
  );
  // Whisper sometimes runs the closing proword into the word before it:
  // "CHECKOVER" is CHECK OVER.
  // A fused pair of radio words ("RADIOCHECK") is the two words.
  const splitFused = (w) => {
    if (vocab.has(w) || ALIASES[w] || w.length < 6) return null;
    for (let i = 3; i <= w.length - 3; i++) {
      if (vocab.has(w.slice(0, i)) && vocab.has(w.slice(i)))
        return [w.slice(0, i), w.slice(i)];
    }
    return null;
  };
  items = items.flatMap((item) => {
    const fused = splitFused(item.w);
    if (fused) {
      return [
        { w: fused[0], g: "" },
        { w: fused[1], g: item.g },
      ];
    }
    const m = /^([A-Z]{2,})(OVER|OUT)$/.exec(item.w);
    return m && !vocab.has(item.w) && vocab.has(m[1])
      ? [
          { w: m[1], g: "" },
          { w: m[2], g: item.g },
        ]
      : [item];
  });
  items = items.map(({ w, g }) => ({
    // Near misses fold only onto prowords here: a NATO or digit word is only
    // restored where one has to stand (snapRunWords), so VICTORY stays VICTORY.
    w:
      ALIASES[w] ||
      (vocab.has(w) || CONTEXT_DIGITS[w] ? w : nearestWord(w, prowords) || w),
    g,
  }));

  // Where only a NATO or digit word can stand, an unknown word is one of them.
  // callsigns = [the station called, our own]: their lengths bound the slots.
  const length = (c, fallback) => (c ? c.said.split(" ").length : fallback);
  items = snapRunWords(items, (w) => vocab.has(w), {
    called: length(stations[0], 3),
    own: length(stations[1], 3),
  });

  // Ordinary words become digits when they sit among figures. Repeat so
  // "TO FOR SIX" resolves left to right.
  for (let pass = 0; pass < 3; pass++) {
    items = items.map((item, i) => {
      if (!CONTEXT_DIGITS[item.w]) return item;
      const prev = items[i - 1]?.w;
      const next = items[i + 1]?.w;
      const among =
        isDigitWord(prev) ||
        isDigitWord(next) ||
        FIGURE_LEADS.has(prev) ||
        (isLetterWord(prev) && isDigitWord(next));
      return among ? { ...item, w: CONTEXT_DIGITS[item.w] } : item;
    });
  }
  // "BRAVO TO WUN": a digit word right after a letter word, in a callsign.
  items = items.map((item, i) =>
    CONTEXT_DIGITS[item.w] && isLetterWord(items[i - 1]?.w)
      ? { ...item, w: CONTEXT_DIGITS[item.w] }
      : item,
  );

  items = snapCallsigns(items, stations);

  return items
    .map(({ w, g }) => w + g)
    .join(" ")
    .replace(/\s+([,.])/g, "$1")
    .trim();
}
