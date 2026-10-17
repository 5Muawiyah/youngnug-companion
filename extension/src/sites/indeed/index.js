// The Indeed site module: everything the Companion knows about reading
// Indeed, behind the same six names every job site answers to. The page
// wiring in ./content.js and the daily read call these and nothing else.
//
// A reader returns only what the page states; a value it cannot read is
// absent, never guessed. Nothing here clicks, types, submits or dispatches
// an event: the student's own click is recognised, never made.

import { detectSubmitted as appliedMark, findApplyControl as applyControl } from "./apply.js";
import { readApplicationEntries } from "./applications.js";
import { indeedChallenge } from "./gates.js";
import { readIndeedJob } from "./job.js";

/** True while the older Apply-click observer still watches this site's Apply
 * control, false once this module's own findApplyControl does. Exactly one of
 * the two watches a site, so a click is never captured and tracked twice: the
 * background worker registers the older observer only when this is true, and
 * the page wiring watches the click only when it is not. */
export const legacyObserver = false;

/** The full job facts on the page, keyed by the capture body's names, or
 * null when the page is not a job. */
export function readJob(document) {
  return readIndeedJob(document);
}

/** The control the student's own click landed on when it is the site's
 * Apply control, else null. The click is observed, never dispatched. */
export function findApplyControl(target) {
  return applyControl(target);
}

/** The site's own Applied mark on this page, as {kind: "applied_badge",
 * label}, for the advert whose Apply was clicked here, or null. */
export function detectSubmitted(document) {
  return appliedMark(document);
}

/** The applied list's entries, in the shape the sync message takes
 * (site_job_id, url, title, employer, location, applied_on, status_raw). */
export function readApplications(document) {
  return readApplicationEntries(document);
}

/** Where the applied list lives, and how the daily read opens it. The page
 * draws its cards by script, so a fetch returns an empty shell: it needs a
 * real tab. */
export const applicationsPage = {
  url: "https://myjobs.indeed.com/applied",
  mode: "tab",
};

/** True when this page is a verification or bot check, a sign-in wall, or
 * not the My jobs page the read expects. */
export function challenge(document) {
  return indeedChallenge(document);
}
