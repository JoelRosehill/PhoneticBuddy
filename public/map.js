/**
 * Riga mission map.
 *
 * The geometry ships with the app (public/geo/baltics.json) so there is no
 * tile server, API key or per-pan request. Countries are drawn as SVG in a
 * normalised Web-Mercator space; the camera is a single translate/scale on
 * that group. Pins are HTML so they keep a constant screen size and can be
 * animated with plain CSS.
 */

import { t } from "./i18n.js";

const GEO_URL = "/geo/baltics.json";

const PACK_OPEN = 1.8; // pack point expands into its theme
const EXPAND_START = 7; // a pack begins to spread into its missions
const EXPAND_END = 22; // every mission is out and labelled

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const mercY = (lat) => {
  const s = Math.sin((lat * Math.PI) / 180);
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
};
const px = (lng) => (lng + 180) / 360;
const py = (lat) => mercY(lat);

let geoCache = null;
function loadGeo() {
  if (!geoCache) geoCache = fetch(GEO_URL).then((r) => r.json());
  return geoCache;
}

export class MissionMap {
  constructor(host, { onMission } = {}) {
    this.host = host;
    this.onMission = onMission || (() => {});
    this.packs = [];
    this.cam = { s: 1, tx: 0, ty: 0 };
    this.fit = 1;
    this.size = { w: 0, h: 0 };
    this.rel = 1;
    this.frame = null;
    this.pointers = new Map();
    this.moved = 0;

    this.mount();
  }

  /* ------------------------------------------------------------- lifecycle */

  mount() {
    this.host.innerHTML = `
      <div class="mapstage">
        <svg class="mapsvg" aria-hidden="true"><g class="mapcam"></g></svg>
        <svg class="mapspokes" aria-hidden="true"></svg>
        <div class="mappins"></div>
        <div class="maplabels" id="mapLabels"></div>
        <div class="mapcities" id="mapCities"></div>
        <div class="mapruler" id="mapRuler"></div>
        <div class="mapbadge"><span class="mb2" id="mapPlace">Latvia</span><span class="mb1" id="mapTop"></span><span class="mb3" id="mapCoords"></span></div>
        <div class="maploading" id="mapLoading"><i></i><span id="mapLoadingText"></span></div>
        <button class="mapback" id="mapBack" type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg><span id="mapBackText"></span></button>
        <div class="mapzoom">
          <button type="button" data-zoom="in" id="zoomIn"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg></button>
          <button type="button" data-zoom="out" id="zoomOut"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14" /></svg></button>
        </div>
        <div class="maphint" id="mapHint"></div>
      </div>`;

    this.stage = this.host.querySelector(".mapstage");
    this.svg = this.host.querySelector(".mapsvg");
    this.group = this.host.querySelector(".mapcam");
    this.pinLayer = this.host.querySelector(".mappins");
    this.spokes = this.host.querySelector(".mapspokes");
    this.labelLayer = this.host.querySelector("#mapLabels");
    this.cityLayer = this.host.querySelector("#mapCities");
    this.cityEls = [];
    this.place = this.host.querySelector("#mapPlace");
    this.coords = this.host.querySelector("#mapCoords");
    this.badgeTop = this.host.querySelector("#mapTop");
    this.hint = this.host.querySelector("#mapHint");
    this.back = this.host.querySelector("#mapBack");
    this.loading = this.host.querySelector("#mapLoading");
    this.ruler = this.host.querySelector("#mapRuler");
    this.ticks = [];

    this.seaLabels = [];
    this.buildSeaLabels();
    this.relabel();

    this.bind();
    if (typeof ResizeObserver === "function") {
      this.observer = new ResizeObserver(() => this.resize());
      this.observer.observe(this.stage);
    } else {
      // Very old Safari: fall back to window resize.
      this.onWinResize = () => this.resize();
      window.addEventListener("resize", this.onWinResize);
    }

    loadGeo()
      .then((geo) => {
        this.geo = geo;
        try {
          this.drawLand();
          this.buildCities();
        } catch (err) {
          console.error("[map] geometry failed to draw", err);
        }
        this.resize();
      })
      .catch((err) => {
        console.error("[map] geometry failed to load", err);
        this.resize();
      });
  }

  destroy() {
    this.observer?.disconnect();
    if (this.onWinResize) window.removeEventListener("resize", this.onWinResize);
    this.cancelFlight();
    this.stopGlide();
  }

  /** Static map text in the current language. Pins and labels follow in updatePins. */
  relabel() {
    const loading = this.host.querySelector("#mapLoadingText");
    if (loading) loading.textContent = t("map.loading");
    this.host.querySelector("#mapBackText").textContent = t("map.latvia");
    this.host.querySelector("#zoomIn").setAttribute("aria-label", t("map.zoomIn"));
    this.host.querySelector("#zoomOut").setAttribute("aria-label", t("map.zoomOut"));
    for (const label of this.seaLabels || []) {
      label.el.querySelector("span").textContent = t(label.key);
    }
    for (const pack of this.packs || []) {
      for (const m of pack.missionEls) m.labelEl.innerHTML = this.labelHtml(m.mission);
    }
    this.updatePins();
  }

  /* ----------------------------------------------------------------- input */

  bind() {
    this.vel = { x: 0, y: 0 };
    this.lastMove = 0;

    this.stage.addEventListener("pointerdown", (e) => {
      // Any touch takes the camera back from a flight or a glide.
      this.cancelFlight();
      this.stopGlide();
      if (e.target.closest("button") || e.target.closest("[data-pack]")) {
        // Never capture a gesture that starts on a pin: pointer capture
        // retargets the click to the stage, which would swallow the tap.
        this.onPin = true;
        this.pinMoved = 0;
        this.pinStart = { x: e.clientX, y: e.clientY };
        return;
      }
      this.onPin = false;
      this.stage.setPointerCapture?.(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.moved = 0;
      this.pinchDist = null;
      this.vel = { x: 0, y: 0 };
      this.lastMove = performance.now();
    });

    this.stage.addEventListener("pointermove", (e) => {
      if (this.onPin) {
        if (this.pinStart) {
          this.pinMoved = Math.max(
            this.pinMoved,
            Math.hypot(e.clientX - this.pinStart.x, e.clientY - this.pinStart.y),
          );
        }
        return;
      }
      const p = this.pointers.get(e.pointerId);
      if (!p) return;

      const prev = { x: p.x, y: p.y };
      p.x = e.clientX;
      p.y = e.clientY;

      if (this.pointers.size >= 2) {
        const [a, b] = [...this.pointers.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        const rect = this.stage.getBoundingClientRect();
        const mid = { x: (a.x + b.x) / 2 - rect.left, y: (a.y + b.y) / 2 - rect.top };
        if (this.pinchDist && this.pinchMid) {
          // Pinch zooms around the fingers and pans with them.
          this.cam.tx += mid.x - this.pinchMid.x;
          this.cam.ty += mid.y - this.pinchMid.y;
          this.zoomAt(mid, dist / this.pinchDist, false);
        }
        this.pinchDist = dist;
        this.pinchMid = mid;
        this.moved = 99;
        this.vel = { x: 0, y: 0 };
        return;
      }

      const now = performance.now();
      const dt = Math.max(1, now - this.lastMove);
      this.lastMove = now;
      const dx = p.x - prev.x;
      const dy = p.y - prev.y;
      // Smoothed release velocity, in px per ms.
      this.vel = {
        x: this.vel.x * 0.75 + (dx / dt) * 0.25,
        y: this.vel.y * 0.75 + (dy / dt) * 0.25,
      };
      this.moved += Math.abs(dx) + Math.abs(dy);
      this.pan(dx, dy);
    });

    const end = (e) => {
      const wasPan =
        !this.onPin && this.pointers.has(e.pointerId) && this.pointers.size === 1;
      this.onPin = false;
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) {
        this.pinchDist = null;
        this.pinchMid = null;
      }
      // A flick keeps gliding, unless the finger rested before lifting.
      if (wasPan && this.moved > 8 && performance.now() - this.lastMove < 80)
        this.glide();
    };
    this.stage.addEventListener("pointerup", end);
    this.stage.addEventListener("pointercancel", end);

    this.stage.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        this.cancelFlight();
        this.stopGlide();
        const rect = this.stage.getBoundingClientRect();
        // Line-mode wheels report ~3 per notch, pixel-mode ~100: normalise.
        const delta = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
        this.zoomAt(
          { x: e.clientX - rect.left, y: e.clientY - rect.top },
          Math.pow(1.0016, -clamp(delta, -240, 240)),
          false,
        );
      },
      { passive: false },
    );

    this.stage.addEventListener("dblclick", (e) => {
      if (e.target.closest(".pin") || e.target.closest("button")) return;
      const rect = this.stage.getBoundingClientRect();
      this.zoomAt({ x: e.clientX - rect.left, y: e.clientY - rect.top }, 2.2, true);
    });

    for (const btn of this.stage.querySelectorAll("[data-zoom]")) {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const rect = this.stage.getBoundingClientRect();
        this.zoomAt(
          { x: rect.width / 2, y: rect.height / 2 },
          btn.dataset.zoom === "in" ? 2 : 0.5,
          true,
        );
      });
    }

    this.back?.addEventListener("click", (e) => {
      e.stopPropagation();
      this.resetView();
    });
  }

  pan(dx, dy) {
    this.cam.tx += dx;
    this.cam.ty += dy;
    this.apply();
  }

  /** After a flick: keep moving and slow down, like a sheet slid across a table. */
  glide() {
    this.stopGlide();
    let last = performance.now();
    const step = (now) => {
      const dt = Math.min(40, now - last);
      last = now;
      const decay = Math.pow(0.94, dt / 16);
      this.vel = { x: this.vel.x * decay, y: this.vel.y * decay };
      const before = { tx: this.cam.tx, ty: this.cam.ty };
      this.pan(this.vel.x * dt, this.vel.y * dt);
      // Stop at the sheet edge instead of pushing against it.
      if (Math.abs(this.cam.tx - before.tx) < 0.05) this.vel.x = 0;
      if (Math.abs(this.cam.ty - before.ty) < 0.05) this.vel.y = 0;
      if (Math.hypot(this.vel.x, this.vel.y) > 0.015)
        this.glideFrame = requestAnimationFrame(step);
    };
    this.glideFrame = requestAnimationFrame(step);
  }

  stopGlide() {
    cancelAnimationFrame(this.glideFrame);
    this.glideFrame = null;
  }

  /**
   * The area the camera may show: the map's own box. It never changes with
   * zoom, so crossing a zoom level can never make the view jump.
   */
  bounds() {
    if (!this.geo) return null;
    const b = this.geo.box;
    return { x0: px(b.minLng), x1: px(b.maxLng), y0: py(b.maxLat), y1: py(b.minLat) };
  }

  /** Keep the box on screen: centred when smaller than the view, otherwise covering it. */
  clampCam(cam) {
    const b = this.bounds();
    if (!b || !this.size.w) return cam;
    const out = { ...cam };
    const { w, h } = this.size;
    const left = b.x0 * out.s;
    const right = b.x1 * out.s;
    const top = b.y0 * out.s;
    const bottom = b.y1 * out.s;
    if (right - left <= w) out.tx = (w - (right - left)) / 2 - left;
    else out.tx = clamp(out.tx, w - right, -left);
    if (bottom - top <= h) out.ty = (h - (bottom - top)) / 2 - top;
    else out.ty = clamp(out.ty, h - bottom, -top);
    return out;
  }

  zoomAt(point, factor, animate) {
    const target = clamp(this.cam.s * factor, this.fit * 0.85, this.fit * 260);
    const ratio = target / this.cam.s;
    const next = {
      s: target,
      tx: point.x - (point.x - this.cam.tx) * ratio,
      ty: point.y - (point.y - this.cam.ty) * ratio,
    };
    if (animate) this.flyTo(next);
    else {
      this.cam = next;
      this.apply();
    }
  }

  focusOn(lat, lng, rel) {
    const s = clamp(this.fit * rel, this.fit, this.fit * 260);
    this.flyTo({
      s,
      tx: this.size.w / 2 - px(lng) * s,
      ty: this.size.h / 2 - py(lat) * s,
    });
  }

  /**
   * Fly the camera: the view centre moves in a straight line while the scale
   * changes geometrically, so a zoom of 30x feels as even as a zoom of 2x.
   * Only the destination is clamped; nothing snaps mid-flight.
   */
  flyTo(target, ms) {
    this.cancelFlight();
    this.stopGlide();
    const to = this.clampCam(target);
    const from = { ...this.cam };
    const { w, h } = this.size;
    const c0 = { x: (w / 2 - from.tx) / from.s, y: (h / 2 - from.ty) / from.s };
    const c1 = { x: (w / 2 - to.tx) / to.s, y: (h / 2 - to.ty) / to.s };
    const zoomSteps = Math.abs(Math.log2(to.s / from.s));
    const travel =
      Math.hypot((c1.x - c0.x) * from.s, (c1.y - c0.y) * from.s) / Math.max(w, 1);
    const duration = ms ?? clamp(420 + zoomSteps * 110 + travel * 260, 420, 1150);
    const start = performance.now();

    const step = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      const s = from.s * Math.pow(to.s / from.s, e);
      const cx = c0.x + (c1.x - c0.x) * e;
      const cy = c0.y + (c1.y - c0.y) * e;
      this.cam = { s, tx: w / 2 - cx * s, ty: h / 2 - cy * s };
      if (t < 1) {
        this.apply(true);
        this.frame = requestAnimationFrame(step);
      } else {
        this.frame = null;
        this.cam = to;
        this.apply();
      }
    };
    this.frame = requestAnimationFrame(step);
  }

  /** Kept for older callers. */
  animateTo(target) {
    this.flyTo(target);
  }

  cancelFlight() {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = null;
  }

  /* ------------------------------------------------------------------ draw */

  drawLand() {
    const ns = "http://www.w3.org/2000/svg";
    while (this.group.firstChild) this.group.removeChild(this.group.firstChild);

    for (const country of this.geo.countries) {
      const path = document.createElementNS(ns, "path");
      path.setAttribute(
        "d",
        country.rings
          .map(
            (ring) =>
              "M" +
              ring
                .map(([lng, lat]) => `${px(lng).toFixed(6)} ${py(lat).toFixed(6)}`)
                .join("L") +
              "Z",
          )
          .join(""),
      );
      path.setAttribute("class", `land ${country.id === "LVA" ? "home" : "neighbour"}`);
      path.setAttribute("fill-rule", "evenodd");
      path.setAttribute("vector-effect", "non-scaling-stroke");
      this.group.appendChild(path);
    }

    // Lakes and rivers are real Natural Earth geometry, clipped to the view.
    // They are what makes a close zoom look like a map instead of a fill.
    for (const lake of this.geo.lakes || []) {
      const path = document.createElementNS(ns, "path");
      path.setAttribute(
        "d",
        lake.rings
          .map(
            (ring) =>
              "M" +
              ring
                .map(([lng, lat]) => `${px(lng).toFixed(6)} ${py(lat).toFixed(6)}`)
                .join("L") +
              "Z",
          )
          .join(""),
      );
      path.setAttribute("class", "lake");
      path.setAttribute("fill-rule", "evenodd");
      path.setAttribute("vector-effect", "non-scaling-stroke");
      this.group.appendChild(path);
    }

    for (const river of this.geo.rivers || []) {
      const path = document.createElementNS(ns, "path");
      path.setAttribute(
        "d",
        river.lines
          .map(
            (line) =>
              "M" +
              line
                .map(([lng, lat]) => `${px(lng).toFixed(6)} ${py(lat).toFixed(6)}`)
                .join("L"),
          )
          .join(""),
      );
      path.setAttribute("class", "river");
      path.setAttribute("vector-effect", "non-scaling-stroke");
      this.group.appendChild(path);
    }

    // Graticules sit above the land: they are the only reference once a close
    // zoom is inside the country and the coastline is out of frame.
    const grid = document.createElementNS(ns, "path");
    let gd = "";
    for (let lng = 16; lng <= 34; lng += 1) {
      gd += `M${px(lng).toFixed(6)} ${py(52).toFixed(6)}L${px(lng).toFixed(6)} ${py(62).toFixed(6)}`;
    }
    for (let lat = 52; lat <= 62; lat += 1) {
      gd += `M${px(16).toFixed(6)} ${py(lat).toFixed(6)}L${px(34).toFixed(6)} ${py(lat).toFixed(6)}`;
    }
    grid.setAttribute("d", gd);
    grid.setAttribute("class", "grat");
    grid.setAttribute("vector-effect", "non-scaling-stroke");
    this.group.appendChild(grid);

    const fine = document.createElementNS(ns, "path");
    let fd = "";
    for (let lng = 16; lng <= 34; lng += 0.25) {
      fd += `M${px(lng).toFixed(6)} ${py(52).toFixed(6)}L${px(lng).toFixed(6)} ${py(62).toFixed(6)}`;
    }
    for (let lat = 52; lat <= 62; lat += 0.25) {
      fd += `M${px(16).toFixed(6)} ${py(lat).toFixed(6)}L${px(34).toFixed(6)} ${py(lat).toFixed(6)}`;
    }
    fine.setAttribute("d", fd);
    fine.setAttribute("class", "grat fine");
    fine.setAttribute("vector-effect", "non-scaling-stroke");
    this.group.appendChild(fine);

    // The sheet ends at its neatline: outside the data box is margin paper,
    // never a guess at coastline the geometry does not carry.
    let minLng = Infinity;
    let maxLng = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;
    for (const country of this.geo.countries) {
      for (const ring of country.rings) {
        for (const [lng, lat] of ring) {
          if (lng < minLng) minLng = lng;
          if (lng > maxLng) maxLng = lng;
          if (lat < minLat) minLat = lat;
          if (lat > maxLat) maxLat = lat;
        }
      }
    }
    const x0 = px(minLng);
    const x1 = px(maxLng);
    const y0 = py(maxLat);
    const y1 = py(minLat);
    const sheet = `M${x0} ${y0}H${x1}V${y1}H${x0}Z`;
    const off = document.createElementNS(ns, "path");
    off.setAttribute("d", `M-1 -1H2V2H-1Z${sheet}`);
    off.setAttribute("fill-rule", "evenodd");
    off.setAttribute("class", "offsheet");
    this.group.appendChild(off);
    const neat = document.createElementNS(ns, "path");
    neat.setAttribute("d", sheet);
    neat.setAttribute("class", "neatline");
    neat.setAttribute("vector-effect", "non-scaling-stroke");
    this.group.appendChild(neat);
  }

  /** Towns keep a close zoom oriented once the coastline is off screen. */
  buildCities() {
    if (!this.cityLayer) return;
    this.cityLayer.innerHTML = "";
    this.cityEls = (this.geo?.cities || []).map((city) => {
      const el = document.createElement("div");
      el.className = city.pop >= 200000 ? "city major" : "city";
      el.innerHTML = `<i></i><span>${escapeHtml(city.name)}</span>`;
      this.cityLayer.appendChild(el);
      return { ...city, el };
    });
  }

  resize() {
    const rect = this.stage?.getBoundingClientRect();
    if (!rect || rect.width < 10) return;

    const first = !this.size.w;
    this.size = { w: rect.width, h: rect.height };
    this.svg.setAttribute("viewBox", `0 0 ${rect.width} ${rect.height}`);

    const box = this.geo?.box || {
      minLng: 19.2,
      maxLng: 29.4,
      minLat: 54.4,
      maxLat: 59.4,
    };
    const bx0 = px(box.minLng);
    const bx1 = px(box.maxLng);
    const by0 = py(box.maxLat);
    const by1 = py(box.minLat);
    const pad = 26;

    this.fit = Math.min(
      (rect.width - pad * 2) / (bx1 - bx0),
      (rect.height - pad * 2) / (by1 - by0),
    );

    const home = {
      s: this.fit,
      tx: rect.width / 2 - ((bx0 + bx1) / 2) * this.fit,
      ty: rect.height / 2 - ((by0 + by1) / 2) * this.fit,
    };
    this.home = home;

    if (first) this.cam = { ...home };
    this.apply();
  }

  /** Draw the camera. During a flight the frame is drawn unclamped. */
  apply(animating = false) {
    if (!animating) this.cam = this.clampCam(this.cam);
    this.rel = this.cam.s / this.fit;
    this.group.setAttribute(
      "transform",
      `translate(${this.cam.tx} ${this.cam.ty}) scale(${this.cam.s})`,
    );

    this.updatePins();
  }

  screenOf(lat, lng) {
    return {
      x: px(lng) * this.cam.s + this.cam.tx,
      y: py(lat) * this.cam.s + this.cam.ty,
    };
  }

  /* ------------------------------------------------------------------ pins */

  setData(categories) {
    // Remember progress so a pack that just gained a completed mission can
    // animate its colour from the old share to the new one.
    const before = new Map(this.packs.map((p) => [p.key, p.progress]));
    const doneBefore = new Set(
      this.packs.flatMap((p) =>
        p.missionEls.filter((m) => m.mission.done).map((m) => m.mission.id),
      ),
    );

    this.packs = [];
    this.activePack = null;
    this.pinLayer.innerHTML = "";
    this.labelLayer.innerHTML = "";
    this.spokes.innerHTML = "";
    this.buildSeaLabels();

    for (const cat of categories) {
      if (!cat.map) continue;
      const total = cat.missions.length;
      const done = cat.missions.filter((m) => m.done).length;
      const pack = {
        ...cat.map,
        key: cat.id || cat.label,
        label: cat.label,
        missions: cat.missions,
        progress: total ? done / total : 0,
      };
      const el = document.createElement("div");
      el.className = "pin pack";
      el.dataset.pack = String(this.packs.length);
      el.setAttribute("role", "button");
      el.setAttribute("aria-label", `${cat.label}, ${done}/${total}`);
      el.innerHTML = `
        <span class="pinbody">
          <span class="hit"></span>
          <span class="ring"></span>
          <span class="dot"></span>
          <span class="plabel"><b>${escapeHtml(cat.label)}</b><i>${done}/${total}</i></span>
        </span>`;
      const from = before.has(pack.key) ? before.get(pack.key) : pack.progress;
      el.style.setProperty("--prog", String(from));
      if (from !== pack.progress) {
        requestAnimationFrame(() =>
          requestAnimationFrame(() =>
            el.style.setProperty("--prog", String(pack.progress)),
          ),
        );
      }
      this.pinLayer.appendChild(el);
      pack.el = el;
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        if (this.pinMoved > 10) return;
        this.focusPack(pack);
      });

      pack.missionEls = [];
      cat.missions.forEach((mission) => {
        if (!mission.map) return;
        const spoke = document.createElementNS("http://www.w3.org/2000/svg", "line");
        spoke.setAttribute("class", "spoke");
        this.spokes.appendChild(spoke);

        const mp = document.createElement("button");
        mp.type = "button";
        mp.className = "pin mnode";
        mp.classList.toggle("done", Boolean(mission.done));
        mp.classList.toggle(
          "just-done",
          Boolean(mission.done) && !doneBefore.has(mission.id) && doneBefore.size > 0,
        );
        mp.setAttribute("aria-label", mission.title);
        mp.tabIndex = -1;
        mp.innerHTML = `
          <span class="pinbody">
            <span class="hit"></span>
            <span class="dot">${String(mission.order).padStart(2, "0")}</span>
          </span>`;
        mp.addEventListener("click", (e) => {
          e.stopPropagation();
          if (this.pinMoved > 10) return;
          this.onMission(mission);
        });
        this.pinLayer.appendChild(mp);

        // The label lives outside the button: Safari has been seen to paint
        // absolutely positioned block content inside a button as an empty box.
        const label = document.createElement("div");
        label.className = "maplabel";
        label.innerHTML = this.labelHtml(mission);
        label.addEventListener("click", (e) => {
          e.stopPropagation();
          if (this.pinMoved > 10) return;
          this.onMission(mission);
        });
        this.labelLayer.appendChild(label);

        pack.missionEls.push({
          mission,
          el: mp,
          labelEl: label,
          spoke,
          lat: mission.map.lat,
          lng: mission.map.lng,
        });
      });

      this.packs.push(pack);
    }

    this.updatePins();
    this.loading?.remove();
  }

  /** Sea names live in the pin layer so they stay a constant screen size. */
  buildSeaLabels() {
    this.seaLabels = [
      { key: "map.sea.baltic", lat: 57.12, lng: 21.15 },
      { key: "map.sea.gulf", lat: 57.96, lng: 23.85 },
    ].map((o) => {
      const el = document.createElement("div");
      el.className = "sealabel";
      el.innerHTML = `<span>${escapeHtml(t(o.key))}</span>`;
      this.pinLayer.appendChild(el);
      return { ...o, el };
    });
  }

  labelHtml(mission) {
    return `<span class="mlabel">${escapeHtml(mission.title)}${
      mission.done ? `<em>${escapeHtml(t("map.done"))}</em>` : ""
    }</span>`;
  }

  /**
   * The sheet margin: grid values printed where each graticule line meets the
   * top and left edge. The step tightens as you zoom, like a larger-scale sheet.
   */
  drawRuler() {
    if (!this.ruler || !this.size.w || !this.cam.s) return;
    const rel = this.rel;
    const step = rel >= 12 ? 0.25 : rel >= 3 ? 0.5 : 1;
    const lngAt = (x) => ((x - this.cam.tx) / this.cam.s) * 360 - 180;
    const latAt = (y) => {
      const wy = (y - this.cam.ty) / this.cam.s;
      return Math.asin(Math.tanh((0.5 - wy) * 2 * Math.PI)) * (180 / Math.PI);
    };
    const fmt = (v, pos, neg) => {
      const abs = Math.abs(v);
      const deg = Math.floor(abs + 1e-9);
      const min = Math.round((abs - deg) * 60);
      return `${deg}\u00b0${min ? String(min).padStart(2, "0") + "\u2032" : ""}${v >= 0 ? pos : neg}`;
    };

    const wanted = [];
    const l0 = Math.ceil(lngAt(40) / step) * step;
    for (let lng = l0; lng <= lngAt(this.size.w - 24); lng += step) {
      wanted.push({ cls: "lng", text: fmt(lng, "E", "W"), at: this.screenOf(57, lng).x });
    }
    const a0 = Math.floor(latAt(40) / step) * step;
    for (let lat = a0; lat >= latAt(this.size.h - 24); lat -= step) {
      wanted.push({ cls: "lat", text: fmt(lat, "N", "S"), at: this.screenOf(lat, 24).y });
    }

    while (this.ticks.length < wanted.length) {
      const el = document.createElement("span");
      this.ruler.appendChild(el);
      this.ticks.push(el);
    }
    this.ticks.forEach((el, i) => {
      const w = wanted[i];
      el.hidden = !w;
      if (!w) return;
      el.className = `tick ${w.cls}`;
      el.textContent = w.text;
      el.style.left = w.cls === "lng" ? `${w.at}px` : "";
      el.style.top = w.cls === "lat" ? `${w.at}px` : "";
    });
  }

  updatePins() {
    this.drawRuler();
    if (!this.packs.length) return;

    const rel = this.rel;
    const open = rel >= PACK_OPEN;
    // 0 at EXPAND_START, 1 at EXPAND_END, on a log scale so the spread tracks
    // the zoom evenly in both directions.
    const k = clamp(
      Math.log(rel / EXPAND_START) / Math.log(EXPAND_END / EXPAND_START),
      0,
      1,
    );

    this.stage.classList.toggle("is-open", open);
    this.stage.classList.toggle("is-missions", k >= 1);
    this.stage.classList.toggle("is-region", rel >= 2.2);
    this.stage.classList.toggle("is-city", rel >= 5);
    this.back?.classList.toggle("on", rel > 1.05);

    for (const city of this.cityEls) {
      const p = this.screenOf(city.lat, city.lng);
      city.el.style.transform = `translate3d(${p.x}px, ${p.y}px, 0)`;
      const on = p.x > -2 && p.x < this.size.w + 2 && p.y > -2 && p.y < this.size.h + 2;
      city.el.classList.toggle("in", rel >= 2.2 && on);
    }

    for (const label of this.seaLabels) {
      const p = this.screenOf(label.lat, label.lng);
      label.el.style.transform = `translate3d(${p.x}px, ${p.y}px, 0)`;
    }

    // The lead pack names the view: the one tapped, else the one nearest the centre.
    let lead = this.activePack;
    if (!lead) {
      let best = Infinity;
      for (const p of this.packs) {
        const s = this.screenOf(p.lat, p.lng);
        const d = Math.hypot(s.x - this.size.w / 2, s.y - this.size.h / 2);
        if (d < best) {
          best = d;
          lead = p;
        }
      }
    }
    const multi = this.packs.length > 1;

    for (const pack of this.packs) {
      const P = this.screenOf(pack.lat, pack.lng);
      pack.el.style.transform = `translate3d(${P.x}px, ${P.y}px, 0)`;
      const isLead = pack === lead;
      // The pack mark gives way as its missions spread out of it.
      pack.el.style.setProperty("--ps", String(1 - 0.55 * k));
      pack.el.style.setProperty("--po", String(1 - 0.9 * k));
      pack.el.classList.toggle("open", open && isLead);
      const clearOfChrome =
        P.x > 30 && P.x < this.size.w - 12 && P.y > 150 && P.y < this.size.h - 12;
      pack.el.classList.toggle(
        "chip",
        k < 0.35 && clearOfChrome && (isLead || !multi || rel >= 2.6),
      );
      pack.el.classList.toggle("live", k < 0.6);

      const spots = pack.missionEls.map((m) => this.screenOf(m.lat, m.lng));
      const n = pack.missionEls.length;
      const stagger = n > 1 ? 0.12 : 0;

      pack.missionEls.forEach((m, i) => {
        const S = spots[i];
        // Each mission leaves the pack a beat after the one before it.
        const ki = clamp((k - i * stagger) / Math.max(0.01, 1 - (n - 1) * stagger), 0, 1);
        const move = easeOutBack(ki);
        const x = P.x + (S.x - P.x) * move;
        const y = P.y + (S.y - P.y) * move;
        m.el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
        m.el.style.setProperty("--s", String(0.35 + 0.65 * easeOut(ki)));
        m.el.style.setProperty("--o", String(clamp(ki * 4, 0, 1)));
        const live = ki > 0.6;
        m.el.classList.toggle("live", live);
        m.el.tabIndex = live ? 0 : -1;

        m.spoke.setAttribute("x1", P.x.toFixed(1));
        m.spoke.setAttribute("y1", P.y.toFixed(1));
        m.spoke.setAttribute("x2", x.toFixed(1));
        m.spoke.setAttribute("y2", y.toFixed(1));
        // The line is the motion trail: strong while the mission travels,
        // faint once it has arrived.
        m.spoke.style.opacity =
          ki <= 0 ? "0" : String(0.18 + 0.5 * (1 - ki) * Math.min(1, ki * 6));

        let nearest = Infinity;
        spots.forEach((other, j) => {
          if (j !== i)
            nearest = Math.min(nearest, Math.hypot(other.x - S.x, other.y - S.y));
        });
        const roomy = n === 1 || nearest >= 74;
        const lo = roomy ? clamp((ki - 0.78) / 0.22, 0, 1) : 0;
        m.labelEl.style.transform = `translate3d(${x}px, ${y}px, 0)`;
        m.labelEl.style.setProperty("--lo", String(lo));
        m.labelEl.classList.toggle("show", lo > 0.05);
        const margin = 118;
        m.labelEl.classList.toggle("align-l", S.x < margin);
        m.labelEl.classList.toggle("align-r", S.x > this.size.w - margin);
      });
    }

    if (this.place) {
      this.place.textContent = open && lead?.city ? lead.city : t("map.latvia");
    }
    if (this.coords) {
      if (rel >= 2.2) {
        const wx = (this.size.w / 2 - this.cam.tx) / this.cam.s;
        const wy = (this.size.h / 2 - this.cam.ty) / this.cam.s;
        const lng = wx * 360 - 180;
        const lat = Math.asin(Math.tanh((0.5 - wy) * 2 * Math.PI)) * (180 / Math.PI);
        this.coords.textContent = `${lat.toFixed(2)}N ${lng.toFixed(2)}E`;
      } else {
        this.coords.textContent = "";
      }
    }
    if (this.badgeTop) this.badgeTop.textContent = open && lead ? lead.label : "";
    if (this.hint) {
      this.hint.textContent = t(
        k >= 1 ? "map.hint.missions" : open ? "map.hint.pack" : "map.hint.packs",
      );
    }
  }

  /** Frame a pack and every mission in it; the zoom itself spreads the missions. */
  focusPack(pack) {
    if (!pack || !this.size.w) return;
    this.activePack = pack;

    const pts = [{ lat: pack.lat, lng: pack.lng }, ...pack.missionEls];
    const xs = pts.map((p) => px(p.lng));
    const ys = pts.map((p) => py(p.lat));
    const x0 = Math.min(...xs);
    const x1 = Math.max(...xs);
    const y0 = Math.min(...ys);
    const y1 = Math.max(...ys);

    // A pack with one mission has a zero-size bounding box, which would slam
    // the camera to maximum zoom. Give every pack a minimum footprint.
    const MIN_SPAN = 0.00026;
    const spanX = Math.max(x1 - x0, MIN_SPAN);
    const spanY = Math.max(y1 - y0, MIN_SPAN);

    const padX = Math.min(96, Math.max(44, this.size.w * 0.18));
    const padY = Math.min(110, Math.max(64, this.size.h * 0.16));
    const s = clamp(
      Math.min((this.size.w - padX * 2) / spanX, (this.size.h - padY * 2) / spanY),
      this.fit * EXPAND_END * 1.15,
      this.fit * 160,
    );

    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    this.flyTo({ s, tx: this.size.w / 2 - cx * s, ty: this.size.h / 2 - cy * s });
  }

  /** Backwards-compatible alias used by the app and older scripts. */
  focusRiga() {
    this.focusPack(this.packs[0]);
  }

  /** Back out to the country view. */
  resetView() {
    this.activePack = null;
    if (this.home) this.flyTo(this.home);
  }
}

const easeOut = (t) => 1 - Math.pow(1 - t, 3);
/** A small overshoot, so a mission lands like a pin pressed into the map. */
const easeOutBack = (t) => {
  const c = 1.4;
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
};

function escapeHtml(value) {
  return String(value).replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[c],
  );
}
