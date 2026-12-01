/**
 * Shared profanity screening.
 *
 * Everything user-visible that comes from an outside music/presence feed runs
 * through here: Last.fm top tracks, live Discord activity, and the "last seen"
 * activity we persist to KV. The site is read by admissions officers and
 * research supervisors, so a crude song title should never surface.
 */

// Roots with a low false-positive risk are matched with a trailing \w* so
// conjugations (fucking, shitty, bitches, faggots...) are caught too.
const STEMS = [
  "fuck", "motherfucker", "shit", "bitch", "cunt", "asshole", "pussy", "whore",
  "slut", "nigger", "nigga", "faggot", "retard", "twat", "wank", "bastard", "goddamn",
];

// Roots that double as prefixes of everyday words (Dickinson, Cocktail,
// Cockpit...) are matched as whole words only, to avoid false positives.
const WHOLE_WORDS = ["dick", "cock"];

const WORD_REGEX = new RegExp(
  `\\b(?:(?:${STEMS.join("|")})\\w*|(?:${WHOLE_WORDS.join("|")})s?\\b)`,
  "i"
);

// A deliberately small subset used for the "separators stripped" pass below.
// These have no innocent substring collisions worth worrying about, unlike
// e.g. "shit" (Shiitake) or "cunt" (Scunthorpe).
// "cunt" is deliberately absent — stripped of separators it hides inside real
// place names (Scunthorpe). The word-boundary pass still catches it.
const UNAMBIGUOUS = ["fuck", "motherfuck", "bitch", "nigger", "nigga", "faggot"];
const STRIPPED_REGEX = new RegExp(UNAMBIGUOUS.join("|"), "i");

// Common leetspeak / self-censoring substitutions, so "sh1t", "b!tch" and
// "f*ck" are caught alongside the plain spellings.
const LEET = {
  "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t",
  "@": "a", "$": "s", "!": "i", "|": "i", "+": "t",
};

function deLeet(text) {
  return text.replace(/[013457@$!|+]/g, (c) => LEET[c] ?? c);
}

/**
 * Collapse a string to bare letters so spaced-out or punctuated spellings
 * ("f u c k", "f.u.c.k", "f*ck") line up with a plain stem.
 *
 * The asterisk is mapped to a vowel-ish filler rather than dropped, since
 * "f*ck" is a censored vowel, not a missing letter.
 */
function stripSeparators(text) {
  return deLeet(text.toLowerCase())
    .replace(/\*/g, "u")
    .replace(/[^a-z]/g, "");
}

export function containsProfanity(text) {
  if (!text) return false;
  const raw = String(text);
  if (WORD_REGEX.test(raw)) return true;
  if (WORD_REGEX.test(deLeet(raw.toLowerCase()))) return true;
  return STRIPPED_REGEX.test(stripSeparators(raw));
}

// Extra whole-word terms screened only in free text that visitors type into
// the site (guestbook names and comments). Song titles and Discord activity keep
// the narrower lists above, so nothing those filters allow today changes.
// Words that collide with names, idioms or medical vocabulary ("Van Dyke",
// "chink in the armour", "horny goat weed", "finger prick") are deliberately
// left out; the admin hide endpoint is the backstop for anything that slips by.
const USER_TEXT_WORDS = [
  "porn", "porno", "pornhub", "dildo", "jizz", "blowjob", "handjob", "rimjob", "boner",
  "milf", "hentai", "onlyfans", "nudes", "tits", "titties", "boob", "boobs", "boobies",
  "bollocks", "arse", "arsehole", "ass", "asshat", "asswipe", "jackass", "dumbass",
  "fatass", "smartass", "douche", "douchebag", "skank", "thot", "cumshot", "orgasm", "orgy",
  "deepthroat", "gangbang", "bukkake", "fap", "fapping", "nsfw", "cocksucker", "dickhead",
  "dipshit", "bullshit", "horseshit", "batshit", "apeshit", "chickenshit", "piss",
  "tosser", "bellend", "knobhead",
  "kike", "gook", "wetback", "beaner", "raghead", "towelhead", "paki", "tranny",
  "shemale", "fag", "spaz", "nazi", "hitler", "heil", "kkk",
  "kys", "rape", "raped", "rapist",
];
const USER_TEXT_REGEX = new RegExp(`\\b(?:${USER_TEXT_WORDS.join("|")})(?:s|es|ed|ing)?\\b`, "i");

function flagged(text) {
  return WORD_REGEX.test(text) || USER_TEXT_REGEX.test(text) || STRIPPED_REGEX.test(text);
}

// Stretched spellings: runs of three or more letters are squeezed everywhere
// ("fuuuck", "shiiit"); doubled letters only for stems where squeezing cannot
// create a false match (collapsing "ii" in Shiitake or "gg" in Niger could).
const ELONGATED = /([a-z])\1{2,}/g;
const DOUBLED = /([a-z])\1+/g;
const DOUBLED_STEMS = /\b(?:fuck|bitch|cunt)/;

function matchesAnySpelling(text, test) {
  if (test(text)) return true;
  const squeezed = text.replace(ELONGATED, "$1");
  if (squeezed !== text && test(squeezed)) return true;
  return DOUBLED_STEMS.test(text.replace(DOUBLED, "$1"));
}

const crudeWord = (text) => WORD_REGEX.test(text) || USER_TEXT_REGEX.test(text);

/**
 * True when free text typed by a visitor is clean enough to publish.
 *
 * Stricter than containsProfanity in vocabulary, but more careful about word
 * boundaries: the separator-stripping pass runs per word (catching "f.u.c.k",
 * "f*ck", "sh!t") and across words only for runs of single characters
 * ("f u c k"), so ordinary phrases such as "a bit chilly" never fuse into a
 * false match the way they would if the whole comment were collapsed.
 */
export function isCleanText(text) {
  if (text == null || text === "") return true;
  const raw = String(text).normalize("NFKC");
  const lowered = deLeet(raw.toLowerCase());
  if (crudeWord(raw) || matchesAnySpelling(lowered, crudeWord)) return false;

  let run = "";
  for (const token of raw.split(/\s+/)) {
    const letters = stripSeparators(token);
    if (letters.length === 0) continue; // punctuation/emoji between letters: "f . u . c . k"
    if (letters.length > 1 && matchesAnySpelling(letters, flagged)) return false;
    if (letters.length === 1) {
      run += letters;
      continue;
    }
    if (run.length > 2 && flagged(run)) return false;
    run = "";
  }
  return !(run.length > 2 && flagged(run));
}

/** True when a Last.fm track's title and artist are both clean. */
export function isCleanTrack(track) {
  if (!track?.name) return false;
  const artist = track.artist?.name || track.artist?.["#text"] || "";
  return !containsProfanity(track.name) && !containsProfanity(artist);
}

/**
 * True when every visible field of a Discord activity is clean.
 *
 * For a Spotify activity these are the song (details), artist (state) and
 * album (assets.largeText) — exactly the fields the presence card and the
 * "Last Activity" card render.
 */
export function isCleanActivity(activity) {
  if (!activity) return false;
  const fields = [
    activity.name,
    activity.details,
    activity.state,
    activity.title,
    activity.assets?.largeText,
    activity.assets?.smallText,
  ];
  return !fields.some((f) => containsProfanity(f));
}
