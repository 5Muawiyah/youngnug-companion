// The LinkedIn site module: everything the Companion knows about reading
// LinkedIn, behind the same six names every job site answers to. The page
// wiring in ./content.js and the daily read call these and nothing else.
//
// Each answer comes from the page alone and states only what the page states;
// a value it cannot read is absent, never guessed. Nothing here clicks,
// submits or dispatches an event.
import { findLinkedInApplyControl, findLinkedInSubmitted } from "./apply.js";
import { readLinkedInApplications } from "./applied.js";
import { linkedInChallenge } from "./gates.js";
import { readLinkedInJob } from "./job.js";

/** True while the older Apply-click observer still watches this site's Apply
 * control, false once this module's own findApplyControl does. Exactly one of
 * the two watches a site, so a click is never captured and tracked twice: the
 * background worker registers the older observer only when this is true, and
 * the page wiring watches the click only when it is not. */
export const legacyObserver = false;

/** The full job facts on the page, keyed by the capture body's names, or
 * null when the page is not a job. */
export function readJob(document) {
  return readLinkedInJob(document);
}

/** The control the student's own click landed on when it is the site's
 * Apply control (Easy Apply or an external Apply), else null. The click is
 * observed, never dispatched. */
export function findApplyControl(target) {
  return findLinkedInApplyControl(target);
}

/** The site's own confirmation or Applied badge on this page, as
 * {kind: "confirmation" | "applied_badge", label}, or null. */
export function detectSubmitted(document) {
  return findLinkedInSubmitted(document);
}

/** The Applied list's entries, in the shape the sync message takes
 * (site_job_id, url, title, employer, applied_on, status_raw). */
export function readApplications(document) {
  return readLinkedInApplications(document);
}

/** Where the Applied list lives, and how a daily read fetches it. The Job
 * tracker draws itself by script, so a fetch returns an empty shell and the
 * read needs a real tab. */
export const applicationsPage = {
  url: "https://www.linkedin.com/jobs-tracker/?stage=applied",
  mode: "tab",
};

/** True when this page is the site's own login wall, bot check or any drawn
 * page the reader does not recognise. */
export function challenge(document) {
  return linkedInChallenge(document);
}
