/*
 * writing/marks.js: the small marks set in the margin beside each essay,
 * drawn by hand in the mono's own characters, like a printer's ornament.
 * Each is a few lines of type on the 7 x 11 cell grid. Shading characters
 * (░ ▒ · : ~) print a tone lighter than the strokes.
 */

export const MARKS = {
  // Sisyphus: the boulder, the man under it, the hill
  boulder: String.raw`
                 .--.
             o__(░▒▒░)
            ╱    '--'
           ╱╲     _.-'
          ╱  ╲_.-'
          _.-'
      _.-'
  _.-'`,
  // the eye
  eye: String.raw`
      _.--""--._
   .-'          '-.
  <      ( ● )     >
   '-.          .-'
      '--.__.--'`,
  // the hourglass
  hourglass: String.raw`
   .-------.
    \░░░░░/
     \░░░/
      \:/
      /:\
     / · \
    /▒▒▒▒▒\
   '-------'`,
  // a double helix
  helix: String.raw`
  ╲    ╱╲    ╱╲    ╱
   ╲--╱  ╲--╱  ╲--╱
   ╱--╲  ╱--╲  ╱--╲
  ╱    ╲╱    ╲╱    ╲`,
  // a balance: neither sedation nor romanticized pain
  scale: String.raw`
         o
    ─────┼─────
   ╱ ╲   │   ╱ ╲
  ╱   ╲  │  ╱   ╲
  ╲___╱  │  ╲___╱
       ──┼──`,
  // a wire into the head
  wire: String.raw`
        │
        │
     .--┼--.
    ( ~ │ ~ )
    (  ~●~  )
     '-----'`,
  // a candle: what lights the room can burn it
  candle: String.raw`
        (
       ) )
       (·)
      .-'-.
      | ░ |
      | ░ |
     _|___|_`,
  // a mortarboard, for the oldest freshman
  cap: String.raw`
       _.-'-._
    .-'       '-.
    '-._     _.-'│
       |'-.-'|   │
       |     |   ·
       '-----'`,
  // two loops: forever
  forever: String.raw`
    .--.      .--.
   /    \    /    \
  |      '..'      |
  |      .''.      |
   \    /    \    /
    '--'      '--'`,
  // a heartbeat: the days, not the record
  pulse: String.raw`
            ╱╲
───────────╱  ╲    ╱───────
               ╲  ╱
                ╲╱`,
  // the ship of Theseus, plank by plank
  ship: String.raw`
          │╲
          │ ╲
          │  ╲
          │░░░╲
   _______│_____╲__
   ╲  ·  ·  ·  ·  ╱
  ~~~~~~~~~~~~~~~~~~~~`,
  // a copy of a copy
  copy: String.raw`
   +--------+
   |   ●    |--+
   |        |  |
   +--------+  |
      | ○      |
      +--------+`,
  // a hand mirror
  mirror: String.raw`
      .-""-.
     /  ░   \
    |  ░     |
     \      /
      '-..-'
        ||
        ||
        ''`,
  // a sprout: how things are is where it begins
  sprout: String.raw`
       _    _
      ( '..' )
        '││'
         ││
   ~~~~~~││~~~~~~
   ░░░░░░░░░░░░░░`,
  // a swimming cell with its two flagella
  cell: String.raw`
     ╲      ╱
      ╲    ╱
       .--.
      ( ·· )
      (·  ·)
       '--'`,
  // three stars, when nothing else fits
  asterism: String.raw`
       *
     *   *`,
  // the room's game, parked: a paper dart from the side (the plane plane.js flies)
  plane: String.raw`
|${'`'}-._
>====>
|_.-'`,
};

const RULES = [
  [/sisyphus|omelas|camus|kind word/i, 'boulder'],
  [/abolish|suffering/i, 'scale'],
  [/wirehead/i, 'wire'],
  [/superiority|humanity|deprav/i, 'candle'],
  [/freshman|\b120\b/i, 'cap'],
  [/forever|immortal/i, 'forever'],
  [/healthspan|heart/i, 'pulse'],
  [/still be you|\b500\b|identity/i, 'ship'],
  [/conscious|perceiv|see\b/i, 'eye'],
  [/upload|copy you|copies/i, 'copy'],
  [/heidegger|clavicular|mirror|beauty|looks/i, 'mirror'],
  [/natural/i, 'sprout'],
  [/living machines|algae|abbm|microrobot/i, 'cell'],
  [/aging|ageing|longevity|lifespan|time/i, 'hourglass'],
  [/dna|gene|helix|protein|cell/i, 'helix'],
];

export const markFor = (title) => (RULES.find(([re]) => re.test(title || '')) || [, 'asterism'])[1];

const DIM = new Set([...'░▒▓·:~']);

/* Lines of the mark, trimmed of the leading newline, with its size in cells. */
const SHAPES = new Map();
export function shapeOf(id) {
  let s = SHAPES.get(id);
  if (!s) {
    const lines = (MARKS[id] || MARKS.asterism).replace(/^\n/, '').split('\n');
    s = { lines, w: Math.max(...lines.map((l) => [...l].length)), h: lines.length };
    SHAPES.set(id, s);
  }
  return s;
}
export const isDim = (ch) => DIM.has(ch);
