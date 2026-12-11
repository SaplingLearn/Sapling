/**
 * What the studies screen offers: Boston University's majors and minors (the
 * lists the first onboarding carried), and the rules for the ones a student
 * picks. A program that is not listed can be typed in, so the lists are a
 * help, not a gate. Pure data and functions: the screen, its tests and the
 * save share them.
 */

export const BU_MAJORS: readonly string[] = [
  "Acting", "Advertising", "African American & Black Diaspora Studies", "American Studies",
  "Ancient Greek & Latin", "Ancient Greek Language & Culture", "Anthropology & Religion",
  "Anthropology: Behavioral Biology", "Anthropology: Biological Anthropology", "Anthropology: Sociocultural Anthropology",
  "Archaeological & Environmental Sciences", "Architectural Studies", "Art", "Art Education",
  "Astronomy", "Astronomy & Physics", "Astrophysics & Space Physics",
  "Behavior & Health", "Biochemistry & Molecular Biology", "Bioinformatics",
  "Biology", "Biology: Behavioral Biology", "Biology: Cell Biology, Molecular Biology & Genetics",
  "Biology: Ecology & Conservation Biology", "Biology: Neurobiology", "Biomedical Engineering",
  "Business Administration", "Chemistry", "Chemistry & Physics", "Chemistry: Chemical Biology",
  "Chemistry: Materials and Nanoscience", "Chinese Language & Literature", "Cinema & Media Studies",
  "Classical Civilization", "Classical Studies", "Classics & Archaeology", "Classics & Philosophy",
  "Classics & Religion", "Comparative Literature", "Computer Engineering", "Computer Science",
  "Computer Science & Economics", "Criminal Justice", "Data Science",
  "Earth & Environmental Sciences", "Economics", "Economics & Mathematics",
  "Education & Human Development", "Electrical Engineering", "Elementary Education",
  "English", "English Education", "Environmental Analysis & Policy",
  "Film & Television", "French & Linguistics", "French Studies", "German Language & Literature",
  "Graphic Design", "Health Science", "History", "History of Art & Architecture",
  "Hospitality & Communication", "Hospitality Administration", "Human Physiology",
  "Interdisciplinary Studies", "International Relations", "Italian & Linguistics", "Italian Studies",
  "Japanese & Linguistics", "Japanese Language & Literature", "Journalism",
  "Korean Language & Literature", "Latin American Studies", "Latin Language & Culture",
  "Linguistics", "Linguistics & African Languages", "Linguistics & Computer Science",
  "Linguistics & Philosophy", "Linguistics and Speech, Language & Hearing Sciences",
  "Management Studies", "Marine Science", "Mathematics", "Mathematics & Computer Science",
  "Mathematics & Mathematics Education", "Mathematics & Philosophy", "Mathematics & Physics",
  "Mathematics Education", "Mechanical Engineering", "Media Science",
  "Middle East & North Africa Studies", "Middle Eastern and South Asian Languages & Literatures",
  "Modern Foreign Language Education", "Music", "Music Composition & Theory", "Music Education",
  "Music Performance", "Neuroscience", "Nutrition", "Painting", "Philosophy",
  "Philosophy & Neuroscience", "Philosophy & Physics", "Philosophy & Political Science",
  "Philosophy & Psychology", "Philosophy & Religion", "Physical Therapy", "Physics",
  "Physics & Computer Science", "Political Science", "Printmaking", "Psychology",
  "Public Health", "Public Relations", "Russian Language & Literature",
  "Science Education", "Sculpture", "Social Studies Education", "Sociology",
  "Sound Design", "Spanish", "Spanish & Linguistics", "Special Education",
  "Speech, Language & Hearing Sciences", "Stage Management", "Teaching of Chemistry",
  "Theatre Arts", "Urban Affairs",
];

export const BU_MINORS: readonly string[] = [
  "Advertising", "African American & Black Diaspora Studies", "African Languages & Literatures",
  "African Studies", "American Studies", "Ancient Greek", "Anthropology", "Arabic",
  "Archaeological & Environmental Sciences", "Astronomy", "Autism Spectrum Disorders",
  "Chinese", "Cinema & Media Studies", "Classical Civilization", "Comparative Literature",
  "Computer Engineering", "Computer Science", "Core Curriculum", "Core Independent Studies",
  "Dance", "Deaf Education", "Deaf Studies", "Earth & Environmental Sciences", "Economics",
  "Education", "Emotional & Behavioral Challenges in Schools", "Engineering Science",
  "English", "Environmental Analysis & Policy", "Environmental Remote Sensing & GIS",
  "European Studies", "Event Management & Public Relations", "Film & Television",
  "French Studies", "German", "Global Medieval Studies", "Hebrew", "History",
  "History of Art & Architecture", "Holocaust, Genocide & Human Rights Studies",
  "Hospitality Administration", "Human Physiology", "Innovation & Entrepreneurship",
  "Interdisciplinary Studies", "Israel Studies", "Italian", "Japanese", "Jewish Studies",
  "Journalism", "Korean", "Latin", "Latin American Studies", "Linguistics", "Marine Science",
  "Materials Science & Engineering", "Mathematics", "Mathematics Education",
  "Mechanical Engineering", "Media Science", "Medical Anthropology", "Modern Greek", "Music",
  "Muslim Cultures", "Muslim Societies", "Myth Studies", "Persian Cultural Studies",
  "Philosophy", "Physics", "Political Science", "Portuguese & Brazilian Cultural Studies",
  "Psychology", "Public Health", "Public Policy Analysis", "Real Estate", "Religion",
  "Russian", "Sociology", "Special Education", "Statistics", "Sustainable Energy",
  "Systems Engineering", "Teaching Science Education", "Theatre Arts", "Turkish Cultural Studies",
  "Urban Affairs", "Urban Studies", "Visual Arts", "Women's, Gender & Sexuality Studies",
];

/** Most majors, and most minors, one student can give: a double major and no
 * more (the save takes up to 20 of each). */
export const MAX_PROGRAMS = 2;
/** A typed program's longest name. The save's own limit is 200 characters a
 * name (backend models `ShortText`); the longest listed one is 54. */
export const PROGRAM_MAX_LENGTH = 80;

/** A program's name as it is kept: spaces collapsed, at most PROGRAM_MAX_LENGTH. */
export function cleanProgram(typed: string): string {
  return typed.trim().replace(/\s+/g, " ").slice(0, PROGRAM_MAX_LENGTH).trim();
}

const fold = (name: string) => cleanProgram(name).toLowerCase();

/** A program's name as the tail of a test id: "Film & Television" is `film-television`. */
export function programSlug(name: string): string {
  return fold(name).replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

/** Whether two names are the same program, whatever their capitals and spacing. */
export function sameProgram(a: string, b: string): boolean {
  return fold(a) !== "" && fold(a) === fold(b);
}

/** Whether `name` is one of `picked`. */
export function isPicked(picked: readonly string[], name: string): boolean {
  return picked.some(p => sameProgram(p, name));
}

/** The listed program `typed` names in full, whatever its capitals. */
export function listedAs(list: readonly string[], typed: string): string | undefined {
  const key = fold(typed);
  return key ? list.find(p => p.toLowerCase() === key) : undefined;
}

/**
 * The listed programs `query` matches, less the ones in `taken` (the
 * student's other major or minor): names that start with it, then names with
 * a word that does, then any other that contains it, each group in the list's
 * own (alphabetical) order. An empty query matches them all.
 */
export function matchPrograms(list: readonly string[], query: string, taken: readonly string[] = []): string[] {
  const q = fold(query);
  const open = list.filter(p => !isPicked(taken, p));
  if (!q) return open;
  const rank = (name: string) => {
    const at = name.toLowerCase().indexOf(q);
    if (at < 0) return 3;
    if (at === 0) return 0;
    return /[a-z0-9]/.test(name[at - 1].toLowerCase()) ? 2 : 1;
  };
  return [0, 1, 2].flatMap(r => open.filter(p => rank(p) === r));
}

/** Whether a program's name has `query` in it (any name, for an empty query). */
export function programMatches(name: string, query: string): boolean {
  return fold(name).includes(fold(query));
}

/**
 * The draft keeps a student's majors (and their minors) as the screen shows
 * them: a list with one entry a field, "" for a field left empty. `slots`
 * with field `index` set to `value`, any field before it kept or left empty.
 */
export function withSlot(slots: readonly string[], index: number, value: string): string[] {
  const next = Array.from({ length: Math.max(slots.length, index + 1) }, (_, i) => slots[i] ?? "");
  next[index] = value;
  return next;
}

/** What the save sends for those fields: the names, tidied, without the empty
 * fields or a repeat, MAX_PROGRAMS at most. */
export function chosenPrograms(slots: readonly string[]): string[] {
  const out: string[] = [];
  for (const name of slots.map(cleanProgram)) {
    if (name && !isPicked(out, name)) out.push(name);
  }
  return out.slice(0, MAX_PROGRAMS);
}
