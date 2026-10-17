// The Civil Service Jobs site module: everything the Companion knows about
// reading Civil Service Jobs, behind the same names every job site answers to.
// The page wiring in ./content.js and the daily read call these and nothing
// else. Every reader returns only what the page states; a value it cannot read
// is absent, never guessed, and nothing here clicks, submits or dispatches.
//
//   readJob              the advert's facts (./job.js)
//   findApplyControl     the student's own Apply click, observed (./apply.js)
//   detectSubmitted      the site's own confirmation or Applied badge (./apply.js)
//   readApplications     the applications page's entries (./applications.js)
//   challenge            the quick check, a sign-in, a refusal page (./markers.js)
export { readJob } from "./job.js";
export { findApplyControl, detectSubmitted } from "./apply.js";
import { readEntries } from "./applications.js";
export { challenge } from "./markers.js";

/** False: no older observer watches this site's Apply control, so the page
 * wiring does, through findApplyControl. */
export const legacyObserver = false;

/** Where the applications page lives, and how a daily read fetches it.
 *
 * The address of the page that lists a student's applications has not been
 * seen: the site answers every first request of a session with its quick
 * check, and its pages carry session ids in their addresses. It stays the
 * sign-in address, which reads nothing: a read of it meets the sign-in check
 * and the daily read switches itself off, and the on-visit read cannot start
 * on a page of the site until the real address is put here. */
export const applicationsPage = {
  url: "https://www.civilservicejobs.service.gov.uk/csr/login.cgi",
  mode: "fetch",
};

/** The applications page's entries, in the shape the sync message takes. */
export function readApplications(document) {
  return readEntries(document);
}
