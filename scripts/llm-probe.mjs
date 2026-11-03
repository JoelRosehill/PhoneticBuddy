import fs from "node:fs";

const key = process.env.DEEPSEEK_API_KEY;
if (!key) {
  console.error("no key");
  process.exit(1);
}

const system = `You are a duty radio operator on a NATO tactical voice net.
Reply with JSON: {"say": "...", "expect": "reply"|"none"}.
Keep "say" under 20 words, end with OVER or OUT. Digits are spoken: ZERO WUN TOO TREE FOWER FIFE SIX SEVEN AIT NINER.`;

const res = await fetch("https://api.deepseek.com/chat/completions", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Authorization: `Bearer ${key}`,
  },
  body: JSON.stringify({
    model: "deepseek-chat",
    messages: [
      { role: "system", content: system },
      {
        role: "user",
        content: `PLAYER TRANSMISSION: "BRAVO TWO ONE, THIS IS ALPHA ONE ONE, RADIO CHECK, OVER."`,
      },
    ],
    response_format: { type: "json_object" },
    temperature: 0.4,
    max_tokens: 200,
  }),
});

const t0 = Date.now();
const data = await res.json();
console.log("status", res.status, "ms", Date.now() - t0);
console.log(JSON.stringify(data, null, 2).slice(0, 1200));
fs.writeFileSync("logs/probe-deepseek.json", JSON.stringify(data, null, 2));
