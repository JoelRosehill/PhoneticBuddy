import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT, systemPrompt, scenarioBlock } from "../server/lib/prompt.mjs";
import { loadMissions, publicMissions, buildRun } from "../server/lib/missions.mjs";

const files = fs
  .readdirSync(path.join(ROOT, "missions"))
  .filter((f) => f.endsWith(".json"));

test("every mission file loads", () => {
  const ids = loadMissions().map((m) => m.id);
  assert.equal(ids.length, files.length);
  for (const f of files) assert.ok(ids.includes(f.replace(/\.json$/, "")), f);
});

test("mission ids are unique and every mission has a map point", () => {
  const missions = loadMissions();
  assert.equal(new Set(missions.map((m) => m.id)).size, missions.length);
  for (const m of missions) {
    assert.equal(typeof m.map?.lat, "number", m.id);
    assert.equal(typeof m.map?.lng, "number", m.id);
  }
});

test("the public catalogue never leaks ground truth", () => {
  const json = JSON.stringify(publicMissions());
  assert.ok(!json.includes("ground_truth"));
});

test("a drill run resolves every placeholder", async () => {
  for (const mission of loadMissions()) {
    const run = await buildRun(mission, "standard", "JULIETT ROMEO", {
      variant: "drill",
    });
    const block = scenarioBlock({ ...run.scenario, mode: "standard" });
    assert.ok(
      !/\{\{\s*\w+\s*\}\}/.test(block),
      `${mission.id} has an unresolved placeholder`,
    );
    assert.ok(!/\{\{\s*\w+\s*\}\}/.test(run.firstMessage), `${mission.id} opening`);
  }
});

test("the operator system prompt is extracted from the role spec", () => {
  assert.match(systemPrompt(), /^You are a duty radio operator/);
});
