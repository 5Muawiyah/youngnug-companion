// The Reed site module: everything the Companion knows about reading Reed,
// behind the same six names every job site answers to. The page wiring in
// ./content.js and the daily read call these and nothing else.
//
// Every function here only reads. A reader returns what the page states; a
// value it cannot read is absent, never guessed. The student's Apply click is
// observed through findApplyControl and never made by this code.
import { readApplications as readApplicationsPage } from "./applications.js";
import { readJob as readJobPage } from "./job.js";
import { challenge as challengePage, detectSubmitted as detectSubmittedPage, findApplyControl as findApplyControlOn } from "./markers.js";

/** False: this module's findApplyControl watches Reed's Apply control, so the
 * older Apply-click observer is not registered for Reed. Exactly one path
 * watches a site, so a click is never captured and tracked twice. */
export const legacyObserver = false;

/** The full job facts on the page, keyed by the capture body's names, or
 * null when the page is not a job. */
export function readJob(document) {
  return readJobPage(document);
}

/** The control the student's own click landed on when it is the site's
 * Apply control, else null. The click is observed, never dispatched. */
export function findApplyControl(target) {
  return findApplyControlOn(target);
}

/** The site's own confirmation or Applied badge on this page, as
 * {kind: "confirmation" | "applied_badge", label}, or null. */
export function detectSubmitted(document) {
  return detectSubmittedPage(document);
}

/** The applications page's entries, in the shape the sync message takes
 * (site_job_id, url, title, employer, location, applied_on, status_raw). */
export function readApplications(document) {
  return readApplicationsPage(document);
}

/** Where the applications page lives, and how a daily read fetches it:
 * "fetch" (the server-rendered page) or "tab" (a page that draws itself by
 * script and needs a real tab). */
export const applicationsPage = {
  url: "https://www.reed.co.uk/account/jobs/applications",
  mode: "tab",
};

/** True when this page is the site's own login wall, bot check or any page
 * the reader should not touch. */
export function challenge(document) {
  return challengePage(document);
}
