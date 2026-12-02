/*
 * writing/works.js: what the papers' gel shows, read straight off the feed.
 *
 * Lanes are the KIND of work, taken from each work's `type` and nothing else
 * (never a guess at which lab a paper came from):
 *   case-report               -> case reports
 *   journal-article           -> reviews ("articles" once one of them isn't a review)
 *   abstract                  -> abstracts
 *   presentation              -> talks + posters
 *   preprint, working-paper   -> preprints
 *   any other type            -> the journal lane
 * The ladder lane carries the years. A band sits at its year and month,
 * newest lowest (like migration distance); a work dated only to the year runs
 * as a soft smear across the middle of that year. Brightness is the role:
 * first or sole author brightest, co-author mid, unknown dim. The benches
 * (LABS) are listed under the figure, never drawn as lanes.
 */

export const LANES = [
  { id: 'ladder', label: 'ladder' },
  { id: 'case', label: 'case reports' },
  { id: 'journal', label: 'reviews' },
  { id: 'abstract', label: 'abstracts' },
  { id: 'talk', label: 'talks + posters' },
  { id: 'preprint', label: 'preprints' },
];

const LANE_OF = {
  'case-report': 'case',
  'journal-article': 'journal',
  abstract: 'abstract',
  presentation: 'talk',
  poster: 'talk',
  talk: 'talk',
  preprint: 'preprint',
  'working-paper': 'preprint',
};

const ME = /farjami/i;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/* The word for one work, as it reads on its citation plate. */
export function kindOf(w) {
  const venue = w.venue || '';
  switch (w.type) {
    case 'case-report': return 'case report';
    case 'journal-article': return /review/i.test(w.title || '') ? 'review' : 'article';
    case 'abstract': return 'abstract';
    case 'presentation': return /poster/i.test(venue) ? 'poster' : /oral|talk|lecture/i.test(venue) ? 'talk' : 'presentation';
    case 'preprint': case 'working-paper': return 'preprint';
    default: return 'paper';
  }
}

/* The role as given, or read off the author list when it says so plainly. */
export function roleOf(w) {
  if (w.role) return w.role;
  const a = w.authors || [];
  const i = a.findIndex((x) => ME.test(x));
  if (i < 0) return null;
  return a.length === 1 ? 'sole author' : i === 0 ? 'first author' : 'co-author';
}

const toneOf = (role) => (role === 'first author' || role === 'sole author' ? 1 : role === 'co-author' ? 0.62 : 0.34);

/* "Omar Khaled" -> "Khaled O", "Imran S Siddiqi" -> "Siddiqi IS". */
export function short(name) {
  const parts = String(name).trim().split(/\s+/);
  const last = parts.pop() || '';
  return `${last} ${parts.map((p) => p[0] || '').join('').toUpperCase()}`.trim();
}

/* Up to three names, always including Farjami C, and how many were left out. */
export function authorsOf(list, keep = 3) {
  if (!list?.length) return null;
  const me = list.findIndex((a) => ME.test(a));
  let idx = list.slice(0, keep).map((_, i) => i);
  if (me >= keep) idx = [...idx.slice(0, keep - 1), me];
  return { names: idx.map((i, k) => ({ s: short(list[i]), me: i === me, gap: k > 0 && i - idx[k - 1] > 1 })), rest: list.length - idx.length };
}

export const dateOf = (w) => (w.month ? `${MONTHS[w.month - 1]} ${w.year}` : String(w.year || ''));
export const linkOf = (w) => w.url || (w.doi ? `https://doi.org/${w.doi}` : '');

/* One band per dated work. */
export function bandsOf(works) {
  return works.filter((w) => w && w.year).map((w, i) => {
    const exact = w.month >= 1 && w.month <= 12;
    const role = roleOf(w);
    return {
      i,
      w,
      key: w.id || `${w.title}|${w.year}`,
      lane: LANE_OF[w.type] || 'journal',
      t: w.year + (exact ? (w.month - 0.5) / 12 : 0.5),
      exact,
      role,
      tone: toneOf(role),
      kind: kindOf(w),
      // laid out by the gel
      y: 0, y0: 0, lane0: null,
    };
  });
}

/* The years the gel spans: from the first year with a band to a little past the last band. */
export function rangeOf(bands) {
  if (!bands.length) { const y = new Date().getFullYear(); return { t0: y - 1, t1: y + 0.5, years: [y - 1, y] }; }
  let lo = Infinity, hi = -Infinity;
  for (const b of bands) { lo = Math.min(lo, b.t); hi = Math.max(hi, b.t); }
  const t0 = Math.floor(lo), t1 = Math.ceil((hi + 0.18) * 4) / 4;
  const years = [];
  for (let y = t0; y < t1; y++) years.push(y);
  return { t0, t1, years };
}

/* The journal lane reads "reviews" while every work in it is one. */
export function laneLabel(id, bands) {
  if (id === 'journal' && bands.some((b) => b.lane === 'journal' && b.kind !== 'review')) return { id, label: 'articles' };
  return LANES.find((l) => l.id === id);
}
