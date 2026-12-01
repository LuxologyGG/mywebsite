/**
 * Guestbook and reaction rules, kept free of I/O so they are unit-testable.
 *
 * The site is read by admissions officers and research supervisors, so every
 * comment and name is cleaned, length-checked, refused if it carries a link,
 * and screened with isCleanText before it is stored or broadcast.
 */

import { isCleanText } from "./profanity.js";

/** The only reactions the API accepts, in display order. */
export const REACTIONS = Object.freeze(["🩸", "🧠", "🔥", "🫀", "✨", "☕"]);

export const NAME_MAX = 32;
export const BODY_MIN = 2;
export const BODY_MAX = 400;
export const DEFAULT_NAME = "anonymous";

/** Strips variation selectors (U+FE0F), so a "coffee" emoji sent with VS16 still matches. */
export function normalizeEmoji(value) {
  return typeof value === "string" ? value.replace(/\uFE0F/g, "").trim() : "";
}

export function isAllowedEmoji(value) {
  return REACTIONS.includes(normalizeEmoji(value));
}

// C0/C1 controls and line/paragraph separators become spaces; zero-width
// characters and bidi overrides (used to hide or spoof text) are dropped.
// ZWJ/ZWNJ stay: emoji sequences and Persian/Arabic text need them.
const CONTROL = /[\u0000-\u001F\u007F-\u009F\u2028\u2029]/g;
const INVISIBLE = /[\u200B\u2060-\u2064\uFEFF\u202A-\u202E\u2066-\u2069]/g;

/** NFKC-normalizes, strips control/invisible characters and collapses whitespace. */
export function cleanText(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .replace(CONTROL, " ")
    .replace(INVISIBLE, "")
    .replace(/(\p{M}{3})\p{M}+/gu, "$1") // cap stacked combining marks ("zalgo" text)
    .replace(/\s+/g, " ")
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

  const name = cleanText(typeof input.name === "string" ? input.name : "") || DEFAULT_NAME;
  const body = cleanText(typeof input.body === "string" ? input.body : "");

  if (charLength(name) > NAME_MAX) {
    return { ok: false, status: 400, error: `name must be ${NAME_MAX} characters or fewer` };
  }
  if (charLength(body) < BODY_MIN) {
    return { ok: false, status: 400, error: "comment is too short" };
  }
  if (charLength(body) > BODY_MAX) {
    return { ok: false, status: 400, error: `comment must be ${BODY_MAX} characters or fewer` };
  }
  if (containsLink(name) || containsLink(body)) {
    return { ok: false, status: 400, error: "no links please" };
  }
  if (!isCleanText(name) || !isCleanText(body)) {
    return { ok: false, status: 400, error: "keep it clean" };
  }
  return { ok: true, name, body };
}

/** Re-screen on read, so tightening the rules later also hides older comments. */
export function isPresentable(comment) {
  return (
    !!comment &&
    !containsLink(comment.name) &&
    !containsLink(comment.body) &&
    isCleanText(comment.name) &&
    isCleanText(comment.body)
  );
}
