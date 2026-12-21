"""Language of A+, Brand Story and gallery images on Amazon.es pages (content_lang.py + pipeline storage)."""
import json
from pathlib import Path

from sqlalchemy import select

from tri.db.models import AmazonContentLanguage, AmazonImageText, AmazonPageObservation, NotificationEvent
from tri.modules.amazon_pages import content_lang as C
from tri.modules.amazon_pages import pipeline

GALLERY = "https://m.media-amazon.com/images/I/41AbCd+x._AC_US100_.jpg"
APLUS_IMG = "https://m.media-amazon.com/images/S/aplus-media-library-service-media/0f1e-aa.__CR0,0,970,600_PT0_SX970_V1___.jpg"
EN = "Full-colour night vision with person detection, works with your phone"
ES = "Visión nocturna a todo color con detección de personas y alarma para tu hogar"
IT = "Visione notturna a colori con rilevamento delle persone"


class FakeEngine:
    available, name = True, "fake"

    def __init__(self, texts):
        self.texts, self.calls = texts, []

    def read_many(self, images):
        self.calls.append(sorted(images))
        out = {}
        for k, v in images.items():
            t = self.texts.get(v.decode() if isinstance(v, bytes) else v)
            if t is not None:
                out[k] = t
        return out


def _db(tmp_path):
    from tri.db.models import ScrapingRun
    from tri.db.session import get_session, init_db
    init_db(f"sqlite:///{tmp_path / 'a.db'}")
    db = get_session()
    db.add(ScrapingRun(id=1, module="amazon_pages"))
    db.commit()
    return db


def test_image_ids_ignore_size_modifiers():
    assert C.image_key(GALLERY) == "I/41AbCd+x"
    assert C.image_key(GALLERY.replace("_AC_US100_", "_AC_SL1500_")) == "I/41AbCd+x"
    assert C.image_key(APLUS_IMG) == "S/aplus-media-library-service-media/0f1e-aa"
    assert C.ocr_url(GALLERY) == "https://m.media-amazon.com/images/I/41AbCd+x._AC_SL1200_.jpg"
    assert C.ocr_url(APLUS_IMG) == APLUS_IMG
    assert C.image_key("https://m.media-amazon.com/images/G/30/x-locale/common/grey-pixel.gif") is None
    assert C.image_key(None) is None


def test_block_verdicts():
    def v(texts=(), images=(), cache=None, section="aplus"):
        return C.verdict(C.section_items({"texts": list(texts), "images": list(images)}, cache or {}, section))
    assert v([ES])["verdict"] == "es"
    assert v([EN])["verdict"] == "en"
    mixed = v([ES], [{"url": APLUS_IMG}], {C.image_key(APLUS_IMG): {"status": "ok", "text": IT, "lang": "it"}})
    assert mixed["verdict"] == "mixed" and mixed["units_foreign"] == 1 and mixed["images_read"] == 1
    assert mixed["foreign_items"] == [{"kind": "image", "lang": "it", "url": APLUS_IMG, "sample": IT, "source": "ocr"}]
    assert v(["Tapo C200 4K"])["verdict"] == "unknown"           # model names only: never guessed
    # Amazon's own Spanish interface words do not make a block Spanish
    assert v(["Visita la tienda", "Página siguiente"])["verdict"] == "unknown"


def test_alt_text_is_a_fallback_for_brand_content_only():
    img = {"url": APLUS_IMG, "alt": EN}
    assert C.verdict(C.section_items({"images": [img]}, {}, "aplus"))["verdict"] == "en"
    gallery = {"url": GALLERY, "alt": EN}       # gallery alts repeat the product title
    assert C.verdict(C.section_items({"images": [gallery]}, {}, "images"))["verdict"] == "unknown"
    amazon_alt = {"url": APLUS_IMG, "alt": "El texto dice «tapo» en el empaque"}
    assert C.verdict(C.section_items({"images": [amazon_alt]}, {}, "aplus"))["verdict"] == "unknown"


def test_read_images_batches_and_marks_failures():
    eng = FakeEngine({"a": EN, "b": "", "c": None})
    out = C.read_images(lambda u: u.encode() if u != "x" else None, eng, {"k1": "a", "k2": "b", "k3": "c", "k4": "x"},
                        pause=(0, 0))
    assert out["k1"] == {"url": "a", "status": "ok", "text": EN, "lang": "en"}
    assert out["k2"]["status"] == "no_text" and out["k3"]["status"] == "failed" and out["k4"]["status"] == "failed"
    assert len(eng.calls) == 1


def test_present_sections_follow_the_page_flags():
    raw = {"has_aplus": False, "has_brand_story": True,
           "content_blocks": {"aplus": {"texts": [EN]}, "brand_story": {"texts": [ES]}, "images": {"images": []}}}
    assert list(C.present_sections(raw)) == ["brand_story"]


def test_pipeline_stores_languages_and_reads_each_image_once(tmp_path):
    from tri.modules.notifications.detect import detect_events
    db = _db(tmp_path)
    detect_events(db)       # cursors start here
    raw = {"title": "Tapo C200", "has_aplus": True, "has_brand_story": True, "content_blocks": {
        "aplus": {"texts": [ES], "images": [{"url": APLUS_IMG, "alt": None}]},
        "brand_story": {"texts": [ES], "images": []},
        "images": {"texts": [], "images": [{"url": GALLERY}]}}}
    ocr = {C.ocr_url(GALLERY): ES, APLUS_IMG: EN}
    eng = FakeEngine({u: t for u, t in ocr.items()})
    texts = pipeline.read_page_images(db, raw, eng, lambda u: u)
    pipeline.store(db, 1, "B07XLML2YS", "ok", raw, None, image_texts=texts)
    rows = {r.section: r for r in db.scalars(select(AmazonContentLanguage))}
    assert {k: r.verdict for k, r in rows.items()} == {"aplus": "mixed", "brand_story": "es", "images": "es"}
    assert rows["aplus"].foreign_items[0]["url"] == APLUS_IMG
    assert db.scalar(select(AmazonImageText.lang).where(AmazonImageText.image_key == C.image_key(APLUS_IMG))) == "en"
    # second visit: images come from the cache, no OCR
    pipeline.read_page_images(db, raw, eng, lambda u: u)
    assert len(eng.calls) == 1
    assert detect_events(db) == {"content_language": 1}
    ev = db.scalars(select(NotificationEvent)).one()
    assert ev.title == "ASIN B07XLML2YS: A+ en inglés en Amazon" and ev.new_value == "en"


def test_no_ocr_keeps_images_unchecked(tmp_path):
    db = _db(tmp_path)
    raw = {"has_aplus": False, "has_brand_story": False,
           "content_blocks": {"images": {"texts": [], "images": [{"url": GALLERY}]}}}
    off = C.OcrEngine(enabled=False)
    texts = pipeline.read_page_images(db, raw, off, lambda u: (_ for _ in ()).throw(AssertionError("no fetch")))
    obs = pipeline.store(db, 1, "B0X", "ok", raw, None, image_texts=texts)
    row = db.scalars(select(AmazonContentLanguage)).one()
    assert (row.section, row.verdict, row.images_read, row.images_total) == ("images", "unknown", 0, 1)
    assert isinstance(obs, AmazonPageObservation)


def test_extract_js_collects_blocks():
    js = (Path(C.__file__).parent / "extract.js").read_text(encoding="utf-8")
    assert "content_blocks" in js and "aplusBrandStory_feature_div" in js
