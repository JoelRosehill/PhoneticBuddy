import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./prompt.mjs";

const DIR = path.join(ROOT, "theories");

/** Loaded once per process; the library is authored content, not run state. */
let cache = null;

const isObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const isNonEmpty = (v) => typeof v === "string" && v.trim().length > 0;

function warn(...args) {
  console.warn("[theories]", ...args);
}

function readTheories() {
  let files = [];
  try {
    files = fs.readdirSync(DIR).filter((f) => f.toLowerCase().endsWith(".json"));
  } catch (err) {
    // A missing library is a valid state: missions simply pin no theories.
    if (err.code !== "ENOENT") {
      warn("could not read theories directory:", err.message);
    }
    return [];
  }

  const theories = new Map();
  for (const file of files) {
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(DIR, file), "utf8"));
      if (!isObject(raw)) {
        warn(`${file}: skipped, not a JSON object`);
        continue;
      }
      // The filename is the canonical key; fall back to it if a file omits id.
      const id = isNonEmpty(raw.id) ? raw.id : file.slice(0, -".json".length);
      if (theories.has(id)) {
        warn(`${file}: skipped, duplicate theory id "${id}"`);
        continue;
      }
      theories.set(id, {
        ...raw,
        id,
        title: isNonEmpty(raw.title) ? raw.title : id,
      });
    } catch (err) {
      warn(`${file}: skipped, ${err.message}`);
    }
  }

  return [...theories.values()].sort(
    (a, b) =>
      a.title.localeCompare(b.title, "en", { sensitivity: "base" }) ||
      a.id.localeCompare(b.id),
  );
}

/** Every theory in the library, sorted by title. */
export function loadTheories() {
  if (cache === null) cache = readTheories();
  return cache;
}

/** One theory by id, or null when the library does not contain it. */
export function theoryFor(id) {
  if (!isNonEmpty(id)) return null;
  return loadTheories().find((theory) => theory.id === id) || null;
}

/**
 * Resolve a mission's pinned ids to full theory objects, preserving the order
 * the mission asked for. Unknown ids are skipped so a stale pin cannot take a
 * mission offline.
 */
export function theoriesFor(ids) {
  const list = Array.isArray(ids) ? ids.filter(isNonEmpty) : [];
  if (list.length === 0) return [];
  const byId = new Map(loadTheories().map((theory) => [theory.id, theory]));
  return list.map((id) => byId.get(id)).filter(Boolean);
}
