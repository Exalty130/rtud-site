// Vue Horaires : choix de la ligne, du sens, de l'arrêt et du jour.
import { combo } from "./combo.js";
import { esc, norm, isoDay, parisNow, nowSec, pad, badge, lineVars, ic, store, swapHtml, setText } from "./util.js";
import { t, fmt, cdText, longDate, reasonText, L } from "./i18n.js";
import { activeAd, adHtml } from "./ads.js";

const $ = (id) => document.getElementById(id);
export const lineHash = (E, li, di, stop) => `#/lignes/${encodeURIComponent(E.LINES[li].id)}/${E.dirsOf(li).indexOf(di)}/${encodeURIComponent(stop)}`;
const toward = (name) => `${t("toward")} ${name.split(" → ")[1]}`;

export function createLines(ctx) {
  const { E, S } = ctx;
  let lsel = 0, dsel = E.dirsOf(0)[0], ssel = "Les Baumelles", day = null; // null = aujourd'hui
  const wide = matchMedia("(min-width: 900px)");
  let trkOpen = wide.matches;
  const fixStop = () => { const s = E.stopsOf(dsel); if (!s.includes(ssel)) ssel = s[0]; };

  const sv = store.get("rtud.ligne", null);
  if (sv && E.DIRS[sv[1]] && E.DIRS[sv[1]].line === sv[0]) [lsel, dsel, ssel] = sv;
  fixStop();

  const otherBadges = (n) => E.stopLines(n).filter((i) => i !== lsel).map((i) => badge(E.LINES[i])).join("");
  const today = () => { const n = parisNow(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); };
  const date = () => { if (!day) return today(); const [y, m, d] = day.split("-").map(Number); return new Date(y, m - 1, d); };

  function select(li, di, stop) {
    lsel = li; dsel = di; if (stop) ssel = stop; fixStop();
    store.set("rtud.ligne", [lsel, dsel, ssel]);
    if (location.hash.startsWith("#/lignes")) history.replaceState(null, "", lineHash(E, lsel, dsel, ssel));
    render();
  }

  function renderControls() {
    const line = E.LINES[lsel];
    swapHtml($("lcards"), E.LINES.map((ln, i) => `<button type="button" class="lc" id="lc-${i}" data-li="${i}" aria-pressed="${i === lsel}" style="${lineVars(ln)}">${badge(ln)}<span><b>${esc(L(ln, "name"))}</b><small>${esc(L(ln, "description"))}</small></span></button>`).join(""));
    setText($("linfo"), L(line, "info"));
    swapHtml($("ldirs"), E.dirsOf(lsel).map((i) => `<button type="button" class="dir" id="dir-${i}" data-di="${i}" aria-pressed="${i === dsel}">${esc(toward(E.DIRS[i].name))}</button>`).join(""));
    const stops = E.stopsOf(dsel);
    const trackChanged = swapHtml($("track"), `<details class="trk"><summary id="trk-sum"><span>${esc(t("track.title"))}</span>${ic("chev")}</summary>
<ol class="track" style="--c:${esc(line.color)}">${stops.map((n, i) => `<li><button type="button" class="ts" id="ts-${i}" data-n="${esc(n)}"${n === ssel ? ' aria-current="true"' : ""}><span class="ts-n">${esc(n)}</span><span class="ts-l">${otherBadges(n)}</span></button></li>`).join("")}</ol></details>`);
    if (trackChanged) {
      const d = $("track").firstElementChild;
      d.open = trkOpen;
      d.addEventListener("toggle", () => { trkOpen = d.open; });
    }
    swapHtml($("lstop"), stops.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join(""));
    $("lstop").value = ssel;
    setText($("lstopT"), ssel);
    setText($("lstopS"), `${L(line, "name")} ${toward(E.DIRS[dsel].name)}`);
    $("lday").min = isoDay(today()); $("lday").value = isoDay(date());
  }

  const nextCard = (x, i, extra = "") => `<div class="nx${i === 0 ? " first" : ""}"><b>${fmt(x.dep)}</b>${extra}</div>`;

  function renderTimes() {
    const now = parisNow(), d = date(), s = nowSec(now), walk = Number(S.walk) || 0;
    const isToday = isoDay(d) === isoDay(now), trips = E.lineTrips(dsel, ssel), runs = E.runs(trips, d);
    const up = isToday ? runs.filter((x) => x.dep * 60 >= s + walk * 60) : runs;
    let html = "";
    if (!trips.length) html = `<p class="msg">${esc(t("no_trip"))}</p>`;
    else {
      if (up.length && isToday) {
        html += `<div class="next3">${up.slice(0, 3).map((x, i) => nextCard(x, i, `<span class="cd" data-dep="${x.dep}"></span><small>${x === runs[runs.length - 1] ? esc(t("last")) : ""}</small>${walk ? `<small data-leave="${x.dep}"></small>` : ""}`)).join("")}</div>`;
      } else if (!up.length) {
        const reason = E.closedReason(E.LINES[lsel], d);
        const title = runs.length ? t("no_more") : t(isToday ? "no_bus_today" : "no_bus_day");
        const sub = runs.length ? "" : reason ? reasonText(reason, d) : "";
        html += `<div class="empty">${ic("bus")}<p><b>${esc(title)}</b>${sub ? `<br>${esc(sub)}` : ""}</p></div>`;
        const nx = E.nextServiceDay(trips, d, 75);
        if (nx) html += `<h3 class="next">${esc(t("next_departures", { d: longDate(nx.date, false) }))}</h3><div class="next3">${nx.runs.slice(0, 3).map((x, i) => nextCard(x, i)).join("")}</div>`;
      }
      if (runs.length) {
        const nxt = isToday ? up[0] : null, hours = new Map();
        runs.forEach((x) => { const h = Math.floor(x.dep / 60); if (!hours.has(h)) hours.set(h, []); hours.get(h).push(x); });
        html += `<table class="hours"><caption class="sr">${esc(t("hours.caption", { s: ssel, d: longDate(d, false) }))}</caption><tbody>${[...hours].map(([h, list]) =>
          `<tr><th scope="row">${pad(h)}h</th><td>${list.map((x) => `<span class="mn${x === nxt ? " nxt" : isToday && x.dep * 60 < s ? " past" : ""}">${pad(x.dep % 60)}</span>`).join("")}</td></tr>`).join("")}</tbody></table>`;
      }
    }
    if (E.LINES[lsel].service.schoolPeriodOnly && E.schoolDay(d) === null) html += `<p class="note">${esc(t("school_unknown"))}</p>`;
    const ad = activeAd(ctx.ADS, now);
    if (ad) html += adHtml(ad, t);
    swapHtml($("outL"), html);
    $("outL").querySelectorAll("[data-dep]").forEach((e) => setText(e, cdText(Math.ceil(e.dataset.dep * 60 - s))));
    $("outL").querySelectorAll("[data-leave]").forEach((e) => {
      const w = e.dataset.leave * 60 - s - walk * 60;
      setText(e, w <= 0 ? t("leave_now") : t("leave", { n: Math.ceil(w / 60) }));
    });
  }

  function renderFull() {
    if (!$("full").open) return;
    const tt = E.timetable(dsel, date()), caption = `${L(E.LINES[lsel], "name")} ${toward(E.DIRS[dsel].name)}, ${longDate(date(), false)}`;
    swapHtml($("fullBody"), !tt.columns.length ? `<p class="msg">${esc(t("no_bus_day"))}</p>`
      : `<p><b>${esc(caption)}</b></p><div class="tt-wrap" tabindex="0" role="region" aria-label="${esc(caption)}"><table class="tt"><thead><tr><th scope="col">${esc(t("stop.label"))}</th>${tt.columns.map((_, i) => `<th scope="col"><span class="sr">${esc(t("run"))} </span>${i + 1}</th>`).join("")}</tr></thead>
<tbody>${tt.rows.filter((r) => r.times.some((x) => x !== null)).map((r) => `<tr><th scope="row">${esc(r.name)}</th>${r.times.map((x) => `<td>${x === null ? "–" : fmt(x)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
<button type="button" class="btn ghost" id="print" data-print>${esc(t("print"))}</button>`);
  }

  function render() { renderControls(); renderTimes(); renderFull(); }

  /* ---- recherche d'arrêt ou de ligne ---- */
  const q = $("q");
  combo({
    input: q, list: $("q-list"), empty: () => t("search.none"),
    items: (text) => {
      if (!norm(text)) return [];
      const r = E.search(text);
      return [...r.lines.map((li) => ({ li, html: `<span class="on">${esc(L(E.LINES[li], "name"))}</span><span class="ol">${badge(E.LINES[li])}</span>` })),
        ...r.stops.map((stop) => ({ stop, html: `<span class="on">${esc(stop)}</span><span class="ol">${E.stopLines(stop).map((i) => badge(E.LINES[i])).join("")}</span>` }))];
    },
    onFocusQuery: () => (norm(q.value) ? q.value : null),
    onPick: (x) => {
      q.value = "";
      if (x.stop) api.pickStop(x.stop); else select(x.li, E.dirsOf(x.li)[0]);
    },
  });
  $("lcards").addEventListener("click", (e) => { const b = e.target.closest("[data-li]"); if (b) select(Number(b.dataset.li), E.dirsOf(Number(b.dataset.li))[0]); });
  $("ldirs").addEventListener("click", (e) => { const b = e.target.closest("[data-di]"); if (b) select(lsel, Number(b.dataset.di)); });
  $("track").addEventListener("click", (e) => { const b = e.target.closest("[data-n]"); if (b) select(lsel, dsel, b.dataset.n); });
  $("lstop").addEventListener("change", () => select(lsel, dsel, $("lstop").value));
  $("lday").addEventListener("change", () => { const v = $("lday").value; day = v && v > isoDay(today()) ? v : null; render(); });
  $("full").addEventListener("toggle", renderFull);
  $("fullBody").addEventListener("click", (e) => { if (e.target.closest("[data-print]")) window.print(); });
  wide.addEventListener("change", () => { trkOpen = wide.matches; const d = $("track").firstElementChild; if (d) d.open = trkOpen; });

  const api = {
    pickStop(n, li, di) {
      if (di == null) {
        const cand = E.DIRS.map((_, i) => i).filter((i) => E.stopsOf(i).includes(n));
        di = cand.find((i) => E.DIRS[i].line === lsel) ?? cand[0];
      }
      if (di == null) return;
      ctx.nav(lineHash(E, E.DIRS[di].line, di, n));
    },
    // #/lignes/<ligne>/<sens>/<arrêt>
    openHash([id, k, stop]) {
      const li = E.LINES.findIndex((l) => l.id === id);
      if (li >= 0) {
        const di = E.dirsOf(li)[Number(k)] ?? E.dirsOf(li)[0];
        lsel = li; dsel = di; if (stop) ssel = stop; fixStop();
        store.set("rtud.ligne", [lsel, dsel, ssel]);
      }
      render();
    },
    current: () => ({ dir: E.DIRS[dsel].name, stop: ssel }),
    tick: renderTimes,
    refresh: render,
  };
  return api;
}
