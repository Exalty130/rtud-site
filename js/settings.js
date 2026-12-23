// Réglages d'accessibilité et d'affichage, mémorisés sur le téléphone.
const KEY = "rtud.reglages";
const SIZES = { 1: 1, 2: 1.15, 3: 1.3 };
const mq = (q) => (typeof matchMedia === "function" ? matchMedia(q) : { matches: false, addEventListener() {} });

export function loadSettings() {
  const d = {
    lang: (navigator.language || "fr").toLowerCase().startsWith("en") ? "en" : "fr",
    theme: "auto", size: 1, contrast: false, calm: mq("(prefers-reduced-motion: reduce)").matches, read: false, walk: 0,
  };
  try { return { ...d, ...JSON.parse(localStorage.getItem(KEY)) }; } catch { return d; }
}
export function saveSettings(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* stockage indisponible */ } }
// seulement nos clés : d'autres applis peuvent partager le même domaine
export function clearSettings() { try { Object.keys(localStorage).filter((k) => k.startsWith("rtud.")).forEach((k) => localStorage.removeItem(k)); } catch { /* rien */ } }

export function applyLook(s) {
  const r = document.documentElement;
  const eff = s.theme === "auto" ? (mq("(prefers-color-scheme: dark)").matches ? "dark" : "light") : s.theme;
  r.setAttribute("data-eff", eff);
  r.style.setProperty("--z", String(SIZES[s.size] || 1));
  r.classList.toggle("hc", !!s.contrast);
  r.classList.toggle("calm", !!s.calm);
  r.classList.toggle("read", !!s.read);
}
export function watchSystemTheme(cb) { mq("(prefers-color-scheme: dark)").addEventListener("change", cb); }
