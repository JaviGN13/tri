// Run: node --test web/tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { detectLanguage, isForeign } from "../js/data/language.js";

test("clear titles get their language", () => {
  assert.equal(detectLanguage("Telecamera di videosorveglianza WiFi esterna con visione notturna").lang, "it");
  assert.equal(detectLanguage("Outdoor Security Camera with Night Vision, works with Alexa").lang, "en");
  assert.equal(detectLanguage("Cámara de vigilancia WiFi exterior con visión nocturna").lang, "es");
  assert.equal(detectLanguage("Überwachungskamera für außen mit Nachtsicht").lang, "de");
});

test("short or mixed titles stay undecided and are never flagged", () => {
  assert.equal(detectLanguage("TP-Link Deco BE65 (3-pack)").lang, null);
  assert.equal(isForeign("Tapo C230 Smart Wi-Fi 2K"), false);
  assert.equal(isForeign("Tapo P110 Enchufe inteligente Smart Plug WiFi"), false);
  assert.equal(isForeign(""), false);
});

test("codes with digits are not words", () => {
  assert.equal(detectLanguage("Router Wi-Fi 6E 2.4G 5E").scores.it, 0);
});
