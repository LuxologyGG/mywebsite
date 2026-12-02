/*
 * work: one page for everything I have made and done. First the shelf (seven
 * builds, each a small screen of character cells under a big pinned name),
 * then the long version (#timeline, the resume as a lane graph with a figure
 * that morphs as you scroll; /resume lands there). The shelf is also an
 * arcade: the lit screen, the empty slot at its end and the "play tower"
 * chip all open TOWER, where the builds become blocks you stack.
 *
 *   rooms/work/shelf.js     the shelf (desktop rail, phone stack) and its toys
 *   rooms/work/screens.js   the screens' pictures, the glow and the poke rings
 *   rooms/work/timeline.js  the timeline section
 *   rooms/work/figure.js    the timeline's morphing figure
 *   rooms/work/tower.js     TOWER
 */

import { h } from '../core/util.js';
import { nextRoom } from './shared.js';
import { ENTRIES } from '../content/resume.js';
import { CARDS, metaOf } from './work/data.js';
import { mountShelf, afterCarry } from './work/shelf.js';
import { mountTimeline } from './work/timeline.js';
import { createTower } from './work/tower.js';

let live = null; // the room while it is mounted: the palette's commands use it instead of reloading it

export default {
  id: 'work', path: '/work', label: 'work', numeral: 'II',
  title: 'Work · Camron Farjami',
  commands: (go) => [
    // ⌘K finds every build by name or stack and opens the shelf on it
    ...CARDS.map((c) => ({ group: 'Work', label: c.title, hint: metaOf(c), icon: 'II', keys: `${c.tags.join(' ')} ${c.motif || 'homa'}`, run: () => go(`/work?b=${c.id}`, { force: true }) })),
    // and every line of the resume, on the timeline
    ...ENTRIES.map((e) => ({ group: 'Resume', label: `${e.role}, ${e.org}`, hint: e.when, icon: '·', keys: `${e.cat} ${(e.keys || []).join(' ')}`, run: () => (live ? live.reveal(e.id) : go('/work#timeline')) })),
    { group: 'Play', label: 'tower', hint: 'work', icon: '▶', keys: 'game stack blocks builds arcade', run: () => (live ? live.play() : go('/work?play=tower')) },
  ],

  mount(view, ctx) {
    let tower = null;
    const shelf = mountShelf(view, ctx, { onPlay: (at) => tower?.open(at) });
    const sec = h('section', { class: 'part part-timeline', id: 'timeline', 'aria-label': 'Timeline' });
    view.append(sec);
    const timeline = mountTimeline(sec, ctx);
    view.append(nextRoom('work'));
    let holdT = 0;
    tower = createTower(view, {
      cells: ctx.cells,
      // the shelf holds still once the arcade covers it (a poke's ring plays out while it fades in)
      onOpen: () => { clearTimeout(holdT); holdT = setTimeout(() => shelf.pause(true), 320); },
      onClose: () => { clearTimeout(holdT); shelf.pause(false); },
    });

    // /work?play=tower opens the start card once the room has settled in
    const wantPlay = new URLSearchParams(location.search).get('play') === 'tower';
    const unwait = wantPlay ? afterCarry(() => tower.open()) : () => {};

    const me = { play: () => tower.open(), reveal: (id) => timeline.reveal(id) };
    live = me;
    return () => {
      if (live === me) live = null;
      unwait(); clearTimeout(holdT);
      tower.destroy();
      timeline.destroy();
      shelf.destroy();
    };
  },
};
