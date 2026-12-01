/**
 * Essays hosted on this site (or not online yet), merged into /api/feed's
 * `writing` list alongside the homa.bio blog and LinkedIn posts.
 *
 * Fields: title, date ("YYYY-MM-DD"), url (root-relative for pages on this
 * site, null when there is nothing to link to), desc, and optionally words,
 * citations and image.
 */
export const WRITING = [
  {
    title: "Living Machines: The Potential of ABBMs for Precision Oncology",
    date: "2026-01-08",
    url: "/Blog/algae/",
    desc: "Why algae-based biohybrid microrobots might reach the hypoxic tumor cores that drugs miss.",
    source: "local",
  },
  {
    title: "A Heideggerian Reading of Clavicular",
    date: "2026-03-01",
    url: null,
    desc:
      "An interpretation revealing the tension between authentic self-creation and conformity to " +
      "shared aesthetic norms.",
    source: "local",
  },
];
