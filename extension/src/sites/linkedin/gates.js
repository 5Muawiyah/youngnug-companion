// LinkedIn: the pages the daily read and the on-visit read must not touch. A
// sign-in or join page, the auth wall, a checkpoint or security check, a
// captcha, and any drawn page that is not the job tracker. The generic check
// in the shared challenge detector runs as well; this one knows LinkedIn.
import { oneLine } from "./text.js";
import { isTracker } from "./tracker.js";

const GATE_PATH =
  /^\/(?:checkpoint|authwall|uas|login|signup|m\/login|m\/checkpoint|challenge|psettings\/security)(?:\/|$)/i;
const GATE_TITLE =
  /^\s*(?:sign in|log in|join linkedin|linkedin login|sign up)\b|security (?:check|verification)|verify (?:your identity|it's you)|are you a human|quick security check|checkpoint/i;
const GATE_HEADING =
  /quick security check|security verification|verify (?:your identity|it's you)|are you a human|prove you're not a robot|let's do a quick/i;
const GATE_DOM = [
  "form.login__form",
  "form#join-form",
  ".authwall-join-form",
  "[data-test-id='authwall']",
  "[class*='authwall']",
  "input[name='session_key']",
  "input[name='session_password']",
  "#captcha-internal",
  "[id*='captcha-challenge']",
  "iframe[src*='checkpoint']",
  "form[action*='checkpoint']",
];

/** Why this page is a gate, as a short phrase, or "" when it is not one. */
export function linkedInGateReason(doc) {
  const path = String((doc.location && doc.location.pathname) || "");
  if (GATE_PATH.test(path)) return "a sign-in, checkpoint or auth wall address";
  const title = String(doc.title || "");
  if (GATE_TITLE.test(title)) return "a sign-in or security page title";
  for (const selector of GATE_DOM) {
    if (doc.querySelector(selector)) return "a sign-in, join or security form";
  }
  for (const h of doc.querySelectorAll("h1, h2")) {
    if (GATE_HEADING.test(oneLine(h))) return "a security check heading";
  }
  return "";
}

const DRAWN_TEXT = 400;

/** A page that has drawn itself and is not the job tracker: it has a main area
 * with a body's worth of text and none of the tracker's own markers. A page
 * still drawing (little text) is not this; it is read again, not stopped. */
export function drawnButNotTheTracker(doc) {
  if (isTracker(doc)) return false;
  const main = doc.querySelector("main");
  return !!main && oneLine(main).length >= DRAWN_TEXT;
}

/** The site's own word on a page: true stops the read. */
export function linkedInChallenge(doc) {
  if (!doc || typeof doc.querySelector !== "function") return true;
  if (linkedInGateReason(doc)) return true;
  return drawnButNotTheTracker(doc);
}
