// popup.js — the Coach button: injects the assessment coach stack
// (YN_COACH_FILES) on the active tab, click-time only, activeTab-gated
// exactly like Capture, and runs ynAssessmentCoach() exactly once per
// click. The status line after the click names what actually happened
// (stopped / checklist / family / unclassified) rather than a generic
// "done" — ynAssessmentCoach()'s own return value says which.
import { el, activeTab } from "./status.js";

function ynCoachStatusLine(outcome) {
  if (!outcome) return "Coach opened in the corner of the page.";
  if (outcome.outcome === "stopped") {
    return `Coach stopped: ${outcome.reason || "a live assessment"}.`;
  }
  if (outcome.outcome === "checklist") {
    return "Before-you-begin checklist opened in the corner of the page.";
  }
  if (outcome.outcome === "family") {
    return "Coach opened: it recognised this question's family.";
  }
  return "Coach opened: it did not recognise this question's format.";
}

el("coach").addEventListener("click", async () => {
  const status = el("status");
  const tab = await activeTab();
  status.textContent = "Reading this page…";
  let result;
  try {
    await ynInjectOnce(tab.id, YN_COACH_FILES, "ynAssessmentCoach");
    [result] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => ynAssessmentCoach(),
    });
  } catch (e) {
    console.warn("[YoungNug] coach injection refused:", e);
    status.textContent =
      "Coach failed: Chrome blocks extensions on its own pages, the Web " +
      "Store and PDF files. Open the page you are on and try again.";
    return;
  }
  status.textContent = ynCoachStatusLine(result && result.result);
});

export { ynCoachStatusLine };
