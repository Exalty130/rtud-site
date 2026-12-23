// Thème appliqué avant le premier affichage, pour éviter un flash clair quand le thème sombre est choisi.
(function () {
  var s = {};
  try { s = JSON.parse(localStorage.getItem("rtud.reglages")) || {}; } catch (e) { /* stockage indisponible */ }
  var dark = s.theme === "dark" || (s.theme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.setAttribute("data-eff", dark ? "dark" : "light");
})();
