/**
 * Shared profanity screening.
 *
 * Everything user-visible that comes from an outside music/presence feed runs
 * through here: Last.fm top tracks, live Discord activity, and the "last seen"
 * activity we persist to KV. The site is read by admissions officers and
 * research supervisors, so a crude song title should never surface.
 *
 * Visitors' own words (guestbook names and notes) go through the stricter
 * isCleanText, which also knows slurs, sexual terms and harassment phrases, and
 * sees through the usual disguises: leetspeak, stretched letters, spaced-out
 * letters, censoring stars, accents and zalgo marks, small caps and Cyrillic or
 * Greek lookalike letters.
 */

// Roots with a low false-positive risk are matched with a trailing \w* so
// conjugations (fucking, shitty, bitches, faggots...) are caught too. A few
// carry a lookahead for the everyday word they would otherwise swallow:
// shitake mushrooms, fire retardant, the Wankel engine, pussy willow.
const STEMS = [
  "fuck", "motherfucker", "shit(?!akes?\\b)", "bitch", "cunt", "asshole",
  "pussy(?!\\s*(?:cats?|willows?)\\b|foot)", "whore", "slut", "nigger", "nigga", "faggot",
  "retard(?!ants?\\b)", "twat", "wank(?!el)", "bastard", "goddamn",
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
// "cunt" is deliberately absent: stripped of separators it hides inside real
// place names (Scunthorpe). The word-boundary pass still catches it.
const UNAMBIGUOUS = ["fuck", "motherfuck", "bitch", "nigger", "nigga", "faggot"];
const STRIPPED_REGEX = new RegExp(UNAMBIGUOUS.join("|"), "i");

// Common leetspeak / self-censoring substitutions, so "sh1t", "b!tch" and
// "f*ck" are caught alongside the plain spellings.
const LEET = {
  "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t",
  "@": "a", "$": "s", "!": "i", "|": "i", "+": "t",
};

export function deLeet(text) {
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
// "chink in the armour", "horny goat weed", "finger prick", "Coon Rapids",
// "homo sapiens", "a niggling doubt") are deliberately left out; the admin hide
// endpoint is the backstop for anything that slips by.
const USER_TEXT_WORDS = [
  // sexual
  "porn", "porno", "pornhub", "pornstar", "dildo", "jizz", "blowjob", "handjob", "rimjob", "boner",
  "milf", "dilf", "gilf", "hentai", "onlyfans", "nudes", "tits", "titties", "boob", "boobs", "boobies",
  "cumshot", "cumslut", "cumdump", "cumdumpster", "creampie", "orgasm", "orgy", "deepthroat",
  "gangbang", "bukkake", "fap", "fapping", "nsfw", "queef", "felch", "fisting", "bdsm", "camwhore",
  "jerkoff", "jackoff", "rule34", "xvideos", "xhamster", "xnxx", "redtube", "youporn", "brazzers",
  "chaturbate", "minge",
  // crude
  "bollocks", "arse", "arsehole", "ass", "asshat", "asswipe", "jackass", "dumbass",
  "fatass", "smartass", "douche", "douchebag", "skank", "thot", "cocksucker", "dickhead",
  "dipshit", "bullshit", "horseshit", "batshit", "apeshit", "chickenshit", "piss",
  "tosser", "bellend", "knobhead", "biatch", "biotch", "beyotch", "shyt", "mofo",
  "fck", "fcking", "fcked", "fuk", "fuking", "fukin", "fuq", "phuck", "phuk", "fvck",
  "stfu", "gtfo", "wtf",
  // slurs
  "kike", "gook", "wetback", "beaner", "raghead", "towelhead", "paki", "tranny", "trannie",
  "shemale", "ladyboy", "fag", "spaz", "nazi", "hitler", "heil", "kkk",
  "chinky", "chinaman", "chinamen", "zipperhead", "jigaboo", "porchmonkey", "junglebunny",
  "pickaninny", "golliwog", "darkie", "darky", "darkies", "gyppo", "pikey", "polack", "kraut",
  "redskin", "squaw", "injun", "mongoloid", "muzzie", "libtard",
  "nigguh", "niglet", "niqqa", "niqqer", "nibba", "nibber",
  // harassment
  "kys", "rape", "raped", "raping", "rapey", "rapist", "paedo",
];
const USER_TEXT_REGEX = new RegExp(`\\b(?:${USER_TEXT_WORDS.join("|")})(?:s|es|ed|ing)?\\b`, "i");

// Words whose suffixed forms are everyday words (spic: spiced, spices; tard:
// buenas tardes; jap: japes), so only the bare word and its plural count.
const USER_TEXT_EXACT = ["spic", "jap", "wop", "dago", "heeb", "kyke", "tard", "titty", "clit", "cuck"];
const USER_EXACT_REGEX = new RegExp(
  // (not "cum": Romanian "cum ești?" and the Latin of a diploma use it every day)
  `\\b(?:${USER_TEXT_EXACT.join("|")})s?\\b`,
  "i"
);

// Words that need their neighbours to tell (a dyke is not Van Dyke), so they are
// checked across the whole text, never one word at a time.
// (and two words that are everyday words elsewhere: Romanian "cum ești?", Spanish "¿qué pedo?": only their
// English uses count)
const CONTEXT_REGEX = new RegExp([
  /(?<!\bvan\s)\bdykes?\b/.source,
  /\bcum(?:ming|med|shots?|sluts?|dumps?|buckets?)\b|\bcum\s+(?:on|in|inside|over|all\s+over|for\s+me)\b/.source,
  /\b(?:a|you|ur|ya|such\s+a|is\s+a|hes\s+a|he's\s+a|shes\s+a|she's\s+a|ur\s+a|youre\s+a|you're\s+a)\s+pedos?\b/.source,
].join('|'), 'i');

// Any word starting with these.
const USER_TEXT_STEMS = ["masturbat", "molest", "pedophil", "paedophil"];
const USER_STEMS_REGEX = new RegExp(`\\b(?:${USER_TEXT_STEMS.join("|")})\\w*`, "i");

// Harassment and hate that takes more than one word.
const PHRASES = [
  /\b(?:kill|hang|neck|unalive|end)\s*(?:your|ur|yo|you|u|yer)\s*-?\s*(?:self|selves|sef)\b(?!-)/i,
  /\b(?:go|pls|plz|please)\s+die\b(?!-)/i,
  /\bdie\s+in\s+a\s+(?:fire|hole|ditch)\b/i,
  /\bdrink\s+bleach\b/i,
  /\b(?:i\s*(?:'?ll|will|am\s+going\s+to|'?m\s+going\s+to|'?m\s+gonna|am\s+gonna)|im\s+(?:going\s+to|gonna)|we\s*(?:'?ll|will))\s+(?:kill|rape|murder|stab|hurt)\s+(?:you|u|ya)\b/i,
  /\bwhite\s+(?:power|pride|genocide)\b/i,
  /\bsieg\s+heil\b/i,
  /\b14\s*[\/\s-]?\s*88\b/,
  /\b(?:gas|kill)\s+(?:all\s+)?(?:the\s+)?(?:jews|gays|blacks|muslims|immigrants|trannies)\b/i,
];
const PHRASE_REGEX = new RegExp(PHRASES.map((re) => re.source).join("|"), "i");

// Phrases that contain a flagged word but are not crude: titles, names, idioms.
const ALLOWED_PHRASES = [
  /\bmoby[\s-]*dick\b/gi,
  /\bdick\s+van\s+dyke\b/gi,
  /\bphilip\s+k\.?\s*dick\b/gi,
  /\bspotted\s+dick\b/gi,
  /\bpussy[\s-]*(?:willows?|cats?|foot\w*)\b/gi,
  /\bdick\s+(?:cheney|tracy|grayson|clark|smothers|wolf|vitale)\b/gi,
  /\b(?:(?:magna|summa)\s+)?cum\s+laude\b/gi,
  /\bcum\s+(?:grano|hoc)\b/gi,
];
const ALLOWED = new RegExp(ALLOWED_PHRASES.map((re) => re.source).join("|"), "gi");

// Letters that look like Latin ones: small caps, Cyrillic, Greek, Armenian and a
// few odd Latin letters NFKD leaves alone. Lower case only (text is lowered first).
const LOOKALIKE = {
  ᴀ: "a", ʙ: "b", ᴄ: "c", ᴅ: "d", ᴇ: "e", ꜰ: "f", ɢ: "g", ʜ: "h", ɪ: "i", ᴊ: "j", ᴋ: "k", ʟ: "l", ᴍ: "m",
  ɴ: "n", ᴏ: "o", ᴘ: "p", ǫ: "q", ʀ: "r", ꜱ: "s", ᴛ: "t", ᴜ: "u", ᴠ: "v", ᴡ: "w", ʏ: "y", ᴢ: "z",
  а: "a", в: "b", е: "e", і: "i", ј: "j", к: "k", м: "m", н: "h", о: "o", р: "p", с: "c", т: "t",
  у: "y", х: "x", ѕ: "s", һ: "h", ԁ: "d", ԛ: "q", ԝ: "w", ӏ: "l", ь: "b", ц: "u",
  α: "a", β: "b", γ: "y", ε: "e", η: "n", ι: "i", κ: "k", μ: "u", ν: "v", ο: "o", ρ: "p", τ: "t",
  υ: "u", χ: "x", ω: "w", ս: "u", օ: "o", ց: "g", հ: "h", ո: "n", զ: "q",
  ɑ: "a", ɡ: "g", ı: "i", ȷ: "j", ł: "l", ø: "o", đ: "d", ħ: "h", ŧ: "t", ɩ: "i", ʊ: "u",
};

/** Lower case, accents and zalgo marks off, lookalike letters folded to Latin. */
export function fold(text) {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\x00-\x7f]/g, (c) => LOOKALIKE[c] ?? c)
    .replace(/[\u{1F1E6}-\u{1F1FF}]/gu, (c) => String.fromCharCode(c.codePointAt(0) - 0x1f1e6 + 97));
}

function crudeWord(text) {
  return WORD_REGEX.test(text) || USER_TEXT_REGEX.test(text) || USER_EXACT_REGEX.test(text) || USER_STEMS_REGEX.test(text);
}

function flagged(text) {
  return crudeWord(text) || STRIPPED_REGEX.test(text);
}
const stripped = (text) => STRIPPED_REGEX.test(text);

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

// A censoring star (or # or %) stands for whatever letter fits: f*ck, sh*t, wh*re, a**hole.
const STARS = /[*#%]/;
function spellings(token) {
  const t = deLeet(token);
  if (!STARS.test(t)) return [t.replace(/[^a-z]/g, "")];
  return ["u", "i", "o", "a", "e", "s"].map((v) => t.replace(/[*#%]/g, v).replace(/[^a-z]/g, ""));
}

// Two short pieces of one word ("fu ck"): only the stems no two innocent words can make.
const JOINED_REGEX = /fuck|nigg(?:er|a)|faggot/;

/**
 * True when free text typed by a visitor is clean enough to publish.
 *
 * Stricter than containsProfanity in vocabulary, but more careful about word
 * boundaries: the separator-stripping pass runs per word (catching "f.u.c.k",
 * "f*ck", "sh!t") and across words only for runs of single characters
 * ("f u c k") and two very short pieces ("fu ck"), so ordinary phrases such as
 * "a bit chilly" never fuse into a false match the way they would if the whole
 * comment were collapsed.
 */
export function isCleanText(text) {
  if (text == null || text === "") return true;
  const s = fold(String(text).normalize("NFKC")).replace(ALLOWED, " ");
  const lowered = deLeet(s);
  if (crudeWord(s) || matchesAnySpelling(lowered, crudeWord)) return false;
  if (CONTEXT_REGEX.test(s) || CONTEXT_REGEX.test(lowered)) return false;
  if (PHRASE_REGEX.test(s) || PHRASE_REGEX.test(lowered)) return false;

  let run = "", prev = "";
  for (const token of s.split(/\s+/)) {
    const forms = spellings(token);
    const letters = forms[0];
    if (letters.length === 0) continue; // punctuation/emoji between letters: "f . u . c . k"
    // a plain word was seen whole above; only the stems that hide inside longer words are left to find
    const plain = letters === token;
    if (letters.length > 2 && (plain ? matchesAnySpelling(letters, stripped) : forms.some((f) => matchesAnySpelling(f, flagged)))) return false;
    if (prev && prev.length <= 4 && letters.length <= 4 && JOINED_REGEX.test(prev + letters)) return false;
    prev = letters;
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
 * album (assets.largeText), exactly the fields the presence card and the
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
