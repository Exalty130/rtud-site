// Accueil : recherche d'itinéraire, résultats, favoris et trajets récents.
import { combo } from "./combo.js";
import { esc, norm, isoDay, parisNow, nowSec, toMin, pad, badge, lineVars, ic, store, swapHtml, setText, toast } from "./util.js";
import { t, fmt, cdText, durText, longDate, reasonText, L } from "./i18n.js";
import { activeAd, adHtml } from "./ads.js";
import { lineHash } from "./lines.js";

const $ = (id) => document.getElementById(id);
const FAR = 5000; // au-delà, l'arrêt « le plus proche » n'a plus de sens

export function createTrip(ctx) {
  const { E, S } = ctx;
  const names = E.allStops();
  const form = $("planner"), msg = $("formMsg"), results = $("results"), out = $("out");
  const pairs = (key) => store.get(key, []).filter((k) => typeof k === "string" && k.includes("|"));
  let FAV = pairs("rtud.favoris"), REC = pairs("rtud.recents");
  let showAll = false;
  const open = new Set(), memo = new Map();

  const walk = () => Number(S.walk) || 0;
  const today = () => { const n = parisNow(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); };
  const parseDay = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  const addDays = (d, k) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + k);
  // toutes les options du jour : les filtres d'heure s'appliquent ensuite sans recalcul
  function dayOptions(a, b, date) {
    const k = `${a}|${b}|${isoDay(date)}`;
    if (!memo.has(k)) memo.set(k, E.plan(a, b, { date }));
    return memo.get(k);
  }
  const badges = (ids) => ids.map((i) => badge(E.LINES[i])).join("");

  /* ---- champs départ / arrivée ---- */
  const stopItem = (name, extra) => ({ name, html: `<span class="on">${esc(name)}</span><span class="ol">${extra ?? badges(E.stopLines(name))}</span>` });
  function stopItems(q) {
    if (norm(q)) return E.search(q).stops.map((n) => stopItem(n));
    const mine = [...new Set([...FAV, ...REC].flatMap((k) => k.split("|")))].filter((n) => names.includes(n));
    return [...mine, ...names.filter((n) => !mine.includes(n))].map((n) => stopItem(n));
  }
  function field(id) {
    const input = $(id), f = { input, value: "" };
    f.set = (name) => { f.value = name; input.value = name; input.removeAttribute("aria-invalid"); };
    f.combo = combo({
      input, list: $(id + "-list"), items: stopItems, empty: () => t("combo.none"),
      // champ déjà rempli : tout proposer, et sélectionner le texte pour le remplacer en tapant
      onFocusQuery: () => { if (f.value) { input.select(); return ""; } return input.value; },
      onType: () => { f.value = ""; input.removeAttribute("aria-invalid"); msg.textContent = ""; update(); },
      onPick: (x) => { f.set(x.name); changed(); },
      onBlur: () => {
        if (f.value || !input.value) return;
        const hit = names.find((n) => norm(n) === norm(input.value));
        if (hit) { f.set(hit); changed(); }
      },
    });
    return f;
  }
  const de = field("de"), vers = field("vers");
  const valid = () => de.value && vers.value && de.value !== vers.value;

  function changed(remember = true) {
    msg.textContent = de.value && de.value === vers.value ? t("same") : "";
    store.set("rtud.trajet", [de.value, vers.value]);
    // l'ancien lien partagé ne décrit plus ce qui est affiché
    if (location.hash.startsWith("#t=")) history.replaceState(null, "", "#/");
    showAll = false; open.clear();
    if (remember) pushRecent();
    update();
  }
  function pushRecent() {
    if (!valid()) return;
    const k = `${de.value}|${vers.value}`;
    REC = [k, ...REC.filter((x) => x !== k)].slice(0, 5); store.set("rtud.recents", REC); renderMine();
  }

  /* ---- quand ---- */
  const mode = () => form.elements.when.value;
  const setMode = (m) => { form.elements.when.value = m; $("dt").hidden = m === "now"; };
  function fillDateTime() {
    const n = parisNow();
    $("wdate").min = isoDay(n);
    if (!$("wdate").value || $("wdate").value < isoDay(n)) $("wdate").value = isoDay(n);
    if (!$("wtime").value) $("wtime").value = `${pad(n.getHours())}:${pad(n.getMinutes())}`;
  }
  $("when").addEventListener("change", () => {
    if (mode() !== "now") { if ($("dt").hidden) { $("wdate").value = ""; $("wtime").value = ""; } fillDateTime(); }
    $("dt").hidden = mode() === "now"; showAll = false; open.clear(); update();
  });
  ["wdate", "wtime"].forEach((id) => $(id).addEventListener("change", () => { showAll = false; update(); }));
  // une date passée tapée au clavier est remplacée par aujourd'hui en quittant le champ
  $("wdate").addEventListener("blur", fillDateTime);
  const selectedDate = () => (mode() === "now" || !($("wdate").value >= isoDay(parisNow())) ? today() : parseDay($("wdate").value));

  function changeDay(k) {
    const date = addDays(selectedDate(), k), iso = isoDay(date), now = isoDay(parisNow());
    if (iso < now) return;
    if (iso === now && mode() === "depart") setMode("now");
    else {
      if (mode() === "now") { setMode("depart"); $("wtime").value = "00:00"; }
      $("wdate").value = iso;
    }
    showAll = false; open.clear(); update();
  }

  /* ---- résultats ---- */
  const keyOf = (o, date) => `${isoDay(date)}-${o.dep}-${o.arr}-${o.legs.map((l) => `${l.di}.${l.c}`).join("-")}`;

  function legHtml(leg) {
    const line = E.LINES[E.DIRS[leg.di].line], stops = E.legStops(leg);
    return `<div class="leg" style="${lineVars(line)}"><p class="leg-h">${badge(line)}<span>${esc(L(line, "name"))} ${esc(t("toward"))} ${esc(E.dest(leg.di, leg.c))} · ${esc(t("nstops", { n: stops.length - 1 }))}</span></p>
<ol class="tl">${stops.map((s, i) => `<li${i === 0 || i === stops.length - 1 ? ' class="end"' : ""}><time>${fmt(s.time)}</time><span>${esc(s.name)}</span></li>`).join("")}</ol></div>`;
  }
  function detailHtml(o) {
    const more = o.legs.map((l) => {
      const line = E.DIRS[l.di].line;
      return `<a class="more" href="${lineHash(E, line, l.di, E.DIRS[l.di].rows[l.f].n)}">${esc(t("all_times_line", { n: E.LINES[line].id }))}</a>`;
    });
    const wait = o.via ? `<p class="wait">${ic(o.foot ? "walk" : "clock")}<span>${esc(o.foot ? t("walk_between", { m: Math.max(10, Math.round(o.foot.metres / 10) * 10), a: o.via, b: o.foot.to, n: o.wait }) : t("wait", { n: o.wait, s: o.via }))}</span></p>` : "";
    return o.legs.map(legHtml).join(wait) + `<p>${[...new Set(more)].join(" ")}</p>`;
  }
  function tripHtml(o, i, date, { live, last }) {
    const key = keyOf(o, date), color = E.LINES[E.DIRS[o.legs[0].di].line].color;
    return `<article class="trip${i === 0 ? " first" : ""}" style="--c:${esc(color)}" data-key="${key}">
<button type="button" class="trip-h" id="h-${key}" aria-expanded="false" aria-controls="d-${key}">
<span class="trip-t"><b>${fmt(o.dep)}</b><i aria-hidden="true"></i><span class="sr">${esc(t("arrival"))}</span><b>${fmt(o.arr)}</b></span>
${live ? `<span class="trip-cd" data-dep="${o.dep}"></span>` : ""}
<span class="trip-m"><span class="legs">${o.legs.map((l) => badge(E.LINES[E.DIRS[l.di].line])).join(ic("chev"))}</span><span>${esc(durText(o.duration))}</span><span>${esc(o.foot ? t("one_transfer_walk", { a: o.via, b: o.foot.to }) : o.via ? t("one_transfer", { s: o.via }) : t("direct"))}</span></span>
${last ? `<span class="tag">${esc(t("last"))}</span>` : ""}
${live && walk() ? `<span class="trip-leave" data-leave="${o.dep}"></span>` : ""}
${ic("chev")}</button>
<div class="trip-d" id="d-${key}" hidden>${detailHtml(o)}</div></article>`;
  }

  // pourquoi rien ne circule : raison commune aux lignes qui relient ces arrêts
  function closedText(a, b, date) {
    const legs = E.trips(a, b).length ? E.trips(a, b) : E.transfers(a, b).flatMap((o) => o.legs);
    const reasons = [...new Set(legs.map((l) => E.DIRS[l.di].line))].map((i) => E.closedReason(E.LINES[i], date));
    return reasons.length && reasons.every(Boolean) ? reasonText(reasons[0], date) : "";
  }
  const emptyHtml = (title, sub) => `<div class="empty">${ic("bus")}<p><b>${esc(title)}</b>${sub ? `<br>${esc(sub)}` : ""}</p></div>`;

  function renderResults() {
    results.hidden = !valid();
    if (!valid()) { out._h = null; out.innerHTML = ""; return; }
    const a = de.value, b = vers.value, m = mode(), now = parisNow(), date = selectedDate();
    const isToday = isoDay(date) === isoDay(now), live = isToday && m === "now";
    const all = dayOptions(a, b, date);
    const time = m === "now" ? nowSec(now) / 60 : toMin($("wtime").value || "00:00");
    const list = m === "arrive" ? all.filter((o) => o.arr <= time).slice(-5) : all.filter((o) => o.dep >= time + walk());
    const lastDep = all.length ? all[all.length - 1].dep : null;

    swapHtml($("resT"), `${esc(a)} <span aria-hidden="true">→</span><span class="sr">${esc(t("toward"))}</span> ${esc(b)}`);
    const on = FAV.includes(`${a}|${b}`);
    $("star").setAttribute("aria-pressed", String(on));
    swapHtml($("star"), `${ic("star")}<span>${esc(t(on ? "fav.del" : "fav.add"))}</span>`);
    swapHtml($("share"), `${ic("share")}<span>${esc(t("share"))}</span>`);

    let html = `<div class="daybar"><button type="button" class="btn ghost sm" id="day-prev" data-day="-1"${isToday ? " disabled" : ""}>${esc(t("day.prev"))}</button><strong>${esc(longDate(date))}</strong><button type="button" class="btn ghost sm" id="day-next" data-day="1">${esc(t("day.next"))}</button></div>`;
    if (list.length) {
      // « arriver avant » : au plus 5, les plus utiles sont les derniers, on les montre tous
      const n = showAll || m === "arrive" ? list.length : 4;
      html += list.slice(0, n).map((o, i) => tripHtml(o, i, date, { live, last: o.dep === lastDep })).join("");
      if (list.length > n) html += `<button type="button" class="btn ghost" id="more-trips" data-more>${esc(t(list.length - n > 1 ? "more_trips" : "more_trip", { n: list.length - n }))}</button>`;
    } else {
      const next = E.nextServiceDay((d) => dayOptions(a, b, d), date, 75);
      if (!all.length && !next) html += emptyHtml(t("nodirect"), t("nodirect.sub"));
      else {
        if (!all.length) html += emptyHtml(t(isToday ? "no_bus_today" : "no_bus_day"), closedText(a, b, date));
        else if (m === "arrive") html += emptyHtml(t("none_before"), t("first_arrives", { h: fmt(all[0].arr) }));
        else html += emptyHtml(t(isToday ? "no_more" : "none_after"), t("last_left", { h: fmt(lastDep) }));
        if (next) html += `<h3 class="next">${esc(t("next_departures", { d: longDate(next.date, false) }))}</h3>` + next.runs.slice(0, 3).map((o, i) => tripHtml(o, i, next.date, { live: false })).join("");
      }
    }
    if (E.LINES.some((l, i) => l.service.schoolPeriodOnly && [a, b].some((s) => E.stopLines(s).includes(i))) && E.schoolDay(date) === null) html += `<p class="note">${esc(t("school_unknown"))}</p>`;
    const ad = activeAd(ctx.ADS, now);
    if (ad) html += adHtml(ad, t);
    if (swapHtml(out, html)) out.querySelectorAll(".trip").forEach((c) => expand(c, open.has(c.dataset.key)));
    paint(out, now);
  }
  function expand(card, on) {
    card.querySelector(".trip-h").setAttribute("aria-expanded", String(on));
    card.querySelector(".trip-d").hidden = !on;
  }
  // seuls les comptes à rebours changent d'une seconde à l'autre
  function paint(root, now) {
    const s = nowSec(now);
    root.querySelectorAll("[data-dep]").forEach((e) => setText(e, cdText(Math.ceil(e.dataset.dep * 60 - s))));
    root.querySelectorAll("[data-leave]").forEach((e) => {
      const w = e.dataset.leave * 60 - s - walk() * 60;
      setText(e, w <= 0 ? t("leave_now") : t("leave", { n: Math.ceil(w / 60) }));
    });
  }
  out.addEventListener("click", (e) => {
    const day = e.target.closest("[data-day]"), head = e.target.closest(".trip-h");
    if (day) changeDay(Number(day.dataset.day));
    else if (head) {
      const card = head.parentElement, on = !open.has(card.dataset.key);
      if (on) open.add(card.dataset.key); else open.delete(card.dataset.key);
      expand(card, on);
    } else if (e.target.closest("[data-more]")) {
      showAll = true; const before = out.querySelectorAll(".trip").length; renderResults();
      out.querySelectorAll(".trip-h")[before]?.focus();
    }
  });

  /* ---- favoris et récents ---- */
  const pairLabel = (a, b) => `${esc(a)} <span aria-hidden="true">→</span><span class="sr">${esc(t("toward"))}</span> ${esc(b)}`;
  function renderMine() {
    const now = parisNow(), date = today(), known = (k) => k.split("|").every((n) => names.includes(n));
    const favs = FAV.filter(known), recs = REC.filter((r) => known(r) && !FAV.includes(r));
    $("mine").hidden = !favs.length && !recs.length;
    swapHtml($("fav"), favs.map((k, i) => {
      const [a, b] = k.split("|"), o = dayOptions(a, b, date).find((x) => x.dep * 60 >= nowSec(now) + walk() * 60);
      const next = o ? `<span>${fmt(o.dep)} · <span data-dep="${o.dep}"></span></span>${o.legs.map((l) => badge(E.LINES[E.DIRS[l.di].line])).join("")}` : esc(t("no_more"));
      return `<div class="my"><button type="button" class="my-go" id="fav-${i}" data-k="${esc(k)}"><span class="my-n">${pairLabel(a, b)}</span><span class="my-x">${next}</span></button><button type="button" class="my-x-btn" id="favx-${i}" data-del="${esc(k)}" aria-label="${esc(t("fav.remove", { a, b }))}">${ic("x")}</button></div>`;
    }).join(""));
    paint($("fav"), now);
    $("recT").hidden = !recs.length;
    swapHtml($("rec"), recs.map((k, i) => `<button type="button" class="chip" id="rec-${i}" data-k="${esc(k)}">${pairLabel(...k.split("|"))}</button>`).join(""));
  }
  function toResults() {
    results.focus({ preventScroll: true });
    results.scrollIntoView({ behavior: S.calm ? "auto" : "smooth", block: "start" });
  }
  function setPair(a, b) {
    de.set(a); vers.set(b); setMode("now"); changed(false);
  }
  $("mine").addEventListener("click", (e) => {
    const del = e.target.closest("[data-del]"), go = e.target.closest("[data-k]");
    if (del) { FAV = FAV.filter((k) => k !== del.dataset.del); store.set("rtud.favoris", FAV); renderMine(); renderResults(); toast(t("fav.removed")); }
    else if (go) { setPair(...go.dataset.k.split("|")); toResults(); }
  });

  /* ---- actions ---- */
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    for (const f of [de, vers]) {
      const found = E.search(f.input.value).stops;
      const hit = f.value || names.find((n) => norm(n) === norm(f.input.value)) || (found.length === 1 && found[0]);
      if (hit) f.set(hit);
    }
    const bad = [de, vers].filter((f) => !f.value);
    bad.forEach((f) => f.input.setAttribute("aria-invalid", "true"));
    if (bad.length) { bad[0].input.focus(); msg.textContent = bad.map((f) => t(f === de ? "err.de" : "err.vers")).join(" "); return; }
    de.combo.close(); vers.combo.close(); changed();
    if (valid()) toResults();
  });
  $("swap").addEventListener("click", () => {
    const a = { v: de.value, x: de.input.value }, b = { v: vers.value, x: vers.input.value };
    de.set(b.v); vers.set(a.v); de.input.value = b.x; vers.input.value = a.x;
    changed();
  });
  $("star").addEventListener("click", () => {
    const k = `${de.value}|${vers.value}`, on = !FAV.includes(k);
    FAV = on ? [...FAV, k] : FAV.filter((x) => x !== k);
    store.set("rtud.favoris", FAV); renderMine(); renderResults(); toast(t(on ? "fav.added" : "fav.removed"));
  });
  $("share").addEventListener("click", async () => {
    const url = `${location.origin}${location.pathname}#t=${encodeURIComponent(de.value)}~${encodeURIComponent(vers.value)}`;
    try {
      if (navigator.share) await navigator.share({ title: `RTUD : ${de.value} → ${vers.value}`, url });
      else { await navigator.clipboard.writeText(url); toast(t("link.copied")); }
    } catch (err) {
      if (err.name !== "AbortError") prompt(t("link.prompt"), url);
    }
  });

  /* ---- arrêt le plus proche (seulement à la demande) ---- */
  $("geo").addEventListener("click", () => {
    const btn = $("geo"), say = (k) => { btn.removeAttribute("aria-busy"); msg.textContent = t(k); };
    if (!navigator.geolocation) return say("geo.unavailable");
    msg.textContent = ""; btn.setAttribute("aria-busy", "true");
    navigator.geolocation.getCurrentPosition(async (p) => {
      let near;
      try { near = E.nearestStops((await (await fetch("data/map.json")).json()).stations, p.coords.latitude, p.coords.longitude, 3); }
      catch { return say("geo.unavailable"); }
      if (!near.length || near[0].metres > FAR) return say("geo.far");
      btn.removeAttribute("aria-busy");
      de.input.focus();
      de.combo.show(near.map((x) => ({ ...stopItem(x.name, `${x.metres} m`) })), 0);
    }, (err) => say(err.code === 1 ? "geo.denied" : "geo.unavailable"), { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
  });

  const saved = store.get("rtud.trajet", null);
  if (saved) [de, vers].forEach((f, i) => { if (names.includes(saved[i])) f.set(saved[i]); });

  function update() { renderResults(); }
  return {
    openLink(a, b) {
      if (!names.includes(a) || !names.includes(b)) return;
      de.set(a); vers.set(b); setMode("now"); store.set("rtud.trajet", [a, b]); showAll = false; update(); toResults();
    },
    fill(which, name) {
      (which === "from" ? de : vers).set(name); setMode("now"); changed();
    },
    current: () => [de.value, vers.value],
    tick() { renderResults(); renderMine(); },
    refresh() { memo.clear(); if (mode() !== "now") fillDateTime(); msg.textContent = ""; renderResults(); renderMine(); },
  };
}
