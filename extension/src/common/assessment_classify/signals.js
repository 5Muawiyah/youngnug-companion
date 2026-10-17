// common/assessment_classify/signals.js — the family list, the
// threshold, the shared string/option helpers, the full signal table,
// and the scorer (ynAssessmentClassify). Split out of index.js to stay
// under the module graph's 400-line cap; esbuild bundles this back into
// the ONE shipped common/assessment_classify.js alongside the DOM and
// text readers in this same folder (test_extension_module_graph.py).

// common/assessment_classify.js — deterministic recognition for the
// assessment coach. Reads a practice question, on the
// page or pasted as text, and decides which of the ten method-library
// families (config/assessment_methods/*.yaml) it is — or says honestly
// that it does not know. No model, no network, no storage: every signal
// here is a DOM/string check over what is already on screen or pasted.
//
// The frozen rule: below YN_ASSESSMENT_THRESHOLD this NEVER guesses.
// unclassified: true and family: null together mean "ask the student",
// not "pick the closest match" — a wrong confident guess would teach the
// wrong method, which is worse than no method.

/** The ten families the method library covers (config/assessment_methods/
 * <id>.yaml, one file per id). Order is the tie-break order when two
 * families score equal in ynAssessmentClassify. */
export const YN_ASSESSMENT_FAMILIES = [
  "numerical_reasoning",
  "calculation",
  "verbal_reasoning",
  "reading_comprehension",
  "deductive_reasoning",
  "inductive_reasoning",
  "checking_information",
  "working_with_information",
  "situational_judgement",
  "personality",
];

// Set from the real score distribution over the 40-fixture set: the lowest
// confidence any CORRECT verdict reached and the highest any WRONG verdict
// reached, with this value sitting strictly between the two. It is not a
// guess — it is the midpoint of a measured gap, and any change to it should
// be re-derived the same way.
export const YN_ASSESSMENT_THRESHOLD = 0.6;

// ─── shared helpers ─────────────────────────────────────────────────────

export function ynAssessmentNormWord(s) {
  return String(s == null ? "" : s)
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

/** A short alphanumeric "code" cell — the checking-information shape
 * (5-7 characters, letters/digits/a handful of symbols, no spaces). */
export function ynAssessmentLooksLikeCode(s) {
  const v = String(s == null ? "" : s).trim();
  return v.length >= 3 && v.length <= 10 && /^[A-Za-z0-9%*/]+$/.test(v);
}

/** A plain number, percentage or currency amount — the calculation /
 * numerical-reasoning option shape ("£30,800", "15.0%", "2,450"). */
export function ynAssessmentLooksNumeric(s) {
  const v = String(s == null ? "" : s).trim();
  return /^[£$€]?\s?-?\d[\d,.]*\s?%?$/.test(v);
}

/** Sequential numbered clauses ("1. ... 2. ... 3. ...") — the deductive-
 * reasoning premise-list shape, distinct from a plain sentence or two. */
export function ynAssessmentHasNumberedPremises(text) {
  const hits = String(text || "").match(/(?:^|[.\n]\s*)([1-9])\.\s+\S/g) || [];
  return hits.length >= 3;
}

export const YN_ASSESSMENT_TRUE_FALSE_CANNOT = ["true", "false", "cannot say"];
export const YN_ASSESSMENT_TRUE_FALSE_INSUFFICIENT = ["true", "false", "insufficient information"];

export function ynAssessmentOptionSetIncludes(optionTexts, wanted) {
  const norm = (optionTexts || []).map(ynAssessmentNormWord);
  return wanted.every((w) => norm.some((o) => o === w || o.includes(w)));
}

/** The five-point Likert scale 123test's own personality widget uses
 * ("--", "-", "-/+", "+", "++") — a near-unmistakable shape once seen,
 * since no other family in the library presents a symbol-only scale. */
export function ynAssessmentIsLikertScale(optionTexts) {
  if (!optionTexts || optionTexts.length < 4 || optionTexts.length > 7) return false;
  return optionTexts.every((t) => /^-{1,2}$|^\+{1,2}$|^-\/\+$|^\+\/-$/.test(String(t || "").trim()));
}

// ─── the signal table ───────────────────────────────────────────────────
// Each signal is independent and composable: `test` reads only the shared
// `input` shape (see ynAssessmentReadQuestion / ynAssessmentClassifyText
// below), never the DOM directly, so the exact same table scores a page
// read and a pasted-text read identically. Every signal, hit or not, is
// captured in full by ynAssessmentSignals below.
export const YN_ASSESSMENT_SIGNAL_DEFS = [
  {
    name: "data table present (rows/columns to read, not a code or response table)",
    family: "numerical_reasoning",
    weight: 3,
    test: (i) => i.tableKind === "data_grid",
  },
  {
    name: "row/column reading wording ('per cent', 'ratio', 'which country/region', 'average', 'total') with a data table",
    family: "numerical_reasoning",
    weight: 2,
    test: (i) => i.tableKind === "data_grid" && /\b(per ?cent|%|ratio|average|which (country|region|depart)|total|spend|spent)\b/i.test(i.stem),
  },
  {
    name: "numeric/currency options, no data table",
    family: "calculation",
    weight: 3,
    test: (i) => i.tableKind !== "data_grid" && ynAssessmentMostOptionsNumeric(i.optionTexts),
  },
  {
    name: "arithmetic word-problem wording (ratio/rate/percentage/unit conversion), no data table",
    family: "calculation",
    weight: 2,
    test: (i) =>
      i.tableKind !== "data_grid" &&
      /\b(per ?cent|%|ratio|litre|km|kilometre|rate|per (minute|hour|day)|convert|exchange rate|£|\$|€)\b/i.test(i.stem),
  },
  // The library's own tell for this pair (each family's `neighbours` entry): verbal
  // reasoning asks for a True / False / Cannot say VERDICT on a statement; reading
  // comprehension asks WHAT the passage says, with content options. Practice sites label
  // the two loosely (one site's "comprehension" items are verdict-shaped, another's
  // "verbal" items are content-shaped), so the option shape decides, not the site's word.
  {
    name: "True / False / Cannot say options (a verdict on a statement)",
    family: "verbal_reasoning",
    weight: 3,
    test: (i) => ynAssessmentOptionSetIncludes(i.optionTexts, YN_ASSESSMENT_TRUE_FALSE_CANNOT),
  },
  {
    name: "a passage with content options (phrases, not verdicts) and a what/why/which stem",
    family: "reading_comprehension",
    weight: 3,
    test: (i) =>
      i.passageWordCount >= 60 &&
      (i.optionTexts || []).length >= 3 &&
      !ynAssessmentOptionSetIncludes(i.optionTexts, YN_ASSESSMENT_TRUE_FALSE_CANNOT) &&
      (i.optionTexts || []).every((t) => String(t || "").trim().split(/\s+/).length >= 2) &&
      /\b(what|why|which|who|how|according to|the passage|the author|the writer|means|refers? to)\b/i.test(i.stem || ""),
  },
  {
    name: "narrative/report passage of 60+ words behind the statement",
    family: "verbal_reasoning",
    weight: 1,
    test: (i) => i.passageWordCount >= 60,
  },
  {
    name: "narrative/report passage of 60+ words behind the statement",
    family: "reading_comprehension",
    weight: 1,
    test: (i) => i.passageWordCount >= 60,
  },
  {
    name: "True / False / Insufficient information options",
    family: "deductive_reasoning",
    weight: 3,
    test: (i) => ynAssessmentOptionSetIncludes(i.optionTexts, YN_ASSESSMENT_TRUE_FALSE_INSUFFICIENT),
  },
  {
    name: "'which conclusion follows' / 'must be true' wording",
    family: "deductive_reasoning",
    weight: 3,
    test: (i) => /\b(which conclusion|necessarily follows|must be true|logically follows?)\b/i.test(i.stem),
  },
  {
    name: "numbered premises list (1. ... 2. ... 3. ...)",
    family: "deductive_reasoning",
    weight: 2,
    test: (i) => i.numberedPremises,
  },
  {
    name: "'comes next in the sequence' / 'replaces the question mark' wording",
    family: "inductive_reasoning",
    weight: 3,
    test: (i) => /\b(comes next in the sequence|replaces the question mark|which (shape|figure))\b/i.test(i.stem),
  },
  {
    name: "letter/number series or coded-pattern wording",
    family: "inductive_reasoning",
    weight: 3,
    test: (i) => /\b(in a certain code|which letter comes next|which number comes next|each step follows a fixed rule|in the sequence)\b/i.test(i.stem),
  },
  {
    name: "image-only options (no option text, a figure to pick)",
    family: "inductive_reasoning",
    weight: 2,
    test: (i) => i.hasImageOptions === true,
  },
  {
    name: "'most effective' / 'least effective' response table",
    family: "situational_judgement",
    weight: 4,
    test: (i) => i.tableKind === "response_table",
  },
  {
    name: "'rate each response' / 'most effective' / 'least effective' wording",
    family: "situational_judgement",
    weight: 2,
    test: (i) => /\brate each response\b|\bmost effective\b|\bleast effective\b/i.test(i.stem + " " + (i.optionTexts || []).join(" ")),
  },
  {
    name: "a row of near-identical short codes to compare",
    family: "checking_information",
    weight: 4,
    test: (i) => i.tableKind === "code_row",
  },
  {
    name: "'identical' / 'compare' / 'find the matching' wording",
    family: "checking_information",
    weight: 2,
    test: (i) => /\bidentical\b|\bcompare\b|\bfind the (two )?(identical|matching)\b/i.test(i.stem),
  },
  {
    name: "'meets all of the following' / table filter-and-allocate wording",
    family: "working_with_information",
    weight: 3,
    test: (i) => /\bmeets all of the following\b|\ballocat(e|ion|ed)\b.*\brule\b|\bfilter\b.*\btable\b/i.test(i.stem),
  },
  {
    name: "a data table read against a stated rule, not a percentage/ratio",
    family: "working_with_information",
    weight: 2,
    test: (i) => i.tableKind === "data_grid" && /\brule\b|\ballocate\b|\bmatches?\b/i.test(i.stem) && !/per ?cent|%|ratio/i.test(i.stem),
  },
  {
    name: "five-point symbol Likert scale ('--' to '++'), no right answer",
    family: "personality",
    weight: 4,
    test: (i) => ynAssessmentIsLikertScale(i.optionTexts),
  },
  {
    name: "self-descriptive first-person statement ('I am ...', 'I make ...')",
    family: "personality",
    weight: 2,
    test: (i) => /^i\s(am|make|have|trust|like|enjoy|prefer|feel|tend|often|usually|always|never|worry|find)\b/i.test(i.stem.trim()),
  },
  {
    name: "agree/disagree wording",
    family: "personality",
    weight: 2,
    test: (i) => /\bagree\b.{0,20}\bdisagree\b|\bstrongly agree\b|\bstrongly disagree\b/i.test(i.stem + " " + (i.optionTexts || []).join(" ")),
  },
];

export function ynAssessmentMostOptionsNumeric(optionTexts) {
  const opts = optionTexts || [];
  if (opts.length < 3 || opts.length > 6) return false;
  const numeric = opts.filter(ynAssessmentLooksNumeric).length;
  return numeric >= Math.ceil(opts.length * 0.6);
}

/** Every signal, hit or not, against this input — the recorded table. */
export function ynAssessmentSignals(input) {
  const safe = ynAssessmentNormalizeInput(input);
  return YN_ASSESSMENT_SIGNAL_DEFS.map((def) => ({
    name: def.name,
    family: def.family,
    weight: def.weight,
    hit: Boolean(def.test(safe)),
  }));
}

/** Fill in every field ynAssessmentSignals' tests read, so a caller that
 * built a partial input (or an older/newer shape) never throws here. */
export function ynAssessmentNormalizeInput(input) {
  const i = input || {};
  return {
    stem: String(i.stem || ""),
    optionTexts: Array.isArray(i.optionTexts) ? i.optionTexts : [],
    hasImageOptions: Boolean(i.hasImageOptions),
    tableKind: i.tableKind || "none",
    tableHeaders: Array.isArray(i.tableHeaders) ? i.tableHeaders : [],
    passageText: String(i.passageText || ""),
    passageWordCount: Number(i.passageWordCount) || 0,
    numberedPremises: Boolean(i.numberedPremises),
    url: String(i.url || ""),
    title: String(i.title || ""),
    raw: String(i.raw || ""),
  };
}

/**
 * Score every family from the signals that fired, and decide.
 * NEVER guesses: below YN_ASSESSMENT_THRESHOLD, family is null and
 * unclassified is true, whatever the top score was.
 */
export function ynAssessmentClassify(input) {
  const signals = ynAssessmentSignals(input);
  const scores = {};
  for (const fam of YN_ASSESSMENT_FAMILIES) scores[fam] = 0;
  for (const s of signals) {
    if (s.hit) scores[s.family] = (scores[s.family] || 0) + s.weight;
  }
  let topFamily = null;
  let topScore = 0;
  let secondScore = 0;
  for (const fam of YN_ASSESSMENT_FAMILIES) {
    const score = scores[fam];
    if (score > topScore) {
      secondScore = topScore;
      topScore = score;
      topFamily = fam;
    } else if (score > secondScore) {
      secondScore = score;
    }
  }
  const confidenceRaw = topScore === 0 ? 0 : topScore / (topScore + secondScore);
  const confidence = Math.round(confidenceRaw * 1000) / 1000;
  const unclassified = topScore === 0 || confidence < YN_ASSESSMENT_THRESHOLD;
  return {
    family: unclassified ? null : topFamily,
    confidence,
    threshold: YN_ASSESSMENT_THRESHOLD,
    unclassified,
    signals,
  };
}
