// House style: American English. Used by the headline updater (to clean up headlines it
// collects) and by check-style.mjs (run before each save to catch anything left over).

// British -> American replacements, applied as whole words, keeping capitalization.
// "mark"/"marks"/"marked" are left alone on purpose: they're usually not about grading
// ("marks a shift", "Marks & Spencer"). check-style.mjs still flags them for a human/Claude look.
const WORDS = {
  marking: "grading", markings: "grades", remarking: "regrading",
  "exam marking": "exam grading", "double marking": "double grading",
  organise: "organize", organised: "organized", organises: "organizes", organising: "organizing",
  organisation: "organization", organisations: "organizations", organisational: "organizational",
  recognise: "recognize", recognised: "recognized", recognises: "recognizes", recognising: "recognizing",
  prioritise: "prioritize", prioritised: "prioritized", prioritises: "prioritizes", prioritising: "prioritizing",
  criticise: "criticize", criticised: "criticized", criticises: "criticizes", criticising: "criticizing",
  emphasise: "emphasize", emphasised: "emphasized", emphasises: "emphasizes", emphasising: "emphasizing",
  realise: "realize", realised: "realized", realises: "realizes", realising: "realizing",
  utilise: "utilize", utilised: "utilized", utilises: "utilizes", utilising: "utilizing",
  apologise: "apologize", apologised: "apologized", apologises: "apologizes",
  standardise: "standardize", standardised: "standardized", standardising: "standardizing",
  digitise: "digitize", digitised: "digitized", optimise: "optimize", optimised: "optimized",
  personalise: "personalize", personalised: "personalized", summarise: "summarize", summarised: "summarized",
  authorise: "authorize", authorised: "authorized", unauthorised: "unauthorized",
  analyse: "analyze", analysed: "analyzed", analyses: "analyzes", analysing: "analyzing",
  programme: "program", programmes: "programs", centre: "center", centres: "centers",
  colour: "color", colours: "colors", favour: "favor", favourite: "favorite", behaviour: "behavior",
  labour: "labor", defence: "defense", enrol: "enroll", enrols: "enrolls", enrolment: "enrollment", enrolments: "enrollments",
  cancelled: "canceled", cancelling: "canceling", travelled: "traveled", modelling: "modeling", labelled: "labeled",
  judgement: "judgment", maths: "math", licence: "license", licences: "licenses",
  "year on year": "from a year earlier", "year-on-year": "year-over-year",
  uni: "university", unis: "universities",
};

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const keys = Object.keys(WORDS).sort((a, b) => b.length - a.length);
const RE = new RegExp(`\\b(${keys.map(esc).join("|")})\\b`, "gi");

function matchCase(src, out) {
  if (src === src.toUpperCase() && src.length > 1) return out.toUpperCase();
  if (src[0] === src[0].toUpperCase()) return out[0].toUpperCase() + out.slice(1);
  return out;
}

// Often part of a name when capitalized ("the Centre" = India's government, "Labour" party,
// "Ministry of Defence", "Centre for Teaching"): only lowercase uses are replaced automatically.
const NAMEISH = new Set(["centre", "centres", "labour", "defence", "programme", "licence", "uni"]);
const autoOk = m => !(NAMEISH.has(m.toLowerCase()) && m[0] === m[0].toUpperCase());

// Replace British spellings/terms in a piece of text. Leaves URLs untouched.
export function americanize(text) {
  if (!text) return text;
  return String(text).split(/(https?:\/\/\S+)/).map((part, i) =>
    i % 2 ? part : part.replace(RE, m => autoOk(m) ? matchCase(m, WORDS[m.toLowerCase()]) : m)).join("");
}

// Words to flag for review even though they aren't auto-replaced.
const FLAG = /\b(marks?|marked|marker|markers)\b/gi;

// List problems in a piece of text: [{ word, suggestion }].
export function findBritish(text) {
  const out = [];
  const t = String(text || "").replace(/https?:\/\/\S+/g, "");
  for (const m of t.matchAll(RE)) out.push(autoOk(m[0])
    ? { word: m[0], suggestion: matchCase(m[0], WORDS[m[0].toLowerCase()]) }
    : { word: m[0], suggestion: `check: keep if it's part of a name; otherwise use "${matchCase(m[0], WORDS[m[0].toLowerCase()])}"` });
  for (const m of t.matchAll(FLAG)) out.push({ word: m[0], suggestion: "check: use grade/grades/graded if this is about grading" });
  return out;
}
