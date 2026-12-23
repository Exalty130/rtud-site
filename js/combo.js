// Champ avec liste de propositions (modèle ARIA « combobox »).
// items(texte) renvoie [{ html, ...données }] ; onPick reçoit l'élément choisi.
export function combo({ input, list, items, onPick, onType, onBlur, empty, onFocusQuery }) {
  let shown = [], active = -1;

  function close() {
    list.hidden = true; active = -1;
    input.setAttribute("aria-expanded", "false"); input.removeAttribute("aria-activedescendant");
  }
  function mark(i) {
    active = i;
    [...list.children].forEach((li, k) => { if (li.role === "option") li.setAttribute("aria-selected", String(k === i)); });
    const li = list.children[i];
    if (i >= 0 && li) { input.setAttribute("aria-activedescendant", li.id); li.scrollIntoView({ block: "nearest" }); }
    else input.removeAttribute("aria-activedescendant");
  }
  function show(next, first = -1) {
    shown = next;
    list.innerHTML = next.length
      ? next.map((x, i) => `<li class="opt" role="option" id="${list.id}-o${i}" aria-selected="false">${x.html}</li>`).join("")
      : `<li class="opt none" role="presentation"></li>`;
    if (!next.length) list.firstChild.textContent = empty();
    list.hidden = false; list.scrollTop = 0; input.setAttribute("aria-expanded", "true");
    mark(next.length ? first : -1);
  }
  const open = (q) => show(items(q), q.trim() ? 0 : -1);
  function pick(i) { const x = shown[i]; close(); if (x) onPick(x); }

  input.addEventListener("input", () => { onType?.(); open(input.value); });
  input.addEventListener("focus", () => { const q = onFocusQuery ? onFocusQuery() : input.value; if (q !== null) open(q); });
  input.addEventListener("click", () => { if (list.hidden) open(onFocusQuery ? onFocusQuery() ?? "" : input.value); });
  input.addEventListener("blur", () => { close(); onBlur?.(); });
  input.addEventListener("keydown", (e) => {
    const openNow = !list.hidden, n = shown.length;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!openNow) open(onFocusQuery ? onFocusQuery() ?? "" : input.value);
      else if (n) mark(e.key === "ArrowDown" ? (active + 1) % n : (active <= 0 ? n - 1 : active - 1));
    } else if (openNow && n && (e.key === "Home" || e.key === "End")) {
      e.preventDefault(); mark(e.key === "Home" ? 0 : n - 1);
    } else if (e.key === "Enter" && openNow && active >= 0) {
      e.preventDefault(); pick(active);
    } else if (e.key === "Escape") {
      e.preventDefault(); e.stopPropagation();
      if (openNow) close(); else if (input.value) { input.value = ""; onType?.(); }
    }
  });
  // mousedown : choisir avant que le champ perde le focus
  list.addEventListener("mousedown", (e) => {
    e.preventDefault();
    const li = e.target.closest('[role="option"]');
    if (li) pick([...list.children].indexOf(li));
  });
  return { show, close };
}
