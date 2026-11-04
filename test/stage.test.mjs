import test from "node:test";
import assert from "node:assert/strict";
import { splitStage, spokenText, isTransmission } from "../public/stage.js";

test("a bracketed note is split from what is said", () => {
  const out = splitStage(
    "ALPHA WUN WUN, THIS IS BRAVO TWO ONE, SEND CONTACT REPORT, OVER. (static hisses over the first word)",
  );
  assert.equal(
    out.say,
    "ALPHA WUN WUN, THIS IS BRAVO TWO ONE, SEND CONTACT REPORT, OVER.",
  );
  assert.equal(out.note, "static hisses over the first word");
});

test("a line with no note is unchanged", () => {
  assert.deepEqual(splitStage("ROGER, OUT."), { say: "ROGER, OUT.", note: "" });
});

test("a transmission with a note after it is still a transmission", () => {
  assert.equal(
    isTransmission("ALPHA WUN WUN, THIS IS BRAVO TWO ONE, SEND REPORT, OVER. (static)"),
    true,
  );
});

test("a line cut off by static is spoken without the broken word", () => {
  const line =
    "ALPHA WUN WUN, THIS IS BRAVO TWO ONE, FIRE MISSION, GRID FOWER TOO AIT, ADJ— (static swallows the last word)";
  assert.equal(isTransmission(line), true);
  assert.equal(
    spokenText(line),
    "ALPHA WUN WUN, THIS IS BRAVO TWO ONE, FIRE MISSION, GRID FOWER TOO AIT",
  );
});

test("narration is read, not spoken", () => {
  assert.equal(
    isTransmission(
      "Contact. Rain hammers the ground, and the net is silent. You transmit first.",
    ),
    false,
  );
});

test("hyphenated words such as DAY-SEE-MAL are kept", () => {
  assert.equal(
    spokenText("ON FREQUENCY TOO SEVEN DAY-SEE-MAL FIFE, OVER."),
    "ON FREQUENCY TOO SEVEN DAY-SEE-MAL FIFE, OVER.",
  );
});
