/**
 * How well does the radio correction undo plausible misrecognitions? Every
 * NATO word is "misheard" several ways and placed where a player says it:
 * after THIS IS, and after I SPELL. Prints what was not fixed.
 *
 *   node scripts/stt-confusions.mjs
 */
import { correctRadioText } from "../server/lib/radiotext.mjs";

export const CONFUSIONS = {
  ALPHA: ["alfa", "alpa", "olfa", "elfa", "alfah"],
  BRAVO: ["brava", "bravos", "bravvo", "brovo", "bravu", "brevo"],
  CHARLIE: ["charlee", "charli", "sharlie", "charly", "carlie", "charlis"],
  DELTA: ["deltah", "delter", "dealta", "delto"],
  ECHO: ["eko", "echoh", "ecco", "echoe", "eckoh"],
  FOXTROT: ["foxtrott", "fokstrot", "foxtrote", "fox trot", "foxtrut"],
  GOLF: ["golfe", "gulf", "golph", "golff"],
  HOTEL: ["hotell", "hotelle", "hotal", "hotol", "hootel"],
  INDIA: ["indea", "indja", "indiah", "endia", "indya"],
  JULIETT: [
    "julious",
    "julius",
    "juliot",
    "julieth",
    "jooliet",
    "juleat",
    "julliet",
    "juliots",
  ],
  KILO: ["killo", "keelo", "kilow", "kello", "kilos"],
  LIMA: ["leema", "limah", "lyma", "limma"],
  MIKE: ["mic", "myke", "mikey", "mick", "maik"],
  NOVEMBER: ["novembre", "novemba", "novembor", "nuvember", "novemer"],
  OSCAR: ["oskar", "oscer", "osker", "oscor", "oscah"],
  PAPA: ["poppa", "pappa", "papah", "pupa", "papo"],
  QUEBEC: ["kebec", "quebeck", "kebeck", "cabec", "quebek", "kwebec"],
  ROMEO: ["romio", "romeoh", "rommeo", "romyo", "romeau"],
  SIERRA: ["siera", "sierah", "serra", "cierra", "siarra", "seera"],
  TANGO: ["tangoe", "tangle", "tengo", "tanggo", "tanko"],
  UNIFORM: ["unifom", "uniforn", "uniforme", "uniferm", "yuniform"],
  VICTOR: ["victer", "viktor", "victah", "victur", "vector"],
  WHISKEY: ["wiskey", "whiskie", "wiskie", "whiskee"],
  XRAY: ["xrei", "exray", "ex ray", "ecsray"],
  YANKEE: ["yanky", "yankey", "yankie", "yanki", "yenkee"],
  ZULU: ["zulo", "zoolu", "zulus", "zuloo", "zooloo"],
};

const frames = [
  (w) => [`I SPELL ${w} WUN OVER`, 2],
  (w) => [`BRAVO TWO ONE THIS IS ${w} WUN WUN OVER`, 5],
  (w) => [`MY LOCATION GRID TOO ${w} SIX OVER`, 4],
];

export function runConfusions() {
  let ok = 0;
  let total = 0;
  const missed = [];
  for (const [word, list] of Object.entries(CONFUSIONS)) {
    for (const heard of list) {
      for (const frame of frames) {
        const [text, at] = frame(heard);
        const fixed = correctRadioText(text).split(" ")[at]?.replace(/[,.]/g, "");
        total += 1;
        if (fixed === word) ok += 1;
        else missed.push(`${heard} -> ${fixed ?? "?"} (want ${word})`);
      }
    }
  }
  return { ok, total, missed: [...new Set(missed)] };
}

if (process.argv[1]?.endsWith("stt-confusions.mjs")) {
  const { ok, total, missed } = runConfusions();
  console.log(`${ok}/${total} mishearings corrected`);
  if (missed.length) {
    console.log("not corrected:");
    for (const line of missed) console.log(`  ${line}`);
  }
}
