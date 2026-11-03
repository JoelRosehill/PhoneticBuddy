import test from "node:test";
import assert from "node:assert/strict";
import { parseOperatorJson, ensureSections } from "../server/lib/deepseek.mjs";

test("operator JSON is parsed and cleaned", () => {
  const out = parseOperatorJson(
    '{"say":"**ROGER**, OVER.","expect":"reply","complete":"yes"}',
  );
  assert.equal(out.say, "ROGER, OVER.");
  assert.equal(out.expect, "reply");
  assert.equal(out.complete, true);
  assert.equal(out.degraded, false);
});

test("JSON wrapped in prose is still found", () => {
  const out = parseOperatorJson('Here you go: {"say":"WAIT OUT.","expect":"none"}');
  assert.equal(out.say, "WAIT OUT.");
});

test("non-JSON falls back to the raw text, marked degraded", () => {
  const out = parseOperatorJson("SAY AGAIN, OVER");
  assert.equal(out.degraded, true);
  assert.equal(out.expect, "reply");
});

test("a debrief missing sections is completed", () => {
  const text = ensureSections("WHAT WORKED: good.");
  for (const s of ["PROTOCOL ERRORS", "CORRECT FORM", "PRACTISE NEXT"]) {
    assert.ok(text.includes(s), s);
  }
});
