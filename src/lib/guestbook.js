/**
 * Guestbook and reaction rules, kept free of I/O so they are unit-testable.
 *
 * The site is read by admissions officers and research supervisors, so every
 * comment and name is cleaned, length-checked, refused if it carries a link,
 * screened with isCleanText, and refused if it is keyboard mashing (one key or
 * a short run of keys over and over) or zalgo text, before it is stored or
 * broadcast. Each refusal says what to fix, in a few plain words; name
 * problems say "name", so the form can point at the right field.
 */

import { isCleanText, fold, deLeet } from "./profanity.js";

/** The only reactions the API accepts, in display order. */
export const REACTIONS = Object.freeze(["🩸", "🧠", "🔥", "🫀", "✨", "☕"]);

export const NAME_MAX = 32;
export const BODY_MIN = 2;
export const BODY_MAX = 400;
export const DEFAULT_NAME = "anonymous";

/** Strips variation selectors (U+FE0F), so a "coffee" emoji sent with VS16 still matches. */
export function normalizeEmoji(value) {
  return typeof value === "string" ? value.replace(/\u{FE0F}/gu, "").trim() : "";
}

export function isAllowedEmoji(value) {
  return REACTIONS.includes(normalizeEmoji(value));
}

// C0/C1 controls, line/paragraph separators and the blank braille cell become
// spaces. Characters that draw nothing are dropped: zero-width spaces, bidi
// marks and overrides, soft hyphens, the grapheme joiner, Hangul and Khmer
// fillers (the usual "invisible name"), Mongolian separators, invisible math
// operators, interlinear annotations, musical formatting, variation selectors
// other than the emoji/text pair, and tag characters (kept only where they
// spell a subdivision flag such as Scotland's). ZWJ/ZWNJ stay between
// characters, since emoji sequences and Persian/Arabic text need them, but a
// run of them is one, and at the edges of a word they go.
const CONTROL = /[\u{0}-\u{1F}\u{7F}-\u{9F}\u{2028}\u{2029}\u{2800}]/gu;
const INVISIBLE =
  /[\u{AD}\u{34F}\u{61C}\u{115F}\u{1160}\u{17B4}\u{17B5}\u{180B}-\u{180F}\u{200B}\u{200E}\u{200F}\u{202A}-\u{202E}\u{2060}-\u{2064}\u{2066}-\u{206F}\u{3164}\u{FE00}-\u{FE0D}\u{FEFF}\u{FFA0}\u{FFF0}-\u{FFFB}\u{1D173}-\u{1D17A}\u{E0100}-\u{E01EF}]/gu;
const TAGS = /(\u{1F3F4}[\u{E0020}-\u{E007E}]+\u{E007F})|[\u{E0000}-\u{E007F}]/gu;

/** NFKC-normalizes, strips control/invisible characters and collapses whitespace. */
export function cleanText(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .replace(CONTROL, " ")
    .replace(INVISIBLE, "")
    .replace(TAGS, (m, flag) => flag || "")
    .replace(/([\u{FE0E}\u{FE0F}])[\u{FE0E}\u{FE0F}]+/gu, "$1")
    .replace(/([\u{200C}\u{200D}])[\u{200C}\u{200D}]+/gu, "$1")
    .replace(/(\p{M}{3})\p{M}+/gu, "$1") // cap stacked combining marks ("zalgo" text)
    .replace(/\s+/g, " ")
    .replace(/(^|\s)[\u{200C}\u{200D}]+|[\u{200C}\u{200D}]+(?=\s|$)/gu, "$1")
    .trim();
}

/** Length in user-perceived characters (code points), so an emoji counts once. */
export function charLength(value) {
  return [...value].length;
}

// TLDs that count as a link when they follow "name." in lower case (or all
// caps). Common English words are left out so a missed space after a full stop
// ("great work.life is good") is not mistaken for a domain.
const LINK_TLDS = new Set(
  (
    "com net org io co info biz xyz ru cn top site online app dev ly gg tv uk de fr ca au br " +
    "jp ai cc ws edu gov eu nl su pw icu vip shop store click link live club pro tk ml ga cf " +
    "gq cam fm mx nz za es pl se ch sex porn xxx bet casino tech cloud blog"
  ).split(" ")
);

const LINK_PATTERNS = [
  /[a-z][a-z0-9+.-]*:\/\//i, // any scheme: http://, https://, ftp://
  /\bhxxps?:\/\//i, // defanged links
  /\bwww\d{0,3}\./i,
  /\b[a-z0-9][a-z0-9-]*\.[a-z]{2,}\/\S/i, // domain with a path: t.me/x, bit.ly/x
  /\b[a-z0-9-]+\s*(?:\[\.\]|\(\.\)|\{\.\}|\[dot\]|\(dot\)|\{dot\})\s*[a-z]{2,}\b/i, // example[.]com
  /\b[a-z0-9-]{2,}\s*\.\s+(?:com|xyz)\b|\b[a-z0-9-]{2,}\s+\.\s*(?:com|xyz)\b/i, // example . com
  /\b(?:\d{1,3}\.){3}\d{1,3}\b/, // bare IPv4
  /[^\s@]+@[^\s@]+\.[a-z]{2,}\b/i, // email addresses
];

/** True for anything that looks like a URL, domain, IP or email address. */
export function containsLink(text) {
  const s = String(text ?? "").normalize("NFKC");
  if (LINK_PATTERNS.some((re) => re.test(s))) return true;
  for (const m of s.matchAll(/\b[a-z0-9][a-z0-9-]*\.([a-z]{2,})\b/gi)) {
    const tld = m[1];
    const plainCase = tld === tld.toLowerCase() || tld === tld.toUpperCase();
    if (plainCase && LINK_TLDS.has(tld.toLowerCase())) return true;
  }
  return false;
}

// ---------------------------------------------------------------- mashing

/** How many times in a row a key (or a short run of keys) may repeat before it is mashing. */
export const FLOOD_REPEATS = 10;
const UNIT_MAX = 16; // code points in the run that repeats: room for emoji sequences (a family is 5)

/**
 * True for keyboard mashing: one character ten times in a row ("aaaaaaaaaa",
 * "!!!!!!!!!!", one emoji over and over), a short run of characters repeated
 * ten times ("hahahahahahahahahaha", "lol lol lol...", a family emoji), or a
 * long note made of two or three different characters. Spaces are ignored, so
 * spacing a run out does not hide it.
 */
export function isFlood(text) {
  const c = [...String(text ?? "").replace(/\s+/g, "")];
  const n = c.length;
  if (n < FLOOD_REPEATS) return false;
  // a run of L code points repeated ten times is a stretch of 9L characters each equal to the one L
  // further on: one pass per L, no backtracking
  for (let L = 1; L <= UNIT_MAX && L * FLOOD_REPEATS <= n; L++) {
    const need = L * (FLOOD_REPEATS - 1);
    for (let k = 0, run = 0; k + L < n; k++) {
      if (c[k] !== c[k + L]) run = 0;
      else if (++run >= need) return true;
    }
  }
  return n >= 24 && new Set(c).size <= 3;
}

// ---------------------------------------------------------------- zalgo

// The general-purpose combining marks zalgo generators stack (accents, the
// Cyrillic and supplementary diacritics, the arrows and harpoons for symbols),
// leaving out the enclosing marks emoji use (keycaps, the no-entry slash) and
// the marks of scripts that need several per letter (Devanagari, Thai, Hebrew).
const DIACRITIC = /[\u{300}-\u{36F}\u{483}-\u{489}\u{1AB0}-\u{1AFF}\u{1DC0}-\u{1DFF}\u{20D0}-\u{20DC}\u{20E1}\u{20E5}-\u{20F0}\u{FE20}-\u{FE2F}]/u;
const LETTER = /[\p{L}\p{N}]/u;

/**
 * True for zalgo: three or more diacritics stacked on one character, or
 * diacritics on half the letters or more. After NFKC, accented Latin,
 * Vietnamese, Greek and Yoruba letters are precomposed, so real writing leaves
 * almost no loose diacritics behind. (cleanText keeps three of a stack, so a
 * cleaned zalgo name still shows it, and invisible characters between the
 * marks are already gone.)
 */
export function isZalgo(text) {
  const s = String(text ?? "").normalize("NFKC");
  let stack = 0, marks = 0, letters = 0;
  for (const ch of s) {
    if (DIACRITIC.test(ch)) {
      marks++;
      if (++stack >= 3) return true;
    } else {
      stack = 0;
      if (LETTER.test(ch)) letters++;
    }
  }
  // more marks than letters: no written language needs that (Yoruba, Vietnamese stay well under)
  return marks >= 8 && marks > letters;
}

// ---------------------------------------------------------------- names

// Names only the owner, or nobody, should sign as.
const RESERVED_NAMES = new Set([
  "camron", "camronfarjami", "farjami", "camr", "camrone", "admin", "administrator", "moderator",
  "mod", "mods", "owner", "system", "official", "staff",
]);
// a reserved name is the same name in lookalike letters (Cyrillic а, small caps, c4mr0n): fold them first
const nameKey = (s) => deLeet(fold(s)).replace(/[^a-z0-9]/g, "");

/**
 * Validates a name a visitor typed (the guestbook's, or anywhere else a
 * visitor names themselves). Blank becomes `fallback`.
 *
 * Returns { ok: true, name } with the cleaned name, or
 * { ok: false, status: 400, error } where the error mentions "name".
 */
export function validateName(input, { fallback = DEFAULT_NAME } = {}) {
  const name = cleanText(typeof input === "string" ? input : "");
  if (!name) return { ok: true, name: fallback };
  const no = (error) => ({ ok: false, status: 400, error });
  if (charLength(name) > NAME_MAX) return no(`names stop at ${NAME_MAX} characters`);
  if (containsLink(name)) return no("no links in the name");
  if (!isCleanText(name)) return no("keep the name clean");
  if (isZalgo(name)) return no("that name looks haunted");
  if (isFlood(name)) return no("easy on the repeat key in the name");
  if (RESERVED_NAMES.has(nameKey(name))) return no("that name is taken");
  return { ok: true, name };
}

// A note has to say something: letters, numbers or at least an emoji (or a flag).
const SAYS_SOMETHING = /[\p{L}\p{N}\p{Extended_Pictographic}\p{RI}]/u;

/**
 * Validates a guestbook submission.
 *
 * Returns { ok: true, name, body } with cleaned values, { honeypot: true } when
 * the hidden `website` field was filled (callers pretend success), or
 * { ok: false, status, error } describing the problem.
 */
export function validateComment(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, status: 400, error: "invalid request" };
  }
  const trap = input.website;
  if (trap != null && String(trap).trim() !== "") return { ok: false, honeypot: true };

  const who = validateName(input.name);
  if (!who.ok) return who;

  const body = cleanText(typeof input.body === "string" ? input.body : "");
  const no = (error) => ({ ok: false, status: 400, error });
  if (charLength(body) < BODY_MIN) return no("a note needs a few words");
  if (charLength(body) > BODY_MAX) return no(`notes stop at ${BODY_MAX} characters`);
  if (containsLink(body)) return no("no links please");
  if (!isCleanText(body)) return no("keep it clean");
  if (isZalgo(body)) return no("that note looks haunted");
  if (isFlood(body)) return no("easy on the repeat key");
  if (!SAYS_SOMETHING.test(body)) return no("a note needs a few words");
  return { ok: true, name: who.name, body };
}

/** Re-screen on read, so tightening the rules later also hides older comments. */
export function isPresentable(comment) {
  if (!comment) return false;
  const { name, body } = comment;
  return (
    !containsLink(name) &&
    !containsLink(body) &&
    isCleanText(name) &&
    isCleanText(body) &&
    !isZalgo(name) &&
    !isZalgo(body) &&
    !isFlood(name) &&
    !isFlood(body)
  );
}
