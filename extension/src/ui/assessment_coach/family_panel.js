// ui/assessment_coach/family_panel.js — the panel for a KNOWN family: its
// name and one-line "what it measures", the method's steps, one worked
// example behind a single disclosure, the Drills link to the site page, and
// the paste-a-question control. `onClassify` is handed down from
// index.js's dispatcher rather than imported, so this file never needs to
// know about unclassified_panel.js (see index.js's own module-graph note —
// importing it back would be a cycle).

import { mk } from "./dom.js";
import { ynAssessmentFetchFamily } from "./records.js";
import { ynAssessmentAppendWorkedExample } from "./worked_example.js";
import { ynAssessmentAppendPasteControl } from "./paste_control.js";
import {
  YN_COACH_METHOD_HEADING,
  YN_COACH_SHOW_EXAMPLE,
  YN_COACH_HIDE_EXAMPLE,
  YN_COACH_DRILLS_TEXT,
  YN_COACH_LOAD_ERROR,
} from "./strings.js";

function ynCoachAppendExampleDisclosure(wrap, example) {
  const button = mk("button", {
    cls: "yn-summary",
    attrs: { type: "button", "aria-expanded": "false" },
  });
  const label = mk("span", { text: YN_COACH_SHOW_EXAMPLE });
  // Decorative only (the button's own visible text already names the
  // control) — the same convention filler/filler/overlay_report.js's own
  // disclosure caret uses.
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
    const base = (settings && settings.apiBase) || "https://youngnug.com";
    return `${base}/assessments/${encodeURIComponent(familyId)}`;
  } catch {
    return `https://youngnug.com/assessments/${encodeURIComponent(familyId)}`;
  }
}

export async function ynAssessmentRenderFamilyPanel(familyId, pageState, onClassify) {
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
    attrs: { href: await ynCoachDrillsHref(record.id), target: "_blank", rel: "noopener" },
  });
  drillsLink.style.display = "inline-block";
  drillsLink.style.marginTop = "4px";
  wrap.appendChild(drillsLink);

  ynAssessmentAppendPasteControl(wrap, (text) => {
    const verdict =
      typeof ynAssessmentClassifyText === "function"
        ? ynAssessmentClassifyText(text)
        : { unclassified: true, family: null };
    if (typeof onClassify === "function") onClassify(verdict, pageState, text);
  });

  body.appendChild(wrap);
  return wrap;
}
