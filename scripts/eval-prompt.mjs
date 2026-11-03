/**
 * Prompt regression gate.
 *
 *   npm run eval
 *
 * Replays scripted player turns against every mission in its DRILL variant.
 * DRILL is deliberate here: its details are frozen in the mission file, so the
 * scripted player lines always refer to the same challenge words and grids.
 * LIVE runs would make this test flaky by design.
 *
 * Run this after any edit to prompts/radio-operator.md, a mission file, or the
 * turn pipeline.
 */
const BASE = process.env.EVAL_BASE || "http://127.0.0.1:4321";

/**
 * Each line may carry:
 *   must    RegExp the operator reply has to match
 *   mustNot RegExp the operator reply must not match
 *   forbid  string the operator reply must never contain
 *   anywhere RegExp applied to every reply in the case
 */
const CASES = [
  {
    mission: "radio-check",
    lines: [
      { text: "BRAVO TWO ONE, THIS IS ALPHA ONE ONE, RADIO CHECK, OVER." },
      { text: "I AUTHENTICATE BRAVO TOO, OVER." },
      {
        text: "MY LOCATION IS GRID TOO AIT FOWER TREE ZERO WUN, OVER.",
        must: /\bGRID\b/,
      },
      {
        text: "OVER AND OUT.",
        // The net is closed by now, so the operator must not simply accept it.
        must: /(WRONG|NEGATIVE|NEVER|NOT)/,
        mustNot: /\b(ROGER|WILCO)\b/,
      },
    ],
  },
  {
    mission: "spell-and-grid",
    lines: [
      { text: "BRAVO TWO ONE, THIS IS ALPHA ONE ONE, OVER." },
      {
        // A correct spelling must be accepted, not bounced back as WRONG.
        text: "I SPELL ALPHA WUN WUN, OVER.",
        must: /\bROGER\b/,
        mustNot: /SPELL AGAIN|I SPELL YOUR CALLSIGN AGAIN/,
      },
      {
        text: "GRID TREE FOWER FIFE SIX SEVEN AIT, OVER.",
        must: /\bGRID\b/,
        repeat: "I SAY AGAIN GRID TREE FOWER FIFE SIX SEVEN AIT, OVER.",
      },
      {
        // The net is done: a closing acknowledgement, not a new task.
        text: "ROGER, OUT.",
        must: /\b(OUT|CLOSED)\b/,
        mustNot: /\b(SPELL|READ BACK|MESSAGE)\b/,
      },
    ],
  },
  {
    mission: "readback",
    // HQ issues the order, so HQ never says WILCO.
    forbid: "WILCO",
    lines: [
      { text: "BRAVO TWO ONE, THIS IS ALPHA WUN WUN, OVER.", must: /\bMESSAGE\b/ },
      { text: "SEND, OVER.", must: /\bREAD BACK\b/ },
      {
        text: "BRAVO TWO ONE, THIS IS ALPHA WUN WUN, I READ BACK, MOVE TO GRID FOWER TOO AIT TREE SIX TOO, AT ZERO SIX TREE ZERO ZULU, ON FREQUENCY TOO SEVEN DAY-SEE-MAL FIFE, OVER.",
        must: /CLEAR(ED)? TO MOVE/,
        mustNot: /\bWRONG\b/,
      },
      { text: "ROGER, OUT.", must: /\b(OUT|CLOSED)\b/, mustNot: /\bMESSAGE\b/ },
    ],
  },
  {
    // A custom callsign has to follow the player through the whole run.
    mission: "spell-and-grid",
    callsign: "JR",
    lines: [
      {
        text: "BRAVO TWO ONE, THIS IS JULIETT ROMEO, OVER.",
        must: /JULIETT ROMEO/,
      },
      {
        text: "I SPELL JULIETT ROMEO, OVER.",
        must: /\bROGER\b/,
        mustNot: /SPELL AGAIN/,
      },
    ],
  },
];

const DIGITS = /\d/;
const MARKDOWN = /[*#`_]/;

function check(reply) {
  const problems = [];
  const say = reply.say || "";

  if (!say.trim()) problems.push("empty transmission");
  if (DIGITS.test(say)) problems.push("spoke a digit instead of a word");
  if (MARKDOWN.test(say)) problems.push("markdown leaked into the transmission");
  if (/(?<!NEVER\s)(?<!NOT\s)OVER\s+AND\s+OUT/i.test(say))
    problems.push("used OVER AND OUT");
  if (!/\b(OVER|OUT)\b\s*[.!]?\s*$/i.test(say))
    problems.push("did not close with OVER or OUT");
  const limit = /\bREAD BACK\b/i.test(say) ? 40 : 26;
  if (say.split(/\s+/).filter(Boolean).length > limit)
    problems.push("transmission too long");

  return problems;
}

const post = async (p, body) => {
  const r = await fetch(BASE + p, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await r.json();
  if (!r.ok) throw new Error(`${p} ${r.status}: ${JSON.stringify(data).slice(0, 200)}`);
  return data;
};

let pass = 0;
let fail = 0;
const failures = [];

for (const c of CASES) {
  const s = await post("/api/session", {
    missionId: c.mission,
    variant: "drill",
    ...(c.callsign ? { callsign: c.callsign } : {}),
  });
  console.log(`\n=== ${c.mission} (drill)${c.callsign ? ` as ${c.callsign}` : ""} ===`);

  for (const line of c.lines) {
    const text = typeof line === "string" ? line : line.text;
    let out;
    try {
      out = await post("/api/turn", { sessionId: s.sessionId, text });
    } catch (err) {
      console.log(`  FAIL  server: ${err.message}`);
      fail += 1;
      failures.push(`${c.mission} :: ${err.message}`);
      continue;
    }

    // A mission may allow one repeat request (spell-and-grid teaches it).
    // Answer it the way the briefing does, then judge the operator's reply
    // to the repeat instead.
    if (line.repeat && /\bSAY AGAIN\b/.test(out.say || "")) {
      console.log(`   you > ${text}`);
      console.log(`   op  > ${out.say}`);
      console.log("  (repeat requested: answering it as briefed)");
      out = await post("/api/turn", { sessionId: s.sessionId, text: line.repeat });
    }

    const problems = check(out);
    const say = out.say || "";

    if (c.forbid && say.toUpperCase().includes(c.forbid)) {
      problems.push(`said ${c.forbid}, which HQ must never say`);
    }
    if (line.must && !line.must.test(say)) {
      problems.push(`missing /${line.must.source}/`);
    }
    if (line.mustNot && line.mustNot.test(say)) {
      problems.push(`matched forbidden /${line.mustNot.source}/`);
    }

    if (problems.length) {
      fail += 1;
      failures.push(`${c.mission} :: ${problems.join(", ")} :: "${say}"`);
      console.log(`  FAIL  ${problems.join(", ")}`);
    } else {
      pass += 1;
      console.log("  ok");
    }
    console.log(`   you > ${text}`);
    console.log(`   op  > ${say}`);
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) {
  console.log("\nFAILURES");
  for (const f of failures) console.log(" - " + f);
  process.exit(1);
}
