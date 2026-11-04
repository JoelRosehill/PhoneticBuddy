import test from "node:test";
import assert from "node:assert/strict";
import { normaliseTranscript } from "../server/lib/stt.mjs";

test("whisper digits and hyphens become radio digit words", () => {
  assert.equal(
    normaliseTranscript("Bravo 2-1, this is Alfa 1 1, over."),
    "BRAVO TOO WUN, THIS IS ALPHA WUN WUN, OVER.",
  );
});

test("common spelling slips are corrected", () => {
  assert.equal(normaliseTranscript("Juliet X-ray?"), "JULIETT XRAY");
});

test("empty input stays empty", () => {
  assert.equal(normaliseTranscript(""), "");
  assert.equal(normaliseTranscript(undefined), "");
});

import { hasSpeech, isPhantom, radioPrompt } from "../server/lib/stt.mjs";

function pcm(samples) {
  const out = Buffer.alloc(44 + samples.length * 2);
  samples.forEach((v, i) => out.writeInt16LE(Math.round(v * 32767), 44 + i * 2));
  return out;
}
const noise = (amp, n) =>
  pcm(Array.from({ length: n }, () => (Math.random() * 2 - 1) * amp));
// A voice-like burst: a 200 Hz tone gated on and off, over a little hiss.
const voice = (n) =>
  pcm(
    Array.from(
      { length: n },
      (_, i) =>
        Math.sin((i / 16000) * 2 * Math.PI * 200) *
          0.3 *
          (Math.floor(i / 1600) % 2 ? 0.2 : 1) +
        (Math.random() * 2 - 1) * 0.004,
    ),
  );

test("silence, room noise and a tap are not speech", () => {
  assert.equal(hasSpeech(noise(0.0005, 32000)), false);
  assert.equal(hasSpeech(noise(0.01, 32000)), false);
  assert.equal(hasSpeech(noise(0.05, 32000)), false);
  assert.equal(hasSpeech(noise(0.01, 4800)), false);
});

test("a stretch clearly above the noise floor is speech", () => {
  assert.equal(hasSpeech(voice(32000)), true);
});

test("the phrases whisper invents for silence are dropped", () => {
  for (const text of ["YOU", "THE END.", "Thank you.", "SWEET.", ""]) {
    assert.equal(isPhantom(text), true, text);
  }
  assert.equal(isPhantom("YOU ARE LOUD AND CLEAR OVER"), false);
  assert.equal(isPhantom("ROGER OUT"), false);
});

test("the prompt names this net's own stations", () => {
  const prompt = radioPrompt(["BRAVO TOO WUN", "JULIETT ROMEO"]);
  assert.match(prompt, /BRAVO TOO WUN, THIS IS JULIETT ROMEO/);
});
