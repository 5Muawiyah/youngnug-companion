// common/assessment_classify/read_dom.js — ynAssessmentReadQuestion and
// everything it uses to read a live/fixture page: the table shape, the
// option texts (radio groups, a response-rating table, a row of codes),
// the stem and the passage/premise block. Split out of index.js to stay
// under the 400-line module cap — see signals.js's own note.

import {
  ynAssessmentLooksLikeCode,
  ynAssessmentHasNumberedPremises,
  ynAssessmentNormalizeInput,
} from "./signals.js";

// ─── reading a live page ────────────────────────────────────────────────

/** The table shape: "none" | "data_grid" (rows/columns to read) |
 * "code_row" (one row of near-identical short codes) | "response_table"
 * (a 'most effective' / 'least effective' rating grid). */
export function ynAssessmentTableKind(table) {
  if (!table) return "none";
  let rows = [];
  try {
    rows = [...table.querySelectorAll("tr")];
  } catch {
    return "none";
  }
  const headerCells = [];
  try {
    for (const th of table.querySelectorAll("th")) {
      headerCells.push((th.textContent || "").trim());
    }
  } catch {
    /* ignore */
  }
  if (headerCells.some((h) => /most effective|least effective|most|least/i.test(h))) {
    return "response_table";
  }
  // Body rows: every <tr> that holds at least one <td> (skips a header-only <tr>).
  const bodyRows = rows.filter((r) => {
    try {
      return r.querySelectorAll("td").length > 0;
    } catch {
      return false;
    }
  });
  if (bodyRows.length === 1) {
    let cells = [];
    try {
      cells = [...bodyRows[0].querySelectorAll("td")].map((td) => (td.textContent || "").trim());
    } catch {
      cells = [];
    }
    if (cells.length >= 3 && cells.every(ynAssessmentLooksLikeCode)) return "code_row";
  }
  return bodyRows.length > 0 || headerCells.length > 0 ? "data_grid" : "none";
}

/** True inside a <details> (a practice site's collapsed "show worked
 * solution") or an element carrying "solution"/"answer"/"explanation" in
 * its class — content a student has not yet revealed, and which must never
 * feed the stem, the passage, or an option: it is the ANSWER, often 60+
 * words of prose that would otherwise be read as a narrative passage. */
export function ynAssessmentInSolutionBlock(el) {
  try {
    return Boolean(
      el.closest &&
        (el.closest("details") || el.closest('[class*="solution" i], [class*="answer" i], [class*="explanation" i]')),
    );
  } catch {
    return false;
  }
}

/** The MEANING of a <label>, not its raw textContent: several option
 * templates prefix the real answer with a lettering badge in its own span
 * (free-test-option__letter -> "A", "B", ...) — a bare textContent read
 * would concatenate that badge onto the real text ("AJames is not a member
 * of the choir."), which breaks every wording/numeric-shape check on the
 * option. Prefer an explicit body/text sub-element when the template names
 * one; otherwise strip any letter-badge span before reading what is left. */
export function ynAssessmentLabelBodyText(labelEl) {
  if (!labelEl) return "";
  try {
    const body = labelEl.querySelector('[class*="body" i], [class*="text" i]');
    if (body) return (body.textContent || "").trim();
  } catch {
    /* fall through to the strip-and-read path below */
  }
  try {
    const clone = labelEl.cloneNode(true);
    for (const badge of [...clone.querySelectorAll('[class*="letter" i]')]) {
      badge.remove();
    }
    return (clone.textContent || "").trim();
  } catch {
    try {
      return (labelEl.textContent || "").trim();
    } catch {
      return "";
    }
  }
}

export function ynAssessmentLabelTextFor(input, doc) {
  try {
    if (input.labels && input.labels.length) {
      return ynAssessmentLabelBodyText(input.labels[0]);
    }
    if (input.id && doc && doc.querySelector) {
      const lab = doc.querySelector(`label[for="${CSS.escape(input.id)}"]`);
      if (lab) return ynAssessmentLabelBodyText(lab);
    }
    const wrap = input.closest && input.closest("label");
    if (wrap) return ynAssessmentLabelBodyText(wrap);
  } catch {
    /* read-only probe */
  }
  return "";
}

export function ynAssessmentOptionsFromRadios(doc) {
  let inputs = [];
  try {
    inputs = [...doc.querySelectorAll('input[type="radio"], input[type="checkbox"]')];
  } catch {
    return { optionTexts: [], hasImageOptions: false };
  }
  if (!inputs.length) return { optionTexts: [], hasImageOptions: false };
  const firstGroup = inputs[0].name || "";
  const group = firstGroup ? inputs.filter((el) => (el.name || "") === firstGroup) : [inputs[0]];
  const optionTexts = [];
  let hasImageOptions = false;
  for (const el of group) {
    let text = ynAssessmentLabelTextFor(el, doc);
    // A figure option (an <img>, or an inline <svg> icon — the shape-
    // sequence fixtures draw each option as SVG, which carries no text
    // node at all) — flagged as an image option regardless of whether an
    // aria-label also gives it a description, since the option is still a
    // picture the student picks, not a sentence they read.
    const wrap = el.closest && el.closest("label");
    const graphic = wrap && wrap.querySelector && (wrap.querySelector("img") || wrap.querySelector("svg"));
    if (graphic) hasImageOptions = true;
    if (!text) {
      const aria = el.getAttribute && el.getAttribute("aria-label");
      if (aria) text = aria.trim();
    }
    optionTexts.push(text);
  }
  return { optionTexts, hasImageOptions };
}

export function ynAssessmentOptionsFromResponseTable(table) {
  let rows = [];
  try {
    rows = [...table.querySelectorAll("tbody tr")];
    if (!rows.length) rows = [...table.querySelectorAll("tr")].slice(1);
  } catch {
    return [];
  }
  return rows
    .map((r) => {
      try {
        const first = r.querySelector("td");
        return first ? (first.textContent || "").trim() : "";
      } catch {
        return "";
      }
    })
    .filter(Boolean);
}

export function ynAssessmentOptionsFromCodeRow(table) {
  try {
    const row = table.querySelector("tbody tr") || table.querySelector("tr");
    if (!row) return [];
    return [...row.querySelectorAll("td")].map((td) => (td.textContent || "").trim());
  } catch {
    return [];
  }
}

/** Longest of: an explicit passage container, an <em> block, or a leading
 * <p> — the "narrative passage"/premise-block context, text AND word count.
 * Deliberately takes the MAX rather than the first match: a short numbered
 * premise list (also often styled in <em>) must not be confused with a real
 * 60+ word passage, and this is also what numberedPremises is checked
 * against (the same candidate block, not the whole page). */
export function ynAssessmentPassageInfo(doc) {
  let bestText = "";
  let bestWords = 0;
  const candidates = [];
  try {
    candidates.push(...doc.querySelectorAll('[class*="passage" i], [class*="stimulus" i]'));
  } catch {
    /* ignore */
  }
  try {
    candidates.push(...doc.querySelectorAll("em"));
  } catch {
    /* ignore */
  }
  try {
    candidates.push(...doc.querySelectorAll("p"));
  } catch {
    /* ignore */
  }
  for (const el of candidates) {
    let text = "";
    try {
      if (el.closest && el.closest("table")) continue;
      if (ynAssessmentInSolutionBlock(el)) continue;
      // The stem itself (or its container) is never the passage — with no
      // real passage on the page, the stem's own <p> would otherwise be
      // the only candidate and get counted as one.
      if (el.closest && el.closest('[class*="stem" i], [id*="stem" i], .its123-label-text, p.stem')) continue;
      text = (el.textContent || "").trim();
    } catch {
      continue;
    }
    const words = text ? text.split(/\s+/).length : 0;
    if (words > bestWords) {
      bestWords = words;
      bestText = text;
    }
  }
  return { text: bestText, wordCount: bestWords };
}

export function ynAssessmentFindStem(doc) {
  try {
    // NOT a bare `legend`: several fixture templates use one for the
    // question NUMBER ("Question 1 of 10"), which sits before the real
    // stem in document order and would win a plain querySelector — the
    // explicit stem/stimulus class or id is the reliable signal here.
    const explicit = doc.querySelector('[class*="stem" i], [id*="stem" i], .its123-label-text, p.stem');
    if (explicit && !ynAssessmentInSolutionBlock(explicit)) {
      const text = (explicit.textContent || "").trim();
      if (text.length > 6) return text;
    }
  } catch {
    /* ignore */
  }
  try {
    const headings = [...doc.querySelectorAll("h1, h2, h3, h4, h5, h6")].filter((h) => {
      const t = (h.textContent || "").trim();
      return (
        t.length > 4 &&
        !/^information source/i.test(t) &&
        !/^passage\s*\d*$/i.test(t) &&
        !ynAssessmentInSolutionBlock(h)
      );
    });
    if (headings.length) return (headings[headings.length - 1].textContent || "").trim();
  } catch {
    /* ignore */
  }
  try {
    const strongs = [...doc.querySelectorAll("p > strong, p strong")].filter((s) => {
      try {
        return !(s.closest && s.closest("table")) && !ynAssessmentInSolutionBlock(s);
      } catch {
        return true;
      }
    });
    if (strongs.length) {
      const last = strongs[strongs.length - 1];
      const text = ((last.closest("p") || last).textContent || "").trim();
      if (text.length > 6) return text;
    }
  } catch {
    /* ignore */
  }
  try {
    const ps = [...doc.querySelectorAll("p")].filter((p) => {
      try {
        return (
          !(p.closest && p.closest("table")) &&
          !ynAssessmentInSolutionBlock(p) &&
          (p.textContent || "").trim().length > 15
        );
      } catch {
        return false;
      }
    });
    if (ps.length) return (ps[0].textContent || "").trim();
  } catch {
    /* ignore */
  }
  try {
    const root = doc.body || doc.documentElement;
    return (root.textContent || "").trim().slice(0, 200);
  } catch {
    return "";
  }
}

/** Read the visible question region of a live or fixture page: the stem,
 * the option texts and their pattern, whether a data table or chart is
 * present, the passage length, and the URL/title (recorded but never
 * scored — see the module docstring on why). Pure read, no writes, no
 * network, safe to call on any document. */
export function ynAssessmentReadQuestion(document_) {
  const doc = document_ || (typeof document !== "undefined" ? document : null);
  if (!doc) return ynAssessmentNormalizeInput({});
  let raw = "";
  try {
    raw = ((doc.body || doc.documentElement).textContent || "").replace(/\s+/g, " ").trim();
  } catch {
    raw = "";
  }
  const table = (() => {
    try {
      return doc.querySelector("table");
    } catch {
      return null;
    }
  })();
  const tableKind = ynAssessmentTableKind(table);
  const tableHeaders = (() => {
    if (!table) return [];
    try {
      const th = [...table.querySelectorAll("th")].map((el) => (el.textContent || "").trim()).filter(Boolean);
      if (th.length) return th;
      // Several real data tables style a header row in <td><strong> rather
      // than real <th> cells (123test's numerical-reasoning tables do this
      // throughout, often after a single-cell caption row a colspan sets
      // apart) — fall back to the first row that actually HAS 2+ cells, so
      // a header list is still available to describe the table.
      const rows = [...table.querySelectorAll("tr")];
      for (const row of rows) {
        const cells = [...row.querySelectorAll("td")].map((el) => (el.textContent || "").trim()).filter(Boolean);
        if (cells.length >= 2) return cells;
      }
      return [];
    } catch {
      return [];
    }
  })();
  let optionTexts = [];
  let hasImageOptions = false;
  if (tableKind === "response_table") {
    optionTexts = ynAssessmentOptionsFromResponseTable(table);
  } else if (tableKind === "code_row") {
    optionTexts = ynAssessmentOptionsFromCodeRow(table);
  } else {
    const fromRadios = ynAssessmentOptionsFromRadios(doc);
    optionTexts = fromRadios.optionTexts;
    hasImageOptions = fromRadios.hasImageOptions;
  }
  const stem = ynAssessmentFindStem(doc);
  const passageInfo = ynAssessmentPassageInfo(doc);
  const passageWordCount = passageInfo.wordCount;
  const numberedPremises = ynAssessmentHasNumberedPremises(passageInfo.text || raw);
  let url = "";
  let title = "";
  try {
    url = (doc.location && doc.location.href) || (typeof location !== "undefined" ? location.href : "") || "";
  } catch {
    url = "";
  }
  try {
    title = doc.title || "";
  } catch {
    title = "";
  }
  return ynAssessmentNormalizeInput({
    stem,
    optionTexts,
    hasImageOptions,
    tableKind,
    tableHeaders,
    passageText: passageInfo.text,
    passageWordCount,
    numberedPremises,
    url,
    title,
    raw,
  });
}
