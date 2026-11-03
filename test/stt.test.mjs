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
