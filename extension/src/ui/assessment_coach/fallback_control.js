// ui/assessment_coach/fallback_control.js — the "Generate an explanation"
// control. Only ever appended by unclassified_panel.js, and only when the
// PAGE state allows it (ynAssessmentFallbackAllowed) — but a page can go
// from practice to live while this panel sits open, so the click handler
// re-checks ynAssessmentStopReason itself, at the moment of the click, and
// refuses (rendering the stop screen, calling chrome.runtime.sendMessage
// zero times) rather than trusting the state the panel was built with.

import { ynAssessmentRenderStop } from "./render_stop.js";
import { mk } from "./dom.js";
import {
  YN_COACH_FALLBACK_BUTTON,
  YN_COACH_FALLBACK_WORKING,
  YN_COACH_FALLBACK_SERVER_ERROR,
} from "./strings.js";

export function ynAssessmentAppendFallbackControl(parent, sourceText) {
  const button = mk("button", {
    text: YN_COACH_FALLBACK_BUTTON,
    attrs: { type: "button" },
  });
  button.style.marginTop = "8px";
  const out = mk("div");
  out.hidden = true;
  parent.appendChild(button);
  parent.appendChild(out);

  button.addEventListener("click", async () => {
    const stopNow =
      typeof ynAssessmentStopReason === "function"
        ? ynAssessmentStopReason(document, location)
        : "";
    if (stopNow) {
      ynAssessmentRenderStop(stopNow);
      return;
    }
    button.disabled = true;
    out.hidden = false;
    out.textContent = "";
    out.appendChild(mk("p", { text: YN_COACH_FALLBACK_WORKING }));

    // Reaches the API through the background worker
    // (extension/src/ui/background/msg_assessment.js's
    // ASSESSMENT_FALLBACK), not a direct ynApi() fetch from this content
    // script — see records.js's own header note on why.
    let data = null;
    try {
      const resp = await chrome.runtime.sendMessage({
        type: "ASSESSMENT_FALLBACK",
        text: sourceText,
        familyHint: null,
      });
      if (!resp || !resp.ok) {
        throw new Error((resp && resp.error) || "fallback request failed");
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
    // Disabled: the label alone, nothing else (the control's own rule).
    if (data.enabled) {
      out.appendChild(mk("p", { text: data.generated || "" }));
    }
    button.disabled = false;
  });
}
