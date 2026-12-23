// Démarrage, navigation, accueil (hors recherche), infos et réglages.
import { createEngine } from "./engine.js";
import { activeAd, adSlotHtml } from "./ads.js";
import { t, fmt, cdText, L, tx, setLang, getLang, applyI18n, reasonText, LANGS } from "./i18n.js";
import { loadSettings, saveSettings, clearSettings, applyLook, watchSystemTheme } from "./settings.js";
import { esc, isoDay, parisNow, badge, lineVars, ic, store, swapHtml } from "./util.js";
import { createTrip } from "./trip.js";
import { createLines } from "./lines.js";
import { renderPlan } from "./plan.js";
import { createMapModule } from "./map.js";

const $ = (id) => document.getElementById(id);
const VIEWS = ["accueil", "lignes", "plan", "infos", "reglages"];
const S = loadSettings();
let E, NET, SCHOOL = null, ADS = [], ALERTS = [], MAP, TRIP, LINES, view = null, curDay = "";

async function load() {
  const j = (u, fb) => fetch(u).then((r) => (r.ok ? r.json() : fb)).catch(() => fb);
  NET = await fetch("data/network.json").then((r) => { if (!r.ok) throw new Error("network"); return r.json(); });
  const [ads, al, school, map] = await Promise.all([j("data/ads.json", { ads: [] }), j("data/alerts.json", { alerts: [] }), j("data/school.json", null), j("data/map.json", { stations: [] })]);
  ADS = ads.ads || []; ALERTS = al.alerts || []; SCHOOL = school;
  E = createEngine(NET, SCHOOL, map.stations);
}

/* ---- Alertes, accueil, pied de page ---- */
const activeAlerts = () => { const d = isoDay(parisNow()); return ALERTS.filter((a) => a.debut <= d && (!a.fin || a.fin >= d)); };
const telLink = () => `<a class="more" href="tel:${esc(NET.meta.telephone.replace(/\s/g, ""))}">${ic("phone")}${esc(NET.meta.telephone)}</a>`;
const fares = () => `<p>${esc(tx(NET.meta.tarifs))}</p><p class="mute">${esc(NET.meta.tarifs.source)}</p>`;
const link = (url, label) => `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(label)}</a>`;
const sources = () => `${esc(t("info.src1", { s: NET.meta.source.split(" – ")[0] }))} (${link(NET.meta.sourceUrl, t("info.guide"))}, ${link(NET.meta.pageUrl, t("info.page"))})`;
const alertList = () => { const a = activeAlerts(); return a.length ? a.map((x) => `<p>${esc(tx(x))}</p>`).join("") : `<p>${esc(t("info.noalert"))}</p>`; };

function renderHome() {
  const date = parisNow();
  swapHtml($("alerts"), activeAlerts().filter((a) => a.niveau === "alerte").map((a) => `<a class="al alerte" href="#/infos">${ic("alert")}<span>${esc(tx(a))}</span></a>`).join(""));
  swapHtml($("homeLines"), E.LINES.map((ln, i) => {
    const s = E.lineToday(i, date), unsure = ln.service.schoolPeriodOnly && E.schoolDay(date) === null;
    const state = !s.running ? t("line.off", { r: s.reason ? reasonText(s.reason, date) : "" })
      : unsure ? t("line.unsure") : t("line.on", { a: fmt(s.first), b: fmt(s.last) });
    return `<a class="hl" id="hl-${i}" href="#/lignes/${encodeURIComponent(ln.id)}" style="${lineVars(ln)}">${badge(ln, "big")}<span class="hl-t"><b>${esc(L(ln, "name"))}</b><small>${esc(L(ln, "description"))}</small></span><span class="hl-s ${s.running && !unsure ? "on" : "off"}">${esc(state)}</span></a>`;
  }).join(""));
  swapHtml($("homeSide"), `<section class="card"><h2>${esc(t("info.traffic"))}</h2>${alertList()}</section>
<section class="card"><h2>${esc(t("info.fares"))}</h2>${fares()}</section>
<section class="card"><h2>${esc(t("info.help"))}</h2>${telLink()}</section>`);
  swapHtml($("footSrc"), `${sources()} · <a href="#/infos">${esc(t("info.title"))}</a>`);
}

function renderInfos() {
  const m = NET.meta, card = (title, body) => `<section class="card"><h2>${esc(title)}</h2>${body}</section>`;
  let s = card(t("info.alerts"), alertList()) + card(t("info.fares"), fares()) + card(t("info.help"), telLink())
    + card(t("info.sources"), `<p>${sources()}</p>`);
  if (SCHOOL) s += card(t("info.schoolcal"), `<p>${esc(t("info.school", { s: SCHOOL.source }))}</p>`);
  s += card(t("info.about"), `<p>${esc(getLang() === "en" ? m.avertissementEn : m.avertissement)}</p><p>${esc(t("map.theory"))}</p>`);
  s += card(t("partner.title"), `<p>${esc(t("partner.text"))}</p><p>${esc(m.contactPartenaires ? t("partner.contact", { c: m.contactPartenaires }) : t("partner.soon"))}</p>${activeAd(ADS, parisNow()) ? "" : adSlotHtml(t)}`);
  if (m.contactErreurs) {
    const [a, b] = TRIP.current(), l = LINES.current();
    const body = encodeURIComponent(`${a} → ${b}\n${l.dir} / ${l.stop}`);
    s += card(t("report"), `<p><a class="adbtn" href="mailto:${esc(m.contactErreurs)}?subject=${encodeURIComponent(t("report.subject"))}&amp;body=${body}">${esc(t("report"))}</a></p>`);
  }
  swapHtml($("infoBody"), s);
}

/* ---- Réglages ---- */
const SWITCHES = [["contrast", "set.contrast"], ["calm", "set.motion"], ["read", "set.read"]];
function buildSettings() {
  const seg = (key, label, opts, help = "") => `<fieldset class="set"><legend>${esc(label)}</legend><div class="seg">${opts.map(([v, text]) =>
    `<label><input type="radio" id="set-${key}-${v}" name="${key}" value="${v}"${String(S[key]) === String(v) ? " checked" : ""}><span>${esc(text)}</span></label>`).join("")}</div>${help ? `<p>${esc(help)}</p>` : ""}</fieldset>`;
  swapHtml($("setBody"), seg("lang", t("set.lang"), Object.entries(LANGS))
    + seg("theme", t("set.theme"), ["auto", "light", "dark"].map((v) => [v, t("set.theme." + v)]))
    + seg("size", t("set.size"), [1, 2, 3].map((v) => [v, t("set.size." + v)]))
    + `<fieldset class="set"><legend>${esc(t("set.a11y"))}</legend>${SWITCHES.map(([key, label]) =>
      `<button type="button" class="swb" role="switch" id="set-${key}" data-sw="${key}" aria-checked="${!!S[key]}"><span>${esc(t(label))}</span><span class="pill" aria-hidden="true"></span></button>`).join("")}</fieldset>`
    + seg("walk", t("set.walk"), [0, 2, 5, 8, 10, 15].map((n) => [n, n ? t("set.walk.min", { n }) : t("set.walk.0")]), t("set.walk.help"))
    + `<p><button type="button" class="btn ghost" id="set-reset" data-reset>${esc(t("set.reset"))}</button></p>
<p class="mute">${esc(t("set.privacy"))}</p><p class="mute">${esc(t("set.version", { v: NET.meta.version }))}</p>`);
}
function setS(key, v) {
  S[key] = v; saveSettings(S); applyLook(S);
  if (key === "lang") { setLang(v); refreshAll(); }
  else if (key === "walk") { TRIP.refresh(); LINES.refresh(); }
}
function initSettings() {
  const box = $("setBody");
  box.addEventListener("change", (e) => { const { name, value } = e.target; setS(name, name === "size" || name === "walk" ? Number(value) : value); });
  box.addEventListener("click", (e) => {
    const sw = e.target.closest("[data-sw]");
    if (sw) { const on = !S[sw.dataset.sw]; sw.setAttribute("aria-checked", String(on)); setS(sw.dataset.sw, on); }
    else if (e.target.closest("[data-reset]") && confirm(t("set.reset.confirm"))) { clearSettings(); location.reload(); }
  });
}

/* ---- Navigation par adresse (#) ---- */
const decode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
function route(first) {
  const hash = location.hash, shared = /^#t=([^~]+)~(.+)$/.exec(hash);
  const [name, ...rest] = hash.replace(/^#\/?/, "").split("/").map(decode);
  const next = VIEWS.includes(name) && !shared ? name : "accueil";
  const changed = next !== view;
  view = next;
  VIEWS.forEach((v) => { $("v-" + v).hidden = v !== view; });
  document.querySelectorAll("[data-nav]").forEach((a) => { if (a.dataset.nav === view) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
  document.body.classList.toggle("plan-mode", view === "plan");
  closeSchema(false);
  title();
  if (view === "lignes") LINES.openHash(rest);
  if (view === "infos") renderInfos();
  if (view === "plan") MAP.show();
  if (changed) {
    window.scrollTo({ top: 0, behavior: "instant" });
    if (!first) $(view === "plan" ? "v-plan" : "main").focus({ preventScroll: true });
  }
  if (view === "accueil") TRIP.tick();
  if (shared) TRIP.openLink(decode(shared[1]), decode(shared[2]));
}
const title = () => { document.title = view === "accueil" ? t("title.home") : `${t(view === "plan" ? "tabfull.plan" : "title." + view)} – RTUD`; };
const nav = (hash) => { if (location.hash === hash) route(); else location.hash = hash; };

/* ---- Schéma des lignes (fenêtre sur le plan) ---- */
const behind = () => [document.querySelector(".top"), ...$("v-plan").children].filter((e) => e !== $("planSheet"));
function openSchema() {
  $("planSheet").hidden = false; behind().forEach((e) => { e.inert = true; }); $("plOverClose").focus();
}
function closeSchema(refocus = true) {
  if ($("planSheet").hidden) return;
  $("planSheet").hidden = true; behind().forEach((e) => { e.inert = false; });
  if (refocus) $("plSchema").focus();
}

/* ---- Démarrage ---- */
function refreshAll() {
  applyI18n(); title(); curDay = isoDay(parisNow());
  renderHome(); TRIP.refresh(); LINES.refresh(); renderInfos(); buildSettings();
  renderPlan($("plan"), { E, t, L, onPick: (n, li, di) => LINES.pickStop(n, li, di) });
  MAP.relabel();
}
// Une fois par seconde, seulement pour la vue affichée
function tick() {
  if (document.hidden) return;
  if (isoDay(parisNow()) !== curDay) refreshAll();
  if (view === "accueil") TRIP.tick();
  else if (view === "lignes") LINES.tick();
  else if (view === "plan") MAP.refresh();
}
function init() {
  const ctx = { E, S, ADS, nav };
  TRIP = createTrip(ctx);
  LINES = createLines(ctx);
  MAP = createMapModule({ E, t, store, fmt, cdText, calm: () => !!S.calm, walk: () => Number(S.walk) || 0,
    onOpen: (n, li, di) => LINES.pickStop(n, li, di),
    onTrip: (which, n) => { TRIP.fill(which, n); nav("#/"); },
    lname: (id) => { const l = E.LINES.find((x) => x.id === id); return l ? L(l, "name") : ""; },
    els: { page: $("v-plan"), box: $("mapBox"), chips: $("mapFilters"), panel: $("plPanel"), more: $("plMore"), sel: $("mapSel"), zin: $("plZin"), zout: $("plZout"), rec: $("plRec"), modeBtn: $("plMode"), modes: $("plModes"), compass: $("plCompass"), compassIcon: $("plCompassIcon"), toast: $("mapToast") } });
  initSettings();
  $("v-plan").tabIndex = -1;
  $("plSchema").addEventListener("click", openSchema);
  $("plOverClose").addEventListener("click", () => closeSchema());
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || view !== "plan") return;
    if (!$("planSheet").hidden) closeSchema(); else MAP.escape();
  });
  refreshAll();
  window.addEventListener("hashchange", () => route());
  route(true);
  setInterval(tick, 1000);
  document.addEventListener("visibilitychange", tick);
}

function fail() {
  $("alerts").innerHTML = `<p class="msg warn" role="alert">${esc(t("loaderr"))} <button type="button" class="btn ghost sm" id="retry">${esc(t("retry"))}</button></p>`;
  $("retry").addEventListener("click", start);
}
async function start() {
  setLang(S.lang); applyLook(S); applyI18n();
  $("alerts").innerHTML = "";
  try { await load(); } catch { fail(); return; }
  init();
}
watchSystemTheme(() => applyLook(S));
// le lien d'évitement ne doit pas passer par le routeur
document.querySelector(".skip").addEventListener("click", (e) => { e.preventDefault(); (view === "plan" ? $("v-plan") : $("main")).focus(); });
start();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
