/*
 * writing/book.js: the essays arranged as a book's contents. Parts in a fixed
 * reading order (not by date); within a part, the known essays keep the order
 * they are meant to be read in, and anything new lands at the end of the part
 * its title points to, newest first, or in V. Notes when it points nowhere.
 */

const key = (s) => String(s || '').toLowerCase().replace(/[’'"“”]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

export const PARTS = [
  {
    id: 'suffering', n: 'I', name: 'On suffering',
    order: ['not even a kind word', 'should we abolish suffering', 'the wireheading problem', 'the superiority of humanity'],
    re: /suffer|sisyphus|omelas|camus|wirehead|pleasure|pain|cruel|deprav|kind word|misery|happiness/i,
  },
  {
    id: 'longer', n: 'II', name: 'On living longer',
    order: ['the 120 year old freshman', 'whats wrong with wanting to live forever', 'healthspan is the better question', 'would you still be you at 500'],
    re: /forever|healthspan|lifespan|longevity|ageing|aging|immortal|live longer|old age|centenarian/i,
  },
  {
    id: 'minds', n: 'III', name: 'On minds',
    order: ['was consciousness a misstep', 'would mind uploading save you', 'a heideggerian reading of clavicular', 'natural is not an argument'],
    re: /conscious|mind|upload|heidegger|clavicular|natural|identity|selfhood|brain/i,
  },
  {
    id: 'papers', n: 'IV', name: 'Papers',
    order: ['living machines'],
    re: /abbm|algae|microrobot|oncology|tumou?r|myeloma|leukemia|anemia|case report|preprint/i,
  },
  { id: 'notes', n: 'V', name: 'Notes', order: [], re: null },
];

export const SOURCES = [
  { id: 'all', label: 'all' },
  { id: 'homa', label: 'homa.bio' },
  { id: 'linkedin', label: 'linkedin' },
  { id: 'local', label: 'here' },
];
export const sourceLabel = (s) => (SOURCES.find((x) => x.id === s)?.label || s || '');

function partOf(post) {
  const k = key(post.title);
  for (const p of PARTS) {
    const at = p.order.findIndex((o) => k.startsWith(o));
    if (at >= 0) return { part: p, rank: at };
  }
  for (const p of PARTS) if (p.re && p.re.test(post.title || '')) return { part: p, rank: Infinity };
  return { part: PARTS[PARTS.length - 1], rank: Infinity };
}

/* [{ part, posts: [post...] }] in reading order, empty parts left out. */
export function arrange(posts) {
  const by = new Map(PARTS.map((p) => [p.id, []]));
  for (const post of posts) {
    const { part, rank } = partOf(post);
    by.get(part.id).push({ post, rank });
  }
  return PARTS.map((part) => ({
    part,
    posts: by.get(part.id)
      .sort((a, b) => (a.rank - b.rank) || String(b.post.date).localeCompare(String(a.post.date)))
      .map((x) => x.post),
  })).filter((x) => x.posts.length);
}

/* A contents line keeps the title proper; a long subtitle after the colon goes to the screen reader only. */
export function splitTitle(title) {
  const t = String(title || '').trim();
  const at = t.indexOf(':');
  if (at > 10 && t.length > 44) return { main: t.slice(0, at), rest: t.slice(at) };
  return { main: t, rest: '' };
}

/* The note's line: the first sentence of the description (two when the first is very short). */
export function firstLine(desc) {
  const d = String(desc || '').trim();
  if (!d) return '';
  const parts = d.match(/[^.?!]+[.?!]+(\s|$)|[^.?!]+$/g) || [d];
  let out = parts[0].trim();
  if (out.length < 34 && parts[1]) out = `${out} ${parts[1].trim()}`;
  return out;
}
