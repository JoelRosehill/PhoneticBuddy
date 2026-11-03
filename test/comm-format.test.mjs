import test from "node:test";
import assert from "node:assert/strict";
import { validateRadioFormat, tokenizeTransmission } from "../server/lib/comm-format.mjs";

const ctx = { operatorCallsign: "BRAVO TOO WUN", playerCallsign: "ALPHA WUN WUN" };

test("a full CALLSIGN + PROWORD transmission passes", () => {
  const out = validateRadioFormat(
    "BRAVO TOO WUN, THIS IS ALPHA WUN WUN, RADIO CHECK, OVER",
    ctx,
  );
  assert.equal(out.ok, true);
  assert.deepEqual(out.mistakes, []);
});

test("a transmission without callsigns fails", () => {
  assert.equal(validateRadioFormat("radio check over", ctx).ok, false);
});

test("OVER AND OUT fails with an exact mistake", () => {
  const out = validateRadioFormat(
    "BRAVO TOO WUN, THIS IS ALPHA WUN WUN, ROGER, OVER AND OUT",
    ctx,
  );
  assert.equal(out.ok, false);
  assert.match(out.reason, /OVER AND OUT/);
});

test("spoken numbers and digits tokenize the same", () => {
  assert.deepEqual(
    tokenizeTransmission("Bravo 21"),
    tokenizeTransmission("BRAVO TWO ONE"),
  );
});
