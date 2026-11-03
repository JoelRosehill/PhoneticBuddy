/**
 * Can every mission be completed? Plays each mission's own model replies
 * (its tutorial script) as a STANDARD run on the frozen DRILL variant and
 * reports whether the operator marks the run complete. Needs the server.
 *
 *   node scripts/complete-check.mjs [missionId ...]
 */
const BASE = process.env.BASE || "http://127.0.0.1:4321";

const post = (p, body) =>
  fetch(BASE + p, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).then(async (r) => ({ status: r.status, data: await r.json().catch(() => ({})) }));

const catalogue = await fetch(`${BASE}/api/missions`).then((r) => r.json());
const wanted = process.argv.slice(2);
const missions = (catalogue.missions || catalogue).filter(
  (m) => !wanted.length || wanted.includes(m.id),
);

let failures = 0;
for (const summary of missions) {
  const start = await post("/api/session", { missionId: summary.id, variant: "drill" });
  if (start.status !== 200) {
    console.log(`FAIL ${summary.id}: could not start (${start.status})`);
    failures += 1;
    continue;
  }
  const steps = start.data.mission?.modes?.tutorial?.steps || [];
  const replies = steps
    .map((s) => s.expectedReply)
    .filter((r) => r && !/^\s*no reply\b/i.test(r));

  console.log(`\n=== ${summary.id} (${replies.length} transmissions)`);
  let complete = false;
  for (const text of replies) {
    const turn = await post("/api/turn", { sessionId: start.data.sessionId, text });
    console.log(`  you > ${text}`);
    console.log(`  op  > ${turn.data.reply || turn.data.error}`);
    if (turn.data.complete) {
      complete = true;
      break;
    }
  }
  console.log(
    complete ? `  ok   ${summary.id} completes` : `  FAIL ${summary.id} never completes`,
  );
  if (!complete) failures += 1;
}

console.log(
  failures ? `\n${failures} mission(s) cannot be completed` : "\nevery mission completes",
);
process.exit(failures ? 1 : 0);
