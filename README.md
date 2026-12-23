# RTUD : les bus de Digne-les-Bains

Site statique, indépendant et non officiel. Aucune compilation, aucune dépendance à installer : le dossier se publie tel quel sur un hébergement HTTPS.

## Lancer et tester

```sh
python3 -m http.server 8000      # puis http://localhost:8000
node --test tests/*.test.mjs     # moteur d'horaires et intégrité des données
```

## Mettre à jour les données

| Fichier | Contenu |
|---|---|
| `data/network.json` | lignes, arrêts, horaires, tarifs, contacts |
| `data/school.json` | jours sans classe (ligne scolaire), jusqu'au 31 août 2027 |
| `data/alerts.json` | perturbations ; `niveau: "alerte"` s'affiche en haut de toutes les pages |
| `data/map.json` | arrêts et tracés de la carte (GTFS valable jusqu'au 31 décembre 2026) |
| `data/ads.json` | annonceurs réels uniquement |

Les fichiers de `data/` sont relus sur le réseau à chaque visite. Après une modification du code, du style ou de `index.html`, augmenter `VERSION` dans `sw.js`, sinon les visiteurs gardent l'ancienne version.

Renseigner `meta.contactErreurs` et `meta.contactPartenaires` dans `network.json` fait apparaître les boutons de contact.

## Fournisseurs de cartes

Les fonds de carte se règlent dans `data/map-config.json`. Changer de fournisseur demande aussi d'ajouter son adresse à `connect-src`, dans la balise `Content-Security-Policy` de `index.html`.

MapLibre GL JS 5.12.0 est dans `vendor/maplibre/`, les polices Bricolage Grotesque et Atkinson Hyperlegible Next dans `fonts/`, chacune avec sa licence.

## Organisation du code

`js/engine.js` calcule les trajets sans toucher à la page. Les correspondances à pied (300 m au plus, à vol d'oiseau) sont déduites des coordonnées de `data/map.json` ; les seuils sont en tête du fichier. `js/app.js` démarre le site et gère les pages. `js/map.js` gère la carte et son schéma de secours. `js/i18n.js` contient les textes français et anglais. `sw.js` gère le mode hors connexion.
