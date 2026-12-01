/*
 * resume.js: the interactive timeline's data. Source of truth is the PDF in
 * Google Drive (Farjami_Camron_Resume.pdf, modified Dec 1 2026); the page
 * embeds that PDF directly, so this file only drives the scrolling version.
 * Keep entries factual and in the resume's own words where possible.
 */

export const SYNCED = 'Dec 1, 2026';

export const CATS = {
  research: 'research',
  clinical: 'clinical',
  building: 'building',
  teaching: 'teaching',
  school: 'school',
  honors: 'honors',
};

export const ENTRIES = [
  {
    id: 'wmrc', year: 2027, start: '2027-01', when: 'Jan 2027', cat: 'research', motif: 'antibody',
    role: 'Oral presentation, accepted', org: 'Western Medical Research Conference', where: 'Carmel, CA',
    keys: ['multiple myeloma', 'daratumumab', 'co-author'],
    bullets: ['Dexamethasone Potentiates the Efficacy of Anti-CD38 Monoclonal Antibodies, Daratumumab in Multiple Myeloma: A Mechanistic and Focus Literature Review.'],
  },
  {
    id: 'umsrfc', year: 2026, start: '2026-10', when: 'Oct 2026 – now', cat: 'clinical', motif: 'ecg',
    role: 'Volunteer', org: 'UM Student-Run Free Clinic (UMSRFC)', where: 'Pinckney, MI',
    keys: ['free clinic', 'front desk', 'HIPAA'],
    bullets: ['Onboarded as a front-desk volunteer at the University of Michigan\'s student-run free clinic and completed HIPAA training.'],
  },
  {
    id: 'tessier', year: 2026, start: '2026-10', when: 'Oct – Nov 2026', cat: 'research', motif: 'helix',
    role: 'Undergraduate researcher', org: 'Tessier Lab, University of Michigan', where: 'Ann Arbor, MI',
    keys: ['protein engineering', 'Alzheimer\'s', 'CTE'],
    bullets: ['Trained in protein engineering research on Alzheimer\'s disease and chronic traumatic encephalopathy (CTE) under PhD mentor Kai Rubach.', 'Completed 4 University of Michigan EHS laboratory safety trainings.'],
  },
  {
    id: 'bpdcn', year: 2026, start: '2026-10', when: 'Oct 2026', cat: 'research', motif: 'rbc',
    role: 'Case report, published', org: 'Current Research in Translational Medicine', where: 'USC Norris',
    keys: ['BPDCN', 'systemic mastocytosis', 'CMML'],
    bullets: ['Post-Transplant Lineage Transformation to Blastic Plasmacytoid Dendritic Cell Neoplasm in Advanced Systemic Mastocytosis with Associated CMML: A Case Report.'],
    link: 'https://doi.org/10.1016/j.retram.2026.103615',
  },
  {
    id: 'ijccd', year: 2026, start: '2026-09', when: 'Sep 2026', cat: 'research', motif: 'antibody',
    role: 'First-author case report', org: 'International Journal of Cancer Care and Delivery', where: 'conference abstract',
    keys: ['inotuzumab ozogamicin', 'hyperammonemia', 'first author'],
    bullets: ['Altered Mental Status and Prolonged Hyperammonemia Associated with Inotuzumab Ozogamicin and Proposed Calicheamicin Syndrome: A Case Report.'],
    link: 'https://doi.org/10.53876/001a.129757',
  },
  {
    id: 'adobe', year: 2026, start: '2026-08', when: 'Aug 2026 – now', cat: 'building', motif: 'spiral',
    role: 'Student Ambassador', org: 'Adobe', where: 'Ann Arbor, MI',
    keys: ['Adobe Express', 'content creation', 'campus events'],
    bullets: ['Selected for the Adobe Student Ambassador Program to represent Adobe at the University of Michigan.'],
  },
  {
    id: 'umich', year: 2026, start: '2026-08', when: 'Aug 2026 – May 2030', cat: 'school', motif: 'bicycle',
    role: 'B.S. Biology, minor in Business (intended)', org: 'University of Michigan', where: 'Ann Arbor, MI',
    keys: ['pre-med', 'first year'],
    bullets: ['First-year undergraduate on the pre-medical track.'],
  },
  {
    id: 'zinc', year: 2026, start: '2026-08', when: 'Aug 2026', cat: 'research', motif: 'rbc',
    role: 'Narrative review, published', org: 'Hematology Reports', where: 'MDPI',
    keys: ['zinc deficiency', 'anemia', 'review'],
    bullets: ['A Narrative Review of Zinc Deficiency-Associated Anemia. A preprint version appeared on Preprints.org in June 2026.'],
    link: 'https://doi.org/10.3390/hematolrep18040060',
  },
  {
    id: 'cbsc', year: 2026, start: '2026-06', when: 'Jun 2026 – now', cat: 'clinical', motif: 'rbc',
    role: 'Research intern', org: 'Cancer and Blood Specialty Clinic (CBSC)', where: 'Long Beach, CA',
    keys: ['hematology', 'oncology', 'clinical research'],
    bullets: ['Support hematology/oncology research in an outpatient clinical setting, contributing to case reports and manuscript preparation.'],
  },
  {
    id: 'homa', year: 2026, start: '2026-01', when: '2026 – now', cat: 'building', motif: 'homa',
    role: 'Founder & builder', org: 'Homa (homa.bio)', where: 'Remote',
    keys: ['Next.js', 'Supabase', 'Clerk', 'Cloudflare'],
    bullets: ['Building an AI-personalized nootropics and supplement platform that generates custom compound stacks.', 'Architected a 2,900+ compound database with large-scale interaction and dosage data behind a single safe write path.', 'Developing Homa through the University of Michigan optiMize Social Innovation Challenge (2026–2027).'],
    link: 'https://homa.bio',
  },
  {
    id: 'moasc', year: 2026, start: '2026-03', when: '2026', cat: 'honors', motif: 'antibody',
    role: 'Presenter, Certificate of Presentation', org: 'MOASC 2026 Oncology Leadership & Research Summit', where: 'California',
    keys: ['poster', 'multiple myeloma', 'onstage'],
    bullets: ['Presented onstage as one of three high school students in attendance.', 'Poster: Intensive Combination Immuno-Chemotherapy in a Bedbound Patient With High Disease Burden Multiple Myeloma.'],
  },
  {
    id: 'afmr', year: 2026, start: '2026-01', when: '2026', cat: 'honors', motif: 'hourglass',
    role: 'Certificate Member', org: 'American Federation for Medical Research (AFMR)', where: '',
    keys: ['membership'],
    bullets: ['Certificate member of the American Federation for Medical Research.'],
  },
  {
    id: 'usc', year: 2025, start: '2025-09', when: 'Sep 2025 – Jun 2026', cat: 'research', motif: 'neuron',
    role: 'Assistant researcher', org: 'USC Norris Comprehensive Cancer Center', where: 'Los Angeles, CA',
    keys: ['AML', 'stem cell transplant', 'multidisciplinary care'],
    bullets: ['Researched under Dr. George Yaghmour, MD in hematology/oncology, gaining clinical exposure to AML regimens, stem cell transplantation, and multidisciplinary care coordination.', 'Co-authored 4 published case reports, including a novel presentation of Blastic Plasmacytoid Dendritic Cell Neoplasm arising in a patient with systemic mastocytosis.'],
  },
  {
    id: 'nyas', year: 2025, start: '2025-08', when: 'Aug 2025 – Mar 2026', cat: 'research', motif: 'sapling',
    role: 'Student, Junior Academy', org: 'The New York Academy of Sciences', where: 'Remote',
    keys: ['sustainability', 'energy', 'global health'],
    bullets: ['Collaborated on international innovation challenges addressing sustainability, energy, and global health through interdisciplinary research, teamwork, and problem-solving.'],
  },
  {
    id: 'usmdo', year: 2025, start: '2025-08', when: 'Aug 2025', cat: 'honors', motif: 'ecg',
    role: 'Silver medalist', org: 'U.S. Medicine & Disease Olympiad', where: '',
    keys: ['top 15% of 1,318', '150 / 160'],
    bullets: ['Silver medal, top 15% of 1,318 participants.'],
  },
  {
    id: 'inflection', year: 2025, start: '2025-06', when: 'Jun 2025', cat: 'honors', motif: 'algae',
    role: 'Inflection Grant recipient', org: 'Edge City & Long Journey Ventures', where: '',
    keys: ['1 of 5 from 350+'],
    bullets: ['One of five recipients from 350+ applicants, for the Living Machines proposal on algae-based biohybrid microrobots.'],
  },
  {
    id: 'ucla', year: 2025, start: '2025-05', when: 'May 2025 – Feb 2026', cat: 'building', motif: 'voxel',
    role: 'Intern', org: 'UCLA Computer Science', where: 'Los Angeles, CA',
    keys: ['mobile', 'game development', 'GPS'],
    bullets: ['Contributed to "Hot Potato," a GPS-based multiplayer mobile game focused on real-world interaction and gameplay logic.'],
  },
  {
    id: 'loma', year: 2025, start: '2025-02', when: 'Feb 2025 – now', cat: 'research', motif: 'antibody',
    role: 'Researcher', org: 'Loma Linda University Medical Center', where: 'Hybrid, CA',
    keys: ['multiple myeloma', 'case reports', 'manuscript prep'],
    bullets: ['Work under Dr. Mojtaba Akhtari on multiple hematology and oncology research projects, contributing to case reports and clinical papers focused on multiple myeloma and complex malignancies.', 'Gained experience in clinical research, data analysis, and manuscript preparation within an academic medical center.', 'Presented onstage at the MOASC 2026 Oncology Leadership & Research Summit as one of three high school students in attendance.'],
  },
  {
    id: 'sbstem', year: 2025, start: '2025-02', when: 'Feb 2025 – May 2026', cat: 'building', motif: 'terminal',
    role: 'Board member & lead web developer', org: 'South Bay STEM Association', where: 'Rancho Palos Verdes, CA',
    keys: ['web development', 'nonprofit', 'mentorship'],
    bullets: ['Oversee STEM initiatives, mentor students, and develop web platforms to support education and community outreach.'],
  },
  {
    id: 'nontrivial', year: 2025, start: '2025-02', when: 'Feb – May 2025', cat: 'research', motif: 'algae',
    role: 'Research fellow', org: 'Non-Trivial', where: 'Remote',
    keys: ['biotech', 'precision oncology', '<10% acceptance'],
    bullets: ['Selected for a competitive research training program (<10% acceptance rate).', 'Authored a research proposal on algae-based biohybrid microrobots for precision tumor targeting; awarded the Inflection Grant.'],
    link: 'https://doi.org/10.22541/au.176790892.25599810/v1',
  },
  {
    id: 'tsa', year: 2025, start: '2025-02', when: 'Feb 2025', cat: 'honors', motif: 'gears',
    role: '4th in California', org: 'Technology Student Association', where: '1st at PVPHS',
    keys: ['TSA', 'state'],
    bullets: ['Placed 4th in California and 1st at Palos Verdes Peninsula High School.'],
  },
  {
    id: 'harvardx', year: 2025, start: '2025-05', when: '2024 – 2025', cat: 'school', motif: 'candles',
    role: 'Statistics and R', org: 'HarvardX', where: 'online',
    keys: ['statistics', 'R'],
    bullets: ['Completed HarvardX Statistics and R.'],
  },
  {
    id: 'pvphs', year: 2022, group: 'high school', start: '2022-08', when: '2022 – 2026', cat: 'school', motif: 'lighthouse',
    role: 'High school diploma', org: 'Palos Verdes Peninsula High School', where: 'Rancho Palos Verdes, CA',
    keys: ['GPA 3.8 UW / 4.5 W', 'SAT 1530', '11 APs'],
    bullets: ['11 APs plus dual enrollment.', 'Activities: Peninsula Debate (top 50 nationally), Science Olympiad, Aerospace Club co-founder, Philosophy Club treasurer, Science NHS.'],
  },
  {
    id: 'debate', year: 2022, group: 'high school', start: '2022-09', when: '2022 – 2026', cat: 'school', motif: 'iceberg',
    role: 'Varsity policy debater', org: 'Peninsula Debate', where: 'top 50 nationally',
    keys: ['TOC bid', 'Arctic topic', 'Michigan Debate Institute'],
    bullets: ['Four years of varsity policy debate, a TOC bid, and a summer at the Michigan Debate Institute.'],
  },
  {
    id: 'scioly', year: 2022, group: 'high school', start: '2022-09', when: 'high school', cat: 'honors', motif: 'gears',
    role: 'Competitor, 1st place in Machines', org: 'Science Olympiad', where: '',
    keys: ['machines', 'engineering'],
    bullets: ['First place in the Machines event.'],
  },
  {
    id: 'aero', year: 2023, group: 'high school', start: '2023-09', when: 'high school', cat: 'school', motif: 'rocket',
    role: 'Co-founder', org: 'Aerospace Club', where: 'Palos Verdes Peninsula HS',
    keys: ['co-founder'],
    bullets: ['Co-founded the school\'s Aerospace Club.'],
  },
  {
    id: 'philo', year: 2023, group: 'high school', start: '2023-09', when: 'high school', cat: 'school', motif: 'sisyphus',
    role: 'Treasurer', org: 'Philosophy Club', where: 'Palos Verdes Peninsula HS',
    keys: ['treasurer'],
    bullets: ['Treasurer of the Philosophy Club.'],
  },
  {
    id: 'poom', year: 2022, start: '2022-03', when: 'Mar 2022', cat: 'honors', motif: 'belt',
    role: '1st Poom black belt', org: 'Kukkiwon', where: '',
    keys: ['taekwondo'],
    bullets: ['Earned a 1st Poom black belt, certified by Kukkiwon.'],
  },
  {
    id: 'tkd', year: 2021, start: '2021-02', when: 'Feb 2021 – Mar 2023', cat: 'teaching', motif: 'belt',
    role: 'Instructor', org: 'Rolling Hills Taekwondo', where: 'Rolling Hills Estates, CA',
    keys: ['teaching', 'leadership', 'discipline'],
    bullets: ['Taught taekwondo fundamentals, discipline, and self-defense to students while managing classes in a structured, fast-paced environment.', '150+ classes taught.'],
  },
];

export const SKILLS = ['Clinical research', 'Data analysis', 'Manuscript prep', 'Statistics', 'R', 'RStudio', 'Python', 'JavaScript', 'HTML/CSS', 'Next.js', 'Supabase', 'Adobe CS', 'WordPress', 'MS Office', 'Spanish'];
export const LANGUAGES = [['English', 'native'], ['Spanish', 'professional working']];
export const CERTS = [['Certificate Member, AFMR', '2026'], ['1st Poom Black Belt, Kukkiwon', '2022'], ['First Aid / CPR / AED, Red Cross', '2025 – 2027'], ['Non-Trivial Research Foundations', '2025'], ['HarvardX Statistics and R', '2025']];
