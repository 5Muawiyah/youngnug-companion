// Indeed: the applied list on the student's own account (My jobs, Applied).
//
// One card per application: a status tag (Applied, Not selected by employer),
// the job's title as a link carrying its id, the company and the place, and
// the date the application was made. The date is shown as a weekday
// ("Thursday") or as a day and month with no year ("15 Jan"); neither is an
// exact date, so it is handed on as the page words it and the server sets no
// date from it.
//
// The page draws its cards by script, so a plain fetch of the address returns
// an empty shell: the daily read opens it in a tab. An empty list, whether the
// page is still drawing or the student has applied to nothing, reads as no
// entries.

import { tidy } from "./facts.js";

const ID_RE = /^[A-Za-z0-9_-]{6,64}$/;
const DATE_PREFIX = /^applied on indeed on\s+/i;

function idOf(link, card, base) {
  try {
    const url = new URL(link.getAttribute("href") || "", base);
    const id = url.searchParams.get("jk") || "";
    if (ID_RE.test(id)) return { id, origin: url.origin };
  } catch {
    /* a link with no readable address names no advert */
  }
  const own = card.getAttribute("data-jobkey") || "";
  return ID_RE.test(own) ? { id: own, origin: "" } : null;
}

/** The link's own text, without the visually hidden words after it. */
function ownText(link) {
  return tidy(
    [...link.childNodes]
      .filter((n) => n.nodeType === 3)
      .map((n) => n.textContent)
      .join(" "),
  );
}

/** Is the Applied tab the one showing? A list on another tab is not this one. */
function appliedTabShowing(document) {
  const tabs = [...document.querySelectorAll('[role="tab"]')];
  if (!tabs.length) return true;
  const open = tabs.find((t) => t.getAttribute("aria-selected") === "true");
  return !open || (open.id || open.getAttribute("data-testid")) === "APPLIED";
}

/** The applied list's entries in the shape the sync message takes. */
export function readApplicationEntries(document) {
  if (!document || !appliedTabShowing(document)) return [];
  const base = (document.location && document.location.href) || "https://myjobs.indeed.com/applied";
  const seen = new Set();
  const entries = [];
  for (const card of document.querySelectorAll(".atw-AppCard")) {
    const link = card.querySelector("a.atw-JobInfo-jobTitle");
    if (!link) continue;
    const found = idOf(link, card, base);
    if (!found || seen.has(found.id)) continue;
    seen.add(found.id);
    const spans = [...card.querySelectorAll(".atw-JobInfo-companyLocation > span")].map((s) => tidy(s.textContent));
    const tag = card.querySelector(".atw-StatusTag-description");
    const date = card.querySelector('[data-testid="jobStatusDateShort"]');
    const entry = { site_job_id: found.id };
    if (found.origin) entry.url = found.origin + "/viewjob?jk=" + found.id;
    const fields = {
      title: ownText(link),
      employer: spans[0],
      location: spans[1],
      applied_on: date ? tidy(date.textContent).replace(DATE_PREFIX, "") : "",
      status_raw: tag ? tidy(tag.textContent) : "",
    };
    for (const [k, v] of Object.entries(fields)) if (v) entry[k] = v;
    entries.push(entry);
  }
  return entries;
}
