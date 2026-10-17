// ui/assessment_coach/render_stop.js — the ONE stop screen: a live
// assessment, an unresolved/uncertain page treated the same way
// (the fail-safe), or the existing captcha/login-wall stop (ynBlocked).
// Renders through ynOverlayBox() only (never a second overlay — see this
// folder's index.js), and reads nothing, classifies nothing, calls no API,
// writes no storage: it is a pure paint of a string this caller already
// decided.

import { mk } from "./dom.js";
import { YN_COACH_STOP_LINE } from "./strings.js";

export function ynAssessmentRenderStop(reason) {
  const body = typeof ynOverlayBox === "function" ? ynOverlayBox() : null;
  if (!body) return null; // student dismissed the box for this page — paint nothing
  body.textContent = "";
  const wrap = mk("div", { cls: "yn-coach" });
  wrap.appendChild(mk("p", { cls: "yn-row-label", text: YN_COACH_STOP_LINE }));
  wrap.appendChild(mk("p", { cls: "yn-row-value", text: String(reason || "") }));
  body.appendChild(wrap);
  return wrap;
}
