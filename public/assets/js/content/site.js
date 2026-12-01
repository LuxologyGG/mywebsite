/*
 * site.js: static facts the pages render. Live data (publications, essays,
 * presence, music, counts) comes from the Worker; this is the part that only
 * changes when Camron edits it. Source: resume on Google Drive, Dec 1 2026.
 */

export const EMAIL = 'camron@camr.one';

export const RESUME = {
  driveId: '1bA9wvTvijX-1a-AKlKjlBSv7kB_Fle-W',
  get view() { return `https://drive.google.com/file/d/${this.driveId}/view`; },
  get preview() { return `https://drive.google.com/file/d/${this.driveId}/preview`; },
  get download() { return `https://drive.google.com/uc?export=download&id=${this.driveId}`; },
  synced: '2026-12-01',
};

export const SOCIALS = [
  { id: 'linkedin', label: 'LinkedIn', href: 'https://www.linkedin.com/in/camron-farjami-608822359/' },
  { id: 'github', label: 'GitHub', href: 'https://github.com/LuxologyGG' },
  { id: 'orcid', label: 'ORCID', href: 'https://orcid.org/0009-0007-9651-9681' },
  { id: 'discord', label: 'Discord', href: 'https://discord.com/users/1042651808557977600' },
  { id: 'spotify', label: 'Spotify', href: 'https://open.spotify.com/user/wt4h8d6mugrn5aid768agec53' },
  { id: 'lastfm', label: 'Last.fm', href: 'https://www.last.fm/user/Camronia' },
];

export const HOMA = {
  started: '2026-01-01',
  url: 'https://homa.bio',
  linkedin: 'https://www.linkedin.com/company/homabiology/',
  compounds: 2900,
  interactions: 130000,
};

export const LABS = [
  { when: 'Feb 2025 – now', what: 'Loma Linda University Medical Center', role: 'Researcher', who: 'with <b>Dr. Mojtaba Akhtari</b> · multiple myeloma, case reports' },
  { when: 'Jun 2026 – now', what: 'Cancer and Blood Specialty Clinic', role: 'Research intern', who: 'Long Beach · outpatient hem/onc, manuscripts' },
  { when: 'Sep 2025 – Jun 2026', what: 'USC Norris Comprehensive Cancer Center', role: 'Assistant researcher', who: 'with <b>Dr. George Yaghmour</b> · AML, stem cell transplant' },
  { when: 'Oct – Nov 2026', what: 'Tessier Lab, University of Michigan', role: 'Undergraduate researcher', who: 'protein engineering · Alzheimer\'s, CTE' },
  { when: 'Oct 2026 – now', what: 'UM Student-Run Free Clinic', role: 'Volunteer', who: 'front desk · Pinckney, MI' },
];

export const BUILDS = [
  { title: 'camr.one', year: '2026', role: 'design + code', desc: 'This site. One hand-written ASCII engine, 31 specimens, a Durable Object that knows who is here.', tags: ['vanilla JS', 'Cloudflare Workers', 'canvas'], href: 'https://github.com/LuxologyGG/mywebsite', motif: 'terminal' },
  { title: 'South Bay STEM', year: '2025 – 26', role: 'lead web developer', desc: 'Board member and lead developer for a nonprofit running STEM programs and mentorship in the South Bay.', tags: ['web', 'nonprofit'], href: '', motif: 'sapling' },
  { title: 'Hot Potato', year: '2025', role: 'UCLA CS intern', desc: 'A GPS-based multiplayer mobile game built around real-world interaction. Design, gameplay logic, debugging.', tags: ['mobile', 'GPS', 'game'], href: '', motif: 'voxel' },
  { title: 'Avely', year: 'project', role: 'side project', desc: 'An AI health memory for daily symptom check-ins, with trends and caregiver alerts, plus an ESP8266 check-in device.', tags: ['React Native', 'Supabase', 'Arduino'], href: '', motif: 'watch' },
  { title: 'Fara', year: 'project', role: 'side project', desc: 'A mobile-first AI companion that helps neurodiverse adults with money, social situations and digital life.', tags: ['React Native', 'Claude API', 'Stripe'], href: '', motif: 'eye' },
  { title: 'Sites for people', year: 'ongoing', role: 'freelance', desc: 'Websites for doctors, startups and nonprofits. Fast, honest, and built to be edited by the people who own them.', tags: ['Next.js', 'WordPress', 'design'], href: '', motif: 'spiral' },
];

export const NOW = [
  { when: 'Dec 2026', html: '<strong>First year at Michigan.</strong> Most hours go to CHEM 210.' },
  { when: 'Dec 2026', html: 'Building <strong>Homa</strong> through the optiMize Social Innovation Challenge.' },
  { when: 'weekly', html: 'Front desk at the <strong>student-run free clinic</strong> in Pinckney.' },
  { when: 'Jan 2027', html: 'Oral presentation at the <strong>Western Medical Research Conference</strong>, Carmel.' },
];

/* Selected moments for the home teaser timeline (the full list lives on /resume). */
export const MOMENTS = [
  { y: 2021.1, label: 'Taekwondo instructor, Rolling Hills', pos: 'up' },
  { y: 2022.2, label: '1st Poom black belt, Kukkiwon', pos: 'down' },
  { y: 2025.1, label: 'Loma Linda: hematology/oncology research begins', pos: 'up' },
  { y: 2025.45, label: 'Inflection Grant, 1 of 5 from 350+', pos: 'down' },
  { y: 2025.6, label: 'USMDO silver, top 15% of 1,318', pos: 'up' },
  { y: 2025.7, label: 'USC Norris, stem cell transplant and AML', pos: 'down' },
  { y: 2026.0, label: 'Founded Homa', pos: 'up' },
  { y: 2026.2, label: 'MOASC 2026, presented onstage', pos: 'down' },
  { y: 2026.6, label: 'Started at the University of Michigan', pos: 'up' },
  { y: 2026.8, label: 'BPDCN case report, Curr Res Transl Med', pos: 'down' },
  { y: 2027.05, label: 'WMRC oral presentation, Carmel', pos: 'up' },
];

/* Which specimen illustrates an essay, by keyword. */
export const ESSAY_MOTIFS = [
  [/sisyphus|omelas|camus/i, 'sisyphus'],
  [/suffering|wirehead|pleasure/i, 'neuron'],
  [/conscious/i, 'eye'],
  [/forever|healthspan|120|500|aging|longevity/i, 'hourglass'],
  [/upload|copy you/i, 'terminal'],
  [/natural/i, 'sapling'],
  [/humanity|depravity/i, 'candles'],
  [/algae|living machines|abbm/i, 'algae'],
  [/heidegger|clavicular/i, 'aperture'],
];
export function motifForTitle(title) {
  for (const [re, m] of ESSAY_MOTIFS) if (re.test(title)) return m;
  return 'spiral';
}
