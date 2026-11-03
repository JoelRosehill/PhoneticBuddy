/**
 * Manual turn probe.
 *
 *   node scripts/turn-probe.mjs [missionId] [variant] [line...]
 *
 *   node scripts/turn-probe.mjs radio-check drill
 *   node scripts/turn-probe.mjs readback live "SEND, OVER."
 *
 * Defaults to the radio-check drill with a standard opening.
 */
const BASE = process.env.PROBE_BASE || "http://127.0.0.1:4321";

const args = process.argv.slice(2);
let missionId = args[0] || "radio-check";
let variant = args[1] || "drill";
let lines = args.slice(2);

// Tolerate `turn-probe.mjs <mission> "<line>"` (variant omitted).
if (!["drill", "live"].includes(variant)) {
  lines = args.slice(1);
  variant = "drill";
}
if (!lines.length) lines = ["BRAVO TWO ONE, THIS IS ALPHA ONE ONE, RADIO CHECK, OVER."];

const post = async (p, body) => {
  const r = await fetch(BASE + p, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await r.json();
  if (!r.ok) throw new Error(`${p} ${r.status} ${JSON.stringify(data)}`);
  return data;
};

const s = await post("/api/session", { missionId, variant });
console.log(
  `session ${s.sessionId} :: ${s.mission.title} [${s.variant.toUpperCase()}]\n`,
);
console.log("PACKET:", JSON.stringify(s.packet, null, 2), "\n");

for (const line of lines) {
  console.log("PLAYER  >", line);
  const t0 = Date.now();
  const out = await post("/api/turn", { sessionId: s.sessionId, text: line });
  const audioKb = out.audio ? Math.round(out.audio.length / 1024) : 0;
  console.log("OPERATOR>", out.say);
  console.log(
    `         expect=${out.expect} signal=${out.signal ?? "-"} ` +
      `llm=${out.timing.llm}ms tts=${out.timing.tts}ms audio=${audioKb}kb total=${Date.now() - t0}ms`,
  );
  if (out.instructor) console.log("         INSTRUCTOR:", out.instructor);
  if (out.analysis?.overAndOut) console.log("         !! flagged OVER AND OUT");
  if (out.analysis?.long) console.log("         !! long transmission");
  console.log();
}

const d = await post("/api/debrief", { sessionId: s.sessionId });
console.log("SCORE:", d.scores.score, d.scores.grade);
console.log(d.text);
