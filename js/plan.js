// Plan du réseau : arrêts de correspondance et schéma des lignes (la carte est dans map.js).
import { esc, badge } from "./util.js";

export function renderPlan(el, ctx) {
  const { E, t, L, onPick } = ctx;
  el.innerHTML = "";
  const add = (tag, text, cls) => { const x = document.createElement(tag); if (text) x.textContent = text; if (cls) x.className = cls; el.appendChild(x); return x; };
  const badges = (ids) => ids.map((i) => badge(E.LINES[i])).join("");

  add("h3", t("plan.inter"));
  add("p", t("plan.inter.sub"), "mute");
  const ibox = add("div", "", "chips");
  E.interchanges().forEach((x) => {
    const b = document.createElement("button"); b.type = "button"; b.className = "chip";
    b.innerHTML = `${esc(x.name)} ${badges(x.lines)}`;
    b.addEventListener("click", () => onPick(x.name));
    ibox.appendChild(b);
  });

  E.LINES.forEach((ln, li) => {
    const d = add("details", "", "pl");
    const sm = document.createElement("summary");
    sm.innerHTML = `${badge(ln)}<b>${esc(L(ln, "name"))}</b><small>${esc(L(ln, "description"))}</small>`;
    d.appendChild(sm);
    E.dirsOf(li).forEach((di) => {
      const hd = document.createElement("div"); hd.className = "sub2"; hd.textContent = E.DIRS[di].name; d.appendChild(hd);
      const ol = document.createElement("ol"); ol.className = "track"; ol.style.setProperty("--c", ln.color);
      E.stopsOf(di).forEach((n) => {
        const item = document.createElement("li"), b = document.createElement("button");
        b.type = "button"; b.className = "ts";
        b.innerHTML = `<span class="ts-n">${esc(n)}</span><span class="ts-l">${badges(E.stopLines(n).filter((i) => i !== li))}</span>`;
        b.addEventListener("click", () => onPick(n, li, di));
        item.appendChild(b); ol.appendChild(item);
      });
      d.appendChild(ol);
    });
  });
}
