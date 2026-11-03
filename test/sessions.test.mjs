import test from "node:test";
import assert from "node:assert/strict";
import { analyse, compareTutorialReply } from "../server/lib/sessions.mjs";

test("analyse flags OVER AND OUT", () => {
  const a = analyse("ROGER OVER AND OUT");
  assert.equal(a.overAndOut, true);
  assert.ok(a.prowords.includes("ROGER"));
});

test("analyse flags a missing closing proword", () => {
  assert.equal(analyse("BRAVO TOO WUN THIS IS ALPHA WUN WUN").noClosing, true);
});

test("a tutorial reply matches without THIS IS and with spoken numbers", () => {
  const out = compareTutorialReply(
    "BRAVO TWO ONE, THIS IS ALPHA WUN WUN, RADIO CHECK, OVER",
    "bravo two one alpha one one radio check over",
  );
  assert.equal(out.matched, true);
});

test("a tutorial reply that ends OVER AND OUT never matches", () => {
  const out = compareTutorialReply(
    "BRAVO TWO ONE, THIS IS ALPHA WUN WUN, ROGER, OUT",
    "BRAVO TWO ONE, THIS IS ALPHA WUN WUN, ROGER, OVER AND OUT",
  );
  assert.equal(out.matched, false);
  assert.equal(out.overAndOut, true);
});

test("a reply missing the closing proword does not match", () => {
  const out = compareTutorialReply(
    "BRAVO TWO ONE, THIS IS ALPHA WUN WUN, RADIO CHECK, OVER",
    "BRAVO TWO ONE, THIS IS ALPHA WUN WUN, RADIO CHECK",
  );
  assert.equal(out.matched, false);
});
