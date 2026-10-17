// common/assessment_classify/read_text.js — ynAssessmentClassifyText:
// the paste/OCR path, parsing A)/(a)/1./bullet option lines, a
// lettered-header code row, and 'most effective'/'least effective'
// wording into the SAME input shape read_dom.js produces from a live
// page. Split out of index.js to stay under the 400-line module cap.

import {
  ynAssessmentClassify,
  ynAssessmentNormalizeInput,
  ynAssessmentLooksLikeCode,
  ynAssessmentHasNumberedPremises,
} from "./signals.js";

// ─── reading pasted / screenshot-OCR text ──────────────────────────────

export const YN_ASSESSMENT_OPTION_LINE_RE = /^[\(]?([A-Fa-f]|[1-9])[.\)]\s+(.*)$/;
export const YN_ASSESSMENT_BULLET_LINE_RE = /^[-•*]\s+(.*)$/;

/**
 * ynAssessmentClassifyText(text) → the same {family, confidence, threshold,
 * unclassified, signals} shape as ynAssessmentReadQuestion + classify,
 * built from pasted or OCR'd text instead of a live page. Parses A)/(a)/
 * 1./bullet option lines, a header-row-plus-code-row table shape, and the
 * 'most effective'/'least effective' wording — deliberately using the SAME
 * signal table as the DOM path, so the two paths can never silently
 * diverge on a question that presents the same content either way.
 */
export function ynAssessmentClassifyText(text) {
  const input = ynAssessmentParseText(text);
  return ynAssessmentClassify(input);
}

export function ynAssessmentParseText(text) {
  const lines = String(text || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const optionTexts = [];
  const preLines = [];
  let sawOption = false;
  for (const line of lines) {
    const m = YN_ASSESSMENT_OPTION_LINE_RE.exec(line) || YN_ASSESSMENT_BULLET_LINE_RE.exec(line);
    if (m) {
      sawOption = true;
      optionTexts.push((m[2] !== undefined ? m[2] : m[1]).trim());
    } else if (!sawOption) {
      preLines.push(line);
    }
  }
  // A lettered header row ("A B C D E") immediately followed by one row of
  // short codes is the checking-information shape in plain text — not
  // caught by the per-line option regex above (there is no "A) " prefix on
  // the codes themselves, just a header line naming the columns).
  let tableKind = "none";
  for (let idx = 0; idx < lines.length - 1; idx++) {
    if (/^([A-F]\s+){2,5}[A-F]$/.test(lines[idx])) {
      const codes = lines[idx + 1].split(/\s+/).filter(Boolean);
      if (codes.length >= 3 && codes.every(ynAssessmentLooksLikeCode)) {
        tableKind = "code_row";
        if (!optionTexts.length) optionTexts.push(...codes);
      }
    }
  }
  const joined = lines.join(" ");
  if (tableKind === "none" && /\bmost effective\b/i.test(joined) && /\bleast effective\b/i.test(joined)) {
    tableKind = "response_table";
    if (!optionTexts.length) {
      // Each pre-option line is one response to rate.
      optionTexts.push(...preLines.slice(1));
    }
  }
  if (
    tableKind === "none" &&
    (lines.some((l) => /^table\s*:/i.test(l)) || lines.some((l) => (l.match(/\|/g) || []).length >= 2))
  ) {
    tableKind = "data_grid";
  }

  const stem = preLines.length ? preLines[preLines.length - 1] : lines[0] || "";
  const passageText = preLines.slice(0, Math.max(0, preLines.length - 1)).join(" ");
  const passageWordCount = passageText ? passageText.split(/\s+/).length : 0;
  const numberedPremises = ynAssessmentHasNumberedPremises(passageText || preLines.join("\n"));
  const hasImageOptions = /\[image\]|\[figure\]/i.test(joined) && optionTexts.every((o) => !o || /\[image\]|\[figure\]/i.test(o));

  return ynAssessmentNormalizeInput({
    stem,
    optionTexts,
    hasImageOptions,
    tableKind,
    tableHeaders: [],
    passageText,
    passageWordCount,
    numberedPremises,
    url: "",
    title: "",
    raw: joined,
  });
}
