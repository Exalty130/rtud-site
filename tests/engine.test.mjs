// node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { createEngine } from "../js/engine.js";
import { esc, norm, onColor, parisNow, isoDay, store } from "../js/util.js";

const load = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url)));
const net = load("network.json"), school = load("school.json"), map = load("map.json");
const E = createEngine(net, school);
const names = E.allStops();
const d = (y, m, day) => new Date(y, m - 1, day);
const MON = d(2026, 12, 14), WED = d(2026, 12, 16), FRI = d(2026, 12, 18), SUN = d(2026, 12, 13);
const XMAS = d(2026, 12, 25), HOLIDAY = d(2026, 12, 23);
const S1 = E.LINES.findIndex((l) => l.id === "S1");
const min = (x) => (x === null ? -1 : Number(x.slice(0, 2)) * 60 + Number(x.slice(3)));

// lecture brute des données, indépendante du moteur : le tronçon doit exister tel quel
function rawLeg(leg, a, b) {
  const rows = net.directions[leg.di].stops;
  assert.equal(rows[leg.f].name, a);
  assert.equal(rows[leg.t].name, b);
  assert.ok(leg.f < leg.t);
  assert.equal(min(rows[leg.f].times[leg.c]), leg.dep);
  assert.equal(min(rows[leg.t].times[leg.c]), leg.arr);
}
function checkOption(o, a, b, date) {
  assert.ok(Array.isArray(o.legs) && o.legs.length >= 1 && o.legs.length <= 2);
  assert.equal(o.duration, o.arr - o.dep);
  assert.equal(o.dep, o.legs[0].dep);
  assert.equal(o.arr, o.legs.at(-1).arr);
  o.legs.forEach((l) => assert.ok(E.ok(l, date), "tronçon non valide ce jour"));
  if (o.legs.length === 1) { assert.equal(o.via, null); assert.equal(o.wait, 0); rawLeg(o.legs[0], a, b); return; }
  rawLeg(o.legs[0], a, o.via); rawLeg(o.legs[1], o.via, b);
  assert.equal(o.wait, o.legs[1].dep - o.legs[0].arr);
  assert.ok(o.wait >= 3);
}

test("intégrité des données", () => {
  for (const D of net.directions) {
    const n = D.stops[0].times.length;
    for (const s of D.stops) assert.equal(s.times.length, n, `${D.name} ${s.name}`);
    for (let c = 0; c < n; c++) {
      const t = D.stops.map((s) => min(s.times[c])).filter((x) => x >= 0);
      assert.deepEqual(t, [...t].sort((p, q) => p - q), `${D.name} colonne ${c}`);
    }
  }
  for (const s of map.stations) for (const a of s.app) assert.ok(names.includes(a), `arrêt inconnu ${a}`);
  for (const x of Object.values(map.dirs)) if (x.app) assert.ok(net.directions.some((D) => D.name === x.app), x.app);
});

test("dimanche et 25 décembre : aucune course", () => {
  for (const date of [SUN, XMAS]) {
    E.LINES.forEach((_, i) => assert.equal(E.lineToday(i, date).running, false));
    assert.deepEqual(E.plan("Les Augiers", "Les Truyas", { date }), []);
  }
  assert.deepEqual(E.lineToday(0, XMAS), { running: false, count: 0, first: null, last: null, reason: { type: "date" } });
  assert.equal(E.lineToday(0, SUN).reason.type, "weekday");
  assert.equal(isoDay(E.nextServiceDay(E.trips("Les Augiers", "Les Truyas"), d(2026, 12, 24)).date), "2026-12-26");
});

test("colonnes du vendredi, mercredi après-midi, vacances", () => {
  const di = E.dirsOf(S1)[0];
  assert.deepEqual(E.timetable(di, MON).columns, [0, 1]);
  assert.deepEqual(E.timetable(di, FRI).columns, [0, 1, 2, 3]);
  assert.deepEqual(E.timetable(di, WED).columns, [0]);
  assert.deepEqual(E.timetable(di, HOLIDAY).columns, []);
  assert.equal(E.lineToday(S1, HOLIDAY).reason.type, "school");
  assert.equal(E.lineToday(S1, WED).count, 2);
  assert.ok(E.lineToday(S1, WED).last < 720);
});

test("nextServiceDay traverse les vacances", () => {
  const tr = E.lineTrips(E.dirsOf(S1)[0], "Les Augiers");
  const nx = E.nextServiceDay(tr, HOLIDAY);
  assert.equal(isoDay(nx.date), "2027-01-04");
  assert.equal(nx.runs.length, 2);
  assert.equal(E.nextServiceDay(tr, HOLIDAY, 7), null);
  assert.equal(E.nextServiceDay([], MON), null);
  assert.equal(isoDay(E.nextServiceDay((date) => E.plan("Les Augiers", "Les Truyas", { date }), XMAS).date), "2026-12-26");
});

test("plan : options exactes d'après les données brutes, sans option dominée", () => {
  let transfers = 0;
  for (const date of [MON, FRI, HOLIDAY]) for (const a of names) for (const b of names) {
    const opts = E.plan(a, b, { date });
    if (a === b) { assert.deepEqual(opts, []); continue; }
    for (const o of opts) { checkOption(o, a, b, date); if (o.legs.length > 1) transfers++; }
    for (let i = 1; i < opts.length; i++) assert.ok(opts[i].dep > opts[i - 1].dep && opts[i].arr > opts[i - 1].arr, `${a} > ${b}`);
    // tout direct du jour est soit présent, soit dominé
    for (const t of E.runs(E.trips(a, b), date)) assert.ok(opts.some((o) => o.dep >= t.dep && o.arr <= t.arr));
  }
  assert.ok(transfers > 0);
});

test("plan : ligne scolaire en correspondance seulement les jours de classe confirmés", () => {
  const usesS1 = (e, date) => names.some((a) => names.some((b) => e.plan(a, b, { date }).some((o) => o.legs.length > 1 && o.legs.some((l) => e.DIRS[l.di].line === S1))));
  assert.ok(usesS1(E, MON));
  assert.ok(!usesS1(E, HOLIDAY));
  assert.ok(!usesS1(createEngine(net, null), MON));
});

test("plan : partir après / arriver avant", () => {
  const a = "Les Augiers", b = "Les Truyas", all = E.plan(a, b, { date: MON });
  const dep = E.plan(a, b, { date: MON, time: 480, walk: 10 });
  assert.deepEqual(dep, all.filter((o) => o.dep >= 490));
  const arr = E.plan(a, b, { date: MON, time: 1020, mode: "arrive" });
  assert.equal(arr.length, 5);
  assert.deepEqual(arr, all.filter((o) => o.arr <= 1020).slice(-5));
});

test("arrêts répétés dans une boucle et legStops", () => {
  const di = E.DIRS.findIndex((D) => D.name === "Mairie de Gaubert → Hôtel de Ville");
  const loop = E.trips("Grand Justin", "Base de loisirs").find((t) => t.di === di && t.c === 0);
  assert.equal(loop.dep, min("07:30")); // second passage : le plus court
  assert.deepEqual(E.legStops(loop).map((s) => s.name), ["Grand Justin", "Base de loisirs"]);
  const l2 = E.DIRS.findIndex((D) => D.name === "Les Thermes → Champourcin");
  const s = E.legStops(E.lineTrips(l2, "Les Thermes")[0]).map((x) => x.name);
  assert.equal(s.filter((n) => n === "Charles de Gaulle").length, 1);
  assert.equal(s.at(-1), "Champourcin");
  for (const x of E.legStops(E.lineTrips(l2, "Les Thermes")[3])) assert.ok(x.time >= 0);
});

test("timetable : ordre chronologique, null pour les arrêts non desservis", () => {
  E.DIRS.forEach((_, di) => {
    const t = E.timetable(di, FRI);
    const first = t.columns.map((_, i) => t.rows.find((r) => r.times[i] !== null).times[i]);
    assert.deepEqual(first, [...first].sort((p, q) => p - q));
    for (const r of t.rows) assert.ok(r.times.every((x) => x === null || x >= 0) && r.times.length === t.columns.length);
  });
});

test("recherche : accents, traits d'union, apostrophes, fautes, classement", () => {
  const first = (q) => E.search(q).stops[0];
  assert.equal(first("pierre gilles de gennes"), "Pierre-Gilles de Gennes");
  assert.equal(first("SEBE"), "La Sèbe");
  assert.equal(first("rue de l'avenir"), "Rue de l’Avenir");
  assert.equal(first("sacre coeur"), "Sacré Cœur");
  assert.equal(first("benoit st"), undefined);
  assert.equal(first("benoit saint"), "Saint-Benoît");
  assert.equal(first("gare routiere"), "Gare Routière");
  assert.equal(first("tampniet"), "Tampinet");
  assert.equal(first("baumeles"), "Les Baumelles");
  assert.equal(E.search("ligne 1").lines[0], 0);
  assert.equal(E.search("line 1").lines[0], 0);
  assert.equal(E.search("s1").lines[0], S1);
  assert.deepEqual(E.search("  - "), { stops: [], lines: [] });
  assert.deepEqual(E.search("zzzzzz"), { stops: [], lines: [] });
});

test("nearestStops", () => {
  const st = map.stations.find((s) => s.app.includes("Gare Routière"));
  const near = E.nearestStops(map.stations, st.lat, st.lon, 4);
  assert.deepEqual(near[0], { name: "Gare Routière", metres: 0 });
  assert.equal(new Set(near.map((x) => x.name)).size, 4);
  assert.ok(near.every((x, i) => names.includes(x.name) && (!i || x.metres >= near[i - 1].metres)));
  const m = E.nearestStops([{ lat: 44.001, lon: 6, app: ["Tampinet", "inconnu"] }], 44, 6, 5);
  assert.deepEqual(m, [{ name: "Tampinet", metres: 111 }]);
});

test("util", () => {
  assert.equal(esc(`<a b='c'>"&`), "&lt;a b=&#39;c&#39;&gt;&quot;&amp;");
  assert.equal(norm("  L’Arrêt-du.Cœur "), "l arret du coeur");
  assert.equal(onColor("#0c70b7"), "#fff");
  assert.equal(onColor("#f47922"), "#10231a");
  const p = parisNow(new Date("2026-07-01T22:30:15Z"));
  assert.deepEqual([isoDay(p), p.getHours(), p.getMinutes(), p.getSeconds()], ["2026-07-02", 0, 30, 15]);
});

test("correspondance à pied : arrêts voisins, marge suffisante, jamais préférée à égalité", () => {
  const W = createEngine(net, school, map.stations);
  const list = W.plan("Les Augiers", "Les Thermes", { date: WED });
  assert.ok(list.length && list.some((o) => o.foot));
  for (const o of list.filter((x) => x.foot)) {
    assert.ok(o.foot.metres <= 300);
    assert.ok(o.legs[1].dep - o.legs[0].arr >= 3 + o.foot.metres / 50);
    assert.equal(W.DIRS[o.legs[1].di].rows[o.legs[1].f].n, o.foot.to);
  }
  // sans coordonnées, comportement inchangé
  assert.equal(E.plan("Les Augiers", "Les Thermes", { date: WED }).length, 0);
  // un bus à pied n'est ajouté que s'il fait partir plus tard ou arriver plus tôt
  for (const o of E.plan("Gare Routière", "Les Thermes", { date: WED })) assert.ok(W.plan("Gare Routière", "Les Thermes", { date: WED }).some((w) => w.dep >= o.dep && w.arr <= o.arr));
});

test("correspondances du plan : jamais une ligne avec son seul doublage", () => {
  const list = E.interchanges();
  assert.ok(list.length && list.every((x) => new Set(x.lines.map((i) => E.LINES[i].color)).size > 1));
});

test("stockage abîmé : valeur par défaut", () => {
  const read = (raw, d) => { globalThis.localStorage = { getItem: () => raw }; return store.get("k", d); };
  for (const raw of ["5", "{}", '"x"', "null", "{oups"]) assert.deepEqual(read(raw, []), []);
  assert.deepEqual(read('["a|b"]', []), ["a|b"]);
  assert.deepEqual(read("[1]", null), [1]);
  delete globalThis.localStorage;
});

const V7 = process.env.V7_DIR || "";
test("comparaison v7 : trips, lineTrips, runs identiques ; transfers jamais moins bons", { skip: !V7 || !existsSync(`${V7}/js/engine.js`) }, async () => {
  const old = (await import(`${V7}/js/engine.js`)).createEngine(net, school);
  const bare = (list) => JSON.parse(JSON.stringify(list, (k, v) => (k === "f" || (k === "t" && typeof v === "number") ? undefined : v)));
  let better = 0;
  for (const a of names) {
    E.DIRS.forEach((_, di) => assert.deepEqual(bare(E.lineTrips(di, a)), old.lineTrips(di, a), `${di} ${a}`));
    for (const b of names) {
      assert.deepEqual(bare(E.trips(a, b)), old.trips(a, b), `${a} > ${b}`);
      // v7 prenait le premier bus au départ, pas le premier arrivé (une course courte en double une autre)
      const now = bare(E.transfers(a, b)), then = old.transfers(a, b);
      assert.equal(now.length, then.length, `corresp. ${a} > ${b}`);
      now.forEach((j, i) => {
        assert.deepEqual([j.di, j.c, j.dep], [then[i].di, then[i].c, then[i].dep]);
        assert.ok(j.arr <= then[i].arr);
        if (j.arr < then[i].arr) better++; else assert.deepEqual(j, then[i]);
      });
      for (const date of [WED, FRI, HOLIDAY]) assert.deepEqual(bare(E.runs(E.trips(a, b), date)), old.runs(old.trips(a, b), date));
    }
  }
  assert.ok(better > 0);
});
