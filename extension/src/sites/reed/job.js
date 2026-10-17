// Reed: the facts one advert page states. Reed's own JobPosting block comes
// first (./ld.js); the page itself adds what the block does not carry: the
// salary as shown, the place, the job type line, the posted date, the Reed
// job id and the full description. A value the page does not state is not in
// the answer, and nothing is worked out from a neighbouring value.
import { employment, jobPosting, nameOf, postingFacts } from "./ld.js";
import { dayDate, text, visibleText } from "./text.js";

const ORIGIN = "https://www.reed.co.uk";
const ADVERT_PATH = /^\/jobs\/([^/?#]+)\/(\d{5,12})\/?$/;

function pageAddress(document) {
  const view = document.defaultView;
  const here = (view && view.location && view.location.href) || (document.location && document.location.href) || "";
  try {
    return new URL(here || document.URL || "https://www.reed.co.uk/");
  } catch {
    return null;
  }
}

/** The advert's address without its query or fragment, and its Reed id, or
 * null when the page is not at an advert address. */
export function advertAddress(document) {
  const url = pageAddress(document);
  if (!url || url.hostname !== "www.reed.co.uk") return null;
  const m = ADVERT_PATH.exec(url.pathname);
  return m ? { id: m[2], url: ORIGIN + "/jobs/" + m[1] + "/" + m[2] } : null;
}

/** "Salary" figures written plainly on the page ("£30,000 - £35,000 per
 * annum", "£12.50 per hour"): the two ends, and the period when it is named.
 * Words such as "Competitive" give nothing. */
export function salaryFromText(raw) {
  const s = String(raw || "").replace(/\s+/g, " ");
  const money = "£\\s?(\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.(\\d{1,2}))?\\s?(k)?";
  const re = new RegExp(money + "(?:\\s?(?:-|–|to)\\s?" + money + ")?", "i");
  const m = re.exec(s);
  if (!m) return {};
  const figure = (whole, pence, k) => {
    if (!whole) return null;
    const n = Number(whole.replace(/,/g, "") + (pence ? "." + pence : "")) * (k ? 1000 : 1);
    return n > 0 && n <= 10000000 ? n : null;
  };
  const low = figure(m[1], m[2], m[3]);
  const high = m[4] ? figure(m[4], m[5], m[6]) : low;
  if (low === null || high === null || low > high) return {};
  const out = { salary_min: low, salary_max: high, salary_currency: "GBP" };
  const rest = s.slice(m.index + m[0].length).toLowerCase();
  if (/^\s*(?:per annum|per year|a year|p\.?a\.?\b|annually|annum)/.test(rest)) out.salary_period = "year";
  else if (/^\s*(?:per hour|an hour|p\.?h\.?\b|hourly)/.test(rest)) out.salary_period = "hour";
  else if (/^\s*(?:per day|a day|daily)/.test(rest)) out.salary_period = "day";
  else if (/^\s*(?:per week|a week|weekly)/.test(rest)) out.salary_period = "week";
  else if (/^\s*(?:per month|a month|monthly)/.test(rest)) out.salary_period = "month";
  return out;
}

function metadata(document, qa) {
  const el = document.querySelector('[data-qa="job-metadata"] [data-qa="' + qa + '"]');
  return text(el);
}

/** The line of the job metadata list that carries the clock icon: the job
 * type and hours as Reed words them ("Permanent, full-time"). */
function typeLine(document) {
  const list = document.querySelector('[data-qa="job-metadata"]');
  if (!list) return "";
  for (const li of list.querySelectorAll("li")) {
    const icon = li.querySelector('[aria-label="Clock"]');
    if (icon) return text(li);
  }
  return "";
}

/** The posted line reads "<when> by <employer>", the employer being a link to
 * the employer's profile. The employer is that link's text; the date is the
 * first words of the line, kept only when they say a day. */
function postedBy(document) {
  const el = titleElement(document);
  const scope = el && el.parentElement ? el.parentElement : document;
  const line = scope.querySelector('[data-qa="job-posted-by"]');
  if (!line) return { employer: "", posted: "" };
  const link = line.querySelector("a");
  const first = [...line.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
  const when = first ? first.textContent.trim().replace(/^posted\s+/i, "") : "";
  const posted = dayDate(when) || (/^\d{1,2}\s+[A-Za-z]{3,9}$/.test(when) ? when : "");
  return { employer: text(link), posted };
}

/** The working option line ("On-site"): the page's own word, accepted only
 * when it is one of the closed words. */
function remoteMode(document) {
  const list = document.querySelector('[data-qa="job-metadata"]');
  if (!list) return "";
  for (const li of list.querySelectorAll("li")) {
    const icon = li.querySelector("[aria-label]");
    if (!icon || !/working option/i.test(icon.getAttribute("aria-label") || "")) continue;
    const word = text(li).toLowerCase().replace(/[\s_-]+/g, "");
    if (word === "onsite") return "onsite";
    if (word === "hybrid") return "hybrid";
    if (word === "remote") return "remote";
  }
  return "";
}

function description(document) {
  const root = document.querySelector('[data-qa="job-description"]');
  if (!root) return "";
  const heading = root.querySelector("h2");
  const body = heading && heading.nextElementSibling ? heading.nextElementSibling : root;
  return visibleText(body).slice(0, 20000);
}

/** The advert's heading: the one Reed marks as the job title, else the
 * page's only heading when it is not part of an error page (an advert that
 * has gone is answered by an error page whose heading says so). */
function titleElement(document) {
  const marked = document.querySelector('h1[data-qa="job-title"]');
  if (marked) return marked;
  const headings = [...document.querySelectorAll("h1")].filter((h) => !h.closest('[class*="error_"]'));
  return headings.length === 1 ? headings[0] : null;
}

/** The full job facts on this page, or null when it is not an advert. */
export function readJob(document) {
  const where = advertAddress(document);
  const title = text(titleElement(document));
  if (!where || !title) return null;
  const posting = jobPosting(document);
  const facts = postingFacts(posting);
  const by = postedBy(document);

  const job = { site: "reed", site_job_id: where.id, url: where.url, title };
  const employer = nameOf(posting && posting.hiringOrganization) || by.employer;
  if (employer) job.employer = employer;
  const place = metadata(document, "job-metadata-location");
  if (place) job.location = place;
  const desc = description(document);
  if (desc) job.description = desc;

  const salaryShown = metadata(document, "job-metadata-salary");
  if (salaryShown) {
    job.salary_text = salaryShown.slice(0, 200);
    if (facts.salary_min === undefined) Object.assign(facts, salaryFromText(salaryShown));
  }
  const kind = typeLine(document);
  if (kind) {
    const said = employment(kind);
    if (facts.contract_type === undefined && said.contract_type) facts.contract_type = said.contract_type;
    if (facts.working_pattern === undefined && said.working_pattern) facts.working_pattern = said.working_pattern;
  }
  if (facts.posted_at === undefined && by.posted) facts.posted_at = by.posted;
  const mode = remoteMode(document);
  if (mode && facts.remote_mode === undefined) facts.remote_mode = mode;
  Object.assign(job, facts);

  const details = {};
  if (kind) details.job_type_label = kind;
  if (Object.keys(details).length) job.details = details;
  return job;
}
