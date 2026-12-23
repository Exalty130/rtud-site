// Petites fonctions partagées (sans accès à la page).
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const pad = (n) => String(n).padStart(2, "0");
// œ n'est pas décomposé par NFD : sans ce remplacement « coeur » ne trouverait pas « Cœur »
export const norm = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/œ/g, "oe")
  .replace(/[-–—'’./()\s]+/g, " ").trim();
export const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const lum = (hex) => [1, 3, 5].reduce((sum, i, k) => {
  const v = parseInt(hex.slice(i, i + 2), 16) / 255;
  return sum + [0.2126, 0.7152, 0.0722][k] * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
}, 0);
const contrast = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
export const onColor = (hex) => (contrast(hex, "#ffffff") >= contrast(hex, "#10231a") ? "#fff" : "#10231a");

// Les horaires sont ceux de Digne : on lit l'heure de Paris, quel que soit le fuseau de l'appareil.
const paris = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
export function parisNow(now = new Date()) {
  const p = Object.fromEntries(paris.formatToParts(now).map((x) => [x.type, Number(x.value)]));
  return new Date(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}

/* ---- Partagé par les vues ---- */
export const toMin = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
export const nowSec = (d) => d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds();
export const lineVars = (line) => `--c:${esc(line.color)};--on:${onColor(line.color)}`;
export const badge = (line, cls = "") => `<span class="lb${cls ? " " + cls : ""}" style="${lineVars(line)}">${esc(line.id)}</span>`;
export const ic = (name) => `<svg class="ic" aria-hidden="true"><use href="#i-${name}"/></svg>`;
export const store = {
  // une valeur abîmée ou d'un autre type que la valeur par défaut est ignorée : elle ne doit pas bloquer le site
  get(k, d) {
    try {
      const v = JSON.parse(localStorage.getItem(k)) ?? d;
      return d === null || (typeof v === typeof d && Array.isArray(v) === Array.isArray(d)) ? v : d;
    } catch { return d; }
  },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* stockage indisponible */ } },
};

// Ne remplace le contenu que s'il change, et rend le focus à l'élément équivalent (même id) : le rendu chaque seconde ne doit rien voler
export function swapHtml(el, html) {
  if (el._h === html) return false;
  const id = el.contains(document.activeElement) ? document.activeElement.id : null;
  el.innerHTML = html; el._h = html;
  if (id !== null) (document.getElementById(id) || el.closest("[tabindex]"))?.focus({ preventScroll: true });
  return true;
}
export const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };

let toastTimer;
export function toast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg; el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 3000);
}
