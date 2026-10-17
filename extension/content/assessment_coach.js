(() => {
  // extension/src/ui/assessment_coach/dom.js
  function mk(tag, opts) {
    const node = document.createElement(tag);
    if (opts) {
      if (opts.cls) node.className = opts.cls;
      if (opts.text !== void 0) node.textContent = opts.text;
      if (opts.attrs) {
        for (const key of Object.keys(opts.attrs)) {
          node.setAttribute(key, opts.attrs[key]);
        }
      }
    }
    return node;
  }

  // extension/src/ui/assessment_coach/strings.js
  var YN_COACH_STOP_LINE = "Live assessment: the coach stops here.";
  var YN_COACH_BLOCKED_REASON = "a captcha or sign-in check is on this page";
  var YN_COACH_FAMILY_NOT_STATED = "Family: not stated on this page.";
  var YN_COACH_FAMILY_LIKELY_PREFIX = "Likely family:";
  var YN_COACH_DESK_PREFIX = "On the desk:";
  var YN_COACH_DESK_ITEMS = {
    paper: "Paper",
    pen: "Pen",
    calculator: "A calculator",
    water: "Water",
    quietRoom: "A quiet room",
    notificationsOff: "Notifications off"
  };
  var YN_COACH_TIMING_PAGE_PREFIX = "Timing on this page:";
  var YN_COACH_TIMING_LIBRARY_PREFIX = "Library timing:";
  var YN_COACH_TIMING_NOT_STATED = "Timing: not stated on this page.";
  var YN_COACH_REWARDS_FALLBACK = "This page's own instructions say what it rewards.";
  var YN_COACH_METHOD_HEADING = "Method:";
  var YN_COACH_SHOW_EXAMPLE = "Show a worked example";
  var YN_COACH_HIDE_EXAMPLE = "Hide the worked example";
  var YN_COACH_WHY_WRONG_HEADING = "Why each wrong option is wrong:";
  var YN_COACH_DRILLS_TEXT = "Drills";
  var YN_COACH_PASTE_LABEL = "Paste a question from your own material:";
  var YN_COACH_CLASSIFY_BUTTON = "Classify";
  var YN_COACH_UNCLASSIFIED_MESSAGE = "I do not recognise this format.";
  var YN_COACH_CHOOSE_FAMILY_HINT = "Choose the family it belongs to:";
  var YN_COACH_FALLBACK_BUTTON = "Generate an explanation";
  var YN_COACH_FALLBACK_WORKING = "Working on this.";
  var YN_COACH_FALLBACK_SERVER_ERROR = "Could not reach the server.";
  var YN_COACH_LOAD_ERROR = "Could not load this family right now.";

  // extension/src/ui/assessment_coach/render_stop.js
  function ynAssessmentRenderStop(reason) {
    const body = typeof ynOverlayBox === "function" ? ynOverlayBox() : null;
    if (!body) return null;
    body.textContent = "";
    const wrap = mk("div", { cls: "yn-coach" });
    wrap.appendChild(mk("p", { cls: "yn-row-label", text: YN_COACH_STOP_LINE }));
    wrap.appendChild(mk("p", { cls: "yn-row-value", text: String(reason || "") }));
    body.appendChild(wrap);
    return wrap;
  }

  // extension/src/ui/assessment_coach/records.js
  async function ynAssessmentFetchFamilies() {
    const resp = await chrome.runtime.sendMessage({ type: "ASSESSMENT_FAMILIES" });
    if (!resp || !resp.ok) {
      throw new Error(resp && resp.error || "could not load the family list");
    }
    return Array.isArray(resp.families) ? resp.families : [];
  }
  async function ynAssessmentFetchFamily(familyId) {
    const resp = await chrome.runtime.sendMessage({
      type: "ASSESSMENT_FAMILY",
      familyId
    });
    if (!resp || !resp.ok) {
      throw new Error(resp && resp.error || "could not load this family");
    }
    return resp.family;
  }

  // extension/src/ui/assessment_coach/checklist.js
  var YN_COACH_CALCULATOR_FAMILIES = ["numerical_reasoning", "calculation"];
  function ynCoachIntroText(doc) {
    const bits = [];
    try {
      bits.push(doc.title || "");
    } catch {
    }
    try {
      const heading = doc.querySelector("h1, h2");
      if (heading) bits.push(heading.textContent || "");
    } catch {
    }
    try {
      const blocks = [...doc.querySelectorAll("p, div")].slice(0, 8);
      for (const block of blocks) {
        if (block.querySelector && block.querySelector("input, select, textarea, table")) {
          continue;
        }
        bits.push((block.textContent || "").trim());
      }
    } catch {
    }
    return bits.filter(Boolean).join("\n").slice(0, 4e3);
  }
  function ynCoachPageTiming(text) {
    const questionsMatch = /(\d+)\s+questions?/i.exec(text || "");
    const minutesMatch = /(\d+)\s+minutes?/i.exec(text || "");
    if (!questionsMatch && !minutesMatch) return null;
    return {
      questions: questionsMatch ? Number(questionsMatch[1]) : null,
      minutes: minutesMatch ? Number(minutesMatch[1]) : null
    };
  }
  async function ynAssessmentChecklistRender(state, doc, _loc) {
    if (typeof ynAssessmentChecklistAllowed !== "function" || !ynAssessmentChecklistAllowed(state)) {
      return null;
    }
    const document_ = doc || document;
    const body = typeof ynOverlayBox === "function" ? ynOverlayBox() : null;
    if (!body) return null;
    const introText = ynCoachIntroText(document_);
    const guess = typeof ynAssessmentClassifyText === "function" ? ynAssessmentClassifyText(introText) : { unclassified: true, family: null };
    const pageTiming = ynCoachPageTiming(introText);
    let record = null;
    if (!guess.unclassified && guess.family) {
      try {
        record = await ynAssessmentFetchFamily(guess.family);
      } catch {
        record = null;
      }
    }
    const familyLine = record ? `${YN_COACH_FAMILY_LIKELY_PREFIX} ${record.name}.` : YN_COACH_FAMILY_NOT_STATED;
    let timingLine;
    if (pageTiming && (pageTiming.questions || pageTiming.minutes)) {
      const bits = [];
      if (pageTiming.questions) bits.push(`${pageTiming.questions} questions`);
      if (pageTiming.minutes) bits.push(`${pageTiming.minutes} minutes`);
      timingLine = `${YN_COACH_TIMING_PAGE_PREFIX} ${bits.join(", ")}.`;
    } else if (record && record.timing) {
      const bits = [];
      if (record.timing.questions) bits.push(`${record.timing.questions} questions`);
      if (record.timing.minutes) bits.push(`${record.timing.minutes} minutes`);
      timingLine = bits.length ? `${YN_COACH_TIMING_LIBRARY_PREFIX} ${bits.join(", ")}.` : YN_COACH_TIMING_NOT_STATED;
    } else {
      timingLine = YN_COACH_TIMING_NOT_STATED;
    }
    const desk = [YN_COACH_DESK_ITEMS.paper, YN_COACH_DESK_ITEMS.pen];
    if (record && YN_COACH_CALCULATOR_FAMILIES.includes(record.id)) {
      desk.push(YN_COACH_DESK_ITEMS.calculator);
    }
    desk.push(YN_COACH_DESK_ITEMS.water, YN_COACH_DESK_ITEMS.quietRoom, YN_COACH_DESK_ITEMS.notificationsOff);
    const deskLine = `${YN_COACH_DESK_PREFIX} ${desk.join(", ")}.`;
    const rewardsLine = record && record.method && record.method.intro ? record.method.intro : YN_COACH_REWARDS_FALLBACK;
    body.textContent = "";
    const wrap = mk("div", { cls: "yn-coach" });
    for (const line of [familyLine, timingLine, deskLine, rewardsLine]) {
      wrap.appendChild(mk("p", { cls: "yn-row", text: line }));
    }
    body.appendChild(wrap);
    return wrap;
  }

  // extension/src/ui/assessment_coach/worked_example.js
  function ynCoachBuildTable(table) {
    const el = mk("table");
    if (table.title) el.appendChild(mk("caption", { text: table.title }));
    if (Array.isArray(table.columns) && table.columns.length) {
      const thead = mk("thead");
      const headRow = mk("tr");
      for (const col of table.columns) headRow.appendChild(mk("th", { text: String(col) }));
      thead.appendChild(headRow);
      el.appendChild(thead);
    }
    const tbody = mk("tbody");
    for (const row of Array.isArray(table.rows) ? table.rows : []) {
      const tr = mk("tr");
      for (const cell of row) tr.appendChild(mk("td", { text: String(cell) }));
      tbody.appendChild(tr);
    }
    el.appendChild(tbody);
    return el;
  }
  function ynAssessmentAppendWorkedExample(parent, example) {
    if (!example) return;
    if (example.passage) parent.appendChild(mk("p", { text: example.passage }));
    if (example.table) parent.appendChild(ynCoachBuildTable(example.table));
    parent.appendChild(mk("p", { cls: "yn-row-label", text: example.stem || "" }));
    const options = example.options || {};
    const optionList = mk("ul");
    for (const letter of Object.keys(options)) {
      optionList.appendChild(mk("li", { text: `${letter}. ${options[letter]}` }));
    }
    parent.appendChild(optionList);
    const working = Array.isArray(example.working) ? example.working : [];
    const workingList = mk("ol");
    for (const step of working) {
      workingList.appendChild(mk("li", { text: step && step.text || "" }));
    }
    parent.appendChild(workingList);
    const whyWrong = example.why_wrong || {};
    const letters = Object.keys(whyWrong);
    if (letters.length) {
      parent.appendChild(mk("p", { text: YN_COACH_WHY_WRONG_HEADING }));
      const whyList = mk("ul");
      for (const letter of letters) {
        const entry = whyWrong[letter];
        whyList.appendChild(mk("li", { text: `${letter}: ${entry && entry.text || ""}` }));
      }
      parent.appendChild(whyList);
    }
  }

  // extension/src/ui/assessment_coach/paste_control.js
  function ynAssessmentAppendPasteControl(parent, onClassify) {
    const label = mk("p", { text: YN_COACH_PASTE_LABEL });
    parent.appendChild(label);
    const textarea = mk("textarea", {
      attrs: { "aria-label": YN_COACH_PASTE_LABEL, rows: "3" }
    });
    textarea.style.width = "100%";
    parent.appendChild(textarea);
    const button = mk("button", {
      text: YN_COACH_CLASSIFY_BUTTON,
      attrs: { type: "button" }
    });
    button.style.marginTop = "4px";
    parent.appendChild(button);
    button.addEventListener("click", () => {
      if (typeof onClassify === "function") onClassify(textarea.value || "");
    });
  }

  // extension/src/ui/assessment_coach/family_panel.js
  function ynCoachAppendExampleDisclosure(wrap, example) {
    const button = mk("button", {
      cls: "yn-summary",
      attrs: { type: "button", "aria-expanded": "false" }
    });
    const label = mk("span", { text: YN_COACH_SHOW_EXAMPLE });
    const caret = mk("span", { cls: "yn-caret", text: "▾", attrs: { "aria-hidden": "true" } });
    button.append(label, caret);
    wrap.appendChild(button);
    const detail = mk("div", { cls: "yn-detail" });
    detail.hidden = true;
    ynAssessmentAppendWorkedExample(detail, example);
    wrap.appendChild(detail);
    button.addEventListener("click", () => {
      const expanded = button.getAttribute("aria-expanded") === "true";
      button.setAttribute("aria-expanded", String(!expanded));
      detail.hidden = expanded;
      label.textContent = expanded ? YN_COACH_SHOW_EXAMPLE : YN_COACH_HIDE_EXAMPLE;
      caret.textContent = expanded ? "▾" : "▴";
    });
  }
  async function ynCoachDrillsHref(familyId) {
    try {
      const settings = typeof ynSettings === "function" ? await ynSettings() : null;
      const base = settings && settings.apiBase || "https://youngnug.com";
      return `${base}/assessments/${encodeURIComponent(familyId)}`;
    } catch {
      return `https://youngnug.com/assessments/${encodeURIComponent(familyId)}`;
    }
  }
  async function ynAssessmentRenderFamilyPanel(familyId, pageState, onClassify) {
    const body = typeof ynOverlayBox === "function" ? ynOverlayBox() : null;
    if (!body) return null;
    let record = null;
    try {
      record = await ynAssessmentFetchFamily(familyId);
    } catch {
      record = null;
    }
    body.textContent = "";
    const wrap = mk("div", { cls: "yn-coach" });
    if (!record) {
      wrap.appendChild(mk("p", { text: YN_COACH_LOAD_ERROR }));
      body.appendChild(wrap);
      return wrap;
    }
    wrap.appendChild(mk("p", { cls: "yn-row-label", text: record.name }));
    if (record.measures) {
      wrap.appendChild(mk("p", { cls: "yn-row-value", text: record.measures }));
    }
    const steps = record.method && Array.isArray(record.method.steps) ? record.method.steps : [];
    if (steps.length) {
      wrap.appendChild(mk("p", { text: YN_COACH_METHOD_HEADING }));
      const stepsList = mk("ol");
      for (const step of steps) stepsList.appendChild(mk("li", { text: step }));
      wrap.appendChild(stepsList);
    }
    const example = Array.isArray(record.examples) ? record.examples[0] : null;
    if (example) ynCoachAppendExampleDisclosure(wrap, example);
    const drillsLink = mk("a", {
      text: YN_COACH_DRILLS_TEXT,
      attrs: { href: await ynCoachDrillsHref(record.id), target: "_blank", rel: "noopener" }
    });
    drillsLink.style.display = "inline-block";
    drillsLink.style.marginTop = "4px";
    wrap.appendChild(drillsLink);
    ynAssessmentAppendPasteControl(wrap, (text) => {
      const verdict = typeof ynAssessmentClassifyText === "function" ? ynAssessmentClassifyText(text) : { unclassified: true, family: null };
      if (typeof onClassify === "function") onClassify(verdict, pageState, text);
    });
    body.appendChild(wrap);
    return wrap;
  }

  // extension/src/ui/assessment_coach/fallback_control.js
  function ynAssessmentAppendFallbackControl(parent, sourceText) {
    const button = mk("button", {
      text: YN_COACH_FALLBACK_BUTTON,
      attrs: { type: "button" }
    });
    button.style.marginTop = "8px";
    const out = mk("div");
    out.hidden = true;
    parent.appendChild(button);
    parent.appendChild(out);
    button.addEventListener("click", async () => {
      const stopNow = typeof ynAssessmentStopReason === "function" ? ynAssessmentStopReason(document, location) : "";
      if (stopNow) {
        ynAssessmentRenderStop(stopNow);
        return;
      }
      button.disabled = true;
      out.hidden = false;
      out.textContent = "";
      out.appendChild(mk("p", { text: YN_COACH_FALLBACK_WORKING }));
      let data = null;
      try {
        const resp = await chrome.runtime.sendMessage({
          type: "ASSESSMENT_FALLBACK",
          text: sourceText,
          familyHint: null
        });
        if (!resp || !resp.ok) {
          throw new Error(resp && resp.error || "fallback request failed");
        }
        data = resp;
      } catch {
        out.textContent = "";
        out.appendChild(mk("p", { text: YN_COACH_FALLBACK_SERVER_ERROR }));
        button.disabled = false;
        return;
      }
      out.textContent = "";
      out.appendChild(mk("p", { cls: "yn-row-label", text: data.label || "" }));
      if (data.enabled) {
        out.appendChild(mk("p", { text: data.generated || "" }));
      }
      button.disabled = false;
    });
  }

  // extension/src/ui/assessment_coach/unclassified_panel.js
  async function ynAssessmentRenderUnclassifiedPanel(pageState, sourceText, onClassify, renderFamily) {
    const body = typeof ynOverlayBox === "function" ? ynOverlayBox() : null;
    if (!body) return null;
    body.textContent = "";
    const wrap = mk("div", { cls: "yn-coach" });
    wrap.appendChild(mk("p", { text: YN_COACH_UNCLASSIFIED_MESSAGE }));
    wrap.appendChild(mk("p", { text: YN_COACH_CHOOSE_FAMILY_HINT }));
    let families = [];
    try {
      families = await ynAssessmentFetchFamilies();
    } catch {
      families = [];
    }
    const list = mk("div", { cls: "yn-coach-families" });
    list.style.display = "flex";
    list.style.flexWrap = "wrap";
    list.style.gap = "6px";
    for (const family of families) {
      const button = mk("button", { text: family.name, attrs: { type: "button" } });
      button.addEventListener("click", () => {
        if (typeof renderFamily === "function") renderFamily(family.id, pageState, onClassify);
      });
      list.appendChild(button);
    }
    wrap.appendChild(list);
    ynAssessmentAppendPasteControl(wrap, (text) => {
      const verdict = typeof ynAssessmentClassifyText === "function" ? ynAssessmentClassifyText(text) : { unclassified: true, family: null };
      if (typeof onClassify === "function") onClassify(verdict, pageState, text);
    });
    const trimmedSource = (sourceText || "").trim();
    if (typeof ynAssessmentFallbackAllowed === "function" && ynAssessmentFallbackAllowed(pageState) && trimmedSource) {
      ynAssessmentAppendFallbackControl(wrap, trimmedSource.slice(0, 2e3));
    }
    body.appendChild(wrap);
    return wrap;
  }

  // extension/src/ui/assessment_coach/index.js
  async function ynAssessmentRenderClassified(verdict, pageState, sourceText) {
    if (!verdict || verdict.unclassified || !verdict.family) {
      return ynAssessmentRenderUnclassifiedPanel(
        pageState,
        sourceText,
        ynAssessmentRenderClassified,
        ynAssessmentRenderFamilyPanel
      );
    }
    return ynAssessmentRenderFamilyPanel(verdict.family, pageState, ynAssessmentRenderClassified);
  }
  async function ynAssessmentCoach() {
    const stop = typeof ynAssessmentStopReason === "function" ? ynAssessmentStopReason(document, location) : "";
    const blocked = typeof ynBlocked === "function" && ynBlocked();
    if (stop || blocked) {
      const reason2 = stop || YN_COACH_BLOCKED_REASON;
      ynAssessmentRenderStop(reason2);
      return { outcome: "stopped", reason: reason2 };
    }
    const state = typeof ynAssessmentState === "function" ? ynAssessmentState(document, location) : { state: "unknown" };
    if (state.state === "pre_test" && ynAssessmentChecklistAllowed(state.state)) {
      await ynAssessmentChecklistRender(state.state, document, location);
      return { outcome: "checklist" };
    }
    if (state.state === "practice" || state.state === "none") {
      const input = ynAssessmentReadQuestion(document);
      const verdict = ynAssessmentClassify(input);
      await ynAssessmentRenderClassified(verdict, state.state, input && input.raw);
      const unclassified = !verdict || verdict.unclassified || !verdict.family;
      return { outcome: unclassified ? "unclassified" : "family", family: unclassified ? null : verdict.family };
    }
    const reason = "this page could not be told apart from a live assessment";
    ynAssessmentRenderStop(reason);
    return { outcome: "stopped", reason };
  }
  globalThis.ynAssessmentCoach = ynAssessmentCoach;
  globalThis.ynAssessmentRenderClassified = ynAssessmentRenderClassified;
  globalThis.ynAssessmentRenderStop = ynAssessmentRenderStop;
  globalThis.ynAssessmentChecklistRender = ynAssessmentChecklistRender;
  globalThis.ynAssessmentRenderFamilyPanel = ynAssessmentRenderFamilyPanel;
  globalThis.ynAssessmentRenderUnclassifiedPanel = ynAssessmentRenderUnclassifiedPanel;
  globalThis.ynAssessmentAppendFallbackControl = ynAssessmentAppendFallbackControl;
})();
