/**
 * Builds public/geo/baltics.json from Natural Earth.
 *
 *   node scripts/build-geo.mjs
 *
 * The map ships its own geometry so it works without a tile server, an API key
 * or a network request per pan. Polygons are clipped to the map's bounding box
 * and simplified, which keeps the file small enough to load with the page.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC =
  "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson";

const WANT = {
  LVA: "Latvia",
  EST: "Estonia",
  LTU: "Lithuania",
  RUS: "Russia",
  BLR: "Belarus",
};

// The camera fits VIEW. Geometry is clipped well outside it, so no artificial
// straight edge ever shows up inside the frame.
const VIEW = { minLng: 20.3, maxLng: 28.7, minLat: 55.4, maxLat: 58.4 };
const CLIP = { minLng: 17.0, maxLng: 32.0, minLat: 53.0, maxLat: 61.0 };
const TOLERANCE = { LVA: 0.004, EST: 0.006, LTU: 0.006, RUS: 0.02, BLR: 0.012 };
// Inland detail only needs to cover the visible area, not the whole clip box.
const FEATURES = {
  minLng: VIEW.minLng - 0.6,
  maxLng: VIEW.maxLng + 0.6,
  minLat: VIEW.minLat - 0.6,
  maxLat: VIEW.maxLat + 0.6,
};

const inFeature = ([lng, lat]) =>
  lng >= FEATURES.minLng &&
  lng <= FEATURES.maxLng &&
  lat >= FEATURES.minLat &&
  lat <= FEATURES.maxLat;

const inBox = ([lng, lat]) =>
  lng >= CLIP.minLng && lng <= CLIP.maxLng && lat >= CLIP.minLat && lat <= CLIP.maxLat;

/** Sutherland-Hodgman against the clip box. */
function clipRing(ring, box = CLIP) {
  const edges = [
    { axis: "lng", dir: 1, v: box.maxLng },
    { axis: "lng", dir: -1, v: box.minLng },
    { axis: "lat", dir: 1, v: box.maxLat },
    { axis: "lat", dir: -1, v: box.minLat },
  ];
  let out = ring;
  for (const e of edges) {
    const inside = (p) =>
      e.dir > 0 ? p[e.axis === "lng" ? 0 : 1] <= e.v : p[e.axis === "lng" ? 0 : 1] >= e.v;
    const intersect = (a, b) => {
      const idx = e.axis === "lng" ? 0 : 1;
      const t = (e.v - a[idx]) / (b[idx] - a[idx]);
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    };
    const input = out;
    out = [];
    for (let i = 0; i < input.length; i++) {
      const cur = input[i];
      const prev = input[(i + input.length - 1) % input.length];
      const curIn = inside(cur);
      const prevIn = inside(prev);
      if (curIn) {
        if (!prevIn) out.push(intersect(prev, cur));
        out.push(cur);
      } else if (prevIn) {
        out.push(intersect(prev, cur));
      }
    }
    if (!out.length) return null;
  }
  return out;
}

/** Ramer-Douglas-Peucker on lng/lat. */
function simplify(points, tol) {
  if (points.length < 4) return points;
  const sqTol = tol * tol;
  const sqSeg = (p, a, b) => {
    let x = a[0];
    let y = a[1];
    let dx = b[0] - x;
    let dy = b[1] - y;
    if (dx || dy) {
      const t = ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy);
      if (t > 1) {
        x = b[0];
        y = b[1];
      } else if (t > 0) {
        x += dx * t;
        y += dy * t;
      }
    }
    dx = p[0] - x;
    dy = p[1] - y;
    return dx * dx + dy * dy;
  };
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop();
    let max = 0;
    let idx = -1;
    for (let i = first + 1; i < last; i++) {
      const d = sqSeg(points[i], points[first], points[last]);
      if (d > max) {
        max = d;
        idx = i;
      }
    }
    if (max > sqTol && idx > 0) {
      keep[idx] = 1;
      stack.push([first, idx], [idx, last]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

const res = await fetch(SRC);
if (!res.ok) throw new Error(`natural earth ${res.status}`);
const geo = await res.json();

const BASE =
  "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/";
const getGeo = async (name) => {
  const r = await fetch(BASE + name);
  if (!r.ok) throw new Error(`${name} ${r.status}`);
  return r.json();
};

/** Split a line into the runs that fall inside the clip box. */
function clipLine(points) {
  const runs = [];
  let cur = [];
  for (const p of points) {
    if (inFeature(p)) cur.push(p);
    else if (cur.length) {
      if (cur.length > 1) runs.push(cur);
      cur = [];
    }
  }
  if (cur.length > 1) runs.push(cur);
  return runs;
}

const round = (v) => Number(v.toFixed(4));
const shape = (pts) => pts.map(([lng, lat]) => [round(lng), round(lat)]);

const countries = [];
for (const f of geo.features) {
  const iso = f.properties.ISO_A3 || f.properties.ADM0_A3;
  if (!WANT[iso]) continue;

  const geometry = f.geometry;
  const polys =
    geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;

  const rings = [];
  for (const poly of polys) {
    // Respect holes by keeping every ring; render uses fill-rule evenodd.
    for (const ring of poly) {
      const clipped = clipRing(ring.map((c) => [c[0], c[1]]));
      if (!clipped || clipped.length < 4) continue;
      const simplified = simplify(clipped, TOLERANCE[iso] ?? 0.01).map(([lng, lat]) => [
        Number(lng.toFixed(4)),
        Number(lat.toFixed(4)),
      ]);
      if (simplified.length >= 4) rings.push(simplified);
    }
  }

  if (rings.length) {
    countries.push({ id: iso, name: WANT[iso], rings });
    console.log(
      `${WANT[iso]}: ${rings.length} rings, ${rings.reduce((n, r) => n + r.length, 0)} pts`,
    );
  }
}

const out = { box: VIEW, clip: CLIP, countries, lakes: [], rivers: [], cities: [] };

/* ------------------------------------------------------------------ lakes */
try {
  const lakesGeo = await getGeo("ne_10m_lakes.geojson");
  for (const f of lakesGeo.features) {
    const props = f.properties || {};
    if (Number(props.scalerank) > 10) continue;
    const polys =
      f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
    const rings = [];
    for (const poly of polys) {
      for (const ring of poly) {
        const clipped = clipRing(
          ring.map((c) => [c[0], c[1]]),
          FEATURES,
        );
        if (!clipped || clipped.length < 3) continue;
        // Drop slivers: at country zoom a sub-kilometre lake reads as a glitch.
        const xs = clipped.map((p) => p[0]);
        const ys = clipped.map((p) => p[1]);
        if (Math.max(...xs) - Math.min(...xs) < 0.03) continue;
        if (Math.max(...ys) - Math.min(...ys) < 0.03) continue;
        const simplified = shape(simplify(clipped, 0.004));
        if (simplified.length >= 3) rings.push(simplified);
      }
    }
    if (rings.length) out.lakes.push({ name: props.name || "", rings });
  }
  console.log(`lakes: ${out.lakes.length}`);
} catch (err) {
  console.warn("lakes skipped:", err.message);
}

/* ----------------------------------------------------------------- rivers */
try {
  const riversGeo = await getGeo("ne_10m_rivers_lake_centerlines.geojson");
  for (const f of riversGeo.features) {
    const props = f.properties || {};
    if (Number(props.scalerank) > 9) continue;
    const geometry = f.geometry;
    const lines =
      geometry.type === "LineString" ? [geometry.coordinates] : geometry.coordinates;
    const kept = [];
    for (const line of lines) {
      for (const run of clipLine(line)) {
        const simplified = shape(simplify(run, 0.003));
        if (simplified.length >= 2) kept.push(simplified);
      }
    }
    if (kept.length) out.rivers.push({ name: props.name || "", lines: kept });
  }
  console.log(`rivers: ${out.rivers.length}`);
} catch (err) {
  console.warn("rivers skipped:", err.message);
}

/* ----------------------------------------------------------------- cities */
try {
  const placesGeo = await getGeo("ne_10m_populated_places.geojson");
  for (const f of placesGeo.features) {
    const props = f.properties || {};
    const [lng, lat] = f.geometry.coordinates;
    if (!inFeature([lng, lat])) continue;
    const pop = Number(props.POP_MAX || props.pop_max || 0);
    if (pop < 4000) continue;
    out.cities.push({
      name: props.NAME || props.name || "",
      lat: round(lat),
      lng: round(lng),
      pop,
    });
  }
  out.cities.sort((a, b) => b.pop - a.pop);
  console.log(`cities: ${out.cities.length}`);
} catch (err) {
  console.warn("cities skipped:", err.message);
}

const file = path.join(ROOT, "public", "geo", "baltics.json");
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, JSON.stringify(out));

const kb = Math.round(fs.statSync(file).size / 1024);
console.log(`wrote ${path.relative(ROOT, file)} (${kb} KB)`);
