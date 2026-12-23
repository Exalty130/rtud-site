// RTUD Ads : choix et affichage de la publicité. Les annonceurs sont dans data/ads.json.
// Aucune statistique n'est comptée ici : un comptage fiable demande un serveur (étape suivante).
import { esc, isoDay } from "./util.js";

const safeUrl = (u) => (/^https:\/\//i.test(u) ? u : "#");

// now : heure de Paris (util.parisNow) ; les dates de campagne sont incluses
export function activeAd(ads, now, place = "horaires") {
  const day = isoDay(now);
  return ads.find((a) => a.actif && (a.emplacement || "horaires") === place && a.debut <= day && day <= a.fin) || null;
}

export function adHtml(ad, t) {
  return `<aside class="ad" aria-label="${esc(t("ad.tag"))}"><span class="adtag">${esc(t("ad.tag"))}</span>
<div class="adt">${esc(ad.nom)}</div><div class="ads">${esc(ad.message)}</div>
${ad.image ? `<img alt="" loading="lazy" src="${esc(safeUrl(ad.image))}">` : ""}
<a class="adbtn" target="_blank" rel="noopener sponsored" href="${esc(safeUrl(ad.lien))}">${esc(t("ad.more"))}</a></aside>`;
}

// Emplacement libre : présenté aux commerçants sur la page Infos seulement
export function adSlotHtml(t) {
  return `<aside class="ad" aria-label="${esc(t("ad.slot"))}"><span class="adtag">${esc(t("ad.slot"))}</span>
<div class="adt">${esc(t("ad.title"))}</div><div class="ads">${esc(t("ad.text"))}</div>
<details><summary>${esc(t("ad.more"))}</summary><div class="ads">${esc(t("ad.detail"))}</div></details></aside>`;
}
