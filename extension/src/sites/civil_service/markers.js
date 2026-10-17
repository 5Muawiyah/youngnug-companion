// The pages Civil Service Jobs puts in front of its own: the quick check (an
// "I'm not a robot" box before any page of the site), a sign-in, and an error
// or refusal page. None of them is ever read past or acted on: the reader
// stops, and the daily read switches itself off. The checks look only at the
// page's structure and its own words, and never at a value typed into a field.
import { tidy, textOf } from "./text.js";

/** The site's quick check: its title and heading, its captcha form, or its widget. */
export function isQuickCheck(doc) {
  if (!doc || !doc.documentElement) return false;
  if (/quick check needed/i.test(tidy(doc.title || ""))) return true;
  if (doc.querySelector("form#captcha-form, altcha-widget, .altcha, .altcha-label")) return true;
  const h1 = doc.querySelector("h1");
  if (h1 && /^quick check( needed)?$/i.test(textOf(h1))) return true;
  return false;
}

/** A sign-in page: a password field, or a sign-in heading above a form. */
export function isSignIn(doc) {
  if (!doc || !doc.documentElement) return false;
  if (doc.querySelector('input[type="password"]')) return true;
  const head = tidy(doc.title || "") + " " + textOf(doc.querySelector("h1"));
  return /^\s*(sign in|log in|login)\b/i.test(head) && !!doc.querySelector("form");
}

/** An error or refusal page: short, and saying so in its title or heading. */
export function isRefusal(doc) {
  if (!doc || !doc.body) return false;
  const head = tidy(doc.title || "") + " " + textOf(doc.querySelector("h1"));
  const says = /access denied|forbidden|too many requests|service unavailable|temporarily unavailable|something went wrong|session (has )?(expired|timed out)|maintenance/i;
  return says.test(head) && textOf(doc.body).length < 1500;
}

/** True when this page is one of the site's own gates. A missing document is
 * treated as one; an empty document says nothing. */
export function challenge(doc) {
  if (!doc) return true;
  return isQuickCheck(doc) || isSignIn(doc) || isRefusal(doc);
}
