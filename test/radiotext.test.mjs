import test from "node:test";
import assert from "node:assert/strict";
import { correctRadioText } from "../server/lib/radiotext.mjs";
import { normaliseTranscript, stripAnnotations } from "../server/lib/stt.mjs";

const callsigns = ["BRAVO TOO WUN", "JULIETT ROMEO"];
const fix = (s) => correctRadioText(normaliseTranscript(s), { callsigns });

// Lines a trainee actually got back from the browser's dictation.
test("misheard callsigns snap to the stations on the net", () => {
  assert.equal(
    fix("Bro 21 this is Juliet Romeo I hear you loud and clear over"),
    "BRAVO TOO WUN THIS IS JULIETT ROMEO I HEAR YOU LOUD AND CLEAR OVER",
  );
  assert.equal(
    fix("Bro 021 this is Julie Romeo I authenticate two Niner"),
    "BRAVO TOO WUN THIS IS JULIETT ROMEO I AUTHENTICATE TOO NINER",
  );
});

test("words among figures become digit words", () => {
  assert.equal(
    fix("Bro to one this is Julia Romeo grid two flower 6137"),
    "BRAVO TOO WUN THIS IS JULIETT ROMEO GRID TOO FOWER SIX WUN TREE SEVEN",
  );
  assert.equal(
    fix("on frequency two seven decimal five over"),
    "ON FREQUENCY TOO SEVEN DAY-SEE-MAL FIFE OVER",
  );
});

test("ordinary words stay ordinary outside figures", () => {
  assert.equal(fix("move to grid one two"), "MOVE TO GRID WUN TOO");
  assert.equal(fix("infantry in the open, over"), "INFANTRY IN THE OPEN, OVER");
});

test("a word that only looks alike is not snapped onto a callsign", () => {
  // CHARLIE does not sound like BRAVO: a wrong callsign must reach the operator.
  assert.match(
    fix("Charlie 21 this is Juliet Romeo radio check over"),
    /^CHARLIE TOO WUN/,
  );
});

test("near misses fold to the nearest radio word", () => {
  assert.equal(
    fix("Bravo 21 this is Juliet Romeo sand over"),
    "BRAVO TOO WUN THIS IS JULIETT ROMEO SEND OVER",
  );
  assert.equal(fix("I offenticate tango niner over"), "I AUTHENTICATE TANGO NINER OVER");
});

test("a proword run into the word before it is split", () => {
  assert.equal(fix("radio checkover."), "RADIO CHECK OVER.");
  assert.equal(fix("roger, takeout"), "ROGER, TAKEOUT");
});

test("whisper's own markers are not speech", () => {
  assert.equal(stripAnnotations("[BLANK_AUDIO]"), "");
  assert.equal(stripAnnotations("ROGER (static) OVER [MUSIC]"), "ROGER OVER");
});
