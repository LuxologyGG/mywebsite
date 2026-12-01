/**
 * Publications and presentations that ORCID and Crossref do not list yet
 * (today they are only on the résumé). /api/feed merges these with the live
 * sources. When a work later appears upstream with the same DOI or a
 * near-identical title it is folded into that entry automatically, so nothing
 * here has to be deleted when that happens.
 *
 * Fields:
 *   title    required
 *   venue    journal, conference or server
 *   date     "YYYY", "YYYY-MM" or "YYYY-MM-DD"
 *   type     "journal-article" | "case-report" | "abstract" | "presentation" |
 *            "preprint" | "working-paper" | "other"
 *   doi      bare DOI ("10.1016/...")
 *   url      only when there is no DOI, or to override the doi.org link
 *   authors  ["First Last", ...] in byline order
 *   role     "first author" | "co-author" (derived from authors when omitted)
 *   note     short qualifier shown as-is, e.g. "Poster"
 */
export const PUBLICATIONS = [
  {
    title:
      "Post-Transplant Lineage Transformation to Blastic Plasmacytoid Dendritic Cell Neoplasm in " +
      "Advanced Systemic Mastocytosis with Associated CMML: A Case Report",
    venue: "Current Research in Translational Medicine",
    date: "2026-10",
    type: "case-report",
    doi: "10.1016/j.retram.2026.103615",
    authors: [
      "Omar Khaled",
      "Alexander Woodman",
      "Camron Farjami",
      "Zachary Goldstein",
      "Eric Leon Tam",
      "Karrune Woan",
      "Preet Chaudhary",
      "Amir Ali",
      "Imran S Siddiqi",
      "George Yaghmour",
    ],
    role: "co-author",
  },
  {
    title:
      "Altered Mental Status and Prolonged Hyperammonemia Associated with Inotuzumab Ozogamicin " +
      "and Proposed Calicheamicin Syndrome: A Case Report",
    venue: "International Journal of Cancer Care and Delivery",
    date: "2026-09",
    type: "abstract",
    doi: "10.53876/001a.129757",
    authors: ["Camron Farjami", "Derek Tai", "Mojtaba Akhtari"],
    role: "first author",
  },
  {
    title: "More than a Trace: Manganese Deficiency as an Under-Recognized Cause of Chronic Anemia",
    date: "2025",
    type: "case-report",
  },
  {
    title:
      "Dexamethasone Potentiates the Efficacy of Anti-CD38 Monoclonal Antibodies, Daratumumab in " +
      "Multiple Myeloma: A Mechanistic and Focus Literature Review",
    venue: "Western Medical Research Conference, Carmel, CA",
    date: "2027-01",
    type: "presentation",
    role: "co-author",
    note: "Accepted oral presentation",
  },
  {
    title:
      "Intensive Combination Immuno-Chemotherapy in a Bedbound Patient With High Disease Burden " +
      "Multiple Myeloma",
    venue: "MOASC 2026 Oncology Leadership & Research Summit",
    date: "2026",
    type: "presentation",
    note: "Poster",
  },
];
