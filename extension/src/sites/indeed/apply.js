// Indeed: the student's own Apply click, and the page's own mark that the job
// is applied to. Both are read-only: a click is recognised after the fact and
// is never dispatched, and the page is looked at, never driven.
//
// Indeed has two routes from one advert: its own apply flow ("Apply now", a
// link to the apply flow) and "Apply on company site" (a link, or a button,
// that opens the employer's own site). Both start an application, so both are
// the Apply control. Nothing here reads a form field: the apply flow's pages
// are never looked into, only the control that leads to them.

import { shownJobId } from "./job.js";
import { tidy } from "./facts.js";

const APPLY_NAME = /^apply\b/i;
const NOT_APPLY = /no longer accepting|applied\b/i;
const APPLY_HOOKS = ["viewjob-indeed-apply", "viewjob-apply"];
const APPLY_CONTEXT =
  '[data-testid="primary-apply-action"], [data-testid="job-header-actions"], #jobsearch-ViewjobPaneWrapper, .jobsearch-ViewJobLayout';
const MAX_HOPS = 8;

// The advert whose Apply control was last clicked on this page. The page's
// applied mark is evidence only for that advert: a pane that moves on to
// another advert must not stamp the click's application with it.
let clicked = "";

function nameOf(el) {
  return tidy(el.getAttribute("aria-label") || el.textContent);
}

function isControl(el) {
  const tag = el.tagName;
  const role = el.getAttribute("role");
  return tag === "A" || tag === "BUTTON" || role === "link" || role === "button";
}

function inertControl(el) {
  return el.hasAttribute("disabled") || el.getAttribute("aria-disabled") === "true";
}

/** The Apply control the student's click landed on, else null. The click is
 * observed; nothing is dispatched. */
export function findApplyControl(target) {
  let el = target && target.nodeType === 1 ? target : target && target.parentElement;
  for (let hops = 0; el && hops < MAX_HOPS && el.tagName !== "BODY"; hops += 1, el = el.parentElement) {
    if (!isControl(el)) continue;
    const name = nameOf(el);
    if (!name || !APPLY_NAME.test(name) || NOT_APPLY.test(name) || inertControl(el)) continue;
    const hooked = APPLY_HOOKS.includes(el.getAttribute("data-testid") || "");
    const path = (el.ownerDocument && el.ownerDocument.location && el.ownerDocument.location.pathname) || "";
    if (!hooked && !el.closest(APPLY_CONTEXT) && !/^\/viewjob/.test(path)) continue;
    clicked = shownJobId(el.ownerDocument) || "";
    return el;
  }
  return null;
}

/** The page's own mark that this job is applied to: the Apply control turned
 * into a disabled button reading Applied. Reported only for the advert whose
 * Apply was clicked on this page, as {kind, label}. */
export function detectSubmitted(document) {
  if (!clicked || !document) return null;
  const selector = APPLY_HOOKS.map((h) => `[data-testid="${h}"]`).join(", ");
  const control = [...document.querySelectorAll(selector)].find(
    (el) => inertControl(el) && /^applied$/i.test(tidy(el.textContent)),
  );
  if (!control || shownJobId(document) !== clicked) return null;
  return { kind: "applied_badge", label: "Applied" };
}

/** Forget the clicked advert (a page that starts again, or a test). */
export function forgetClick() {
  clicked = "";
}
