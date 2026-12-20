// Settings for the news updater. Edit these to change what the app collects.

// Google News search queries (searched over the last few days on each run).
// Put the most important ones first: free-for-.edu offers and campus-wide AI deals.
export const QUERIES = [
  '"free for students" AI (Gemini OR ChatGPT OR Claude OR Copilot OR Perplexity)',
  'college students free AI subscription',
  'university "ChatGPT Edu" OR "Claude for Education" OR "Gemini for Education"',
  'university campus-wide AI access students faculty',
  'higher education generative AI',
  'college AI policy faculty',
  'college students AI survey OR study',
  // Tools that help instructors
  'professors AI (Canvas OR Gradescope OR NotebookLM OR "Gemini Notebook" OR MagicSchool OR Brisk)',
  'faculty AI teaching tool (Eduaide OR QuestionWell OR "Class Companion" OR ClassPoint OR Dify OR "AI Agora")',
  'instructors AI grading OR "course design" OR feedback university',
  // Students entering the workplace
  'college graduates AI jobs OR internships OR hiring',
];

// Extra RSS feeds to read (any standard RSS 2.0 feed). Optional.
export const FEEDS = [
  // "https://example.com/feed.xml",
];

// How many days back to search, and how long to keep stories.
export const SEARCH_DAYS = 3;
export const KEEP_DAYS = 60;
export const MAX_STORIES = 80;
export const MAX_NEW_PER_RUN = 15;

// Product names to tag on cards. Longer, more specific names go first.
export const TOOLS = [
  "ChatGPT Edu", "Claude for Education", "Gemini for Education", "Google AI Pro", "Gemini Enterprise",
  "Gemini Notebook", "NotebookLM", "IgniteAI", "Canvas", "Gradescope", "MagicSchool", "Eduaide",
  "QuestionWell", "Brisk", "Class Companion", "ClassPoint", "Dify", "AbsorbAI", "AI Agora",
  "GitHub Copilot", "Microsoft Copilot", "Copilot", "Perplexity", "Grammarly",
  "Khanmigo", "Turnitin", "Codex", "ChatGPT", "Claude", "Gemini",
];

// Tools and words that mark a story as useful to instructors ("For instructors" badge;
// these stories come first in the Campus AI tools tab).
export const INSTRUCTOR_TOOLS = [
  "Gemini Notebook", "NotebookLM", "IgniteAI", "Canvas", "Gradescope", "MagicSchool", "Eduaide",
  "QuestionWell", "Brisk", "Class Companion", "ClassPoint", "Dify", "AbsorbAI", "AI Agora", "Turnitin",
];
export const INSTRUCTOR = /\b(professors?|instructors?|faculty|teaching|lecturers?|grading|marking|syllab(?:us|i)|course design|rubrics?|assessments?)\b/i;
export const CAREERS = /\b(jobs?|hiring|internships?|graduates?|entry[- ]level|careers?|workforce|employers?|job market)\b/i;

export const HIGHER_ED = /\b(colleges?|universit(?:y|ies)|campus(?:es)?|higher[- ]ed(?:ucation)?|undergrad(?:uate)?s?|graduate students?|faculty|provost|community colleges?|SUNY|CUNY|\.edu)\b/i;
export const K12 = /\b(k-?12|kindergarten|elementary|middle schools?|high schools?|school districts?|preschool|pre-k)\b/i;
export const AI = /\b(AI|A\.I\.|artificial intelligence|generative|ChatGPT|Gemini|Claude|Copilot|LLMs?|chatbots?|NotebookLM|Perplexity)\b/;
export const FREE = /(free (?:for|to) (?:all |eligible |college |university |verified )?(?:students|faculty|staff|educators)|free (?:access|subscriptions?|year|plan|trial)|at no cost|no-cost|\.edu (?:email|address|account)|student (?:offer|discount)|students? (?:can |will )?get [^.]{0,40}\bfree\b|\bfree\b[^.]{0,40}\b(?:ChatGPT Edu|Claude for Education|Gemini|Google AI Pro|Copilot|Perplexity)\b)/i;
export const RESEARCH = /\b(study|studies|survey|report|research(?:ers)?|poll|data show|findings)\b/i;
