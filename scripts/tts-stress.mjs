import { synthesize } from "../server/lib/tts.mjs";

const phrases = [
  "ALPHA ONE ONE, THIS IS BRAVO TWO ONE, ROGER, OVER.",
  "AUTHENTICATE ALPHA SEVEN, OVER.",
  "SEND YOUR GRID, OVER.",
  "SAY AGAIN LAST TWO DIGITS, RIDGE IS MASKING, OVER.",
  "READ BACK CORRECT, CLEARED TO MOVE, OUT.",
  "STANDBY, OVER.",
  "WILCO, OUT.",
];

for (const p of phrases) {
  const t = Date.now();
  const r = await synthesize(p);
  console.log(
    `${r.engine.padEnd(6)} ${String(Date.now() - t).padStart(5)}ms  ${(r.buffer.length / 1024).toFixed(0).padStart(4)}kb  ${p.slice(0, 44)}`,
  );
}
process.exit(0);
