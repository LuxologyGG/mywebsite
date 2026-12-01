/*
 * topics.js: every specimen in the field is a piece of Camron, and every one
 * has a story. The field picks a handful at random on each visit; the index
 * lists all of them. Facts here come from the resume (Google Drive, Dec 2026),
 * ORCID, homa.bio, and Camron's own list. Keep it that way: no invented detail.
 */

export const TOPICS = [
  {
    id: 'hemonc', motif: 'rbc', fig: 1, weight: 3,
    title: 'Hematology & oncology', specimen: 'erythrocytes, tumbling',
    story: 'Most of my research record lives here. Case reports out of USC Norris and Loma Linda, including a BPDCN that surfaced after a stem cell transplant, a review of zinc deficiency anemia in Hematology Reports, and a myeloma talk at the Western Medical Research Conference in January. I want to be an oncologist. What hooks me is the mechanism: one missing mineral, one lineage switch, and a whole blood count rewrites itself.',
    links: [{ label: 'publications', href: '#research' }, { label: 'ORCID', href: 'https://orcid.org/0009-0007-9651-9681' }],
  },
  {
    id: 'clinic', motif: 'ecg', fig: 2, weight: 2,
    title: 'Clinical medicine', specimen: 'lead II, sinus rhythm',
    story: 'Research is the why. Patients are the point. I volunteer at the front desk of the University of Michigan Student-Run Free Clinic in Pinckney and intern at the Cancer and Blood Specialty Clinic in Long Beach, which keeps the pre-med track tied to real rooms with real people in them.',
    links: [{ label: 'resume', href: '/resume' }],
  },
  {
    id: 'bioeng', motif: 'algae', fig: 3, weight: 2,
    title: 'Bioengineering', specimen: 'Chlamydomonas, armed',
    story: 'Living Machines is my proposal to steer algae-based microrobots into the oxygen-starved cores of tumors, the places drugs struggle to reach. It won an Inflection Grant, one of five from 350+ applicants. This fall I trained in protein engineering at the Tessier Lab on Alzheimer\'s disease and CTE. Chlamydomonas swims toward light, so move your cursor and it will follow.',
    links: [{ label: 'read the paper', href: '/Blog/algae/' }],
  },
  {
    id: 'neuro', motif: 'neuron', fig: 4, weight: 2,
    title: 'Neuroscience & cognition', specimen: 'pyramidal neuron, firing',
    story: 'I care how the brain works and how far it can be pushed. That covers the Jonides working memory lab and the meta-analysis I am writing on nootropics and matrix reasoning. The red pulses running down the axon are action potentials. Hover and it fires faster.',
    links: [],
  },
  {
    id: 'orgo', motif: 'benzene', fig: 5, weight: 1,
    title: 'Organic chemistry', specimen: 'phenol, mid-mechanism',
    story: 'CHEM 210 is where most of my hours went this semester. I do not memorize reactions. I push the electrons until the mechanism explains itself, and the red arrow is me doing exactly that.',
    links: [],
  },
  {
    id: 'philosophy', motif: 'sisyphus', fig: 6, weight: 2,
    title: 'Philosophy & the hedonistic imperative', specimen: 'Sisyphus, uphill',
    story: 'The hedonistic imperative is the idea that we could engineer suffering out of biology. It is in my resume bio, I was treasurer of the Philosophy Club, and I keep writing about it: abolishing suffering, wireheading, Omelas and Camus. One must imagine Sisyphus with better neurochemistry.',
    links: [{ label: 'essays', href: '#writing' }],
  },
  {
    id: 'code', motif: 'terminal', fig: 7, weight: 2,
    title: 'Code & the web', specimen: 'terminal, mid-deploy',
    story: 'This site, Homa on Next.js and Supabase, and a run of sites for doctors, startups and nonprofits. Code is the most honest medium I have. It runs or it does not.',
    links: [{ label: 'GitHub', href: 'https://github.com/LuxologyGG' }],
  },
  {
    id: 'agents', motif: 'agents', fig: 8, weight: 1,
    title: 'AI agents & automation', specimen: 'agent fleet, orchestrated',
    story: 'I treat AI like a team I manage. Grok Bot, fleets of agents with their own jobs, and an always-on desktop that keeps them working while I am in lab or asleep. Most of Homa\'s data enrichment and quality control ran through a setup like this one.',
    links: [],
  },
  {
    id: 'homa', motif: 'homa', fig: 9, weight: 3,
    title: 'Homa', specimen: 'supplement stack, open',
    story: 'My company, and the thing I am proudest of. The supplement industry sells bottles. Homa shows the biology: every compound mapped to the pathway it acts on, the evidence graded, the interactions checked, across 2,900+ compounds and 130,000+ interaction entries. It is in Michigan\'s optiMize Social Innovation Challenge. Mechanism, not marketing.',
    links: [{ label: 'homa.bio', href: 'https://homa.bio' }],
  },
  {
    id: 'nootropics', motif: 'caffeine', fig: 10, weight: 1,
    title: 'Nootropics & compounds', specimen: 'caffeine, C8H10N4O2',
    story: 'The most popular nootropic on Earth, turning in three dimensions, oxygens in red. Compounds are the lens I use for almost everything: Homa\'s database, the meta-analysis, and an unreasonable number of tabs about receptor binding.',
    links: [{ label: 'homa.bio', href: 'https://homa.bio' }],
  },
  {
    id: 'founder', motif: 'sapling', fig: 11, weight: 1,
    title: 'Entrepreneurship', specimen: 'sapling, early',
    story: 'The founder side sits next to the doctor side, not instead of it. Homa, optiMize and my ELP application all start from the same place. If the thing should exist and does not, build it.',
    links: [],
  },
  {
    id: 'design', motif: 'spiral', fig: 12, weight: 1,
    title: 'Design', specimen: 'golden spiral, drawing itself',
    story: 'I design what I build, I am an Adobe Student Ambassador at Michigan, and I applied for a founding designer role. This page is a design piece too. Every glyph in the field behind it was placed by a function I wrote.',
    links: [],
  },
  {
    id: 'debate', motif: 'iceberg', fig: 13, weight: 2,
    title: 'Policy debate', specimen: 'iceberg, mostly submerged',
    story: 'Four years of varsity policy, a TOC bid, a top-50 national ranking, and a summer at the Michigan Debate Institute. The Arctic topic taught me the iceberg rule: the claim is the small part above the water. Debate is still how I think.',
    links: [],
  },
  {
    id: 'tkd', motif: 'belt', fig: 14, weight: 1,
    title: 'Taekwondo', specimen: '1st Poom belt, red and black',
    story: 'A 1st Poom black belt from Kukkiwon, and 150+ classes taught at Rolling Hills Taekwondo. A Poom belt really is half red, half black. Teaching kids to kick straight taught me more about discipline than earning it did.',
    links: [],
  },
  {
    id: 'lifting', motif: 'barbell', fig: 15, weight: 1,
    title: 'Lifting', specimen: 'barbell, mid-rep',
    story: 'A set split, every session logged. The gym is the one meeting I never move.',
    links: [],
  },
  {
    id: 'biometrics', motif: 'watch', fig: 16, weight: 1,
    title: 'Biometrics', specimen: 'wrist, resting',
    story: 'A Garmin band tracks me around the clock: sleep, HRV, resting heart rate. It is where the medicine side and the self-optimization side share one dataset. Mine. Hover and watch the number climb.',
    links: [],
  },
  {
    id: 'skiing', motif: 'skier', fig: 17, weight: 2,
    title: 'Skiing', specimen: 'skier, carving',
    story: 'One of the three free-time things in my bio, next to code and the hedonistic imperative. I have skied long enough to know looks can kill.',
    links: [],
  },
  {
    id: 'piano', motif: 'piano', fig: 18, weight: 1,
    title: 'Piano', specimen: 'two octaves, unaccompanied',
    story: 'My music outlet, and the only thing on this list with no data attached to it.',
    links: [],
  },
  {
    id: 'cooking', motif: 'pomegranate', fig: 19, weight: 2,
    title: 'Persian cooking', specimen: 'pomegranate, ripe',
    story: 'Saffron, tahdig, pomegranate. Persian food is color and patience, and the crispy rice at the bottom of the pot is worth every minute it takes. Hover and the fruit splits open.',
    links: [],
  },
  {
    id: 'film', motif: 'aperture', fig: 20, weight: 1,
    title: 'Film', specimen: 'iris diaphragm, seven blades',
    story: 'I review movies for framing and color first, plot second. It is the same eye I design with.',
    links: [],
  },
  {
    id: 'markets', motif: 'candles', fig: 21, weight: 1,
    title: 'Markets & trading', specimen: 'candlesticks, live',
    story: 'Prediction markets and a stock account an AI manages for me. It is the numbers and risk side of me, and an honest scoreboard for my own predictions.',
    links: [],
  },
  {
    id: 'gaming', motif: 'voxel', fig: 22, weight: 1,
    title: 'Gaming with friends', specimen: 'block, unbroken',
    story: 'I am setting up a Minecraft server so my friend group has somewhere to meet through college. Same world, wherever everyone ends up. Hover long enough and the block breaks.',
    links: [],
  },
  {
    id: 'annarbor', motif: 'bicycle', fig: 23, weight: 2,
    title: 'Ann Arbor', specimen: 'commuter, eastbound',
    story: 'Biking to class from Oxford, through the snow when it comes, is how the Michigan chapter of my life started.',
    links: [],
  },
  {
    id: 'pv', motif: 'lighthouse', fig: 24, weight: 2,
    title: 'Palos Verdes', specimen: 'lighthouse, Point Vicente',
    story: 'Home is the coast: the cliffs, the Pacific, the lighthouse at Point Vicente. The ocean balances out the Michigan snow on this page. Hover and the beam finds you.',
    links: [],
  },
  {
    id: 'scioly', motif: 'gears', fig: 25, weight: 1,
    title: 'Science competitions', specimen: 'gear train, 14:8:6',
    story: 'First place in Machines at Science Olympiad, and a USMDO silver, 150 out of 160 and top 15% of 1,318. The competitive science started early.',
    links: [],
  },
  {
    id: 'aerospace', motif: 'rocket', fig: 26, weight: 1,
    title: 'Aerospace', specimen: 'sounding rocket, ascending',
    story: 'I co-founded the Aerospace Club at my high school. Flight is the engineering interest that lives outside medicine.',
    links: [],
  },
  {
    id: 'pickleball', motif: 'pickleball', fig: 27, weight: 1,
    title: 'Pickleball', specimen: 'rally, unforced',
    story: 'I play with friends whenever we can get a court. It is the most social thing on this list.',
    links: [],
  },
  {
    id: 'longevity', motif: 'hourglass', fig: 28, weight: 1,
    title: 'Longevity', specimen: 'hourglass, running',
    story: 'Healthspan is the better question. I write about aging at homa.bio: the 120-year-old freshman, what is wrong with wanting to live forever, whether you would still be you at 500.',
    links: [{ label: 'essays', href: '#writing' }],
  },
  {
    id: 'consciousness', motif: 'eye', fig: 29, weight: 1,
    title: 'Consciousness', specimen: 'eye, attending',
    story: 'Was consciousness a misstep? I wrote 5,000 words trying to answer that. The eye is watching your cursor, which is more or less the point.',
    links: [{ label: 'the essay', href: 'https://homa.bio/blog/was-consciousness-a-misstep' }],
  },
  {
    id: 'protein', motif: 'helix', fig: 30, weight: 1,
    title: 'Protein engineering', specimen: 'alpha helix, turning',
    story: 'This fall I trained in protein engineering at the Tessier Lab, working on Alzheimer\'s disease and chronic traumatic encephalopathy under PhD mentor Kai Rubach. The helix is the shape most of that work comes back to.',
    links: [],
  },
  {
    id: 'antibodies', motif: 'antibody', fig: 31, weight: 1,
    title: 'Monoclonal antibodies', specimen: 'IgG, conjugated',
    story: 'Two of my projects are about antibodies. My first-author case report looked at hyperammonemia with inotuzumab ozogamicin, an antibody carrying calicheamicin, and the January talk is on how dexamethasone potentiates daratumumab in multiple myeloma.',
    links: [{ label: 'publications', href: '#research' }],
  },
];

export const TOPIC_BY_ID = Object.fromEntries(TOPICS.map((t) => [t.id, t]));
export const TOPIC_BY_MOTIF = Object.fromEntries(TOPICS.map((t) => [t.motif, t]));
export const figLabel = (t) => `fig. ${String(t.fig).padStart(2, '0')}`;
