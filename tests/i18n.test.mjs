import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DICT } from "../js/i18n.js";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("mêmes clés en français et en anglais, toutes les clés utilisées existent", () => {
  assert.deepEqual(Object.keys(DICT.en), Object.keys(DICT.fr));
  const js = readdirSync(new URL("../js", import.meta.url)).map((f) => read(`js/${f}`)).join("\n");
  const used = [...read("index.html").matchAll(/data-i18n(?:-ph|-aria)?="([^"]+)"/g), ...js.matchAll(/\b(?:t|say)\("([\w.]+)"[,)]/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(used)].filter((k) => !(k in DICT.fr)), []);
});

test("le texte français d'index.html est celui du dictionnaire", () => {
  for (const [, k, text] of read("index.html").matchAll(/data-i18n="([^"]+)">([^<]+)</g)) assert.equal(DICT.fr[k], text, k);
});

test("le précache du service worker ne liste que des fichiers présents", () => {
  const files = [...read("sw.js").split("self.addEventListener")[0].matchAll(/"((?:js|css|data|fonts|icons)\/[^"]+|index\.html|manifest\.webmanifest)"/g)].map((m) => m[1]);
  files.forEach((f) => read(f));
  for (const f of readdirSync(new URL("../js", import.meta.url))) assert.ok(files.includes(`js/${f}`), f);
});
