// LinkedIn: the full facts of one advert, read from the page the student has
// open, either a job's own page (/jobs/view/<id>/) or the pane of a results
// page (/jobs/search-results/?currentJobId=<id>). The keys are the capture
// body's. A fact the page does not state is absent: nothing here is guessed,
// and a relative age only becomes a date when it is exact to the day.
//
// Class names on LinkedIn are build-hashed and rotate, so the anchors are the
// ones that hold: visible headings, accessible names, the company and job
// links, and the shape of the meta line ("<place> · <age> · <applicants>").
import { blockText, canonicalJobUrl, jobIdFromUrl, oneLine } from "./text.js";

const WORKPLACE = { "on-site": "onsite", onsite: "onsite", hybrid: "hybrid", remote: "remote" };
const JOB_TYPE = {
  "full-time": ["working_pattern", "full_time"],
  "part-time": ["working_pattern", "part_time"],
  contract: ["contract_type", "contract"],
  temporary: ["contract_type", "temporary"],
  internship: ["contract_type", "internship"],
};
const PERIOD = { hr: "hour", yr: "year", mo: "month", wk: "week", day: "day" };
const SYMBOL = { "£": "GBP", $: "USD", "€": "EUR" };
// Pay chips read "40K GBP/yr - 55K GBP/yr", "£12.50/hr - £15.00/hr" or one figure alone.
const MONEY_PART = String.raw`([£$€])?\s*([\d,]+(?:\.\d+)?)\s*([kK])?\s*([A-Z]{3})?\s*\/\s*(hr|yr|mo|wk|day)`;
const MONEY = new RegExp("^" + MONEY_PART + String.raw`(?:\s*[-–]\s*` + MONEY_PART + ")?$");

function href(doc) {
  return String((doc.location && doc.location.href) || "");
}

/** The id of the advert the page is about, or "" when it is not one. */
export function openJobId(doc) {
  const where = href(doc);
  let url;
  try {
    url = new URL(where);
  } catch {
    return "";
  }
  if (url.pathname.startsWith("/jobs/view/")) return jobIdFromUrl(where);
  if (/^\/jobs\/(search|search-results|collections)\b/.test(url.pathname)) return jobIdFromUrl(where);
  return "";
}

function aboutHeading(doc) {
  for (const h of doc.querySelectorAll("h2")) {
    if (oneLine(h) === "About the job") return h;
  }
  return null;
}

/** The advert's own text: the expandable box that follows the "About the job"
 * heading (the company box beneath it is a different one). */
function description(doc) {
  const heading = aboutHeading(doc);
  if (!heading) return "";
  for (const box of doc.querySelectorAll('[data-testid="expandable-text-box"]')) {
    if (heading.compareDocumentPosition(box) & 4) {
      const text = blockText(box);
      if (text) return text;
      break;
    }
  }
  // No box: the heading's section, climbed to a body's worth of text.
  let el = heading;
  while (el && el !== doc.body && oneLine(el).length <= 600) el = el.parentElement;
  return el && el !== doc.body ? blockText(el).replace(/^About the job\s*/, "") : "";
}

function titleOf(doc, id) {
  // In a results pane the title is the link to the advert inside its heading line.
  for (const link of doc.querySelectorAll('a[href*="/jobs/view/' + id + '"]')) {
    const holder = link.parentElement;
    if (holder && holder.tagName === "P") {
      const text = oneLine(link);
      if (text) return text;
    }
  }
  // On the advert's own page the tab title reads "<title> | <company> | LinkedIn".
  if (!/^\/jobs\/view\//.test((doc.location && doc.location.pathname) || "")) return "";
  const parts = String(doc.title || "")
    .replace(/^\(\d+\)\s*/, "")
    .split(" | ");
  return parts.length >= 2 ? parts[0].trim() : "";
}

function employerOf(doc) {
  for (const a of doc.querySelectorAll('a[href*="/company/"]')) {
    const text = oneLine(a);
    if (text) return text;
  }
  const parts = String(doc.title || "").split(" | ");
  return parts.length >= 3 ? parts[parts.length - 2].trim() : "";
}

/** The top card's meta line, split on its dots: place, age, applicants. */
function metaParts(doc) {
  for (const p of doc.querySelectorAll("p")) {
    const text = oneLine(p);
    if (text.includes("·") && /\bago\b|\bapplicants?\b/i.test(text)) {
      return text.split("·").map((s) => s.trim()).filter(Boolean);
    }
  }
  return [];
}

/** An age that is exact to the day: "N days ago", "today", "yesterday". Any
 * other age ("3 weeks ago", "5 hours ago", "Reposted ...") is kept as its raw
 * label, which the server stores as text and never turns into a date. */
export function postedFromLabel(label) {
  const text = String(label || "").trim();
  const days = /^(\d{1,3})\s+days?\s+ago$/i.exec(text);
  if (days) return days[1] + " days ago";
  if (/^(today|yesterday)$/i.test(text)) return text.toLowerCase();
  return text;
}

function salaryFrom(text) {
  const m = MONEY.exec(String(text || "").trim());
  if (!m) return null;
  const figure = (n, k) => {
    const value = parseFloat(String(n).replace(/,/g, ""));
    return Number.isFinite(value) ? (k ? value * 1000 : value) : NaN;
  };
  const low = figure(m[2], m[3]);
  const second = m[7] !== undefined;
  const high = second ? figure(m[7], m[8]) : low;
  const period = PERIOD[m[5]];
  // A figure with no currency, or a range in two currencies, states no pay.
  const first = m[4] || SYMBOL[m[1]] || "";
  const last = second ? m[9] || SYMBOL[m[6]] || "" : "";
  const currency = first || last;
  if (!currency || (first && last && first !== last)) return null;
  if (!(low > 0) || !(high > 0) || low > high || !period) return null;
  if (second && PERIOD[m[10]] !== period) return null;
  return { salary_min: low, salary_max: high, salary_currency: currency, salary_period: period, salary_text: String(text).trim() };
}

/** The chips under the top card (workplace, job type, pay), read by what they
 * say. Only links to this advert count, so a link elsewhere is never a chip. */
function chips(doc, id) {
  const out = [];
  for (const a of doc.querySelectorAll("a[href]")) {
    const h = a.getAttribute("href") || "";
    if (!h.includes(id)) continue;
    const text = oneLine(a);
    if (text && text.length <= 60 && !a.getAttribute("aria-label")) out.push(text);
  }
  return out;
}

/** The address an external Apply leads to, when the page exposes it: LinkedIn
 * sends the student through its own redirect (/safety/go/ or /externalApply/)
 * whose "url" parameter is the employer's address, or links off LinkedIn
 * directly. A link that only points back at LinkedIn states no address. */
export function externalApplyUrl(doc) {
  for (const a of doc.querySelectorAll("a[href]")) {
    const name = a.getAttribute("aria-label") || oneLine(a);
    if (!/^apply\b/i.test(name) || /applied|applicant/i.test(name)) continue;
    try {
      const url = new URL(a.getAttribute("href"), href(doc) || "https://www.linkedin.com/");
      if (/(^|\.)linkedin\.com$/.test(url.hostname)) {
        const redirect = /^\/(?:safety\/go|jobs\/view\/externalApply\/\d+)\/?$/.test(url.pathname) || url.pathname.includes("/externalApply/");
        const target = redirect ? url.searchParams.get("url") : null;
        if (target && /^https?:\/\/[^/]/i.test(target) && !/(^|\.)linkedin\.com$/.test(new URL(target).hostname)) return target;
      } else if (/^https?:$/.test(url.protocol)) {
        return url.href;
      }
    } catch {
      /* not a usable address */
    }
  }
  return "";
}

/** The full job facts on the page, or null when it is not a readable advert. */
export function readLinkedInJob(doc) {
  const id = openJobId(doc);
  // The top card (its meta line) draws before the advert's own text, which can
  // take a minute in a tab that is not showing. An Apply click in that gap still
  // files what the top card states; the text follows on a later capture.
  if (!id || !(aboutHeading(doc) || metaParts(doc).length)) return null;
  const title = titleOf(doc, id);
  if (!title) return null;
  const job = {
    site: "linkedin",
    site_job_id: id,
    url: canonicalJobUrl(id),
    title,
  };
  const employer = employerOf(doc);
  if (employer) job.employer = employer;
  const meta = metaParts(doc);
  if (meta.length && !/\bago\b|\bapplicants?\b/i.test(meta[0])) job.location = meta[0];
  const age = meta.find((part) => /\bago\b/i.test(part));
  if (age) job.posted_at = postedFromLabel(age);
  const applicants = meta.find((part) => /\bapplicants?\b/i.test(part));
  const body = description(doc);
  if (body) job.description = body;
  for (const chip of chips(doc, id)) {
    const key = chip.toLowerCase();
    if (WORKPLACE[key] && !job.remote_mode) job.remote_mode = WORKPLACE[key];
    else if (JOB_TYPE[key]) {
      const [field, value] = JOB_TYPE[key];
      if (!job[field]) job[field] = value;
    } else if (!job.salary_text) {
      const pay = salaryFrom(chip);
      if (pay) Object.assign(job, pay);
    }
  }
  const apply = externalApplyUrl(doc);
  if (apply) job.apply_url = apply;
  if (applicants) job.details = { applicant_count: applicants };
  return job;
}
