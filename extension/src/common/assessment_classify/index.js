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
//
// The module is split across this folder (signals.js the family list,
// threshold, signal table and scorer; read_dom.js the live-page reader;
// read_text.js the paste/OCR reader) to stay under the module graph's
// 400-line cap per file — esbuild bundles all four back into the ONE
// shipped common/assessment_classify.js (extension/src/entries.json),
// so this split is invisible to anything that injects the shipped file.

import {
  YN_ASSESSMENT_FAMILIES,
  YN_ASSESSMENT_THRESHOLD,
  ynAssessmentSignals,
  ynAssessmentClassify,
} from "./signals.js";
import { ynAssessmentReadQuestion } from "./read_dom.js";
import { ynAssessmentClassifyText } from "./read_text.js";

/** The fallback hook (the model fallback itself is a later phase): the
 * fallback may only ever fire on a practice page or a page with no
 * assessment context at all — never on a page the stop check has stopped, and
 * never on a pre-test or unknown state either, since "unknown" is treated
 * as live (the fail-safe). */
function ynAssessmentFallbackAllowed(state) {
  return state === "practice" || state === "none";
}

// Migrated by the Companion's modular build (see extension/src/index.js): every one of this file's original top-level names is
// restored onto globalThis exactly as the single-file version exposed it, so any other injected file can still call it as a
// bare global, unchanged.
globalThis.YN_ASSESSMENT_FAMILIES = YN_ASSESSMENT_FAMILIES;
globalThis.YN_ASSESSMENT_THRESHOLD = YN_ASSESSMENT_THRESHOLD;
globalThis.ynAssessmentSignals = ynAssessmentSignals;
globalThis.ynAssessmentClassify = ynAssessmentClassify;
globalThis.ynAssessmentReadQuestion = ynAssessmentReadQuestion;
globalThis.ynAssessmentClassifyText = ynAssessmentClassifyText;
globalThis.ynAssessmentFallbackAllowed = ynAssessmentFallbackAllowed;
