import re
from pathlib import Path

from tri.core.language import WORDS, detect_language, is_foreign

JS = Path(__file__).resolve().parents[1] / "web" / "js" / "data" / "language.js"


def test_detects_clear_titles():
    assert detect_language("Telecamera di videosorveglianza WiFi esterna con visione notturna") == "it"
    assert detect_language("Outdoor Security Camera with Night Vision, works with Alexa") == "en"
    assert detect_language("Cámara de vigilancia WiFi exterior con visión nocturna") == "es"


def test_short_or_mixed_titles_are_not_flagged():
    assert detect_language("TP-Link Deco BE65 (3-pack)") is None
    assert not is_foreign("Tapo P110 Enchufe inteligente Smart Plug WiFi")
    assert not is_foreign(None)


def test_word_lists_match_the_web():
    js = JS.read_text(encoding="utf-8")
    block = js[js.index("const WORDS"):js.index("};", js.index("const WORDS"))]
    for lang, words in WORDS.items():
        m = re.search(lang + r':\s*((?:"[^"]*"\s*\+?\s*)+)', block)
        assert m, lang
        assert " ".join(re.findall(r'"([^"]*)"', m.group(1))).split() == words.split(), lang


def test_codes_with_digits_are_not_words():
    assert detect_language("Presa Wi-Fi 6E") is None
