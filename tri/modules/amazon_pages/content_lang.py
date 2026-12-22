"""Language of the A+ content, Brand Story and gallery images of an Amazon.es page (ES or another language).

What is checked, per block:
- Text blocks: the visible text of each A+ / Brand Story module (headings, paragraphs, comparison tables).
- Images: the text printed on each picture, read with OCR on the same computer (Windows' built-in OCR, or
  RapidOCR elsewhere; no external service). Without OCR an A+ / Brand Story image falls back to its alt text and
  a gallery image stays unchecked.

Each text or image gets a language with tri/core/language.py (same detector as product titles), which only
answers when the evidence is clear. A block is then:
  es       every decided item is Spanish
  <lang>   only other-language items (e.g. en)
  mixed    Spanish and another language
  unknown  nothing decidable (pictures without text, short claims full of model names...)
The items in another language are kept (URL, language, a text sample) so the page can be fixed.

OCR results are cached by image id (Amazon gives a changed picture a new id), so an image is read only once.
"""
from __future__ import annotations

import json
import logging
import os
import random
import re
import subprocess
import sys
import tempfile
import time
from collections import Counter
from typing import Optional
from pathlib import Path
from urllib.parse import urlsplit

from tri.core.language import detect_language

log = logging.getLogger(__name__)

SECTIONS = ("aplus", "brand_story", "images")
MAX_IMAGES_PER_SECTION = 25
WINDOWS_OCR_PS1 = Path(__file__).resolve().parent / "windows_ocr.ps1"
SAMPLE_CHARS = 160
# Amazon's own interface words inside A+ / Brand Story blocks (always Spanish on amazon.es): not the brand's content.
_AMAZON_UI = re.compile(r"\b(?:Descripción del producto|Del fabricante|De la marca|Visita la tienda|Página anterior|"
                        r"Página siguiente|Ver más|Ver menos|Más información|Añadir a la cesta|Comprar ahora|"
                        r"Valoración media|Precio|Ver detalles)\b", re.I)
_PLACEHOLDER = re.compile(r"grey-pixel|transparent-pixel|loading|sprite|\.gif$|/x-locale/", re.I)


def image_key(url: Optional[str]) -> Optional[str]:
    """Stable id of an Amazon image, without size/crop modifiers:
    .../images/I/41AbC._AC_US40_.jpg -> I/41AbC ;
    .../images/S/aplus-media-library-service-media/0f1e.__CR0,0,970,600_PT0_SX970_V1___.jpg
        -> S/aplus-media-library-service-media/0f1e"""
    if not url or _PLACEHOLDER.search(url):
        return None
    path = urlsplit(url).path
    m = re.search(r"/images/([IS])/(.+)$", path)
    if not m:
        return None
    folder, rest = m.group(1), m.group(2)
    head, _, name = rest.rpartition("/")
    name = name.split(".", 1)[0]
    if not name:
        return None
    return "/".join(x for x in (folder, head, name) if x)


def ocr_url(url: str) -> str:
    """URL to read: gallery images at 1200 px (thumbnails are 40 px); A+ / Brand Story images as published."""
    key = image_key(url)
    if key and key.startswith("I/") and "/" not in key[2:]:
        return f"https://m.media-amazon.com/images/I/{key[2:]}._AC_SL1200_.jpg"
    return url


class OcrEngine:
    """Reads the text printed on images. Picks, in this order:
    - windows: the OCR built into Windows 10/11 (windows_ocr.ps1). Nothing to install, signed by Microsoft.
    - rapidocr: RapidOCR (pip install -r requirements-ocr.txt), for other systems and development.
    `available` is False when none works: languages then come from page text and alt texts only."""

    def __init__(self, enabled: bool = True, prefer: Optional[str] = None):
        self.name, self.available, self._rapid = None, False, None
        if not enabled:
            return
        order = [prefer] if prefer else (["windows", "rapidocr"] if sys.platform == "win32" else ["rapidocr"])
        for name in order:
            try:
                if name == "windows" and self._windows_works():
                    self.name = "windows"
                elif name == "rapidocr":
                    from rapidocr import RapidOCR   # optional dependency
                    self._rapid = RapidOCR()
                    self.name = "rapidocr"
            except Exception as e:     # not installed, blocked by the system, no OCR language...
                log.info("OCR %s no disponible: %s", name, str(e)[:160])
            if self.name:
                self.available = True
                log.info("OCR de imágenes: %s", self.name)
                return
        log.info("Sin OCR: el idioma de las imágenes se comprueba solo por su texto alternativo")

    @staticmethod
    def _windows_works() -> bool:
        with tempfile.TemporaryDirectory(prefix="tri-ocr-") as tmp:
            out = Path(tmp) / "check.json"
            _run_windows_ocr(["-Check", "-OutFile", str(out)], timeout=60)
            info = json.loads(out.read_text(encoding="utf-8-sig"))
        if not info.get("ok"):
            raise RuntimeError("Windows no tiene ningún idioma de OCR instalado")
        log.info("OCR de Windows: idioma %s", info.get("language"))
        return True

    def read_many(self, images: dict[str, bytes]) -> dict[str, Optional[str]]:
        """key -> text ('' = no text). A key missing from the answer could not be read."""
        if self.name == "windows":
            return _windows_ocr(images)
        out = {}
        for k, data in images.items():
            try:
                res = self._rapid(data)
                out[k] = " ".join(t for t in (getattr(res, "txts", None) or ()) if t).strip()
            except Exception as e:
                log.info("OCR falló en %s: %s", k, str(e)[:120])
        return out


def _run_windows_ocr(args: list[str], timeout: int) -> None:
    exe = Path(os.environ.get("SystemRoot", r"C:\Windows")) / "System32" / "WindowsPowerShell" / "v1.0" / "powershell.exe"
    subprocess.run([str(exe), "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", str(WINDOWS_OCR_PS1),
                    *args], capture_output=True, timeout=timeout, check=True,
                   creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))


def _windows_ocr(images: dict[str, bytes], timeout: int = 300) -> dict[str, str]:
    """Runs windows_ocr.ps1 once for a batch of images (Windows PowerShell 5.1, which has WinRT)."""
    if not images:
        return {}
    with tempfile.TemporaryDirectory(prefix="tri-ocr-") as tmp:
        tmp = Path(tmp)
        paths = {}
        for i, (k, data) in enumerate(images.items()):
            f = tmp / f"{i}.img"
            f.write_bytes(data)
            paths[str(f)] = k
        (tmp / "in.txt").write_text("\n".join(paths), encoding="utf-8")
        out = tmp / "out.json"
        _run_windows_ocr(["-ListFile", str(tmp / "in.txt"), "-OutFile", str(out)], timeout)
        res = json.loads(out.read_text(encoding="utf-8-sig") or "[]")
        if isinstance(res, dict):
            res = [res]
        result = {}
        for r in res:
            k = paths.get(r.get("path"))
            if k is None:
                continue
            if r.get("error"):
                log.info("OCR de Windows falló en una imagen: %s", str(r["error"])[:160])
            else:
                result[k] = (r.get("text") or "").strip()
        return result


def _sample(text: Optional[str]) -> Optional[str]:
    if not text:
        return None
    text = re.sub(r"\s+", " ", text).strip()
    return text[:SAMPLE_CHARS] + ("…" if len(text) > SAMPLE_CHARS else "")


def section_items(block: dict | None, image_texts: dict[str, dict], section: str) -> list[dict]:
    """Items (text blocks and images) of one block with their language. `image_texts`: image_key -> cache row
    ({status, text, lang})."""
    items = []
    for t in (block or {}).get("texts") or []:
        t = re.sub(r"\s+", " ", _AMAZON_UI.sub(" ", t or "")).strip()
        if len(re.sub(r"[^A-Za-zÀ-ÿ]", "", t)) >= 3:
            items.append({"kind": "text", "lang": detect_language(t), "url": None, "sample": _sample(t)})
    seen = set()
    for img in ((block or {}).get("images") or [])[:MAX_IMAGES_PER_SECTION]:
        url = img.get("url") if isinstance(img, dict) else img
        key = image_key(url)
        if not key or key in seen:
            continue
        seen.add(key)
        cached = image_texts.get(key)
        read = bool(cached and cached.get("status") in ("ok", "no_text"))
        lang, sample, source = None, None, None
        if read and cached.get("text"):
            lang, sample, source = cached.get("lang"), _sample(cached.get("text")), "ocr"
        alt = (img.get("alt") if isinstance(img, dict) else None) or ""
        if alt.startswith("El texto dice") or alt.lower() == "aplus content image":
            alt = ""      # alt texts Amazon writes itself (in Spanish) say nothing about the brand's picture
        if lang is None and section != "images" and alt.strip():
            # gallery alts repeat the product title; A+ / Brand Story alts describe the picture
            alt_lang = detect_language(alt)
            if alt_lang:
                lang, sample, source = alt_lang, _sample(alt), "alt"
        items.append({"kind": "image", "lang": lang, "url": url, "sample": sample, "read": read, "source": source})
    return items


def verdict(items: list[dict]) -> dict:
    langs = [i["lang"] for i in items if i["lang"]]
    foreign = [i for i in items if i["lang"] and i["lang"] != "es"]
    n_es = sum(1 for x in langs if x == "es")
    if not langs:
        v = "unknown"
    elif not foreign:
        v = "es"
    elif n_es:
        v = "mixed"
    else:
        v = Counter(i["lang"] for i in foreign).most_common(1)[0][0]
    images = [i for i in items if i["kind"] == "image"]
    return {
        "verdict": v, "units_total": len(items), "units_checked": len(langs), "units_es": n_es,
        "units_foreign": len(foreign), "images_total": len(images), "images_read": sum(1 for i in images if i.get("read")),
        "foreign_items": [{k: i.get(k) for k in ("kind", "lang", "url", "sample", "source") if i.get(k) is not None}
                          for i in foreign] or None,
    }


def present_sections(raw: dict) -> dict[str, dict]:
    """Blocks on the page worth a row: A+ / Brand Story only when the page has them, gallery when it has images."""
    blocks = raw.get("content_blocks") or {}
    out = {}
    if raw.get("has_aplus") and blocks.get("aplus"):
        out["aplus"] = blocks["aplus"]
    if raw.get("has_brand_story") and blocks.get("brand_story"):
        out["brand_story"] = blocks["brand_story"]
    if (blocks.get("images") or {}).get("images"):
        out["images"] = blocks["images"]
    return out


def images_to_read(sections: dict[str, dict]) -> dict[str, str]:
    """image_key -> URL to read, for every image of the present blocks (capped per block)."""
    out = {}
    for block in sections.values():
        for img in (block.get("images") or [])[:MAX_IMAGES_PER_SECTION]:
            url = img.get("url") if isinstance(img, dict) else img
            key = image_key(url)
            if key and key not in out:
                out[key] = ocr_url(url)
    return out


def read_images(fetch, engine: OcrEngine, todo: dict[str, str], pause: tuple[float, float] = (0.3, 1.2)) -> dict:
    """Download each image (key -> url) with `fetch(url) -> bytes | None`, then OCR them in one batch.
    Returns key -> {url, status, text, lang}; status ok | no_text | failed."""
    data = {}
    for i, (key, url) in enumerate(todo.items()):
        if i:
            time.sleep(random.uniform(*pause))
        try:
            b = fetch(url)
            if b:
                data[key] = b
        except Exception as e:     # one unreadable image never stops the page
            log.info("Imagen no descargada %s: %s", url, str(e)[:120])
    try:
        texts = engine.read_many(data) if data else {}
    except Exception as e:
        log.warning("OCR falló: %s", str(e)[:200])
        texts = {}
    out = {}
    for key, url in todo.items():
        t = texts.get(key)
        if t is None:
            out[key] = {"url": url, "status": "failed", "text": None, "lang": None}
        else:
            out[key] = {"url": url, "status": "ok" if t else "no_text", "text": t or None,
                        "lang": detect_language(t) if t else None}
    return out
