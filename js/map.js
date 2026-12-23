// Page Plan : carte interactive RTUD avec MapLibre GL JS (WebGL), trois modes (Standard, Satellite, 3D) et repli SVG.
// Données de transport : data/map.json (GTFS officiel). Fonds de carte : data/map-config.json (aucune clé secrète).
import { esc, parisNow, nowSec, onColor, badge as lineBadge, setText } from "./util.js";

const LOAD_TIMEOUT = 15000; // tuiles injoignables : on passe au schéma plutôt qu'attendre sans fin
const DEFAULT_CFG = {
  maplibre: { local: "vendor/maplibre/" },
  style: "https://tiles.openfreemap.org/styles/liberty",
  styleFallback: "https://tiles.openfreemap.org/styles/positron",
  satellite: { tiles: ["https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&FORMAT=image/jpeg&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}"],
    tileSize: 256, maxzoom: 19, attribution: '© <a href="https://www.ign.fr/" target="_blank" rel="noopener">IGN</a> – Orthophotographies' },
  terrain: { tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"], encoding: "terrarium", tileSize: 256, maxzoom: 15, exaggeration: 1.3,
    attribution: 'Relief : <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noopener">Terrain Tiles (AWS Open Data)</a>' },
  pitch3d: 60, minZoom: 10.5, maxZoom: 19, maxPixelRatio: 2, reportUrl: "https://www.openstreetmap.org/fixthemap",
};
const MODES = ["standard", "satellite", "3d"];
const fetchJson = (u, fb) => fetch(u).then((r) => { if (!r.ok) throw new Error(u); return r.json(); }).catch((e) => { if (fb !== undefined) return fb; throw e; });

// Projection plane (suffisante à l'échelle d'une ville) d'une zone [[sud, ouest], [nord, est]] vers w × h pixels (repli SVG).
export function fitProj(bounds, w, h, pad = 16) {
  const [[s, o], [n, e]] = bounds, k = Math.cos(((s + n) / 2) * Math.PI / 180);
  const W = (e - o) * k || 1e-9, H = (n - s) || 1e-9, sc = Math.min((w - 2 * pad) / W, (h - 2 * pad) / H);
  const ox = (w - W * sc) / 2, oy = (h - H * sc) / 2;
  return (lat, lon) => [ox + (lon - o) * k * sc, oy + (n - lat) * sc];
}
function addTag(tag, attrs) {
  return new Promise((res, rej) => {
    const e = document.createElement(tag); Object.assign(e, attrs);
    e.onload = res; e.onerror = () => rej(new Error(attrs.src || attrs.href)); document.head.appendChild(e);
  });
}
async function loadMapLibre(cfg) {
  if (globalThis.maplibregl && globalThis.maplibregl.Map) return globalThis.maplibregl;
  const base = cfg.maplibre.local;
  await Promise.all([addTag("link", { rel: "stylesheet", href: base + "maplibre-gl.css" }), addTag("script", { src: base + "maplibre-gl.js" })]);
  if (globalThis.maplibregl && globalThis.maplibregl.Map) return globalThis.maplibregl;
  throw new Error("maplibre");
}
function arrowImage() {   // flèche de sens, dessinée une fois (pas de fichier d'image à charger)
  const c = document.createElement("canvas"); c.width = c.height = 32; const g = c.getContext("2d");
  g.beginPath(); g.moveTo(7, 6); g.lineTo(26, 16); g.lineTo(7, 26); g.lineTo(11, 16); g.closePath();
  g.fillStyle = "#ffffff"; g.strokeStyle = "rgba(7,61,41,.55)"; g.lineWidth = 2; g.stroke(); g.fill();
  return g.getImageData(0, 0, 32, 32);
}

export function createMapModule(ctx) {
  const { E, t, store, els, lname, fmt, cdText, calm, walk, onOpen, onTrip } = ctx;
  let data = null, cfg = DEFAULT_CFG, started = false, attempt = 0, engine = "", ml = null, map = null, sel = null, lastSel = "", mode = "standard", selMarker = null, base = [], fontStack = ["Noto Sans Regular"];
  const saved = store.get("rtud.carte", {});
  const vis = { lines: { S1: false, ...(saved.lines || {}) }, dirs: { ...(saved.dirs || {}) } };
  const lineOn = (id) => vis.lines[id] !== false, dirOn = (id, d) => vis.dirs[`${id}:${d}`] !== false;
  const favS = new Set(store.get("rtud.favArrets", []));
  const route = (id) => data.routes.find((r) => r.id === id);
  // mêmes couleurs que le reste du site
  const colorOf = (id) => (E.LINES.find((l) => l.id === id) || route(id)).color;
  const fkey = (st) => `${st.name}@${st.lat.toFixed(4)},${st.lon.toFixed(4)}`;
  const byId = {}, dur = (ms) => (calm() ? 0 : ms);
  const stationVisible = (st) => Object.entries(st.lines).some(([id, ds]) => lineOn(id) && ds.some((d) => dirOn(id, d)));
  const isInter = (st) => new Set(Object.keys(st.lines).map(colorOf)).size > 1;
  const diOf = (key) => { const a = data.dirs[key] && data.dirs[key].app; return a ? E.DIRS.findIndex((D) => D.name === a) : -1; };
  const badge = (id) => lineBadge({ id, color: colorOf(id) });
  const icon = (d) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const visibleKeys = () => Object.keys(data.dirs).filter((k) => { const [l, d] = k.split(":"); return lineOn(l) && dirOn(l, Number(d)); });
  const keyFilter = () => ["in", ["get", "key"], ["literal", visibleKeys()]];
  const toast = (msg) => { if (!els.toast) return; els.toast.textContent = msg; els.toast.classList.add("show"); setTimeout(() => els.toast.classList.remove("show"), 4500); };

  /* ---- filtres : pastilles toujours visibles + panneau rétractable ---- */
  function buildFilters() {
    els.chips.innerHTML = data.routes.map((r) => `<button class="pchip${lineOn(r.id) ? " on" : ""}" data-line="${esc(r.id)}" aria-pressed="${lineOn(r.id)}" aria-label="${esc(lname(r.id) || r.name)}" style="--c:${esc(colorOf(r.id))};--on:${onColor(colorOf(r.id))}"><span class="pdot"></span>${esc(r.id)}</button>`).join("");
    const dirTxt = (r, d) => { const x = data.dirs[`${r.id}:${d}`]; return x ? `${esc(x.from)} → ${esc(x.to)}${x.road ? "" : ` <em class="unc">~</em>`}` : ""; };
    const favs = data.stations.filter((s) => favS.has(fkey(s)));
    const unconf = Object.keys(data.dirs).filter((k) => !data.dirs[k].road);
    els.panel.innerHTML = `<div class="ptitle">${esc(t("map.filters.title"))}</div>` + data.routes.map((r) => `<div class="pdir"><div class="pdh">${badge(r.id)} <b>${esc(lname(r.id) || r.name)}</b></div>` +
      [0, 1].filter((d) => data.dirs[`${r.id}:${d}`]).map((d) => `<label class="pdl"><input type="checkbox" data-dir="${esc(r.id)}:${d}"${dirOn(r.id, d) ? " checked" : ""}><span>${dirTxt(r, d)}</span></label>`).join("") + "</div>").join("") +
      (unconf.length ? `<div class="pwarn"><b>~ ${esc(t("map.road.title"))}</b><br>${esc(t("map.road.note", { n: unconf.length, m: Object.keys(data.dirs).length }))}</div>` : "") +
      `<div class="ptitle">${esc(t("map.favs"))}</div>` + (favs.length ? `<div class="pfav">${favs.map((s) => `<button class="pfb" data-fav="${esc(s.id)}">★ ${esc(s.name)}</button>`).join("")}</div>` : `<div class="pmute">${esc(t("map.favs.none"))}</div>`) +
      `<ul class="plegend"><li><i class="ld"></i>${esc(t("map.leg.stop"))}</li><li><i class="ld big"></i>${esc(t("map.leg.inter"))}</li><li><i class="lc">3</i>${esc(t("map.leg.cluster"))}</li><li><i class="la"></i>${esc(t("map.leg.dir"))}</li><li><i class="lu"></i>${esc(t("map.leg.unconf"))}</li></ul>` +
      `<div class="pmute">${esc(t("map.theory"))}${cfg.reportUrl ? ` <a href="${esc(cfg.reportUrl)}" target="_blank" rel="noopener">${esc(t("map.report"))}</a>` : ""}</div>`;
  }
  els.chips.addEventListener("click", (e) => {
    const b = e.target.closest ? e.target.closest("[data-line]") : null; if (!b) return;
    vis.lines[b.dataset.line] = !lineOn(b.dataset.line); store.set("rtud.carte", vis); buildFilters(); applyVis();
  });
  els.panel.addEventListener("change", (e) => { const k = e.target.dataset && e.target.dataset.dir; if (k) { vis.dirs[k] = e.target.checked; store.set("rtud.carte", vis); applyVis(); } });
  els.panel.addEventListener("click", (e) => { const b = e.target.closest ? e.target.closest("[data-fav]") : null; if (b) { setPanel(false); select(b.dataset.fav); } });
  function setPanel(open) { els.panel.hidden = !open; els.more.setAttribute("aria-expanded", String(open)); els.more.classList.toggle("on", open); if (open) setModes(false); }
  els.more.addEventListener("click", () => setPanel(els.panel.hidden));

  /* ---- sélecteur de style : Standard / Satellite / 3D ---- */
  function buildModes() {
    els.modes.innerHTML = MODES.map((m) => `<button role="radio" aria-checked="${m === mode}" data-mode="${m}" class="pm${m === mode ? " on" : ""}">${esc(t("map.mode." + m))}</button>`).join("");
  }
  function setModes(open) { els.modes.hidden = !open; els.modeBtn.setAttribute("aria-expanded", String(open)); els.modeBtn.classList.toggle("on", open); if (open) setPanel(false); }
  els.modeBtn.addEventListener("click", () => setModes(els.modes.hidden));
  els.modes.addEventListener("click", (e) => { const b = e.target.closest ? e.target.closest("[data-mode]") : null; if (b) { setModes(false); applyMode(b.dataset.mode, true); } });

  /* ---- fiche d'arrêt ---- */
  function selHtml() {
    const st = byId[sel], now = parisNow(), nowS = nowSec(now), fav = favS.has(fkey(st));
    let s = `<div class="grab" aria-hidden="true"></div><div class="sh-head"><div class="sh-title">${esc(st.name)}<div class="sh-badges">${Object.keys(st.lines).map(badge).join("")}</div></div>
<button class="sh-btn${fav ? " on" : ""}" data-act="fav" aria-pressed="${fav}" aria-label="${esc(t(fav ? "map.fav.del" : "map.fav.add"))}">${icon('<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.8 6.8 19.6l1-5.8L3.5 9.7l5.9-.9z"/>')}</button>
<button class="sh-btn" data-act="close" aria-label="${esc(t("map.close"))}">${icon('<path d="M6 6l12 12M18 6L6 18"/>')}</button></div>
<div class="sh-sub">${esc(t("map.sched"))}</div>`;
    Object.entries(st.lines).forEach(([id, ds]) => ds.forEach((d) => {
      const key = `${id}:${d}`, di = diOf(key), name = di >= 0 ? st.app.find((n) => E.stopsOf(di).includes(n)) : null;
      const to = di >= 0 ? E.DIRS[di].name.split(" → ")[1] : data.dirs[key].to;
      s += `<div class="sh-line"><div class="sh-dir">${badge(id)}<span>${esc(t("toward"))} <b>${esc(to)}</b></span></div>`;
      if (!name) s += `<div class="pmute">${esc(t("map.noapp"))}</div>`;
      else {
        const up = E.runs(E.lineTrips(di, name), now).filter((x) => x.dep * 60 >= nowS + walk() * 60).slice(0, 4);
        s += up.length
          ? `<div class="sh-times">${up.map((x, i) => `<span class="tm2${i === 0 ? " first" : ""}">${fmt(x.dep)}${i === 0 ? `<small data-dep="${x.dep}"></small>` : ""}</span>`).join("")}</div>`
          : `<div class="pmute">${esc(t("map.none"))}</div>`;
        s += `<button type="button" class="sh-more" data-n="${esc(name)}" data-li="${E.DIRS[di].line}" data-di="${di}">${esc(t("map.all"))} ${icon('<path d="M9 6l6 6-6 6"/>')}</button>`;
      }
      s += "</div>";
    }));
    const app = st.app.find((n) => E.stopLines(n).length);
    if (app) s += `<div class="sh-acts"><button type="button" class="btn ghost sm" data-from="${esc(app)}">${esc(t("map.from"))}</button><button type="button" class="btn ghost sm" data-to="${esc(app)}">${esc(t("map.to"))}</button></div>`;
    return s;
  }
  function renderSel() {
    if (!sel) { els.sel.classList.remove("open"); return; }
    const h = selHtml();
    if (h !== lastSel) {
      // garder le focus clavier sur le même bouton
      const had = els.sel.contains(document.activeElement) ? [...els.sel.querySelectorAll("button")].indexOf(document.activeElement) : -1;
      els.sel.innerHTML = h; lastSel = h;
      if (had >= 0) els.sel.querySelectorAll("button")[had]?.focus({ preventScroll: true });
    }
    const s = nowSec(parisNow());
    els.sel.querySelectorAll("[data-dep]").forEach((e) => setText(e, cdText(Math.ceil(e.dataset.dep * 60 - s))));
    els.sel.classList.add("open");
  }
  function closeSel() {
    const back = els.sel.contains(document.activeElement) ? sel : null;
    sel = null; lastSel = ""; els.sel.classList.remove("open");
    if (map) { if (selMarker) selMarker.remove(); map.easeTo({ padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration: dur(300) }); }
    else if (engine === "svg") drawFallback();
    if (back) (els.box.querySelector(`[data-id="${back}"]`) || (map && map.getCanvas()) || els.page).focus();
  }
  els.sel.addEventListener("click", (e) => {
    const a = e.target.closest ? e.target.closest("[data-act],[data-n],[data-from],[data-to]") : null; if (!a) return;
    if (a.dataset.act === "close") closeSel();
    else if (a.dataset.act === "fav") { const k = fkey(byId[sel]); if (favS.has(k)) favS.delete(k); else favS.add(k); store.set("rtud.favArrets", [...favS]); lastSel = ""; buildFilters(); renderSel(); updateData(); }
    else if (a.dataset.n) onOpen(a.dataset.n, Number(a.dataset.li), Number(a.dataset.di));
    else if (a.dataset.from) onTrip("from", a.dataset.from);
    else if (a.dataset.to) onTrip("to", a.dataset.to);
  });
  let ty = null;   // glisser la fiche vers le bas pour la fermer
  els.sel.addEventListener("touchstart", (e) => { ty = els.sel.scrollTop <= 0 ? e.touches[0].clientY : null; }, { passive: true });
  els.sel.addEventListener("touchend", (e) => { if (ty !== null && e.changedTouches[0].clientY - ty > 70) closeSel(); ty = null; }, { passive: true });

  function select(id) {
    sel = id; const st = byId[id];
    if (map) {
      if (!selMarker) { const el = document.createElement("div"); el.className = "selpulse"; el.innerHTML = "<i></i>"; selMarker = new ml.Marker({ element: el }); }
      selMarker.setLngLat([st.lon, st.lat]).addTo(map);
      map.easeTo({ center: [st.lon, st.lat], zoom: Math.max(map.getZoom(), 15.5), padding: { top: 0, left: 0, right: 0, bottom: Math.round(Math.min(els.page.clientHeight * 0.5, 340)) }, duration: dur(450) });
    } else drawFallback();
    renderSel();
  }

  /* ---- données de la carte (GeoJSON) ---- */
  function routeFeatures() {
    return { type: "FeatureCollection", features: data.shapes.map((sh) => ({ type: "Feature", properties: { key: `${sh.r}:${sh.d}`, line: sh.r, dir: sh.d, color: colorOf(sh.r), road: !!sh.road },
      geometry: { type: "LineString", coordinates: sh.p.map((p) => [p[1], p[0]]) } })) };
  }
  function stopFeatures(inter) {
    return { type: "FeatureCollection", features: data.stations.filter((s) => stationVisible(s) && isInter(s) === inter).map((s) => ({ type: "Feature",
      properties: { id: s.id, name: s.name, c: colorOf(Object.keys(s.lines)[0]), fav: favS.has(fkey(s)) },
      geometry: { type: "Point", coordinates: [s.lon, s.lat] } })) };
  }
  function updateData() {
    if (!map) return;
    map.getSource("rtud-stops").setData(stopFeatures(false)); map.getSource("rtud-inter").setData(stopFeatures(true));
  }
  function applyVis() {
    if (map) {
      ["rtud-casing", "rtud-line", "rtud-line-est", "rtud-arrows", "rtud-s1"].forEach((id) => {
        const f = id === "rtud-line" ? ["all", keyFilter(), ["==", ["get", "road"], true]] : id === "rtud-line-est" ? ["all", keyFilter(), ["==", ["get", "road"], false]]
          : id === "rtud-s1" ? ["all", keyFilter(), ["==", ["get", "line"], "S1"]] : keyFilter();
        map.setFilter(id, f);
      });
      updateData();
    } else if (engine === "svg") drawFallback();
  }

  /* ---- couches MapLibre ---- */
  function addLayers(style) {
    const firstSymbol = (style.layers.find((l) => l.type === "symbol") || {}).id;
    const sym = style.layers.find((l) => l.type === "symbol" && l.layout && l.layout["text-font"] && !/italic/i.test(l.layout["text-font"]));
    if (sym) fontStack = sym.layout["text-font"];
    map.addImage("rtud-arrow", arrowImage());
    map.addSource("rtud-ortho", { type: "raster", tiles: cfg.satellite.tiles, tileSize: cfg.satellite.tileSize, maxzoom: cfg.satellite.maxzoom, attribution: cfg.satellite.attribution });
    map.addSource("rtud-dem", { type: "raster-dem", tiles: cfg.terrain.tiles, encoding: cfg.terrain.encoding, tileSize: cfg.terrain.tileSize, maxzoom: cfg.terrain.maxzoom, attribution: cfg.terrain.attribution });
    map.addLayer({ id: "rtud-ortho", type: "raster", source: "rtud-ortho", layout: { visibility: "none" }, paint: { "raster-fade-duration": 150 } });
    map.addLayer({ id: "rtud-hill", type: "hillshade", source: "rtud-dem", layout: { visibility: "none" }, paint: { "hillshade-exaggeration": 0.35, "hillshade-shadow-color": "#2b3a33", "hillshade-highlight-color": "#ffffff" } });
    if (!style.layers.some((l) => l.type === "fill-extrusion")) {   // bâtiments en volume si le style n'en fournit pas
      const vsrc = Object.keys(style.sources).find((k) => style.sources[k].type === "vector");
      if (vsrc) map.addLayer({ id: "rtud-3d", type: "fill-extrusion", source: vsrc, "source-layer": "building", minzoom: 14, layout: { visibility: "none" },
        paint: { "fill-extrusion-color": "#e9e6df", "fill-extrusion-opacity": 0.88, "fill-extrusion-height": ["coalesce", ["get", "render_height"], 6], "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0] } }, firstSymbol);
    }
    map.addSource("rtud-routes", { type: "geojson", data: routeFeatures() });
    const w = (a, b, c) => ["interpolate", ["linear"], ["zoom"], 11, a, 14, b, 17, c], k = keyFilter();
    map.addLayer({ id: "rtud-s1", type: "line", source: "rtud-routes", filter: ["all", k, ["==", ["get", "line"], "S1"]], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ["get", "color"], "line-opacity": 0.22, "line-width": w(8, 15, 26) } });
    map.addLayer({ id: "rtud-casing", type: "line", source: "rtud-routes", filter: k, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#ffffff", "line-opacity": 0.95, "line-width": w(4.5, 8, 13), "line-offset": 2.4 } });
    map.addLayer({ id: "rtud-line", type: "line", source: "rtud-routes", filter: ["all", k, ["==", ["get", "road"], true]], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ["get", "color"], "line-width": w(2.4, 4.4, 7.5), "line-offset": 2.4 } });
    map.addLayer({ id: "rtud-line-est", type: "line", source: "rtud-routes", filter: ["all", k, ["==", ["get", "road"], false]], layout: { "line-cap": "butt", "line-join": "round" }, paint: { "line-color": ["get", "color"], "line-width": w(2.4, 4.4, 7.5), "line-offset": 2.4, "line-dasharray": [2.4, 1.6] } });
    map.addLayer({ id: "rtud-arrows", type: "symbol", source: "rtud-routes", minzoom: 14.5, filter: k, layout: { "symbol-placement": "line", "symbol-spacing": 140, "icon-image": "rtud-arrow", "icon-size": ["interpolate", ["linear"], ["zoom"], 14.5, 0.32, 17, 0.5], "icon-rotation-alignment": "map", "icon-offset": [0, 5], "icon-allow-overlap": true, "icon-ignore-placement": true }, paint: { "icon-opacity": 0.85 } });
    // arrêts : simples (regroupés quand on dézoome) et correspondances (toujours visibles)
    map.addSource("rtud-stops", { type: "geojson", data: stopFeatures(false), cluster: true, clusterRadius: 44, clusterMaxZoom: 14 });
    map.addSource("rtud-inter", { type: "geojson", data: stopFeatures(true) });
    const r = (a, b, c) => ["interpolate", ["linear"], ["zoom"], 11, a, 15, b, 18, c], un = ["!", ["has", "point_count"]];
    map.addLayer({ id: "rtud-cluster", type: "circle", source: "rtud-stops", filter: ["has", "point_count"], paint: { "circle-color": "#ffffff", "circle-stroke-color": "#16B86A", "circle-stroke-width": 2.5, "circle-radius": ["step", ["get", "point_count"], 15, 5, 18, 12, 21] } });
    map.addLayer({ id: "rtud-cluster-n", type: "symbol", source: "rtud-stops", filter: ["has", "point_count"], layout: { "text-field": ["get", "point_count_abbreviated"], "text-font": fontStack, "text-size": 13, "text-allow-overlap": true }, paint: { "text-color": "#073D29" } });
    map.addLayer({ id: "rtud-stops-hit", type: "circle", source: "rtud-stops", filter: un, paint: { "circle-radius": 17, "circle-opacity": 0.01, "circle-color": "#ffffff" } });
    map.addLayer({ id: "rtud-inter-hit", type: "circle", source: "rtud-inter", paint: { "circle-radius": 19, "circle-opacity": 0.01, "circle-color": "#ffffff" } });
    map.addLayer({ id: "rtud-stops-dot", type: "circle", source: "rtud-stops", filter: un, paint: { "circle-radius": r(2.8, 5, 8), "circle-color": "#ffffff", "circle-stroke-width": ["case", ["get", "fav"], 3.4, 2.4], "circle-stroke-color": ["case", ["get", "fav"], "#E8A500", ["get", "c"]] } });
    map.addLayer({ id: "rtud-inter-dot", type: "circle", source: "rtud-inter", paint: { "circle-radius": r(5, 8, 12), "circle-color": "#ffffff", "circle-stroke-width": 3.5, "circle-stroke-color": ["case", ["get", "fav"], "#E8A500", "#073D29"] } });
    const lab = (minz) => ({ minzoom: minz, layout: { "text-field": ["get", "name"], "text-font": fontStack, "text-size": 12, "text-anchor": "left", "text-offset": [0.9, 0], "text-optional": true }, paint: { "text-color": "#172820", "text-halo-color": "#ffffff", "text-halo-width": 1.6 } });
    map.addLayer({ id: "rtud-stops-lab", type: "symbol", source: "rtud-stops", filter: un, ...lab(15.5) });
    map.addLayer({ id: "rtud-inter-lab", type: "symbol", source: "rtud-inter", ...lab(13.8) });
    // interactions
    const pick = (e) => { const f = e.features && e.features[0]; if (f) select(f.properties.id); };
    ["rtud-stops-hit", "rtud-inter-hit"].forEach((id) => { map.on("click", id, pick); map.on("mouseenter", id, () => { map.getCanvas().style.cursor = "pointer"; }); map.on("mouseleave", id, () => { map.getCanvas().style.cursor = ""; }); });
    map.on("click", "rtud-cluster", async (e) => {
      const f = e.features[0]; let z = map.getZoom() + 2;
      try { z = await map.getSource("rtud-stops").getClusterExpansionZoom(f.properties.cluster_id); } catch { /* zoom par défaut */ }
      map.easeTo({ center: f.geometry.coordinates, zoom: Math.min(z + 0.5, 18), duration: dur(400) });
    });
  }

  /* ---- modes ---- */
  function setBase(visible) { base.forEach((l) => map.setLayoutProperty(l.id, "visibility", visible ? l.vis : "none")); }
  let satErrors = 0;
  function applyMode(m, animate) {
    mode = m; store.set("rtud.carteMode", m);
    const is3d = m === "3d", sat = m === "satellite";
    if (map) {
      setBase(!sat);
      map.setLayoutProperty("rtud-ortho", "visibility", sat ? "visible" : "none");
      if (map.getLayer("rtud-3d")) map.setLayoutProperty("rtud-3d", "visibility", is3d ? "visible" : "none");
      map.setLayoutProperty("rtud-hill", "visibility", is3d ? "visible" : "none");
      map.setTerrain(is3d ? { source: "rtud-dem", exaggeration: cfg.terrain.exaggeration } : null);
      map.easeTo({ pitch: is3d ? cfg.pitch3d : 0, duration: animate ? dur(700) : 0 });
      els.page.classList.toggle("sat", sat);
    }
    buildModes();
  }

  /* ---- repli SVG (WebGL ou bibliothèque indisponible) ---- */
  function drawFallback() {
    const W = 320, H = 300, f = fitProj(data.meta.bounds, W, H, 18), pt = (p) => f(p[0], p[1]).map((v) => v.toFixed(1)).join(",");
    let s = `<svg class="gmap" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="group" aria-label="${esc(t("tabfull.plan"))}">`;
    data.shapes.filter((sh) => lineOn(sh.r) && dirOn(sh.r, sh.d)).forEach((sh) => {
      const c = esc(colorOf(sh.r)), p = sh.p.map(pt).join(" ");
      s += sh.r === "S1" ? `<polyline fill="none" stroke="${c}" stroke-width="9" stroke-opacity=".22" stroke-linecap="round" points="${p}"/>`
        : `<polyline fill="none" stroke="#fff" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round" points="${p}"/><polyline fill="none" stroke="${c}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"${sh.road ? "" : ' stroke-dasharray="6 4"'} points="${p}"/>`;
    });
    data.stations.filter(stationVisible).forEach((st) => {
      const [x, y] = f(st.lat, st.lon), inter = isInter(st);
      s += `<circle class="gs${st.id === sel ? " on" : ""}${inter ? " it" : ""}" data-id="${st.id}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${inter ? 5.5 : 3.8}" tabindex="0" role="button" aria-label="${esc(st.name)}"><title>${esc(st.name)}</title></circle>`;
    });
    const had = els.box.contains(document.activeElement) ? document.activeElement.dataset.id : null;
    els.box.innerHTML = s + "</svg>"; els.page.classList.add("fb");
    if (had) els.box.querySelector(`[data-id="${had}"]`)?.focus({ preventScroll: true });
  }
  els.box.addEventListener("keydown", (e) => {
    const id = engine === "svg" && e.target.dataset && e.target.dataset.id;
    if (!id || (e.key !== "Enter" && e.key !== " ")) return;
    e.preventDefault(); select(id); els.sel.querySelector('[data-act="close"]')?.focus({ preventScroll: true });
  });
  els.box.addEventListener("click", (e) => { const id = e.target.dataset && e.target.dataset.id; if (id && engine === "svg") select(id); });

  /* ---- commandes ---- */
  const camPad = () => ({ top: 90, bottom: 60, left: 30, right: 60 });
  els.zin.addEventListener("click", () => { if (map) map.zoomIn({ duration: dur(300) }); });
  els.zout.addEventListener("click", () => { if (map) map.zoomOut({ duration: dur(300) }); });
  els.rec.addEventListener("click", () => { if (map) map.fitBounds([[data.meta.bounds[0][1], data.meta.bounds[0][0]], [data.meta.bounds[1][1], data.meta.bounds[1][0]]], { padding: camPad(), duration: dur(600) }); });
  els.compass.addEventListener("click", () => { if (map) map.easeTo({ bearing: 0, pitch: mode === "3d" ? cfg.pitch3d : 0, duration: dur(500) }); });
  function updateCompass() { if (!map) return; const b = map.getBearing(), p = map.getPitch(); els.compass.hidden = Math.abs(b) < 1 && Math.abs(p - (mode === "3d" ? cfg.pitch3d : 0)) < 1; els.compassIcon.style.transform = `rotate(${-b}deg)`; }

  /* ---- démarrage ---- */
  async function buildMap(mine) {
    const stale = () => { if (mine !== attempt) throw new Error("abandon"); };
    ml = await loadMapLibre(cfg); stale();
    let style;
    try { style = await fetchJson(cfg.style); } catch { style = await fetchJson(cfg.styleFallback); }
    stale();
    base = style.layers.map((l) => ({ id: l.id, vis: (l.layout && l.layout.visibility) || "visible" }));
    els.box.innerHTML = '<div class="skel" aria-hidden="true"></div>';
    const holder = document.createElement("div"); holder.className = "glmap"; els.box.prepend(holder);
    const [[s, w], [n, e]] = data.meta.bounds;
    map = new ml.Map({ container: holder, style, center: [(w + e) / 2, (s + n) / 2], zoom: 12.4, minZoom: cfg.minZoom, maxZoom: cfg.maxZoom, maxPitch: 75, attributionControl: false, fadeDuration: 120, antialias: false, hash: false });
    try { map.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, cfg.maxPixelRatio)); } catch { /* version sans setPixelRatio */ }
    map.addControl(new ml.AttributionControl({ compact: true }), "bottom-right");
    map.on("rotate", updateCompass); map.on("pitchend", updateCompass); map.on("rotateend", updateCompass);
    map.on("error", (ev) => {
      const id = ev && (ev.sourceId || (ev.source && ev.source.id));
      if (id === "rtud-ortho" && mode === "satellite" && ++satErrors >= 4) { toast(t("map.toast.sat")); applyMode("standard", true); }
      if (id === "rtud-dem" && mode === "3d" && !map._rtudDemWarned) { map._rtudDemWarned = true; toast(t("map.toast.3d")); map.setTerrain(null); }
    });
    await new Promise((res, rej) => { map.once("load", res); map.once("error", (ev) => { if (!map.loaded()) rej(ev.error || new Error("carte")); }); });
    stale();
    addLayers(style);
    applyMode(MODES.includes(store.get("rtud.carteMode", "standard")) ? store.get("rtud.carteMode", "standard") : "standard", false);
    map.fitBounds([[w, s], [e, n]], { padding: camPad(), duration: 0 });
    map.once("idle", () => { const sk = els.box.querySelector(".skel"); if (sk) { sk.classList.add("out"); setTimeout(() => sk.remove(), 400); } });
    engine = "gl"; els.page.classList.remove("fb"); els.page.classList.add("gl");
  }
  async function show() {
    if (started) { if (map) setTimeout(() => map.resize(), 0); return; }
    started = true; els.box.innerHTML = '<div class="skel" aria-hidden="true"></div>';
    try { [data, cfg] = await Promise.all([fetchJson("data/map.json"), fetchJson("data/map-config.json", DEFAULT_CFG)]); cfg = { ...DEFAULT_CFG, ...cfg }; }
    catch { started = false; els.box.innerHTML = `<div class="pl-err">${esc(t("map.loaderr"))}</div>`; return; }
    data.stations.forEach((s) => { byId[s.id] = s; });
    const m0 = store.get("rtud.carteMode", "standard"); mode = MODES.includes(m0) ? m0 : "standard";
    buildFilters(); buildModes();
    let timer;
    try {
      await Promise.race([buildMap(++attempt), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error("délai")), LOAD_TIMEOUT); })]);
    } catch {
      attempt++; // une réponse tardive ne doit plus toucher à la page
      if (map) { try { map.remove(); } catch { /* déjà détruite */ } map = null; }
      engine = "svg"; els.page.classList.remove("gl"); drawFallback();
      // ces commandes n'agissent que sur la carte interactive
      [els.zin, els.zout, els.rec, els.compass, els.modeBtn.parentElement].forEach((b) => { b.hidden = true; });
      toast(t("map.toast.fb"));
    } finally { clearTimeout(timer); }
  }
  return {
    show, refresh() { if (started && data && sel) renderSel(); },
    escape() {
      if (!els.panel.hidden) { setPanel(false); els.more.focus(); }
      else if (!els.modes.hidden) { setModes(false); els.modeBtn.focus(); }
      else if (sel) closeSel();
    },
    relabel() { if (data) { buildFilters(); buildModes(); lastSel = ""; if (sel) renderSel(); if (engine === "svg") drawFallback(); } },
    engine: () => engine,
  };
}
