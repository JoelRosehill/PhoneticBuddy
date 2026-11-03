import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "../server/lib/prompt.mjs";
import {
  resolveSoundscape,
  validateSoundscape,
  isDefaultSoundscape,
  PRESETS,
  BEDS,
  EVENTS,
} from "../public/soundscape.js";
import { normaliseEnvironment } from "../server/lib/missions.mjs";

test("an empty environment is the default analog channel", () => {
  const s = resolveSoundscape({});
  assert.equal(s.radio.analog, true);
  assert.equal(s.radio.strength, 5);
  assert.deepEqual(s.ambience, []);
  assert.deepEqual(s.events, []);
  assert.equal(isDefaultSoundscape(s), true);
});

test("the analog channel can be switched off for a clean digital net", () => {
  assert.equal(resolveSoundscape({ radio: { analog: false } }).radio.analog, false);
});

test("the old schema still resolves: rain, fire and bombs", () => {
  const s = resolveSoundscape({
    weather: "rain",
    hazards: ["fire", "bombs"],
    radio: { strength: 2, stutter: true, static: true },
  });
  assert.deepEqual(
    s.ambience.map((b) => b.sound),
    ["rain", "fire"],
  );
  assert.deepEqual(
    s.events.map((e) => e.sound),
    ["artillery"],
  );
  assert.equal(s.radio.stutter, "heavy");
  assert.equal(s.radio.static, "heavy");
});

test("presets stack in order and the mission overrides them", () => {
  const s = resolveSoundscape({
    preset: ["forest-patrol", "contact"],
    events: [{ sound: "gunfire", rate: "rare", distance: "distant" }],
  });
  const gunfire = s.events.find((e) => e.sound === "gunfire");
  assert.equal(gunfire.distance, "distant");
  assert.deepEqual(gunfire.every, [28, 55]);
  assert.ok(
    s.events.some((e) => e.sound === "burst"),
    "the preset's burst is kept",
  );
  assert.ok(s.ambience.some((b) => b.sound === "wind"));
});

test("weather brings its own sound unless the mission placed it", () => {
  assert.ok(
    resolveSoundscape({ weather: "storm" }).events.some((e) => e.sound === "thunder"),
  );
  const quietRain = resolveSoundscape({
    weather: "rain",
    ambience: [{ sound: "rain", level: 0.2 }],
  });
  assert.equal(quietRain.ambience.filter((b) => b.sound === "rain").length, 1);
  assert.equal(quietRain.ambience[0].level, 0.2);
});

test("aliases fold to catalogue names", () => {
  const s = resolveSoundscape({ ambience: ["helicopter"], events: ["silenced", "mg"] });
  assert.deepEqual(
    s.ambience.map((b) => b.sound),
    ["rotor"],
  );
  assert.deepEqual(
    s.events.map((e) => e.sound),
    ["suppressed", "burst"],
  );
});

test("sounds can be placed on the far side of the net", () => {
  const s = resolveSoundscape({ preset: "operator-under-fire" });
  assert.ok(s.events.length && s.events.every((e) => e.on === "net"));
});

test("resolving twice changes nothing", () => {
  const once = resolveSoundscape({ preset: ["weak-net", "contact"], weather: "rain" });
  assert.deepEqual(resolveSoundscape(once), once);
});

test("validation names unknown presets, sounds, rates and distances", () => {
  const errors = validateSoundscape({
    preset: "nope",
    ambience: ["lava"],
    events: [{ sound: "burst", rate: "often", distance: "far" }, "laser"],
    radio: { stutter: "some" },
  });
  for (const word of [
    '"nope"',
    '"lava"',
    "rate",
    "distance",
    '"laser"',
    "radio.stutter",
  ]) {
    assert.ok(
      errors.some((e) => e.includes(word)),
      `${word} reported`,
    );
  }
});

test("every preset only uses sounds from the catalogue", () => {
  for (const [id, p] of Object.entries(PRESETS)) {
    assert.deepEqual(validateSoundscape(p), [], id);
    for (const b of p.ambience || []) assert.ok(BEDS[b.sound], `${id}: ${b.sound}`);
    for (const e of p.events || []) assert.ok(EVENTS[e.sound], `${id}: ${e.sound}`);
  }
});

test("every mission's environment is valid", () => {
  for (const f of fs.readdirSync(path.join(ROOT, "missions"))) {
    const m = JSON.parse(fs.readFileSync(path.join(ROOT, "missions", f), "utf8"));
    assert.deepEqual(validateSoundscape(m.environment), [], f);
  }
});

test("the server keeps the flat fields tts and the prompt still read", () => {
  const env = normaliseEnvironment({
    preset: "weak-net",
    ambience: ["fire"],
    events: ["mortar"],
  });
  assert.deepEqual(env.hazards, ["fire", "bombs"]);
  assert.equal(env.radio.stutter, true);
  assert.equal(env.radio.strength, 2);
  assert.equal(env.soundscape.radio.fading, true);
  // Light stutter is audio-only: it must not stutter the synthesised text.
  assert.equal(
    normaliseEnvironment({ radio: { stutter: "light" } }).radio.stutter,
    false,
  );
});
