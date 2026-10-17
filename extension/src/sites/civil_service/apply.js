// The student's own Apply click on a Civil Service Jobs advert, and the site's
// own word that an application went in. Both are observed, never made: nothing
// here clicks, submits or dispatches, and the only attribute read from an input
// is the caption of a submit or button control, never a field's value.
import { tidy, textOf, captionOf } from "./text.js";

const APPLY_LABEL =
  /^(apply( now| online| for (this|the) (job|vacancy|role|post|position))?|apply (at|on|via|through) (the )?advertiser'?s? (site|website))$/;
const CONTROL = 'a, button, input[type="submit"], input[type="button"], [role="button"]';
const CAPTION_INPUTS = new Set(["submit", "button", "image", "reset"]);
const FIELDS = 'textarea, select, input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="image"]):not([type="reset"])';

/** What a control calls itself: its text or aria label, or for a submit or
 * button input its caption. A text field has no caption: nothing is read from it. */
function caption(el) {
  if (el.tagName.toUpperCase() === "INPUT") {
    const type = (el.getAttribute("type") || "").toLowerCase();
    return CAPTION_INPUTS.has(type) ? el.getAttribute("value") || el.getAttribute("alt") || "" : "";
  }
  return captionOf(el) || el.getAttribute("aria-label") || el.getAttribute("title") || "";
}

const normal = (text) =>
  tidy(text)
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[.!]+$/, "");

/** The control the student's click landed on when it is the advert's Apply
 * control, else null. A control inside a form that asks for anything (a text
 * field, a choice, a file) is part of an application, not the advert's Apply. */
export function findApplyControl(target) {
  if (!target || typeof target.closest !== "function") return null;
  const el = target.closest(CONTROL);
  if (!el || !APPLY_LABEL.test(normal(caption(el)))) return null;
  const form = el.closest("form");
  if (form && form.querySelector(FIELDS)) return null;
  return el;
}

/** The address an "Apply at advertiser's site" link leads to, when the advert
 * has one on another host; otherwise null. */
export function externalApplyUrl(doc) {
  const here = doc.location ? doc.location.hostname : "";
  for (const a of doc.querySelectorAll("a[href]")) {
    if (!APPLY_LABEL.test(normal(caption(a)))) continue;
    try {
      const u = new URL(a.getAttribute("href"), doc.location ? doc.location.href : undefined);
      if (/^https?:$/.test(u.protocol) && u.hostname && u.hostname !== here) return u.href;
    } catch {
      /* a link that is not an address is not an apply address */
    }
  }
  return null;
}

const CONFIRMATION = [
  /^(your )?application (has been |was )?(submitted|received|sent)\b/i,
  /^thank you for (applying|your application)\b/i,
  /^application (complete|completed)\b/i,
];
const APPLIED_BADGE = [/^you(?:'ve| have) (?:already )?applied (?:for|to) this (job|vacancy|role|post)\b/i, /^application submitted$/i];

/** The site's own confirmation or Applied badge on this page, as {kind, label},
 * or null. Only a heading or a status or alert element is looked at, and only
 * when it is short enough to be one line of the site's own words. */
export function detectSubmitted(doc) {
  if (!doc || !doc.body) return null;
  const nodes = doc.querySelectorAll('h1, h2, h3, [role="status"], [role="alert"], .govuk-panel__title, .confirmation, .panel-title');
  for (const node of nodes) {
    const label = textOf(node);
    if (!label || label.length > 120) continue;
    const text = label.replace(/[‘’]/g, "'");
    if (CONFIRMATION.some((re) => re.test(text))) return { kind: "confirmation", label };
    if (APPLIED_BADGE.some((re) => re.test(text))) return { kind: "applied_badge", label };
  }
  return null;
}
