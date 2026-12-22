// Language of retailer content (titles today; descriptions too when pages store their text). Small local detector:
// counts function words and typical product words of each language. No external service, no AI.
// It only answers when the evidence is clear: short titles full of model names and English tech words
// ("Wi-Fi", "Smart", "Mesh") stay undecided (null) rather than being flagged.

import { fold } from "../core/format.js";

export const LANGS = { es: "español", en: "inglés", it: "italiano", pt: "portugués", fr: "francés", de: "alemán" };

// Words are folded (lower case, no accents). Shared tech words (wifi, router, mesh, smart, home, 4k…) are left out.
const WORDS = {
  es: "de del la las el los con para sin y o en por camara camaras vigilancia seguridad exterior interior inalambrica " +
    "inalambrico inteligente enchufe enchufes bombilla tira repetidor amplificador senal blanco negro unidades paquete " +
    "deteccion vision nocturna giratoria bateria aspirador robot fregona alcance doble banda puertos " +
    "que hasta cada todo toda mas tu tus su sus facil hogar",
  en: "the and with for of to in camera cameras security outdoor indoor wireless plug plugs bulb strip extender range " +
    "white black pack detection night vision battery vacuum cleaner mop dual band ports works compatible " +
    "your you is are on from up all every more easy home",
  it: "di del della delle dei degli la le il lo gli con per senza e o in telecamera telecamere videosorveglianza " +
    "sicurezza esterno esterna interno interna intelligente presa prese lampadina striscia ripetitore segnale bianco nero " +
    "rilevamento visione notturna batteria aspirapolvere lavapavimenti porte confezione " +
    "che tuo tua tutto tutti ogni piu",
  pt: "de do da dos das o os a as com para sem e ou em por camara cameras vigilancia seguranca inteligente tomada " +
    "tomadas lampada repetidor sinal branco preto deteccao visao noturna bateria aspirador " +
    "nao mais seu sua voce",
  fr: "de du des la le les avec pour sans et ou en par camera cameras surveillance securite exterieure interieure " +
    "intelligente prise prises ampoule ruban repeteur signal blanc noir detection vision nocturne batterie aspirateur " +
    "votre vos est sont tout chaque",
  de: "der die das den dem und mit fur ohne oder in von kamera uberwachungskamera sicherheit aussen innen intelligente " +
    "steckdose steckdosen gluhbirne lampe repeater signal weiss schwarz erkennung nachtsicht akku staubsauger " +
    "ihr ihre ist sind alle jede mehr einfach",
};

const SETS = Object.fromEntries(Object.entries(WORDS).map(([k, w]) => [k, new Set(w.split(" "))]));

/** Characters that only some languages use (checked on the raw text, before folding). */
const CHARS = { es: /[ñ¿¡]/i, pt: /[ãõç]/i, de: /[äöüß]/i, fr: /[èêàùç]/i, it: /[ìò]/i };

/**
 * Detects the language of a short text. Returns { lang, scores } where `lang` is a key of LANGS or null when the
 * evidence is too thin or two languages tie. A non-Spanish answer needs at least 2 hits and 2 more than Spanish.
 */
export function detectLanguage(text) {
  const scores = Object.fromEntries(Object.keys(SETS).map((k) => [k, 0]));
  if (!text) return { lang: null, scores };
  for (const [k, re] of Object.entries(CHARS)) if (re.test(text)) scores[k] += 1;
  // Codes with digits (6E, C200, 2.4G) are not words: splitting them would leave a loose "e" that reads as Italian.
  const tokens = fold(text).split(/[^a-z0-9]+/).filter((t) => t && !/\d/.test(t));
  for (const t of tokens) for (const [k, set] of Object.entries(SETS)) if (set.has(t)) scores[k] += 1;
  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const [top, best] = ranked[0];
  const second = ranked[1][1];
  if (best < 2 || best === second) return { lang: scores.es > 0 && scores.es === best ? "es" : null, scores };
  if (top !== "es" && best < scores.es + 2) return { lang: null, scores };
  return { lang: top, scores };
}

/** True only when the text is clearly in a language other than Spanish. */
export function isForeign(text) {
  const { lang } = detectLanguage(text);
  return lang !== null && lang !== "es";
}
