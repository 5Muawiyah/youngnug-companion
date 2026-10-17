// ui/assessment_coach/index.js — content/assessment_coach.js's ONE entry,
// ynAssessmentCoach(). Injected by YN_COACH_FILES (src/common/inject_once/
// index.js) and called exactly once per Coach click
// (src/ui/popup/coach_click.js); this file never calls its own entry at
// its own top level and registers no load/DOMContentLoaded/
// MutationObserver listener — the whole folder only ever defines and
// exports, same as every other migrated shipped file.
//
// The proof lives in this function's OWN BODY, in this order:
// ynAssessmentStopReason (and the existing captcha stop, ynBlocked) run
// FIRST, and this function references ynAssessmentReadQuestion,
// ynAssessmentClassify, ynApi, chrome.storage and chrome.runtime NOWHERE
// before that check has already returned — tests/test_extension_
// assessment_coach.py reads the built file's own function body and asserts
// that ordering directly, alongside the Playwright spy proof that those
// calls never actually happen once the page is confirmed stopped.
//
// MODULE GRAPH. This folder's own files form a DAG, not a tree that folds
// back on itself: render_stop.js, records.js, worked_example.js,
// paste_control.js and strings.js are leaves; fallback_control.js imports
// only render_stop.js; family_panel.js and unclassified_panel.js each
// import leaves (and family_panel.js) but NEVER import each other — the
// dispatcher below (ynAssessmentRenderClassified) is what lets a chosen
// family, a paste-classify, or the initial page read all redraw the panel,
// and it is defined HERE, in the one file that already imports both
// render targets, precisely so neither of them ever has to import the
// other back.
import { ynAssessmentRenderStop } from "./render_stop.js";
import { ynAssessmentChecklistRender } from "./checklist.js";
import { ynAssessmentRenderFamilyPanel } from "./family_panel.js";
import { ynAssessmentRenderUnclassifiedPanel } from "./unclassified_panel.js";
import { ynAssessmentAppendFallbackControl } from "./fallback_control.js";
import { YN_COACH_BLOCKED_REASON } from "./strings.js";

async function ynAssessmentRenderClassified(verdict, pageState, sourceText) {
  if (!verdict || verdict.unclassified || !verdict.family) {
    return ynAssessmentRenderUnclassifiedPanel(
      pageState,
      sourceText,
      ynAssessmentRenderClassified,
      ynAssessmentRenderFamilyPanel,
    );
  }
  return ynAssessmentRenderFamilyPanel(verdict.family, pageState, ynAssessmentRenderClassified);
}

/**
 * The Companion's assessment coach, called once per Coach click. Checks for
 * a stop FIRST — before ynAssessmentReadQuestion, ynAssessmentClassify,
 * ynApi, chrome.storage or chrome.runtime are ever referenced anywhere in
 * this function — and renders the one-line stop and returns if either the
 * assessment stop or the extension's existing captcha/login-wall
 * stop applies. Only past that point does it read the page's state and
 * dispatch to the pre-test checklist or the practice/paste panel (the
 * fallback control).
 */
async function ynAssessmentCoach() {
  const stop = typeof ynAssessmentStopReason === "function" ? ynAssessmentStopReason(document, location) : "";
  const blocked = typeof ynBlocked === "function" && ynBlocked();
  if (stop || blocked) {
    const reason = stop || YN_COACH_BLOCKED_REASON;
    ynAssessmentRenderStop(reason);
    return { outcome: "stopped", reason };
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

  // Belt and braces: ynAssessmentStopReason already returns non-empty for
  // "live" and "unknown" (the fail-safe), so this line is unreachable
  // today — kept so a future state this function does not yet know about
  // still stops rather than falling through to a silent no-op.
  const reason = "this page could not be told apart from a live assessment";
  ynAssessmentRenderStop(reason);
  return { outcome: "stopped", reason };
}

// Migrated by the Companion's modular build (see extension/src/index.js
// for the pattern): every top-level name this folder needs callable as a
// bare global — from the popup, and from a test that exercises one render
// path directly — is restored onto globalThis here.
globalThis.ynAssessmentCoach = ynAssessmentCoach;
globalThis.ynAssessmentRenderClassified = ynAssessmentRenderClassified;
globalThis.ynAssessmentRenderStop = ynAssessmentRenderStop;
globalThis.ynAssessmentChecklistRender = ynAssessmentChecklistRender;
globalThis.ynAssessmentRenderFamilyPanel = ynAssessmentRenderFamilyPanel;
globalThis.ynAssessmentRenderUnclassifiedPanel = ynAssessmentRenderUnclassifiedPanel;
// Exposed so a test can prove the in-click stop re-check in isolation
// (attach the control to a scratch container and click it) without also
// exercising ynAssessmentRenderUnclassifiedPanel's own family-list fetch.
globalThis.ynAssessmentAppendFallbackControl = ynAssessmentAppendFallbackControl;
