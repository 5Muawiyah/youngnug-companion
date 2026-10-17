// ui/assessment_coach/paste_control.js — the paste path, shared by the
// known-family panel and the unclassified panel: a <textarea> plus a
// Classify button. This file knows nothing about families, panels or the
// dispatcher — `onClassify(text)` is handed in by the caller, which is what
// lets family_panel.js and unclassified_panel.js each use this control
// without importing one another (see index.js's own module-graph note).

import { mk } from "./dom.js";
import { YN_COACH_PASTE_LABEL, YN_COACH_CLASSIFY_BUTTON } from "./strings.js";

export function ynAssessmentAppendPasteControl(parent, onClassify) {
  const label = mk("p", { text: YN_COACH_PASTE_LABEL });
  parent.appendChild(label);

  const textarea = mk("textarea", {
    attrs: { "aria-label": YN_COACH_PASTE_LABEL, rows: "3" },
  });
  textarea.style.width = "100%";
  parent.appendChild(textarea);

  const button = mk("button", {
    text: YN_COACH_CLASSIFY_BUTTON,
    attrs: { type: "button" },
  });
  button.style.marginTop = "4px";
  parent.appendChild(button);

  button.addEventListener("click", () => {
    if (typeof onClassify === "function") onClassify(textarea.value || "");
  });
}
