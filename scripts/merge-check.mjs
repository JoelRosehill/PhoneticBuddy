/**
 * End-to-end HTTP check for the merged build.
 *
 *   node scripts/merge-check.mjs
 *
 * Exercises the catalogue, all three modes, the tutorial walkthrough, master
 * failure + restart, and voice/environment metadata. It talks to a running
 * server, so start it first.
 */
const BASE = process.env.BASE || "http://127.0.0.1:4321";

const post = async (p, body) => {
  const r = await fetch(BASE + p, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: r.status, data: await r.json() };
};

const failures = [];
const check = (label, ok, detail = "") => {
  if (ok) console.log(`  ok   ${label}`);
  else {
    console.log(`  FAIL ${label}${detail ? " — " + detail : ""}`);
    failures.push(label);
  }
};

/* -------------------------------------------------------------- catalogue */
const cat = await fetch(`${BASE}/api/missions?callsign=JR`).then((r) => r.json());
const missions = Array.isArray(cat)
  ? cat
  : cat.missions || cat.categories?.flatMap((c) => c.missions) || [];
console.log(`\ncatalogue: ${missions.length} missions`);
check("catalogue returns missions", missions.length >= 3, String(missions.length));
check(
  "missions carry briefing + modes + environment",
  missions.every((m) => m.briefing?.overview && m.modes && m.environment),
);
check(
  "starter missions are clean",
  missions
    .filter((m) => m.category === "starter")
    .every((m) => !m.environment?.hazards?.length && !m.environment?.radio?.stutter),
);
const field = missions.find((m) => m.id === "field-conditions");
check("field-conditions present", Boolean(field));
check(
  "field-conditions has hazards",
  Boolean(field && field.environment.hazards.length),
  field ? JSON.stringify(field.environment.hazards) : "missing",
);

/* --------------------------------------------------------------- tutorial */
console.log("\ntutorial: radio-check");
const tutorial = await post("/api/session/start", {
  missionId: "radio-check",
  mode: "tutorial",
  callsign: "JR",
  voicePreset: "calm-male",
});
check(
  "tutorial session starts",
  tutorial.status === 200,
  JSON.stringify(tutorial.data).slice(0, 200),
);
check(
  "tutorial exposes step 1",
  Boolean(tutorial.data.tutorialStep),
  Object.keys(tutorial.data).join(","),
);

let sid = tutorial.data.sessionId;
let step = tutorial.data.tutorialStep;
let body = tutorial.data;
let guard = 0;

while (step && guard++ < 12) {
  const answer = String(step.expectedReply || "");
  const send = /^no reply/i.test(answer) ? "ROGER, OUT." : answer;
  const turn = await post(`/api/session/${sid}/turn`, { text: send });
  if (turn.status !== 200) {
    check(`tutorial turn ${guard}`, false, JSON.stringify(turn.data).slice(0, 200));
    break;
  }
  body = turn.data;
  step = body.tutorialStep;
}

check(
  "tutorial runs to completion",
  body.complete === true,
  JSON.stringify(body).slice(0, 200),
);
check("tutorial returns a debrief", Boolean(body.debrief));

/* A bracketed note ("static hisses over the first word") once made the server
   skip the voice for that line. Every operator transmission must be spoken. */
console.log("\ntutorial: every operator transmission has voice");
for (const m of missions) {
  const run = await post("/api/session/start", {
    missionId: m.id,
    mode: "tutorial",
    callsign: "JR",
  });
  const silent = [];
  let next = run.data.tutorialStep;
  for (let i = 0; next && i < 12; i += 1) {
    const answer = String(next.expectedReply || "");
    const sent = /^no reply/i.test(answer) ? "ROGER, OUT." : answer;
    const turn = await post(`/api/session/${run.data.sessionId}/turn`, { text: sent });
    if (turn.status !== 200) break;
    if (/THIS IS/i.test(turn.data.reply || "") && !turn.data.audio) {
      silent.push(String(turn.data.reply).slice(0, 60));
    }
    next = turn.data.tutorialStep;
  }
  check(`${m.id}: no silent transmission`, silent.length === 0, silent.join(" | "));
}

/* ----------------------------------------------------------------- master */
console.log("\nmaster: sloppy transmission must fail");
const master = await post("/api/session/start", {
  missionId: "radio-check",
  mode: "master",
  callsign: "JR",
});
sid = master.data.sessionId;
const bad = await post(`/api/session/${sid}/turn`, { text: "hello can you hear me" });
check(
  "master rejects a malformed call",
  bad.data.restartRequired === true,
  JSON.stringify(bad.data).slice(0, 300),
);
check(
  "master names the mistake",
  Boolean(bad.data.failed?.reason),
  bad.data.failed?.reason,
);
check("master gives exact mistakes", Boolean(bad.data.debrief?.exactMistakes?.length));

const restart = await post(`/api/session/${sid}/restart`, {});
check(
  "master restart works",
  restart.status === 200 && restart.data.sessionId,
  String(restart.status),
);
check("restart keeps master mode", restart.data.mode === "master", restart.data.mode);

/* --------------------------------------------------------------- standard */
console.log("\nstandard: operator turn + audio");
const std = await post("/api/session/start", {
  missionId: "radio-check",
  mode: "standard",
  callsign: "ALPHA WUN WUN",
  voicePreset: "field-radio",
});
sid = std.data.sessionId;
const turn = await post(`/api/session/${sid}/turn`, {
  text: "BRAVO TWO ONE, THIS IS ALPHA WUN WUN, RADIO CHECK, OVER.",
});
check("standard turn ok", turn.status === 200, JSON.stringify(turn.data).slice(0, 200));
check("operator replied", Boolean(turn.data.say), turn.data.say);
check(
  "audio returned",
  typeof turn.data.audio === "string" && turn.data.audio.startsWith("data:"),
);
check(
  "voice preset echoed",
  turn.data.voicePreset === "field-radio",
  turn.data.voicePreset,
);

console.log(
  failures.length
    ? `\n${failures.length} FAILED\n- ${failures.join("\n- ")}`
    : "\nall checks passed",
);
process.exit(failures.length ? 1 : 0);
