/**
 * Leaderboards for the site's four games: keepy-uppy, tower, paper plane and
 * pin toss.
 *
 * The rules live here as plain functions, so they can be tested without the
 * Durable Object: which games there are, what a score can be, how long a round
 * must last to earn it, what a name may say, and who makes the board.
 * SiteRoom keeps the rows and the tickets.
 *
 * A round starts with a ticket (POST /api/scores/start), a random id the room
 * keeps with the time it was issued. A score can be posted once per ticket,
 * and only if the round lasted long enough for it (a bump, a floor or a metre
 * takes time) and fits inside what the game can give. That will not stop a
 * determined cheat. It stops the one-line console cheat, which is the one
 * people try. Each visitor holds one row per game: their best, under the name
 * they last left.
 */

import { cleanText, charLength, containsLink, validateName } from "./guestbook.js";
import { isCleanText } from "./profanity.js";

export const BOARD_SIZE = 10; // rows a board shows
export const KEEP = 50; // rows kept per game
export const BOARD_NAME_MAX = 16;
export const TICKET_TTL_MS = 2 * 60 * 60 * 1000;
export const PER_NETWORK = 5; // places one IP can hold on a game's board

/* What each game can give, and the least time (ms) a round needs to earn a score. */
export const GAMES = Object.freeze({
  keepy: { max: 5000, minMs: (s) => 600 + s * 85 }, // a bump every 0.09 s at the very most (the game's own limit)
  tower: { max: 2000, minMs: (s) => 600 + s * 200 }, // each floor waits for the slider to come round
  plane: { max: 100000, minMs: (s) => 1200 + s * 12 }, // about 80 metres a second at the very most
  pins: { max: 5000, minMs: (s) => (s > 0 ? 8500 : 0) }, // five throws: each flies half a second and settles
});

export const isGame = (game) => typeof game === "string" && Object.prototype.hasOwnProperty.call(GAMES, game);

/** A score posted for a game: a whole number from 1 to what the game can give. */
export function checkScore(game, score) {
  if (!isGame(game)) return { ok: false, status: 400, error: "unknown game" };
  if (typeof score !== "number" || !Number.isInteger(score) || score < 1) {
    return { ok: false, status: 400, error: "invalid score" };
  }
  if (score > GAMES[game].max) return { ok: false, status: 400, error: "that score is not possible" };
  return { ok: true };
}

/** Did the round (its ticket issued at startedAt) last long enough for the score? */
export function plausible(game, score, startedAt, now) {
  if (!isGame(game)) return false;
  const took = now - startedAt;
  if (!(took >= 0) || took > TICKET_TTL_MS) return false;
  return took >= GAMES[game].minMs(score);
}

/** A name for a board: the guestbook's name rules (clean, no links, no mashing or zalgo, not a
 * reserved name), a little shorter, and never empty. */
export function checkName(input) {
  const raw = cleanText(typeof input === "string" ? input : "");
  if (!raw) return { ok: false, status: 400, error: "a name, please" };
  const v = validateName(raw, { fallback: "" });
  if (!v.ok) return { ok: false, status: v.status || 400, error: v.error };
  if (!v.name) return { ok: false, status: 400, error: "a name, please" };
  if (charLength(v.name) > BOARD_NAME_MAX) {
    return { ok: false, status: 400, error: `${BOARD_NAME_MAX} characters at most` };
  }
  return { ok: true, name: v.name };
}

/** Re-screened on read, so a tightened rule also hides names already on a board. */
export const presentableName = (name) => typeof name === "string" && !!name && !containsLink(name) && isCleanText(name);

/** Would a score make a board that holds these scores (best first)? */
export function makesBoard(score, scores, size = BOARD_SIZE) {
  if (!(score > 0)) return false;
  return scores.length < size || score > scores[size - 1];
}
