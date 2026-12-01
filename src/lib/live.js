/**
 * Live presence protocol (the /api/live WebSocket), as pure helpers.
 *
 * Client -> server (JSON text, at most 512 bytes; anything else is ignored):
 *   {t:"hello", tz, page}   join; tz is an IANA zone name, page a path
 *   {t:"cur", x, y}         cursor, page-normalised 0..1
 *   {t:"page", page}        moved to another page/section
 *   {t:"ping"}              -> {t:"pong"}
 */

import { normalizePage } from "./visitor.js";

export const MAX_SOCKETS = 200;
export const MAX_MESSAGE_BYTES = 512;
export const CURSOR_MIN_INTERVAL_MS = 80;

const TZ_RE = /^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+){0,3}$/;

/** IANA-looking zone name ("America/Detroit", "Etc/GMT+5", "UTC") or null. */
export function validTz(tz) {
  return typeof tz === "string" && tz.length <= 40 && TZ_RE.test(tz) ? tz : null;
}

const ID_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

/** Short random peer id. Deliberately unrelated to the visitor hash. */
export function newPeerId(length = 8) {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let id = "";
  for (const b of bytes) id += ID_ALPHABET[b % ID_ALPHABET.length];
  return id;
}

/** A coordinate in 0..1 (tiny float overshoot is clamped), rounded to 4 places; else null. */
function unit(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (value < -0.01 || value > 1.01) return null;
  return Math.round(Math.min(1, Math.max(0, value)) * 10000) / 10000;
}

function byteLength(text) {
  return new TextEncoder().encode(text).length;
}

/** Parses and validates one client message; returns null for anything to ignore. */
export function parseClientMessage(raw) {
  if (typeof raw !== "string" || raw.length > MAX_MESSAGE_BYTES) return null;
  if (byteLength(raw) > MAX_MESSAGE_BYTES) return null;
  let msg;
  try {
    msg = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!msg || typeof msg !== "object" || Array.isArray(msg)) return null;

  switch (msg.t) {
    case "hello":
      return { t: "hello", tz: validTz(msg.tz), page: normalizePage(msg.page) };
    case "cur": {
      const x = unit(msg.x);
      const y = unit(msg.y);
      return x === null || y === null ? null : { t: "cur", x, y };
    }
    case "page":
      return { t: "page", page: normalizePage(msg.page) };
    case "ping":
      return { t: "ping" };
    default:
      return null;
  }
}

/** The part of a peer that other visitors may see. Never the visitor hash or city. */
export function publicPeer(peer) {
  return {
    id: peer.id,
    tz: peer.tz ?? null,
    region: peer.region ?? null,
    country: peer.country ?? null,
    page: peer.page ?? "/",
  };
}
