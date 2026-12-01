/* motifs.js: one registry for every specimen the field can draw. */
import { SCIENCE } from './motifs-science.js';
import { LIFE } from './motifs-life.js';
import { MAKE } from './motifs-make.js';

export const MOTIFS = { ...SCIENCE, ...LIFE, ...MAKE };

/* Rough on-screen footprint (local units) used for spacing and picking. */
export function footprint(motif, s) {
  return motif.bound(s) * (s.scale || 1);
}
