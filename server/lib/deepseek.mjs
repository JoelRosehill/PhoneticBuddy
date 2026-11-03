const BASE = process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com";
const MODEL = process.env.DEEPSEEK_MODEL || "deepseek-chat";
const KEY = process.env.DEEPSEEK_API_KEY;

if (!KEY) {
  console.error("DEEPSEEK_API_KEY missing — put it in .env");
  process.exit(1);
}

/** Thin wrapper so other modules (scenario generation) reuse the same client. */
export async function callDeepSeek(body) {
  const res = await fetch(`${BASE}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${KEY}`,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`DeepSeek ${res.status}: ${text.slice(0, 300)}`);
  }
  return res.json();
}

function cleanSay(raw) {
  return String(raw || "")
    .replace(/\r/g, " ")
    .replace(/\n+/g, " ")
    .replace(/[*_#`]/g, "")
    .replace(/["“”]/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function parseOperatorJson(content) {
  const attempt = (s) => {
    try {
      return JSON.parse(s);
    } catch {
      return null;
    }
  };

  let obj = attempt(content);
  if (!obj) {
    const m = content.match(/\{[\s\S]*\}/);
    if (m) obj = attempt(m[0]);
  }
  if (!obj || typeof obj.say !== "string" || !obj.say.trim()) {
    return {
      say: cleanSay(content),
      expect: /OVER\s*\.?\s*$/i.test(content) ? "reply" : "none",
      signal: null,
      instructor: null,
      errors: [],
      complete: false,
      degraded: true,
    };
  }
  const truthy = (v) => v === true || v === 1 || /^(true|yes|complete)$/i.test(String(v ?? ""));
  return {
    say: cleanSay(obj.say),
    expect: obj.expect === "reply" ? "reply" : "none",
    signal: obj.signal || null,
    instructor: obj.instructor ? cleanSay(obj.instructor) : null,
    errors: Array.isArray(obj.errors) ? obj.errors.slice(0, 8) : [],
    complete: truthy(obj.complete),
    degraded: false,
  };
}

export async function operatorTurn({ system, scenario, history, playerText }) {
  const messages = [
    { role: "system", content: system },
    { role: "system", content: scenario },
    ...history.slice(-24).map((m) => ({
      role: m.role === "ai" ? "assistant" : "user",
      content:
        m.role === "ai"
          ? JSON.stringify({ say: m.say, expect: m.expect })
          : `PLAYER TRANSMISSION: "${m.text}"`,
    })),
    { role: "user", content: `PLAYER TRANSMISSION: "${playerText}"` },
  ];

  const started = Date.now();
  const data = await callDeepSeek({
    model: MODEL,
    messages,
    response_format: { type: "json_object" },
    temperature: 0.5,
    max_tokens: 220,
    presence_penalty: 0.1,
  });

  const content = data.choices?.[0]?.message?.content ?? "";
  const parsed = parseOperatorJson(content);
  parsed.ms = Date.now() - started;
  parsed.usage = data.usage || null;
  return parsed;
}

export async function debrief({ scenario, transcript, scores }) {
  const system = `You are a NATO radio instructor writing a short after-action debrief.
Speak plainly, second person, no markdown, no headings, no bullet symbols.
Structure it as exactly four labelled lines, all four always present:
WHAT WORKED: ...
PROTOCOL ERRORS: ...
CORRECT FORM: ...
PRACTISE NEXT: ...
If the run was not completed, PROTOCOL ERRORS says which required step was
never demonstrated. Use the measured statistics as fact. Be specific about the
player's actual words. Never invent an error that is not in the transcript.
Keep the whole thing under 150 words.`;

  const user = [
    `SCENARIO: ${scenario.title}`,
    `OBJECTIVES: ${scenario.objectives.join("; ")}`,
    `COMPLETED: ${scores.completed ? "yes" : "no"}`,
    `MEASURED STATS: ${JSON.stringify(scores)}`,
    "",
    "TRANSCRIPT:",
    ...transcript,
  ].join("\n");

  const data = await callDeepSeek({
    model: MODEL,
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    temperature: 0.3,
    max_tokens: 400,
  });

  return ensureSections((data.choices?.[0]?.message?.content || "").trim());
}

const SECTIONS = ["WHAT WORKED", "PROTOCOL ERRORS", "CORRECT FORM", "PRACTISE NEXT"];

/**
 * The modal renders this as plain text, so a missing label looks like a broken
 * debrief. Fill any gap with an honest line rather than leaving a hole.
 */
function ensureSections(text) {
  const upper = text.toUpperCase();
  const missing = SECTIONS.filter((s) => !upper.includes(s));
  if (!missing.length) return text;

  const fallback = {
    "WHAT WORKED": "WHAT WORKED: the net stayed open and you kept transmitting.",
    "PROTOCOL ERRORS":
      "PROTOCOL ERRORS: the mission was not completed to standard; see the transcript.",
    "CORRECT FORM":
      "CORRECT FORM: end every transmission with OVER or OUT, never OVER AND OUT.",
    "PRACTISE NEXT":
      "PRACTISE NEXT: run this mission again and finish every required step before OUT.",
  };

  return (
    text +
    "\n" +
    missing.map((s) => fallback[s]).join("\n")
  );
}
