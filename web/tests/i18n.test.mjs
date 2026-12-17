// Run: node --test web/tests/
import { test } from "node:test";
import assert from "node:assert/strict";

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
globalThis.document = { documentElement: { lang: "es" } };
const { translate, setLang, getLang, LANGS } = await import("../js/core/i18n.js");
const { EXACT_ZH } = await import("../js/core/i18n-zh.js");
const { INDICATORS } = await import("../js/data/scoring.js");

test("the switch offers Spanish, English and Chinese", () => {
  assert.deepEqual(LANGS, ["es", "en", "zh"]);
});

test("Spanish leaves texts as they are", () => {
  setLang("es");
  assert.equal(translate("Tiendas"), "Tiendas");
});

test("Chinese translates exact phrases, patterns and indicators", () => {
  setLang("zh");
  assert.equal(getLang(), "zh");
  assert.equal(document.documentElement.lang, "zh-CN");
  assert.equal(translate("Tiendas"), "零售商");
  assert.equal(translate("  Precio  "), "  价格  ");
  assert.equal(translate("Página 2 de 5"), "第 2 页，共 5 页");
  assert.equal(translate("Surtido"), "品类覆盖");
  assert.equal(translate("Tiendas · TRI"), "零售商 · TRI");
  assert.equal(translate("Tapo C200"), "Tapo C200", "data stays as it is");
});

test("English still works", () => {
  setLang("en");
  assert.equal(translate("Tiendas"), "Retailers");
});

test("every Chinese phrase has an English one (same Spanish key)", async () => {
  const src = (await import("node:fs")).readFileSync(new URL("../js/core/i18n.js", import.meta.url), "utf8");
  setLang("en");
  const indicatorTexts = new Set(Object.values(INDICATORS).flatMap((i) => [i.label, i.how]));
  const missing = Object.keys(EXACT_ZH).filter((k) => translate(k) === k && !src.includes(JSON.stringify(k)) && !indicatorTexts.has(k));
  assert.deepEqual(missing, []);
});
