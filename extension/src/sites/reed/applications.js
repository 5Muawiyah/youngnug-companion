// Reed: the student's applications page (/account/jobs/applications), one
// entry per application card on the page that was opened. The reader only
// reads: it follows no link, presses no control and turns no page.
import { exactDate, text } from "./text.js";

const ORIGIN = "https://www.reed.co.uk";

/** The cards of the page, each the nearest card around a title link. */
function cards(document) {
  const found = [];
  for (const link of document.querySelectorAll('h2[class*="job-card_heading__title"] a[href]')) {
    const card = link.closest(".card");
    if (card && !found.includes(card)) found.push(card);
  }
  return found;
}

/** A card's status as the page words it. The "Applied" line, which carries the
 * date, is the card's own status; a badge other than "Ended" (the advert's
 * state, not the application's) is a newer one and wins over it. A card that
 * shows only "Ended" gives that word. */
function statusOf(card) {
  const badges = [...card.querySelectorAll('[data-qa="job-badges"] .badge')].map(text).filter(Boolean);
  const progress = badges.find((b) => !/^ended$/i.test(b) && !/^promoted$/i.test(b));
  if (progress) return progress;
  const applied = card.querySelector('[class*="metadata__item--applied"]');
  if (applied && /^applied/i.test(text(applied))) return "Applied";
  return badges.find((b) => /^ended$/i.test(b)) || "";
}

function appliedOn(card) {
  const applied = card.querySelector('[class*="metadata__item--applied"]');
  if (!applied) return "";
  const rest = text(applied).replace(/^applied\s*/i, "");
  return exactDate(rest) || "";
}

/** The entries in the sync message's shape. A field the card does not show is
 * left out. */
export function readApplications(document) {
  const out = [];
  for (const card of cards(document)) {
    const link = card.querySelector('h2[class*="job-card_heading__title"] a[href]');
    const title = text(link);
    const m = /^\/jobs\/([^/?#]+)\/(\d{5,12})\/?(?:[?#].*)?$/.exec(link.getAttribute("href") || "");
    if (!title || !m) continue;
    const entry = { site_job_id: m[2], url: ORIGIN + "/jobs/" + m[1] + "/" + m[2], title };
    const employer = text(card.querySelector('[class*="heading__company"]'));
    if (employer) entry.employer = employer;
    const place = text(card.querySelector('[class*="metadata__item--location"]'));
    if (place) entry.location = place;
    const when = appliedOn(card);
    if (when) entry.applied_on = when;
    const status = statusOf(card);
    if (status) entry.status_raw = status;
    out.push(entry);
  }
  return out;
}
