// Indeed: pages the reader must not touch. A page is stopped on when it is a
// verification or bot check, a sign-in wall, or anything that is not the My
// jobs page it was sent to. The generic detector every reader shares runs as
// well; this adds Indeed's own markers.

import { tidy } from "./facts.js";

const GATE_TITLE =
  /additional verification|verify (that )?you are (a )?human|verification required|just a moment|attention required|security check|access denied|are you a robot|captcha|checking your browser/i;
const GATE_TEXT =
  /additional verification|verify (that )?you are (a )?human|checking your browser|unusual traffic|complete the security check/i;
const GATE_ELEMENTS = [
  'iframe[src*="hcaptcha"]',
  'iframe[src*="recaptcha"]',
  'iframe[src*="challenges.cloudflare.com"]',
  ".cf-turnstile",
  "#challenge-form",
  "#cf-challenge-running",
  'script[src*="challenge-platform"]',
  '[class*="h-captcha"]',
  'form[action*="/auth"]',
  'input[type="password"]',
].join(", ");
const SIGN_IN_HOST = /^(secure|accounts?)\.indeed\./i;
const SIGN_IN_PATH = /^\/(auth|account\/login|login|signin)\b/i;
// What the My jobs page always has, drawn or not yet drawn.
const MY_JOBS_PAGE = '#app, main#stage, .atw-HomePage-pageTitle, [data-testid="APPLIED"]';

/** True when this is a wall, a check, or not the page the read expects. */
export function indeedChallenge(document) {
  if (!document) return true;
  const loc = document.location;
  if (loc && (SIGN_IN_HOST.test(loc.hostname || "") || SIGN_IN_PATH.test(loc.pathname || ""))) return true;
  if (GATE_TITLE.test(tidy(document.title))) return true;
  if (document.querySelector(GATE_ELEMENTS)) return true;
  const body = document.body;
  if (body && GATE_TEXT.test(tidy(body.textContent).slice(0, 800))) return true;
  // A document with nothing in it yet is a page still loading, not a page the
  // reader does not recognise.
  if (!body || (!body.children.length && !tidy(body.textContent))) return false;
  return !document.querySelector(MY_JOBS_PAGE);
}
