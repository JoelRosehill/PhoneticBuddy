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

// Sound-alike correction: where only a NATO or digit word can stand, an
// unknown word is replaced by the one it sounds like.
import { runConfusions } from "../scripts/stt-confusions.mjs";
import { soundSkeleton } from "../server/lib/radiotext.mjs";

const net = [
  { said: "BRAVO TOO WUN", written: "BRAVO TWO ONE" },
  { said: "JULIETT ROMEO", written: "JULIETT ROMEO" },
];
const heal = (s) => correctRadioText(normaliseTranscript(s), { callsigns: net });

test("Julious is Juliett", () => {
  assert.equal(
    heal("Bravo two one, this is Julious Romeo, radio check, over."),
    "BRAVO TWO ONE, THIS IS JULIETT ROMEO, RADIO CHECK, OVER.",
  );
  assert.equal(heal("I spell Julius Romeo over"), "I SPELL JULIETT ROMEO OVER");
});

test("sounds that differ only in vowels share a shape", () => {
  assert.equal(soundSkeleton("JULIOUS"), "JLS");
  assert.equal(soundSkeleton("OLFA"), soundSkeleton("ALFA"));
});

test("a NATO word the engine split in two is joined", () => {
  assert.equal(heal("I spell fox trot Romeo over"), "I SPELL FOXTROT ROMEO OVER");
});

test("correction survives a join earlier in the line", () => {
  assert.equal(
    correctRadioText("I SPELL FOX TROT JULIOUS KEBEC ROMIO OVER"),
    "I SPELL FOXTROT JULIETT QUEBEC ROMEO OVER",
  );
});

test("ordinary words after the callsign are never turned into NATO words", () => {
  for (const tail of [
    "COPY THAT OVER",
    "ENEMY TANK IN THE OPEN OVER",
    "SORRY SAY AGAIN OVER",
    "VICTORY OVER",
    "HELLO OVER",
    "UNDERSTOOD OVER",
  ]) {
    const line = `BRAVO TWO ONE THIS IS JULIETT ROMEO ${tail}`;
    assert.equal(heal(line).replace(/,/g, ""), line, tail);
  }
});

test("at least 98 percent of plausible mishearings are corrected", () => {
  const { ok, total, missed } = runConfusions();
  assert.ok(ok / total >= 0.98, `${ok}/${total}: ${missed.join("; ")}`);
});
