// LinkedIn: what the student's own click on an Apply control looks like, and
// what the page says once an application is in. Both only look at the page.
// Nothing here clicks, submits or dispatches an event, and nothing reads the
// value of a form field: a control is told apart by its name alone.
import { oneLine } from "./text.js";

// The names LinkedIn gives its Apply controls: "Easy Apply", "Easy Apply to
// <job>", "Apply", "Apply on company website". Anything longer that merely
// begins with the word (a filter's "Apply current filters") is not one.
const APPLY_NAME = /^(?:easy apply(?: to .+)?|apply(?: now| on .+| to .+)?)$/i;
// A job that is already applied to or closed carries a control that reads
// differently, and is never the start of an application.
const NOT_AN_APPLY = /\bapplied\b|no longer accepting|applicants?\b|filters?\b/i;
const FIELDS = new Set(["INPUT", "SELECT", "TEXTAREA", "OPTION", "LABEL"]);
const MAX_HOPS = 8;

function nameOf(el) {
  return (el.getAttribute("aria-label") || oneLine(el)).trim();
}

/** The Apply control the student's click landed on, else null. The walk goes
 * up from the click's target to the nearest button, link or button-shaped
 * element; a click on a form field, or anywhere inside a dialog (the Easy
 * Apply form is one), is never a fresh Apply. */
export function findLinkedInApplyControl(target) {
  if (!target || typeof target.getAttribute !== "function") return null;
  if (FIELDS.has(target.tagName) || (target.closest && target.closest("input, select, textarea, label"))) return null;
  if (target.closest && target.closest('[role="dialog"], [role="alertdialog"], dialog')) return null;
  let el = target;
  for (let hops = 0; el && el.nodeType === 1 && hops < MAX_HOPS; hops += 1, el = el.parentElement) {
    if (el.tagName === "BODY") return null;
    const role = el.getAttribute("role") || "";
    if (el.tagName !== "BUTTON" && el.tagName !== "A" && role !== "button") continue;
    const name = nameOf(el);
    if (name && APPLY_NAME.test(name) && !NOT_AN_APPLY.test(name)) return el;
    return null;
  }
  return null;
}

function textAfterHeading(doc, heading) {
  for (const h of doc.querySelectorAll("h2")) {
    if (oneLine(h) !== heading) continue;
    const block = h.closest("div");
    const holder = block && block.parentElement;
    return holder ? holder : null;
  }
  return null;
}

/** The site's own sign that an application is in, as {kind, label}, or null.
 * The labels are fixed words, never the advert's, so a company or title never
 * rides along as evidence. */
export function findLinkedInSubmitted(doc) {
  const status = textAfterHeading(doc, "Application status");
  if (status) {
    for (const p of status.querySelectorAll("p")) {
      if (oneLine(p) === "Application submitted") return { kind: "applied_badge", label: "Application submitted" };
    }
  }
  for (const p of doc.querySelectorAll("p")) {
    if (/^Applied (?:today|yesterday|just now|\d+ (?:minutes?|hours?|days?|weeks?|months?) ago)$/i.test(oneLine(p))) {
      return { kind: "applied_badge", label: "Applied" };
    }
  }
  for (const dialog of doc.querySelectorAll('[role="dialog"], [role="alertdialog"], dialog')) {
    const heading = dialog.querySelector("h1, h2, h3");
    if (heading && /^(your application was sent|application sent|application submitted)\b/i.test(oneLine(heading))) {
      return { kind: "confirmation", label: "Application sent" };
    }
  }
  return null;
}
