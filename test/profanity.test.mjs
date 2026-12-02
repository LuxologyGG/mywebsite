import { containsProfanity, isCleanTrack, isCleanActivity, isCleanText } from '../src/lib/profanity.js';
import { isPresentable } from '../src/lib/guestbook.js';

const dirty = ['Fuck Love', 'FUCK LOVE', 'fuck love', 'Sh1t Happens', 'B!tch Better Have My Money',
               'f*ck love', 'Motherfucker', 'Bitches Broken Hearts', 'F U C K', 'Fuckin Problems',
               'Shithead', 'Pussy Power', 'Retarded', 'Wanker'];
// (the everyday words the stems used to swallow are clean now: shitake, fire retardant, the Wankel
// engine, pussy willow and pussycat)
const clean = ['ALLES DOPE', 'Scunthorpe', 'Dickinson', 'Cocktail Hour', 'Passenger', 'Classic',
               'Shiitake Dreams', 'Hello', 'Blink-182', 'Cockpit', 'Grass', 'Assassin',
               'Shitake Mushrooms', 'Fire Retardant', 'Wankel Rotary', 'Pussy Willow', 'Pussycat Dolls', 'Pussyfooting'];

let fail = 0;
for (const t of dirty) if (!containsProfanity(t)) { console.log('MISS (should flag):', t); fail++; }
for (const t of clean) if (containsProfanity(t))  { console.log('FALSE POSITIVE:', t); fail++; }

// track + activity shapes
if (isCleanTrack({ name: 'Fuck Love', artist: { name: 'XXX' } })) { console.log('track leak'); fail++; }
if (!isCleanTrack({ name: 'ALLES DOPE', artist: { name: 'Cro' } })) { console.log('track over-filter'); fail++; }
if (isCleanActivity({ name: 'Spotify', title: 'Listening to Spotify', details: 'Fuck Love', state: 'XXXTENTACION' })) { console.log('activity leak'); fail++; }
if (!isCleanActivity({ name: 'Spotify', title: 'Listening to Spotify', details: 'ALLES DOPE', state: 'Cro' })) { console.log('activity over-filter'); fail++; }
if (isCleanActivity({ name: 'Moonlight', state: 'Streaming Shit Big Picture' })) { console.log('game activity leak'); fail++; }

// visitors' words: the stricter screen (more cases in guestbook.test.mjs)
const userDirty = ['go kys', 'ѕһіт', 'f*ck', 'fu ck', 'k1ll yourself', 'what a dyke'];
const userClean = ['Sarah Van Dyke', 'magna cum laude', 'Moby Dick', 'a bit chic', 'therapist', 'grape', ''];
for (const t of userDirty) if (isCleanText(t)) { console.log('MISS (visitor text):', t); fail++; }
for (const t of userClean) if (!isCleanText(t)) { console.log('FALSE POSITIVE (visitor text):', t); fail++; }

// the read-time re-screen runs over every row of a guestbook page: keep it quick
const rows = Array.from({ length: 100 }, (_, i) => ({ name: `visitor ${i}`, body: `hello from somewhere nice, number ${i}. the board is lovely and the map is fun to poke at for a while. ${'go blue '.repeat(i % 20)}` }));
const t0 = performance.now();
for (let k = 0; k < 5; k++) rows.forEach(isPresentable);
const per = (performance.now() - t0) / 5;
if (per > 40) { console.log(`re-screen too slow: ${per.toFixed(1)} ms per 100 rows`); fail++; }

const n = dirty.length + clean.length + 5 + userDirty.length + userClean.length + 1;
console.log(fail === 0 ? `PASS — ${n} cases (re-screen ${per.toFixed(1)} ms per 100 rows)` : `FAIL — ${fail} problem(s)`);
process.exit(fail ? 1 : 0);
