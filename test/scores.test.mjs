// The leaderboard rules (src/lib/scores.js): scores, timing, names, who makes a board.
import { GAMES, BOARD_SIZE, BOARD_NAME_MAX, TICKET_TTL_MS, isGame, checkScore, plausible, checkName, presentableName, makesBoard } from '../src/lib/scores.js';

let fail = 0;
const check = (name, cond) => { console.log((cond ? 'ok   ' : 'FAIL ') + name); if (!cond) fail++; };

// games
check('the four games', JSON.stringify(Object.keys(GAMES).sort()) === JSON.stringify(['keepy', 'pins', 'plane', 'tower']));
check('isGame refuses others and prototype names', !isGame('chess') && !isGame('toString') && !isGame('__proto__') && !isGame(undefined) && isGame('tower'));

// scores
check('a whole positive score within the game is fine', checkScore('keepy', 12).ok && checkScore('pins', 5000).ok);
check('zero, negative, fractions, strings, NaN are not scores', ['keepy'].every((g) => [0, -3, 1.5, '12', NaN, Infinity, null].every((s) => !checkScore(g, s).ok)));
check('above what the game can give', !checkScore('pins', 5001).ok && checkScore('pins', 5001).error === 'that score is not possible');
check('an unknown game', checkScore('chess', 3).error === 'unknown game');

// timing
const t0 = 1_000_000;
check('keepy: 12 bumps in 1 s is too quick', !plausible('keepy', 12, t0, t0 + 1000));
check('keepy: 12 bumps in 5 s is fine', plausible('keepy', 12, t0, t0 + 5000));
check('tower: 30 floors in 4 s is too quick, in 20 s fine', !plausible('tower', 30, t0, t0 + 4000) && plausible('tower', 30, t0, t0 + 20000));
check('plane: 300 m in 2 s is too quick, in 10 s fine', !plausible('plane', 300, t0, t0 + 2000) && plausible('plane', 300, t0, t0 + 10000));
check('pins: five throws take a few seconds', !plausible('pins', 3000, t0, t0 + 1000) && plausible('pins', 3000, t0, t0 + 9000));
check('a ticket from the future or past its time is refused', !plausible('keepy', 1, t0, t0 - 5) && !plausible('keepy', 1, t0, t0 + TICKET_TTL_MS + 1));

// names
check('a plain name is fine (and trimmed)', checkName('  maya ').ok && checkName('  maya ').name === 'maya');
check('no name', checkName('').error === 'a name, please' && checkName('   ').error === 'a name, please' && checkName(42).error === 'a name, please');
check(`more than ${BOARD_NAME_MAX} characters`, checkName('abcdefghijklmnopq').error === `${BOARD_NAME_MAX} characters at most` && checkName('abcdefghijklmnop').ok);
check('links are refused', checkName('go to evil.com').error === 'no links in the name' && checkName('https://x.co').error === 'no links in the name');
check('profanity is refused', checkName('fuck you').error === 'keep the name clean' && checkName('sh1t').error === 'keep the name clean');
check('mashing, zalgo and reserved names are refused', !checkName('x'.repeat(12)).ok && !checkName('h\u0336\u0337\u0338\u0339\u033ai\u0336\u0337\u0338\u0339').ok && checkName('admin').error === 'that name is taken');
check('everyday words are fine', ['Dickinson', 'cocktail', 'Scunthorpe', 'assassin'].every((n) => checkName(n).ok));
check('emoji count as one character each', checkName('🔥🧠🩸✨☕🫀🔥🧠🩸✨☕🫀🔥🧠🩸✨').ok);
check('presentable on read', presentableName('maya') && !presentableName('fuck') && !presentableName('') && !presentableName(null));

// who makes the board
const full = Array.from({ length: BOARD_SIZE }, (_, i) => 100 - i * 5); // 100 .. 55
check('an empty board takes any score above zero', makesBoard(1, []) && !makesBoard(0, []));
check('a full board needs more than its last row', makesBoard(56, full) && !makesBoard(55, full) && !makesBoard(10, full));
check('a short board takes anything above zero', makesBoard(1, full.slice(0, 3)));

console.log(fail === 0 ? '\nPASS — leaderboards' : `\nFAIL — ${fail} case(s)`);
process.exit(fail ? 1 : 0);
