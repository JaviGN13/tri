"""Language of retailer content (titles), with the same small local detector as web/js/data/language.js.

Counts function words and typical product words of each language. Only answers when the evidence is clear:
short titles full of model names and English tech words stay undecided (None). Keep both word lists in sync
(tests/test_language.py checks that they match).
"""
from __future__ import annotations

import re
import unicodedata

LANGS = {"es": "español", "en": "inglés", "it": "italiano", "pt": "portugués", "fr": "francés", "de": "alemán"}

WORDS = {
    "es": "de del la las el los con para sin y o en por camara camaras vigilancia seguridad exterior interior inalambrica "
          "inalambrico inteligente enchufe enchufes bombilla tira repetidor amplificador senal blanco negro unidades paquete "
          "deteccion vision nocturna giratoria bateria aspirador robot fregona alcance doble banda puertos "
          "que hasta cada todo toda mas tu tus su sus facil hogar",
    "en": "the and with for of to in camera cameras security outdoor indoor wireless plug plugs bulb strip extender range "
          "white black pack detection night vision battery vacuum cleaner mop dual band ports works compatible "
          "your you is are on from up all every more easy home",
    "it": "di del della delle dei degli la le il lo gli con per senza e o in telecamera telecamere videosorveglianza "
          "sicurezza esterno esterna interno interna intelligente presa prese lampadina striscia ripetitore segnale bianco nero "
          "rilevamento visione notturna batteria aspirapolvere lavapavimenti porte confezione "
          "che tuo tua tutto tutti ogni piu",
    "pt": "de do da dos das o os a as com para sem e ou em por camara cameras vigilancia seguranca inteligente tomada "
          "tomadas lampada repetidor sinal branco preto deteccao visao noturna bateria aspirador "
          "nao mais seu sua voce",
    "fr": "de du des la le les avec pour sans et ou en par camera cameras surveillance securite exterieure interieure "
          "intelligente prise prises ampoule ruban repeteur signal blanc noir detection vision nocturne batterie aspirateur "
          "votre vos est sont tout chaque",
    "de": "der die das den dem und mit fur ohne oder in von kamera uberwachungskamera sicherheit aussen innen intelligente "
          "steckdose steckdosen gluhbirne lampe repeater signal weiss schwarz erkennung nachtsicht akku staubsauger "
          "ihr ihre ist sind alle jede mehr einfach",
}
SETS = {k: set(v.split()) for k, v in WORDS.items()}
CHARS = {"es": "[ñ¿¡]", "pt": "[ãõç]", "de": "[äöüß]", "fr": "[èêàùç]", "it": "[ìò]"}


def _fold(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", s.lower()) if unicodedata.category(c) != "Mn")


def detect_language(text: str | None) -> str | None:
    """Language key of LANGS, or None when the evidence is too thin or two languages tie."""
    scores = {k: 0 for k in SETS}
    if not text:
        return None
    for k, rx in CHARS.items():
        if re.search(rx, text, re.I):
            scores[k] += 1
    # Codes with digits (6E, C200, 2.4G) are not words: splitting them would leave a loose "e" that reads as Italian.
    for t in (t for t in re.split(r"[^a-z0-9]+", _fold(text)) if t and not re.search(r"\d", t)):
        for k, words in SETS.items():
            if t in words:
                scores[k] += 1
    ranked = sorted(scores.items(), key=lambda kv: -kv[1])   # stable: same order as the JS version on ties
    top, best = ranked[0]
    second = ranked[1][1]
    if best < 2 or best == second:
        return "es" if scores["es"] > 0 and scores["es"] == best else None
    if top != "es" and best < scores["es"] + 2:
        return None
    return top


def is_foreign(text: str | None) -> bool:
    lang = detect_language(text)
    return lang is not None and lang != "es"
