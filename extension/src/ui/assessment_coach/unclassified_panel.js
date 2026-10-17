// ui/assessment_coach/unclassified_panel.js — the honest "I do not know"
// screen: the family list to choose from (never a guess below threshold),
// the paste control, and the fallback control when the page allows it.
// `onClassify` and `renderFamily` are handed down from index.js's
// dispatcher/family_panel rather than imported, so this file never imports
// family_panel.js back — see index.js's own module-graph note.

import { mk } from "./dom.js";
import { ynAssessmentFetchFamilies } from "./records.js";
import { ynAssessmentAppendPasteControl } from "./paste_control.js";
import { ynAssessmentAppendFallbackControl } from "./fallback_control.js";
import { YN_COACH_UNCLASSIFIED_MESSAGE, YN_COACH_CHOOSE_FAMILY_HINT } from "./strings.js";

export async function ynAssessmentRenderUnclassifiedPanel(pageState, sourceText, onClassify, renderFamily) {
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
    const verdict =
      typeof ynAssessmentClassifyText === "function"
        ? ynAssessmentClassifyText(text)
        : { unclassified: true, family: null };
    if (typeof onClassify === "function") onClassify(verdict, pageState, text);
  });

  const trimmedSource = (sourceText || "").trim();
  if (
    typeof ynAssessmentFallbackAllowed === "function" &&
    ynAssessmentFallbackAllowed(pageState) &&
    trimmedSource
  ) {
    ynAssessmentAppendFallbackControl(wrap, trimmedSource.slice(0, 2000));
  }

  body.appendChild(wrap);
  return wrap;
}
