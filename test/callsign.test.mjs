import test from "node:test";
import assert from "node:assert/strict";
import { parseCallsign, boardCallsign, safeCallsign } from "../server/lib/callsign.mjs";

test("letters become NATO words", () => {
  assert.equal(parseCallsign("JR").value, "JULIETT ROMEO");
  assert.equal(parseCallsign("j r").value, "JULIETT ROMEO");
});

test("digits become radio digit words", () => {
  assert.equal(parseCallsign("alpha 1 1").value, "ALPHA WUN WUN");
});

test("empty and unreadable callsigns are refused with a reason", () => {
  for (const raw of ["", "!!", "ABCDEFGHIJKLMNOP"]) {
    const out = parseCallsign(raw);
    assert.equal(out.ok, false, raw);
    assert.ok(out.error);
  }
});

test("safeCallsign falls back to the default", () => {
  assert.equal(safeCallsign("junk!!"), "ALPHA WUN WUN");
});

test("the board callsign is deliberately different", () => {
  const board = boardCallsign("ALPHA WUN WUN");
  assert.notEqual(board, "ALPHA WUN WUN");
  assert.equal(board.split(" ").length, 3);
});
