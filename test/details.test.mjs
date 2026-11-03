import test from "node:test";
import assert from "node:assert/strict";
import { isValidDetail } from "../server/lib/details.mjs";

test("a six-figure grid is valid", () => {
  assert.equal(isValidDetail("grid", "TREE FOWER FIFE SIX SEVEN AIT"), true);
});

test("a grid with the wrong number of figures is not", () => {
  assert.equal(isValidDetail("grid", "TREE FOWER FIFE"), false);
});

test("a time is four digit words then ZULU", () => {
  assert.equal(isValidDetail("time", "WUN TOO TREE FOWER ZULU"), true);
  assert.equal(isValidDetail("time", "WUN TOO TREE FOWER"), false);
});
