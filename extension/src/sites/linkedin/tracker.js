// LinkedIn: how the Job tracker says which view it is showing. The page's
// build-hashed classes and hooks rotate, so the one anchor read here is the
// visible one: the row of view pills ("Saved", "In Progress", "Applied",
// "Interview", "Archived", each with a count), one of which is ticked. An
// older build also carried a view name on the page's own container, which is
// accepted as well.
import { oneLine } from "./text.js";

const PILL = /^(Saved|In Progress|Applied|Interview|Archived)(?:\s*·\s*\d+)?$/;
const OLD_VIEW = "[data-view-name^='opportunity-tracker']";
const OLD_APPLIED = '[data-view-name="opportunity-tracker-applied-stage"]';
const OLD_APPLIED_PILL = '[data-view-name="opportunity-tracker-click-applied"][aria-checked="true"]';

/** The pills on the page, as [{view, ticked}], in page order. */
export function trackerPills(doc) {
  const out = [];
  for (const label of doc.querySelectorAll("label")) {
    const m = PILL.exec(oneLine(label));
    if (!m) continue;
    const input = (label.htmlFor && doc.getElementById(label.htmlFor)) || label.querySelector("input");
    out.push({ view: m[1], ticked: !!(input && input.checked) });
  }
  return out;
}

/** True when this document is the Job tracker, in either build. */
export function isTracker(doc) {
  if (doc.querySelector(OLD_VIEW)) return true;
  return new Set(trackerPills(doc).map((p) => p.view)).size >= 2;
}

/** True when the view showing is Applied (its pill is ticked). */
export function isAppliedView(doc) {
  if (doc.querySelector(OLD_APPLIED) || doc.querySelector(OLD_APPLIED_PILL)) return true;
  return trackerPills(doc).some((p) => p.view === "Applied" && p.ticked);
}
