// readApplications for the student's applications page: one entry for each
// application it lists, with only what the page states for it. A table with
// headed columns is read by its headings; a list of cards is read by the job
// code in each card's link and the labels in the card. An entry needs the
// status the page gives it and the advert's job code or its title; the reader
// never decides what a status means (the tracker's status map does), and it
// never invents an entry.
import { tidy, textOf, captionOf, labelKey, collectLabelled } from "./text.js";
import { parseDate } from "./dates.js";
import { challenge } from "./markers.js";
import { advertUrl, jcodeFromHref } from "./ids.js";

const COLUMNS = [
  ["title", /^(job|vacancy|post|role|position)( title| name)?$|^title$|^application$/],
  ["employer", /^(department|organisation|employer)$/],
  ["applied_on", /^((date )?(applied|submitted)( on)?|application (date|submitted)|submitted)$/],
  ["status_raw", /^(application )?(status|progress|stage|outcome)$/],
];
const CARD_LABELS = {
  status_raw: ["status", "application status", "progress", "outcome"],
  employer: ["department", "organisation", "employer"],
  applied_on: ["applied on", "date applied", "submitted", "date submitted", "application submitted", "submitted on"],
};
const CARD_WANTED = new Set(Object.values(CARD_LABELS).flat());
const MAX_ENTRIES = 500;

/** The application date as the tracker takes it: an exact day-first date as
 * YYYY-MM-DD, else the page's own words (or nothing when they are too long). */
const appliedOn = (raw) => {
  const when = parseDate(raw);
  return when ? when.date : raw.length <= 120 ? raw : "";
};

function build(parts) {
  const out = {};
  if (parts.id) {
    out.site_job_id = parts.id;
    out.url = advertUrl(parts.id);
  }
  if (parts.title && parts.title.length <= 300) out.title = parts.title;
  if (parts.employer && parts.employer.length <= 300) out.employer = parts.employer;
  const on = parts.applied_on ? appliedOn(parts.applied_on) : "";
  if (on) out.applied_on = on;
  if (parts.status_raw && parts.status_raw.length <= 120) out.status_raw = parts.status_raw;
  return out.status_raw && (out.site_job_id || out.title) ? out : null;
}

function fromTables(doc) {
  const entries = [];
  for (const table of doc.querySelectorAll("table")) {
    const rows = Array.from(table.querySelectorAll("tr"));
    const headRow = rows.find((r) => r.querySelector("th"));
    if (!headRow) continue;
    const col = {};
    Array.from(headRow.children).forEach((cell, i) => {
      // A column heading drawn as a button (a sortable header) is read by the button's words.
      const head = labelKey(captionOf(cell));
      for (const [name, re] of COLUMNS) if (col[name] === undefined && re.test(head)) col[name] = i;
    });
    if (col.title === undefined || col.status_raw === undefined) continue;
    for (const row of rows) {
      if (row === headRow) continue;
      const cells = Array.from(row.children).filter((c) => /^(TD|TH)$/i.test(c.tagName));
      if (cells.length <= Math.max(col.title, col.status_raw)) continue;
      const link = cells[col.title].querySelector("a[href]");
      const cell = (name) => (col[name] === undefined || !cells[col[name]] ? "" : textOf(cells[col[name]]));
      const e = build({
        id: jcodeFromHref(link ? link.getAttribute("href") : ""),
        title: link ? textOf(link) : cell("title"),
        employer: cell("employer"),
        applied_on: cell("applied_on"),
        status_raw: cell("status_raw"),
      });
      if (e) entries.push(e);
    }
  }
  return entries;
}

function fromCards(doc, skip) {
  const entries = [];
  const seen = new Set();
  for (const a of doc.querySelectorAll('a[href*="jcode="]')) {
    const id = jcodeFromHref(a.getAttribute("href"));
    if (!id || seen.has(id) || skip.has(id) || a.closest("table")) continue;
    for (let card = a.parentElement; card && card !== doc.body; card = card.parentElement) {
      const codes = new Set(Array.from(card.querySelectorAll('a[href*="jcode="]')).map((x) => jcodeFromHref(x.getAttribute("href"))));
      if (codes.size > 1) break;
      const found = collectLabelled(card, CARD_WANTED);
      const get = (name) => CARD_LABELS[name].map((l) => found.get(l)).find(Boolean);
      if (!get("status_raw")) continue;
      const pick = (name) => (get(name) ? get(name).value : "");
      const e = build({ id, title: textOf(a), employer: pick("employer"), applied_on: pick("applied_on"), status_raw: pick("status_raw") });
      if (e) {
        entries.push(e);
        seen.add(id);
      }
      break;
    }
  }
  return entries;
}

/** The applications page's entries, in the shape the sync message takes
 * (site_job_id, url, title, employer, applied_on, status_raw: each only when
 * the page states it). A gate, or a page listing none, gives an empty list. */
export function readEntries(doc) {
  if (!doc || !doc.body || challenge(doc)) return [];
  const tabled = fromTables(doc);
  const done = new Set(tabled.map((e) => e.site_job_id).filter(Boolean));
  const all = [...tabled, ...fromCards(doc, done)];
  const keys = new Set();
  return all
    .filter((e) => {
      const key = e.site_job_id || "t:" + tidy(e.title).toLowerCase();
      if (keys.has(key)) return false;
      keys.add(key);
      return true;
    })
    .slice(0, MAX_ENTRIES);
}
