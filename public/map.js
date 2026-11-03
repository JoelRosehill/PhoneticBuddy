/**
 * Riga mission map.
 *
 * The geometry ships with the app (public/geo/baltics.json) so there is no
 * tile server, API key or per-pan request. Countries are drawn as SVG in a
 * normalised Web-Mercator space; the camera is a single translate/scale on
 * that group. Pins are HTML so they keep a constant screen size and can be
 * animated with plain CSS.
 */

const GEO_URL = "/geo/baltics.json";

const PACK_OPEN = 1.8; // pack point expands into its theme
const MISSIONS = 25; // individual mission points appear
const FOCUS = 90; // where tapping the pack lands

const DOT_COLOURS = [
  { dot: "#5fe08c", glow: "rgba(95, 224, 140, .5)" },
  { dot: "#e8b45c", glow: "rgba(232, 180, 92, .5)" },
  { dot: "#6fb3ff", glow: "rgba(111, 179, 255, .5)" },
];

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
        <div class="mappins"></div>
        <div class="maplabels" id="mapLabels"></div>
        <div class="mapcities" id="mapCities"></div>
        <div class="mapbadge"><span class="mb1" id="mapTop">LATVIA</span><span class="mb2" id="mapPlace">RIGA</span><span class="mb3" id="mapCoords"></span></div>
        <div class="maploading" id="mapLoading"><i></i>TUNING</div>
        <button class="mapback" id="mapBack" type="button">‹ LATVIA</button>
        <div class="mapzoom">
          <button type="button" data-zoom="in" aria-label="Zoom in">+</button>
          <button type="button" data-zoom="out" aria-label="Zoom out">−</button>
        </div>
        <div class="maphint" id="mapHint">Pinch or tap a point</div>
      </div>`;

    this.stage = this.host.querySelector(".mapstage");
    this.svg = this.host.querySelector(".mapsvg");
    this.group = this.host.querySelector(".mapcam");
    this.pinLayer = this.host.querySelector(".mappins");
    this.labelLayer = this.host.querySelector("#mapLabels");
    this.cityLayer = this.host.querySelector("#mapCities");
    this.cityEls = [];
    this.place = this.host.querySelector("#mapPlace");
    this.coords = this.host.querySelector("#mapCoords");
    this.badgeTop = this.host.querySelector("#mapTop");
    this.hint = this.host.querySelector("#mapHint");
    this.back = this.host.querySelector("#mapBack");
    this.loading = this.host.querySelector("#mapLoading");

    this.seaLabels = [];
    this.buildSeaLabels();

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
    cancelAnimationFrame(this.frame);
  }

  /* ----------------------------------------------------------------- input */

  bind() {
    this.stage.addEventListener("pointerdown", (e) => {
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
        // zoomAt works in stage coordinates, not page coordinates.
        const mid = {
          x: (a.x + b.x) / 2 - rect.left,
          y: (a.y + b.y) / 2 - rect.top,
        };
        if (this.pinchDist) {
          this.zoomAt(mid, dist / this.pinchDist, false);
        }
        this.pinchDist = dist;
        this.moved = 99;
        return;
      }

      const dx = p.x - prev.x;
      const dy = p.y - prev.y;
      this.moved += Math.abs(dx) + Math.abs(dy);
      this.pan(dx, dy);
    });

    const end = (e) => {
      this.onPin = false;
      this.pointers.delete(e.pointerId);
      this.pinchDist = null;
    };
    this.stage.addEventListener("pointerup", end);
    this.stage.addEventListener("pointercancel", end);

    this.stage.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const rect = this.stage.getBoundingClientRect();
        this.zoomAt(
          { x: e.clientX - rect.left, y: e.clientY - rect.top },
          Math.pow(1.0016, -e.deltaY),
          false,
        );
      },
      { passive: false },
    );

    this.stage.addEventListener("click", (e) => {
      if (this.moved > 8) return;
      const pack = e.target.closest("[data-pack]");
      if (pack) {
        const p = this.packs[Number(pack.dataset.pack)];
        if (p) this.focusRiga();
      }
    });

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
    this.apply(false);
  }

  /**
   * Keep the country box on screen. Zoomed in this pins the viewport inside
   * the box; zoomed out it keeps the box inside the viewport. Without it a
   * single flick leaves you staring at an empty grid with no way back.
   */
  /**
   * The area the camera is allowed to show. At country level it is the map
   * box; once the pack is open it is the mission cluster, so panning cannot
   * leave you staring at an empty field.
   */
  bounds() {
    if (!this.geo) return null;

    if (this.rel < MISSIONS || !this.packs.length) {
      const b = this.geo.box;
      return {
        x0: px(b.minLng),
        x1: px(b.maxLng),
        y0: py(b.maxLat),
        y1: py(b.minLat),
      };
    }

    const pack = this.activePack || this.packs[0];
    const pts = [{ lat: pack.lat, lng: pack.lng }, ...pack.missionEls];
    const xs = pts.map((p) => px(p.lng));
    const ys = pts.map((p) => py(p.lat));
    const x0 = Math.min(...xs);
    const x1 = Math.max(...xs);
    const y0 = Math.min(...ys);
    const y1 = Math.max(...ys);
    const pad = Math.max(x1 - x0, y1 - y0, 1e-6) * 0.5;

    return { x0: x0 - pad, x1: x1 + pad, y0: y0 - pad, y1: y1 + pad };
  }

  /**
   * Keep the allowed area on screen. If it is smaller than the viewport it is
   * centred; if it is larger, the viewport stays inside it.
   */
  clampPan() {
    const b = this.bounds();
    if (!b || !this.size.w) return;

    const s = this.cam.s;
    const left = b.x0 * s;
    const right = b.x1 * s;
    const top = b.y0 * s;
    const bottom = b.y1 * s;
    const w = this.size.w;
    const h = this.size.h;
    const bw = right - left;
    const bh = bottom - top;

    if (bw <= w) this.cam.tx = (w - bw) / 2 - left;
    else
      this.cam.tx = clamp(
        this.cam.tx,
        Math.min(-left, w - right),
        Math.max(-left, w - right),
      );

    if (bh <= h) this.cam.ty = (h - bh) / 2 - top;
    else
      this.cam.ty = clamp(
        this.cam.ty,
        Math.min(-top, h - bottom),
        Math.max(-top, h - bottom),
      );
  }

  zoomAt(point, factor, animate) {
    const target = clamp(this.cam.s * factor, this.fit * 0.85, this.fit * 260);
    const ratio = target / this.cam.s;
    const next = {
      s: target,
      tx: point.x - (point.x - this.cam.tx) * ratio,
      ty: point.y - (point.y - this.cam.ty) * ratio,
    };
    if (animate) this.animateTo(next);
    else {
      this.cam = next;
      this.apply(false);
    }
  }

  focusOn(lat, lng, rel) {
    const wx = px(lng);
    const wy = py(lat);
    const s = clamp(this.fit * rel, this.fit, this.fit * 260);
    this.animateTo({
      s,
      tx: this.size.w / 2 - wx * s,
      ty: this.size.h / 2 - wy * s,
    });
  }

  animateTo(target) {
    cancelAnimationFrame(this.frame);
    const from = { ...this.cam };
    const start = performance.now();
    const ms = 620;

    const step = (now) => {
      const t = Math.min(1, (now - start) / ms);
      const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      this.cam = {
        s: from.s + (target.s - from.s) * e,
        tx: from.tx + (target.tx - from.tx) * e,
        ty: from.ty + (target.ty - from.ty) * e,
      };
      this.apply(true);
      if (t < 1) this.frame = requestAnimationFrame(step);
    };
    this.frame = requestAnimationFrame(step);
  }

  /* ------------------------------------------------------------------ draw */

  drawLand() {
    const ns = "http://www.w3.org/2000/svg";
    while (this.group.firstChild) this.group.removeChild(this.group.firstChild);

    const box = this.geo.box;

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

    // A soft halo marks the built-up area once you are inside the city.
    let defs = this.svg.querySelector("defs");
    if (!defs) {
      defs = document.createElementNS(ns, "defs");
      const gradient = document.createElementNS(ns, "radialGradient");
      gradient.setAttribute("id", "cityGlow");
      for (const [offset, opacity] of [
        ["0%", ".20"],
        ["55%", ".07"],
        ["100%", "0"],
      ]) {
        const stop = document.createElementNS(ns, "stop");
        stop.setAttribute("offset", offset);
        stop.setAttribute("stop-color", "#5fe08c");
        stop.setAttribute("stop-opacity", opacity);
        gradient.appendChild(stop);
      }
      defs.appendChild(gradient);
      this.svg.insertBefore(defs, this.svg.firstChild);
    }

    const glow = document.createElementNS(ns, "circle");
    glow.setAttribute("cx", px(24.1052));
    glow.setAttribute("cy", py(56.9496));
    glow.setAttribute("r", "0.00013");
    glow.setAttribute("fill", "url(#cityGlow)");
    this.group.appendChild(glow);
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
    this.apply(true);
  }

  apply() {
    this.rel = this.cam.s / this.fit;
    this.clampPan();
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
    this.packs = [];
    this.activePack = null;
    this.pinLayer.innerHTML = "";
    this.labelLayer.innerHTML = "";
    this.buildSeaLabels();

    for (const cat of categories) {
      if (!cat.map) continue;
      const pack = { ...cat.map, label: cat.label, missions: cat.missions };
      const el = document.createElement("div");
      el.className = "pin pack";
      el.dataset.pack = String(this.packs.length);
      el.innerHTML = `
        <span class="pinbody">
          <span class="hit"></span>
          <span class="ring"></span>
          <span class="dot"></span>
          <span class="plabel"><b>${escapeHtml(cat.label)}</b><i>${String(
            cat.missions.length,
          ).padStart(2, "0")}</i></span>
        </span>`;
      this.pinLayer.appendChild(el);
      pack.el = el;
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        if (this.pinMoved > 10) return;
        this.focusPack(pack);
      });

      pack.missionEls = [];
      cat.missions.forEach((mission, i) => {
        if (!mission.map) return;
        const mp = document.createElement("button");
        mp.type = "button";
        mp.className = "pin mnode";
        mp.style.setProperty("--i", String(i));
        const hue = DOT_COLOURS[i % DOT_COLOURS.length];
        mp.style.setProperty("--dot", hue.dot);
        mp.style.setProperty("--glow", hue.glow);
        mp.innerHTML = `
          <span class="pinbody">
            <span class="hit"></span>
            <span class="dot"></span>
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
        label.style.setProperty("--i", String(i));
        label.innerHTML = `<span class="mlabel"><b>${String(mission.order).padStart(
          2,
          "0",
        )}</b>${escapeHtml(mission.title)}</span>`;
        label.addEventListener("click", (e) => {
          e.stopPropagation();
          if (this.pinMoved > 10) return;
          this.onMission(mission);
        });
        this.labelLayer.appendChild(label);

        pack.missionEls.push({
          el: mp,
          labelEl: label,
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
      { text: "BALTIC SEA", lat: 57.12, lng: 21.15 },
      { text: "GULF OF RIGA", lat: 57.96, lng: 23.85 },
    ].map((o) => {
      const el = document.createElement("div");
      el.className = "sealabel";
      el.innerHTML = `<span>${o.text}</span>`;
      this.pinLayer.appendChild(el);
      return { ...o, el };
    });
  }

  updatePins() {
    if (!this.packs.length) return;

    const rel = this.rel;
    const open = rel >= PACK_OPEN;
    const showMissions = rel >= MISSIONS;

    this.stage.classList.toggle("is-open", open);
    this.stage.classList.toggle("is-missions", showMissions);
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

    // One pack leads the view: the active one, or (before any tap) the one
    // closest to the centre of the screen.
    if (!this.activePack && this.packs.length) {
      let best = Infinity;
      for (const p of this.packs) {
        const s = this.screenOf(p.lat, p.lng);
        const d = Math.hypot(s.x - this.size.w / 2, s.y - this.size.h / 2);
        if (d < best) {
          best = d;
          this.activePack = p;
        }
      }
    }
    const lead = this.activePack || this.packs[0];
    const multi = this.packs.length > 1;

    for (const pack of this.packs) {
      const p = this.screenOf(pack.lat, pack.lng);
      pack.el.style.transform = `translate3d(${p.x}px, ${p.y}px, 0)`;
      const isLead = pack === lead;
      pack.el.classList.toggle("open", open && isLead);
      // Two chips this close would overlap, so at country zoom only the lead
      // pack wears one; zooming in separates them enough for both. A chip is
      // also dropped when its point sits under the fixed corner chrome.
      const clearOfChrome =
        p.x > 12 && p.x < this.size.w - 12 && p.y > 132 && p.y < this.size.h - 12;
      pack.el.classList.toggle("chip", clearOfChrome && (isLead || !multi || rel >= 2.6));

      // Labels depend on how far apart the points actually are on screen, not
      // on a zoom ratio: that way they still appear in landscape, where the
      // same zoom covers a different area.
      const spots = pack.missionEls.map((m) => this.screenOf(m.lat, m.lng));

      pack.missionEls.forEach((m, i) => {
        const s = spots[i];
        m.el.style.transform = `translate3d(${s.x}px, ${s.y}px, 0)`;
        const visible = showMissions && isLead;
        m.el.classList.toggle("open", visible);

        let nearest = Infinity;
        spots.forEach((other, j) => {
          if (j !== i)
            nearest = Math.min(nearest, Math.hypot(other.x - s.x, other.y - s.y));
        });
        const roomy = spots.length === 1 || nearest >= 74;

        if (m.labelEl) {
          m.labelEl.style.transform = `translate3d(${s.x}px, ${s.y}px, 0)`;
          m.labelEl.classList.toggle("show", visible && roomy);
          // Keep the label inside the viewport when the point sits near an edge.
          const margin = 118;
          m.labelEl.classList.toggle("align-l", s.x < margin);
          m.labelEl.classList.toggle("align-r", s.x > this.size.w - margin);
        }
      });
    }

    if (this.place) {
      this.place.textContent = open && lead?.city ? lead.city.toUpperCase() : "RIGA";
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
    if (this.badgeTop) {
      this.badgeTop.textContent = open && lead ? lead.label.toUpperCase() : "LATVIA";
    }
    if (this.hint) {
      this.hint.textContent = showMissions
        ? "Tap a mission to begin"
        : open
          ? "Tap the pack to spread it"
          : "Tap a pack to open";
    }
  }

  /** Frame a pack and every mission in it. */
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

    // Padding scales with the viewport: a fixed 110 px would leave a landscape
    // phone with almost no room and force a useless zoom level.
    const padX = Math.min(96, Math.max(44, this.size.w * 0.18));
    const padY = Math.min(110, Math.max(64, this.size.h * 0.16));
    const s = clamp(
      Math.min((this.size.w - padX * 2) / spanX, (this.size.h - padY * 2) / spanY),
      this.fit * MISSIONS * 1.2,
      this.fit * 160,
    );

    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    this.animateTo({
      s,
      tx: this.size.w / 2 - cx * s,
      ty: this.size.h / 2 - cy * s,
    });
  }

  /** Backwards-compatible alias used by the app and older scripts. */
  focusRiga() {
    this.focusPack(this.packs[0]);
  }

  /** Back out to the country view. */
  resetView() {
    if (this.home) this.animateTo(this.home);
  }
}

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
