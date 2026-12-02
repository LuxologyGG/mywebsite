/*
 * work/data.js: the seven things on the shelf, Homa first. Everything comes
 * from content/site.js; the Homa copy is the same sentence the home field
 * tells (content/topics.js) and its stack is the one on the resume
 * (content/resume.js), so nothing here is new information.
 */

import { HOMA, BUILDS } from '../../content/site.js';
import { nf } from '../../core/util.js';

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const host = (href) => { try { return new URL(href).hostname.replace(/^www\./, ''); } catch { return ''; } };

export const STATS = {
  compounds: `${nf(HOMA.compounds)}+`,
  interactions: `${nf(HOMA.interactions)}+`,
};

export const CARDS = [
  {
    id: 'homa', title: 'Homa', year: HOMA.started.slice(0, 4), role: 'founder', wide: true, motif: null,
    desc: 'The supplement industry sells bottles. Homa shows the biology: every compound mapped to the pathway it acts on, the evidence graded, the interactions checked. It is in Michigan\'s optiMize Social Innovation Challenge. Mechanism, not marketing.',
    facts: [['compounds', STATS.compounds], ['interactions', STATS.interactions]],
    tags: ['Next.js', 'Supabase', 'Clerk', 'Cloudflare'],
    href: HOMA.url, link: host(HOMA.url),
  },
  ...BUILDS.map((b) => ({
    id: slug(b.title), title: b.title, year: b.year, role: b.role, wide: false, motif: b.motif,
    desc: b.desc, facts: [], tags: b.tags,
    href: b.href || '', link: b.href ? (host(b.href) === 'github.com' ? 'source on github' : host(b.href)) : '',
  })),
];

/* "2026 · founder"; a year that is not a year ("project") is left out rather than repeated. */
export function metaOf(card) {
  return /\d/.test(card.year) || card.year === 'ongoing' ? `${card.year} · ${card.role}` : card.role;
}

export const pad2 = (n) => String(n).padStart(2, '0');
export const cardIndex = (id) => CARDS.findIndex((c) => c.id === id);
