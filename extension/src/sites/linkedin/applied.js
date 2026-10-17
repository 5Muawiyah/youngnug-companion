// LinkedIn: the student's own Applied list, the Job tracker at
// /jobs-tracker/?stage=applied. One entry per card: the advert's id and
// address, its title and company, the applied age as the card words it, and
// the status line the card shows, and the place when the card states one. Only the Applied view is read: the Saved and
// In Progress views list jobs that were never applied to, and are left alone.
import { canonicalJobUrl, jobIdFromUrl, oneLine } from "./text.js";
import { isAppliedView } from "./tracker.js";

// A card is the link to an advert that holds the card's lines: its title, its
// company and place, and its ages. The advert's own links elsewhere carry none.
const CARD_LINK = 'a[href*="/jobs/view/"]';

// The lines on a card that say something about the advert or the card itself,
// not about the application: its age, its posting age and a closed marker.
const AGE_LINE = /^Applied\s+(.+)$/i;
const POSTED_LINE = /^\(?Posted\b/i;
const CLOSED_LINE = /^\(?No longer accepting applications\)?$/i;
const MAX_ENTRIES = 500;

/** "Applied 3d ago" gives "3 days ago", which is exact to the day; every other
 * wording ("1w ago", "2mo ago", "5h ago") is kept as written so the server can
 * show it and set no date. */
export function appliedOnFromLabel(label) {
  const m = AGE_LINE.exec(String(label || "").trim());
  if (!m) return "";
  const days = /^(\d{1,3})d ago$/i.exec(m[1].trim());
  if (days) return days[1] + " days ago";
  return m[1].trim();
}

/** The card's second line reads "<company> · <place> (<workplace type>)". Split
 * on the last dot, so a company's own name never loses a part; a line with no
 * dot is the company alone. */
export function companyAndPlace(line) {
  const text = String(line || "").trim();
  const at = text.lastIndexOf(" · ");
  if (at < 0) return { employer: text, location: "" };
  const place = text
    .slice(at + 3)
    .replace(/\s*\((?:on-site|hybrid|remote)\)\s*$/i, "")
    .trim();
  return { employer: text.slice(0, at).trim(), location: place };
}

/** The status line a card shows beside its link ("Application viewed"), or
 * "Applied" when it shows none: the card is on the Applied view, so that is
 * what the page says. */
function statusOf(link) {
  const holder = link.parentElement;
  if (holder) {
    for (const p of holder.querySelectorAll("p")) {
      if (link.contains(p)) continue;
      const text = oneLine(p);
      if (text) return text;
    }
  }
  return "Applied";
}

function entryFor(link) {
  const id = jobIdFromUrl(link.getAttribute("href") || "");
  if (!id) return null;
  const lines = [...link.querySelectorAll("p")].map(oneLine).filter(Boolean);
  const plain = lines.filter((t) => !AGE_LINE.test(t) && !POSTED_LINE.test(t) && !CLOSED_LINE.test(t));
  const title = plain[0] || "";
  if (!title) return null;
  const entry = { site_job_id: id, url: canonicalJobUrl(id), title };
  if (plain[1]) {
    const { employer, location } = companyAndPlace(plain[1]);
    if (employer) entry.employer = employer;
    if (location) entry.location = location;
  }
  const age = lines.find((t) => AGE_LINE.test(t));
  const appliedOn = age ? appliedOnFromLabel(age) : "";
  if (appliedOn) entry.applied_on = appliedOn;
  entry.status_raw = statusOf(link);
  return entry;
}

/** The entries of the Applied list on this page, in page order; [] when the
 * page is not the Applied view or has drawn no cards yet. */
export function readLinkedInApplications(doc) {
  if (!isAppliedView(doc)) return [];
  const seen = new Set();
  const out = [];
  for (const link of doc.querySelectorAll(CARD_LINK)) {
    const entry = entryFor(link);
    if (!entry || seen.has(entry.site_job_id)) continue;
    seen.add(entry.site_job_id);
    out.push(entry);
    if (out.length >= MAX_ENTRIES) break;
  }
  return out;
}
