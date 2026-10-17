// Reed: the page's own signs, read and never acted on. The student's Apply
// control (the click is observed, not made), the Applied marker an advert
// carries once the student has applied, and the walls and checks a read must
// stop at.
import { text } from "./text.js";

const APPLY_NAME = /^apply\b/i;
const NOT_APPLY = /applied\b|no longer accepting|closed/i;
const APPLY_FORM = '[data-qa="apply-job-modal"], [data-qa="about-you-modal"], [role="dialog"], [aria-modal="true"]';

function nameOf(el) {
  return (el.getAttribute("aria-label") || text(el)).trim();
}

/** The Apply control the student's click landed on (a button or a link,
 * reached from the click's target), else null. A control inside the apply
 * form or any dialog is not it: that is a later step of an application
 * already begun. */
export function findApplyControl(target) {
  let el = target && target.nodeType === 1 ? target : target && target.parentElement;
  for (let hops = 0; el && hops < 8; hops += 1, el = el.parentElement) {
    if (!el.getAttribute) continue;
    const role = el.getAttribute("role") || "";
    if (el.tagName !== "BUTTON" && el.tagName !== "A" && role !== "button") continue;
    const name = nameOf(el);
    const marked = el.getAttribute("data-qa") === "apply-btn";
    if (!marked && !(APPLY_NAME.test(name) && !NOT_APPLY.test(name))) continue;
    if (marked && NOT_APPLY.test(name)) continue;
    if (el.closest && el.closest(APPLY_FORM)) return null;
    return el;
  }
  return null;
}

/** The advert's own Applied marker, as its evidence message takes it. */
export function detectSubmitted(document) {
  if (!document.querySelector('h1[data-qa="job-title"]')) return null;
  for (const badge of document.querySelectorAll('[data-qa="job-badges"] .badge')) {
    if (badge.closest('[data-qa="similar-jobs-container"]')) continue;
    if (/^applied$/i.test(text(badge))) return { kind: "applied_badge", label: "Applied" };
  }
  const line = document.querySelector('[class*="job-applied-card_appliedText"]');
  if (line && /^you applied for this job/i.test(text(line))) return { kind: "applied_badge", label: "Applied" };
  return null;
}

const GATE_TITLE =
  /just a moment|access denied|attention required|verify you are|are you a robot|security check|unusual traffic|pardon our interruption|sign in|log in/i;
const GATE_BODY = /verify you are (?:a )?human|checking your browser|unusual activity|prove you are not a robot/i;
const GATE_MARKS = [
  'input[type="password"]',
  'form[action*="authentication/login"]',
  'iframe[src*="captcha"]',
  'iframe[src*="challenges.cloudflare.com"]',
  '[class*="g-recaptcha"]',
  '[class*="h-captcha"]',
  ".cf-turnstile",
  "#challenge-form",
  "#cf-challenge-running",
];

/** True when this is not the applications page itself: Reed's sign-in, a bot
 * check or interstitial, or any page that lacks the applications list's own
 * structure. A page still drawing itself is not yet judged. */
export function challenge(document) {
  if (!document || !document.querySelector) return true;
  const title = text(document.querySelector("title"));
  if (GATE_TITLE.test(title)) return true;
  if (GATE_MARKS.some((selector) => document.querySelector(selector))) return true;
  const body = document.body ? text(document.body) : "";
  if (body.length < 3000 && GATE_BODY.test(body)) return true;
  // The applications page draws its list by script, so the shell a fetch or an
  // early look sees has no heading and no list yet and is left to be looked at
  // again. A page that has drawn a heading, a main area or a form of its own
  // without the applications list is a different page (an error page, a
  // notice, a form) and is not read.
  const drawnElsewhere = !!document.querySelector("main, h1, form");
  return drawnElsewhere && !document.querySelector('[class*="applications_container"], #sort-by-applications');
}
