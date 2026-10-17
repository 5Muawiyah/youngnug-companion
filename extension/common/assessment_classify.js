(() => {
  // extension/src/common/assessment_classify/signals.js
  var YN_ASSESSMENT_FAMILIES = [
    "numerical_reasoning",
    "calculation",
    "verbal_reasoning",
    "reading_comprehension",
    "deductive_reasoning",
    "inductive_reasoning",
    "checking_information",
    "working_with_information",
    "situational_judgement",
    "personality"
  ];
  var YN_ASSESSMENT_THRESHOLD = 0.6;
  function ynAssessmentNormWord(s) {
    return String(s == null ? "" : s).toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
  }
  function ynAssessmentLooksLikeCode(s) {
    const v = String(s == null ? "" : s).trim();
    return v.length >= 3 && v.length <= 10 && /^[A-Za-z0-9%*/]+$/.test(v);
  }
  function ynAssessmentLooksNumeric(s) {
    const v = String(s == null ? "" : s).trim();
    return /^[£$€]?\s?-?\d[\d,.]*\s?%?$/.test(v);
  }
  function ynAssessmentHasNumberedPremises(text) {
    const hits = String(text || "").match(/(?:^|[.\n]\s*)([1-9])\.\s+\S/g) || [];
    return hits.length >= 3;
  }
  var YN_ASSESSMENT_TRUE_FALSE_CANNOT = ["true", "false", "cannot say"];
  var YN_ASSESSMENT_TRUE_FALSE_INSUFFICIENT = ["true", "false", "insufficient information"];
  function ynAssessmentOptionSetIncludes(optionTexts, wanted) {
    const norm = (optionTexts || []).map(ynAssessmentNormWord);
    return wanted.every((w) => norm.some((o) => o === w || o.includes(w)));
  }
  function ynAssessmentIsLikertScale(optionTexts) {
    if (!optionTexts || optionTexts.length < 4 || optionTexts.length > 7) return false;
    return optionTexts.every((t) => /^-{1,2}$|^\+{1,2}$|^-\/\+$|^\+\/-$/.test(String(t || "").trim()));
  }
  var YN_ASSESSMENT_SIGNAL_DEFS = [
    {
      name: "data table present (rows/columns to read, not a code or response table)",
      family: "numerical_reasoning",
      weight: 3,
      test: (i) => i.tableKind === "data_grid"
    },
    {
      name: "row/column reading wording ('per cent', 'ratio', 'which country/region', 'average', 'total') with a data table",
      family: "numerical_reasoning",
      weight: 2,
      test: (i) => i.tableKind === "data_grid" && /\b(per ?cent|%|ratio|average|which (country|region|depart)|total|spend|spent)\b/i.test(i.stem)
    },
    {
      name: "numeric/currency options, no data table",
      family: "calculation",
      weight: 3,
      test: (i) => i.tableKind !== "data_grid" && ynAssessmentMostOptionsNumeric(i.optionTexts)
    },
    {
      name: "arithmetic word-problem wording (ratio/rate/percentage/unit conversion), no data table",
      family: "calculation",
      weight: 2,
      test: (i) => i.tableKind !== "data_grid" && /\b(per ?cent|%|ratio|litre|km|kilometre|rate|per (minute|hour|day)|convert|exchange rate|£|\$|€)\b/i.test(i.stem)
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
      test: (i) => ynAssessmentOptionSetIncludes(i.optionTexts, YN_ASSESSMENT_TRUE_FALSE_CANNOT)
    },
    {
      name: "a passage with content options (phrases, not verdicts) and a what/why/which stem",
      family: "reading_comprehension",
      weight: 3,
      test: (i) => i.passageWordCount >= 60 && (i.optionTexts || []).length >= 3 && !ynAssessmentOptionSetIncludes(i.optionTexts, YN_ASSESSMENT_TRUE_FALSE_CANNOT) && (i.optionTexts || []).every((t) => String(t || "").trim().split(/\s+/).length >= 2) && /\b(what|why|which|who|how|according to|the passage|the author|the writer|means|refers? to)\b/i.test(i.stem || "")
    },
    {
      name: "narrative/report passage of 60+ words behind the statement",
      family: "verbal_reasoning",
      weight: 1,
      test: (i) => i.passageWordCount >= 60
    },
    {
      name: "narrative/report passage of 60+ words behind the statement",
      family: "reading_comprehension",
      weight: 1,
      test: (i) => i.passageWordCount >= 60
    },
    {
      name: "True / False / Insufficient information options",
      family: "deductive_reasoning",
      weight: 3,
      test: (i) => ynAssessmentOptionSetIncludes(i.optionTexts, YN_ASSESSMENT_TRUE_FALSE_INSUFFICIENT)
    },
    {
      name: "'which conclusion follows' / 'must be true' wording",
      family: "deductive_reasoning",
      weight: 3,
      test: (i) => /\b(which conclusion|necessarily follows|must be true|logically follows?)\b/i.test(i.stem)
    },
    {
      name: "numbered premises list (1. ... 2. ... 3. ...)",
      family: "deductive_reasoning",
      weight: 2,
      test: (i) => i.numberedPremises
    },
    {
      name: "'comes next in the sequence' / 'replaces the question mark' wording",
      family: "inductive_reasoning",
      weight: 3,
      test: (i) => /\b(comes next in the sequence|replaces the question mark|which (shape|figure))\b/i.test(i.stem)
    },
    {
      name: "letter/number series or coded-pattern wording",
      family: "inductive_reasoning",
      weight: 3,
      test: (i) => /\b(in a certain code|which letter comes next|which number comes next|each step follows a fixed rule|in the sequence)\b/i.test(i.stem)
    },
    {
      name: "image-only options (no option text, a figure to pick)",
      family: "inductive_reasoning",
      weight: 2,
      test: (i) => i.hasImageOptions === true
    },
    {
      name: "'most effective' / 'least effective' response table",
      family: "situational_judgement",
      weight: 4,
      test: (i) => i.tableKind === "response_table"
    },
    {
      name: "'rate each response' / 'most effective' / 'least effective' wording",
      family: "situational_judgement",
      weight: 2,
      test: (i) => /\brate each response\b|\bmost effective\b|\bleast effective\b/i.test(i.stem + " " + (i.optionTexts || []).join(" "))
    },
    {
      name: "a row of near-identical short codes to compare",
      family: "checking_information",
      weight: 4,
      test: (i) => i.tableKind === "code_row"
    },
    {
      name: "'identical' / 'compare' / 'find the matching' wording",
      family: "checking_information",
      weight: 2,
      test: (i) => /\bidentical\b|\bcompare\b|\bfind the (two )?(identical|matching)\b/i.test(i.stem)
    },
    {
      name: "'meets all of the following' / table filter-and-allocate wording",
      family: "working_with_information",
      weight: 3,
      test: (i) => /\bmeets all of the following\b|\ballocat(e|ion|ed)\b.*\brule\b|\bfilter\b.*\btable\b/i.test(i.stem)
    },
    {
      name: "a data table read against a stated rule, not a percentage/ratio",
      family: "working_with_information",
      weight: 2,
      test: (i) => i.tableKind === "data_grid" && /\brule\b|\ballocate\b|\bmatches?\b/i.test(i.stem) && !/per ?cent|%|ratio/i.test(i.stem)
    },
    {
      name: "five-point symbol Likert scale ('--' to '++'), no right answer",
      family: "personality",
      weight: 4,
      test: (i) => ynAssessmentIsLikertScale(i.optionTexts)
    },
    {
      name: "self-descriptive first-person statement ('I am ...', 'I make ...')",
      family: "personality",
      weight: 2,
      test: (i) => /^i\s(am|make|have|trust|like|enjoy|prefer|feel|tend|often|usually|always|never|worry|find)\b/i.test(i.stem.trim())
    },
    {
      name: "agree/disagree wording",
      family: "personality",
      weight: 2,
      test: (i) => /\bagree\b.{0,20}\bdisagree\b|\bstrongly agree\b|\bstrongly disagree\b/i.test(i.stem + " " + (i.optionTexts || []).join(" "))
    }
  ];
  function ynAssessmentMostOptionsNumeric(optionTexts) {
    const opts = optionTexts || [];
    if (opts.length < 3 || opts.length > 6) return false;
    const numeric = opts.filter(ynAssessmentLooksNumeric).length;
    return numeric >= Math.ceil(opts.length * 0.6);
  }
  function ynAssessmentSignals(input) {
    const safe = ynAssessmentNormalizeInput(input);
    return YN_ASSESSMENT_SIGNAL_DEFS.map((def) => ({
      name: def.name,
      family: def.family,
      weight: def.weight,
      hit: Boolean(def.test(safe))
    }));
  }
  function ynAssessmentNormalizeInput(input) {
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
      raw: String(i.raw || "")
    };
  }
  function ynAssessmentClassify(input) {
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
    const confidence = Math.round(confidenceRaw * 1e3) / 1e3;
    const unclassified = topScore === 0 || confidence < YN_ASSESSMENT_THRESHOLD;
    return {
      family: unclassified ? null : topFamily,
      confidence,
      threshold: YN_ASSESSMENT_THRESHOLD,
      unclassified,
      signals
    };
  }

  // extension/src/common/assessment_classify/read_dom.js
  function ynAssessmentTableKind(table) {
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
    }
    if (headerCells.some((h) => /most effective|least effective|most|least/i.test(h))) {
      return "response_table";
    }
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
  function ynAssessmentInSolutionBlock(el) {
    try {
      return Boolean(
        el.closest && (el.closest("details") || el.closest('[class*="solution" i], [class*="answer" i], [class*="explanation" i]'))
      );
    } catch {
      return false;
    }
  }
  function ynAssessmentLabelBodyText(labelEl) {
    if (!labelEl) return "";
    try {
      const body = labelEl.querySelector('[class*="body" i], [class*="text" i]');
      if (body) return (body.textContent || "").trim();
    } catch {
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
  function ynAssessmentLabelTextFor(input, doc) {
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
    }
    return "";
  }
  function ynAssessmentOptionsFromRadios(doc) {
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
  function ynAssessmentOptionsFromResponseTable(table) {
    let rows = [];
    try {
      rows = [...table.querySelectorAll("tbody tr")];
      if (!rows.length) rows = [...table.querySelectorAll("tr")].slice(1);
    } catch {
      return [];
    }
    return rows.map((r) => {
      try {
        const first = r.querySelector("td");
        return first ? (first.textContent || "").trim() : "";
      } catch {
        return "";
      }
    }).filter(Boolean);
  }
  function ynAssessmentOptionsFromCodeRow(table) {
    try {
      const row = table.querySelector("tbody tr") || table.querySelector("tr");
      if (!row) return [];
      return [...row.querySelectorAll("td")].map((td) => (td.textContent || "").trim());
    } catch {
      return [];
    }
  }
  function ynAssessmentPassageInfo(doc) {
    let bestText = "";
    let bestWords = 0;
    const candidates = [];
    try {
      candidates.push(...doc.querySelectorAll('[class*="passage" i], [class*="stimulus" i]'));
    } catch {
    }
    try {
      candidates.push(...doc.querySelectorAll("em"));
    } catch {
    }
    try {
      candidates.push(...doc.querySelectorAll("p"));
    } catch {
    }
    for (const el of candidates) {
      let text = "";
      try {
        if (el.closest && el.closest("table")) continue;
        if (ynAssessmentInSolutionBlock(el)) continue;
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
  function ynAssessmentFindStem(doc) {
    try {
      const explicit = doc.querySelector('[class*="stem" i], [id*="stem" i], .its123-label-text, p.stem');
      if (explicit && !ynAssessmentInSolutionBlock(explicit)) {
        const text = (explicit.textContent || "").trim();
        if (text.length > 6) return text;
      }
    } catch {
    }
    try {
      const headings = [...doc.querySelectorAll("h1, h2, h3, h4, h5, h6")].filter((h) => {
        const t = (h.textContent || "").trim();
        return t.length > 4 && !/^information source/i.test(t) && !/^passage\s*\d*$/i.test(t) && !ynAssessmentInSolutionBlock(h);
      });
      if (headings.length) return (headings[headings.length - 1].textContent || "").trim();
    } catch {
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
    }
    try {
      const ps = [...doc.querySelectorAll("p")].filter((p) => {
        try {
          return !(p.closest && p.closest("table")) && !ynAssessmentInSolutionBlock(p) && (p.textContent || "").trim().length > 15;
        } catch {
          return false;
        }
      });
      if (ps.length) return (ps[0].textContent || "").trim();
    } catch {
    }
    try {
      const root = doc.body || doc.documentElement;
      return (root.textContent || "").trim().slice(0, 200);
    } catch {
      return "";
    }
  }
  function ynAssessmentReadQuestion(document_) {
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
      url = doc.location && doc.location.href || (typeof location !== "undefined" ? location.href : "") || "";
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
      raw
    });
  }

  // extension/src/common/assessment_classify/read_text.js
  var YN_ASSESSMENT_OPTION_LINE_RE = /^[\(]?([A-Fa-f]|[1-9])[.\)]\s+(.*)$/;
  var YN_ASSESSMENT_BULLET_LINE_RE = /^[-•*]\s+(.*)$/;
  function ynAssessmentClassifyText(text) {
    const input = ynAssessmentParseText(text);
    return ynAssessmentClassify(input);
  }
  function ynAssessmentParseText(text) {
    const lines = String(text || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const optionTexts = [];
    const preLines = [];
    let sawOption = false;
    for (const line of lines) {
      const m = YN_ASSESSMENT_OPTION_LINE_RE.exec(line) || YN_ASSESSMENT_BULLET_LINE_RE.exec(line);
      if (m) {
        sawOption = true;
        optionTexts.push((m[2] !== void 0 ? m[2] : m[1]).trim());
      } else if (!sawOption) {
        preLines.push(line);
      }
    }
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
        optionTexts.push(...preLines.slice(1));
      }
    }
    if (tableKind === "none" && (lines.some((l) => /^table\s*:/i.test(l)) || lines.some((l) => (l.match(/\|/g) || []).length >= 2))) {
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
      raw: joined
    });
  }

  // extension/src/common/assessment_classify/index.js
  function ynAssessmentFallbackAllowed(state) {
    return state === "practice" || state === "none";
  }
  globalThis.YN_ASSESSMENT_FAMILIES = YN_ASSESSMENT_FAMILIES;
  globalThis.YN_ASSESSMENT_THRESHOLD = YN_ASSESSMENT_THRESHOLD;
  globalThis.ynAssessmentSignals = ynAssessmentSignals;
  globalThis.ynAssessmentClassify = ynAssessmentClassify;
  globalThis.ynAssessmentReadQuestion = ynAssessmentReadQuestion;
  globalThis.ynAssessmentClassifyText = ynAssessmentClassifyText;
  globalThis.ynAssessmentFallbackAllowed = ynAssessmentFallbackAllowed;
})();
if (typeof window !== "undefined") {
  window.YN_ASSESSMENT_FAMILIES = globalThis.YN_ASSESSMENT_FAMILIES;
  window.YN_ASSESSMENT_THRESHOLD = globalThis.YN_ASSESSMENT_THRESHOLD;
  window.ynAssessmentSignals = globalThis.ynAssessmentSignals;
  window.ynAssessmentClassify = globalThis.ynAssessmentClassify;
  window.ynAssessmentReadQuestion = globalThis.ynAssessmentReadQuestion;
  window.ynAssessmentClassifyText = globalThis.ynAssessmentClassifyText;
  window.ynAssessmentFallbackAllowed = globalThis.ynAssessmentFallbackAllowed;
}
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    YN_ASSESSMENT_FAMILIES: globalThis.YN_ASSESSMENT_FAMILIES,
    YN_ASSESSMENT_THRESHOLD: globalThis.YN_ASSESSMENT_THRESHOLD,
    ynAssessmentSignals: globalThis.ynAssessmentSignals,
    ynAssessmentClassify: globalThis.ynAssessmentClassify,
    ynAssessmentReadQuestion: globalThis.ynAssessmentReadQuestion,
    ynAssessmentClassifyText: globalThis.ynAssessmentClassifyText,
    ynAssessmentFallbackAllowed: globalThis.ynAssessmentFallbackAllowed,
  };
}
