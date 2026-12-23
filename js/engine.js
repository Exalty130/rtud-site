// Moteur d'horaires RTUD : fonctions pures, sans accès à la page. Testable avec Node.
import { pad, norm, isoDay } from "./util.js";

const toMin = (x) => (x === null ? -1 : Number(x.slice(0, 2)) * 60 + Number(x.slice(3)));
const MIN_TRANSFER = 3; // minutes minimum pour changer de bus
const MAX_WALK = 300; // mètres à vol d'oiseau entre deux arrêts d'une correspondance à pied
const WALK_SPEED = 50; // mètres à vol d'oiseau par minute : environ 4 km/h, détours par les rues compris

function metres(lat1, lon1, lat2, lon2) {
  const rad = Math.PI / 180;
  const h = Math.sin((lat2 - lat1) * rad / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin((lon2 - lon1) * rad / 2) ** 2;
  return Math.round(2 * 6371000 * Math.asin(Math.sqrt(h)));
}

// stations : arrêts géolocalisés de data/map.json, pour les correspondances à pied (facultatif)
export function createEngine(net, school = null, stations = []) {
  const LINES = net.lines;
  const DIRS = net.directions.map((d) => ({
    name: d.name,
    line: LINES.findIndex((l) => l.id === d.line),
    fridayOnlyColumns: d.fridayOnlyColumns || [],
    rows: d.stops.map((s) => ({ n: s.name, t: s.times.map(toMin) })),
  }));

  // true = jour de classe, false = pas de classe, null = calendrier non couvert
  function schoolDay(date) {
    if (!school) return null;
    const s = isoDay(date);
    if (s < school.start || s > school.coverageEnd) return null;
    if (school.vacances.some(([a, b]) => s >= a && s <= b)) return false;
    if (school.joursSansClasse.includes(s)) return false;
    return true;
  }

  // null si la ligne circule ce jour-là, sinon { type: "weekday" | "date" | "school" }
  function closedReason(line, date) {
    const s = line.service;
    if (!s.weekdays.includes(date.getDay())) return { type: "weekday" };
    if (s.excludeDates.includes(`${pad(date.getMonth() + 1)}-${pad(date.getDate())}`)) return { type: "date" };
    if (s.schoolPeriodOnly && schoolDay(date) === false) return { type: "school" };
    return null;
  }

  function ok(t, date) {
    if (t.legs) return t.legs.every((l) => ok(l, date));
    const D = DIRS[t.di], line = LINES[D.line], w = date.getDay();
    if (closedReason(line, date)) return false;
    if (line.service.wednesdayMorningOnly && w === 3 && t.dep >= 720) return false;
    if (D.fridayOnlyColumns.includes(t.c) && w !== 5) return false;
    return true;
  }

  const runs = (tr, date) => tr.filter((t) => ok(t, date));
  const idxs = (rows, n) => rows.reduce((a, r, i) => (r.n === n ? a.concat(i) : a), []);

  function dest(di, c) {
    const rows = DIRS[di].rows, i = lastRow(rows, c);
    return i < 0 ? "" : rows[i].n.replace(" (sur demande)", "");
  }

  // Trajets directs de l'arrêt a vers l'arrêt b, toutes lignes confondues
  function trips(a, b) {
    const out = [];
    DIRS.forEach((D, di) => {
      const A = idxs(D.rows, a), B = idxs(D.rows, b);
      if (!A.length || !B.length) return;
      for (let c = 0; c < D.rows[0].t.length; c++) {
        let best = null;
        for (const f of A) for (const t of B) {
          if (t > f && D.rows[f].t[c] >= 0 && D.rows[t].t[c] >= 0 && (!best || t - f < best[1] - best[0])) best = [f, t];
        }
        if (best) out.push({ dep: D.rows[best[0]].t[c], arr: D.rows[best[1]].t[c], di, c, f: best[0], t: best[1] });
      }
    });
    return out.sort((p, q) => p.dep - q.dep);
  }

  // Dernière ligne desservie par la course c (-1 si aucune)
  function lastRow(rows, c) {
    for (let i = rows.length - 1; i >= 0; i--) if (rows[i].t[c] >= 0) return i;
    return -1;
  }

  // Passages à un arrêt d'une direction (terminus exclu : on ne peut pas y monter)
  function lineTrips(di, n) {
    const rows = DIRS[di].rows, rs = idxs(rows, n), out = [];
    for (let c = 0; c < rows[0].t.length; c++) {
      const f = rs.find((r) => rows[r].t[c] >= 0), t = lastRow(rows, c);
      if (f !== undefined && t > f) out.push({ dep: rows[f].t[c], arr: rows[t].t[c], di, c, f, t, term: true });
    }
    return out.sort((p, q) => p.dep - q.dep);
  }

  // Arrêts d'un tronçon, de la montée à la descente (les arrêts non desservis par la course sont omis)
  function legStops(trip) {
    const out = [];
    for (const r of DIRS[trip.di].rows.slice(trip.f, trip.t + 1)) {
      const time = r.t[trip.c], prev = out[out.length - 1];
      // certaines fiches répètent un arrêt à la même heure : une seule fois à l'écran
      if (time >= 0 && !(prev && prev.name === r.n && prev.time === time)) out.push({ name: r.n, time });
    }
    return out;
  }

  // Arrêts voisins à pied. Un nom peut couvrir plusieurs quais : on garde la distance la plus longue, pour ne pas promettre un bus raté.
  const near = new Map();
  for (const p of stations) for (const q of stations) for (const x of p.app || []) for (const y of q.app || []) {
    if (x === y) continue;
    if (!near.has(x)) near.set(x, new Map());
    near.get(x).set(y, Math.max(near.get(x).get(y) || 0, metres(p.lat, p.lon, q.lat, q.lon)));
  }
  near.forEach((m) => m.forEach((d, y) => { if (d > MAX_WALK) m.delete(y); }));

  // Couples de trajets avec une correspondance, au même arrêt ou à pied ; `usable` choisit les directions autorisées
  function joins(a, b, usable) {
    const after = new Set(), before = new Set(), out = [];
    DIRS.forEach((D, di) => {
      if (!usable(di)) return;
      const A = idxs(D.rows, a), B = idxs(D.rows, b);
      if (A.length) D.rows.slice(Math.min(...A) + 1).forEach((r) => after.add(r.n));
      if (B.length) D.rows.slice(0, Math.max(...B)).forEach((r) => before.add(r.n));
    });
    const second = new Map([...before].filter((y) => y !== a && y !== b).map((y) => [y, trips(y, b).filter((t) => usable(t.di))]));
    for (const x of after) {
      if (x === a || x === b) continue;
      const L1 = trips(a, x).filter((t) => usable(t.di));
      for (const [y, m] of [[x, 0], ...(near.get(x) || [])]) {
        if (!second.has(y)) continue;
        const change = MIN_TRANSFER + Math.ceil(m / WALK_SPEED);
        for (const t1 of L1) {
          let t2 = null;
          for (const t of second.get(y)) if (t.dep >= t1.arr + change && t.di !== t1.di && (!t2 || t.arr < t2.arr)) t2 = t;
          if (t2) out.push({ dep: t1.dep, arr: t2.arr, di: t1.di, c: t1.c, legs: [t1, t2], via: x, ...(y !== x && { foot: { to: y, metres: m } }) });
        }
      }
    }
    return out;
  }

  // Sans date : les lignes à horaires conditionnels sont exclues (elles dépendent du jour)
  const fixedLine = (di) => !LINES[DIRS[di].line].service.schoolPeriodOnly;
  const tcache = new Map();
  function transfers(a, b) {
    const key = a + "|" + b;
    if (tcache.has(key)) return tcache.get(key);
    const best = new Map();
    for (const j of joins(a, b, fixedLine)) {
      const k = j.di + ":" + j.c, cur = best.get(k);
      if (!cur || j.arr < cur.arr) best.set(k, j);
    }
    const out = [...best.values()].sort((p, q) => p.dep - q.dep);
    tcache.set(key, out);
    return out;
  }

  // Recherche d'itinéraire pour un jour donné : directs et une correspondance, sans les options dominées
  function plan(a, b, { date, time, mode = "depart", walk = 0 }) {
    if (a === b) return [];
    const arrive = mode === "arrive";
    const limit = time ?? (arrive ? Infinity : 0);
    const school = schoolDay(date) === true;
    const all = runs(trips(a, b), date).map((t) => ({ dep: t.dep, arr: t.arr, legs: [t], via: null, wait: 0 }))
      .concat(runs(joins(a, b, (di) => school || fixedLine(di)), date)
        .map((j) => ({ dep: j.dep, arr: j.arr, legs: j.legs, via: j.via, foot: j.foot, wait: j.legs[1].dep - j.legs[0].arr })))
      .filter((o) => (arrive ? o.arr <= limit : o.dep >= limit + walk));
    // du départ le plus tardif au plus tôt : une option ne reste que si elle arrive strictement avant les suivantes
    all.sort((p, q) => q.dep - p.dep || p.arr - q.arr || p.legs.length - q.legs.length || (p.foot?.metres || 0) - (q.foot?.metres || 0) || p.wait - q.wait);
    let min = Infinity;
    const out = all.filter((o) => { if (o.arr >= min) return false; min = o.arr; return true; })
      .map((o) => ({ ...o, duration: o.arr - o.dep })).reverse();
    return arrive ? out.slice(-5) : out;
  }

  // Premier jour après fromDate avec au moins une course ; `trips` : liste, ou fonction date => résultats
  function nextServiceDay(list, fromDate, maxDays = 60) {
    for (let k = 1; k <= maxDays; k++) {
      const date = new Date(fromDate.getFullYear(), fromDate.getMonth(), fromDate.getDate() + k);
      const found = typeof list === "function" ? list(date) : runs(list, date);
      if (found.length) return { date, runs: found };
    }
    return null;
  }

  // Colonnes d'une direction circulant ce jour-là, avec leur premier départ
  function dayColumns(di, date) {
    const rows = DIRS[di].rows;
    return rows[0].t.map((_, c) => ({ di, c, dep: rows.find((r) => r.t[c] >= 0)?.t[c] }))
      .filter((x) => x.dep !== undefined && ok(x, date))
      .sort((p, q) => p.dep - q.dep);
  }

  function timetable(di, date) {
    const columns = dayColumns(di, date).map((x) => x.c);
    return { columns, rows: DIRS[di].rows.map((r) => ({ name: r.n, times: columns.map((c) => (r.t[c] >= 0 ? r.t[c] : null)) })) };
  }

  function lineToday(lineIndex, date) {
    const deps = dirsOf(lineIndex).flatMap((di) => dayColumns(di, date).map((x) => x.dep));
    return {
      running: deps.length > 0, count: deps.length,
      first: deps.length ? Math.min(...deps) : null, last: deps.length ? Math.max(...deps) : null,
      reason: closedReason(LINES[lineIndex], date),
    };
  }

  const dirsOf = (l) => DIRS.map((D, i) => (D.line === l ? i : -1)).filter((i) => i >= 0);
  const stopsOf = (di) => [...new Set(DIRS[di].rows.map((r) => r.n))];
  const allStops = () => [...new Set(DIRS.flatMap((D) => D.rows.map((r) => r.n)))].sort((a, b) => a.localeCompare(b, "fr"));
  const lineMap = new Map();
  DIRS.forEach((D) => D.rows.forEach((r) => { if (!lineMap.has(r.n)) lineMap.set(r.n, new Set()); lineMap.get(r.n).add(D.line); }));
  const stopLines = (n) => [...(lineMap.get(n) || [])].sort();
  // un doublage porte la couleur de sa ligne et suit la même rue : il ne fait pas une correspondance
  const interchanges = () => [...lineMap.entries()].filter(([, s]) => new Set([...s].map((i) => LINES[i].color)).size > 1)
    .map(([name, s]) => ({ name, lines: [...s].sort() }))
    .sort((p, q) => q.lines.length - p.lines.length || p.name.localeCompare(q.name, "fr"));

  // Arrêts les plus proches ; `stations` vient de data/map.json (distance à vol d'oiseau)
  function nearestStops(stations, lat, lon, n = 3) {
    const best = new Map();
    for (const s of stations) {
      const m = metres(lat, lon, s.lat, s.lon);
      for (const name of s.app || []) if (lineMap.has(name) && !(best.get(name) <= m)) best.set(name, m);
    }
    return [...best].map(([name, m]) => ({ name, metres: m })).sort((p, q) => p.metres - q.metres).slice(0, n);
  }

  // Une faute au plus : lettre changée, ajoutée, oubliée ou deux lettres inversées
  function oneTypo(a, b) {
    if (Math.abs(a.length - b.length) > 1) return false;
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    const same = (x, y) => a.slice(x) === b.slice(y);
    return same(i + 1, i + 1) || same(i + 1, i) || same(i, i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && same(i + 2, i + 2));
  }

  // 0 exact, 1 début du nom, 2 début de mots, 3 ailleurs dans le nom, Infinity : ne correspond pas
  function rank(q, tokens, name) {
    if (name === q) return 0;
    if (name.startsWith(q)) return 1;
    const words = name.split(" ");
    if (tokens.every((k) => words.some((w) => w.startsWith(k)))) return 2;
    return tokens.every((k) => name.includes(k)) ? 3 : Infinity;
  }

  // Recherche d'arrêts et de lignes (sans accents, majuscules, traits d'union ni apostrophes)
  function search(q) {
    const n = norm(q), tokens = n.split(" ");
    if (!n) return { stops: [], lines: [] };
    const stopList = allStops().map((v) => ({ v, texts: [norm(v)] }));
    const lineList = LINES.map((l, v) => ({ v, id: norm(l.id), texts: [l.name, l.nameEn, l.description, l.descriptionEn].filter(Boolean).map(norm) }));
    const score = ({ id, texts }) => (id === n ? 0 : Math.min(...texts.map((x) => rank(n, tokens, x)),
      // mots répartis entre le nom et la description
      tokens.every((k) => texts.some((x) => x.includes(k))) ? 3 : Infinity));
    const typo = ({ texts }) => {
      const words = texts.join(" ").split(" ");
      return tokens.every((k) => words.some((w) => w.includes(k) || (k.length >= 4 && (oneTypo(k, w) || oneTypo(k, w.slice(0, k.length)))))) ? 4 : Infinity;
    };
    const pick = (list, fn) => list.map((x) => [fn(x), x.v]).filter(([r]) => r < Infinity).sort((p, r) => p[0] - r[0]).map(([, v]) => v);
    let stops = pick(stopList, score), lines = pick(lineList, score);
    if (!stops.length && !lines.length) { stops = pick(stopList, typo); lines = pick(lineList, typo); }
    return { stops: stops.slice(0, 8), lines };
  }

  return { LINES, DIRS, ok, runs, trips, lineTrips, legStops, transfers, plan, nextServiceDay, timetable, lineToday, nearestStops, dest, dirsOf, stopsOf, allStops, stopLines, interchanges, search, closedReason, schoolDay };
}
