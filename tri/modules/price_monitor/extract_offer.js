// Runs inside a retailer product page (Playwright page.evaluate) on MediaMarkt, PcComponentes, El Corte Inglés or Leroy Merlin.
// Reads only what any visitor sees: the page's schema.org JSON-LD and a few visible price / badge texts.
// No clicks, no form input. Returns raw values; tri/modules/price_monitor/browser_parsers.py types them.
() => {
  const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
  const $$ = (sel) => { try { return [...document.querySelectorAll(sel)]; } catch (e) { return []; } };
  const texts = (sel, max = 12) => [...new Set($$(sel).map((e) => clean(e.innerText || e.textContent)).filter(Boolean))].slice(0, max);
  const title = document.title || "";
  const body = clean(document.body ? document.body.innerText : "").slice(0, 3000);
  const out = { url: location.href, page_title: title };

  // Anti-bot pages: recorded and the retailer is left alone for the rest of the run. Never solved.
  out.challenge = /just a moment|un momento|attention required|access denied|acceso denegado|are you a robot|eres un robot/i.test(title)
    || !!document.querySelector("#challenge-form, #cf-challenge-running, iframe[src*='challenges.cloudflare.com'], #px-captcha, iframe[src*='captcha'], iframe[src*='captcha-delivery'], form[action*='captcha']")
    || /verifica que eres (un )?humano|verify you are human|captcha/i.test(body.slice(0, 600));

  out.jsonld = [];
  for (const s of $$("script[type='application/ld+json']")) {
    try { out.jsonld.push(JSON.parse(s.textContent)); } catch (e) { /* malformed block: skipped */ }
  }
  out.h1 = texts("h1", 1)[0] || null;
  // Only the main product's price box counts: pages also show other products (carousels) and site-wide
  // campaign banners, which must never be read as this product's price or promotion.
  const PRICE_BOX = ["[data-test='mms-product-price']", "#pdp-price-section", ".price-omnibus"];
  let box = null;
  for (const sel of PRICE_BOX) { box = document.querySelector(sel); if (box) break; }
  const scope = box ? (box.closest("aside, [class*='aside'], [id*='buybox'], [class*='buybox'], [data-test*='buy-box']")
    || box.parentElement?.parentElement?.parentElement || box) : null;
  const inScope = (sel, max = 8) => scope ? [...new Set([...scope.querySelectorAll(sel)].map((e) => clean(e.innerText || e.textContent))
    .filter(Boolean))].slice(0, max) : [];
  out.price_texts = box ? [clean(box.innerText)] : [];
  out.strike_texts = inScope("[data-test*='strike-price'], [id*='price-original'], [id*='original-price'], .price-omnibus__previous, del, s", 4)
    .filter((t) => /\d/.test(t) && t.length < 60);
  out.rrp_texts = inScope(".price-omnibus__recommended-note, [class*='recommended-note']", 2);
  out.badge_texts = inScope("[data-test*='badge'], [data-test*='discount'], [id*='discount'], [class*='discount'], [class*='badge'], [class*='coupon'], [class*='promo']", 12)
    .filter((t) => t.length <= 60);
  out.seller_texts = inScope("[data-test='additional-info-branded'], #winner-vendor, #product-card-vendor-info, [class*='seller'], [class*='vendor']", 4)
    .filter((t) => t.length <= 120);
  // Content sections of the page (MediaMarkt): only how long they are, never the text itself. null = no such section.
  const length = (sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const copy = el.cloneNode(true);
    copy.querySelectorAll("script, style, noscript").forEach((x) => x.remove());
    return clean(copy.textContent).length;
  };
  out.description_chars = length("#description-content");
  out.specs_chars = length("#features-content");
  out.gallery_video = !!document.querySelector("[data-test='mms-pdp-gallery'] video, [data-test='mms-pdp-gallery'] iframe[src*='youtube'], [data-test='mms-pdp-gallery'] [data-test*='video']");
  out.not_found = !out.jsonld.length && /no encontrad|no existe|404|ya no está disponible/i.test(title + " " + body.slice(0, 300));
  return out;
}
