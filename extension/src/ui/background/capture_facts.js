// background.js — the optional job facts a capture may state, checked before
// they leave the browser. A reader (the ld+json rung, or a site's own) hands
// the capture message whatever its page states; this keeps each fact only if
// the server would take it exactly as written, in the server's own closed
// words and widths.
//
// Nothing is repaired. The server refuses a value outside its closed set or
// over its width rather than trimming or mapping it, and one refused value
// fails the whole capture, so a fact that would be refused is left out and the
// student still saves the advert. A fact is never rounded, shortened,
// re-spelled or filled in: it is sent as the reader found it or not at all.
//
// The sets and widths below are the server's (a test compares them), in the
// order the server reports the facts.
const YN_FACT_CLOSED = {
  site: ["linkedin", "indeed", "reed", "civil_service"],
  salary_period: ["hour", "day", "week", "month", "year"],
  contract_type: [
    "permanent",
    "fixed_term",
    "temporary",
    "contract",
    "apprenticeship",
    "internship",
    "placement",
    "graduate",
    "other",
  ],
  working_pattern: ["full_time", "part_time", "flexible", "job_share", "shift", "term_time", "other"],
  remote_mode: ["remote", "hybrid", "onsite"],
  level: ["apprenticeship", "entry-level", "grad-scheme", "internship", "placement"],
};
const YN_FACT_TEXT_WIDTH = {
  site_job_id: 120,
  salary_currency: 8,
  salary_text: 200,
  posted_at: 80,
  closing_at: 80,
  department: 200,
  grade: 100,
  role_type: 100,
  site_reference: 120,
};
const YN_FACT_URL_WIDTH = 2000;
const YN_FACT_MONEY_CEILING = 10000000;
const YN_FACT_LINES_MAX = 40;
const YN_FACT_LINE_WIDTH = 300;
const YN_FACT_DETAILS_MAX = 40;
const YN_FACT_DETAILS_KEY_WIDTH = 60;
const YN_FACT_DETAILS_VALUE_WIDTH = 500;

/** Postgres stores neither a NUL character nor a lone surrogate. */
function ynFactStorable(text) {
  if (text.includes("\u0000")) return false;
  return !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(text);
}

/** Trimmed text within its width, or "" (absent). */
function ynFactText(value, width) {
  if (typeof value !== "string") return "";
  const text = value.trim();
  return text && text.length <= width && ynFactStorable(text) ? text : "";
}

function ynFactClosed(name, value) {
  const text = typeof value === "string" ? value.trim() : "";
  return YN_FACT_CLOSED[name].includes(text) ? text : "";
}

/** An http(s) link with a host. The host must be written (the server reads
 * "https:///x" as having none, though a browser would repair it), so the
 * address has to say so itself. */
function ynFactUrl(value) {
  const text = ynFactText(value, YN_FACT_URL_WIDTH);
  if (!/^https?:\/\/[^/?#]/i.test(text)) return "";
  try {
    return new URL(text).hostname ? text : "";
  } catch {
    return "";
  }
}

/** A pay figure: a number past zero (zero is the placeholder many pages ship
 * for "not stated") and within what the server accepts. */
function ynFactMoney(value) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 && value <= YN_FACT_MONEY_CEILING
    ? value
    : null;
}

/** Lines of text: at most 40, each at most 300 characters, blanks dropped.
 * A list with a line that does not fit is left out whole, because a list
 * with a requirement missing reads as the full list. */
function ynFactLines(value) {
  if (!Array.isArray(value)) return null;
  const lines = [];
  for (const item of value) {
    if (typeof item !== "string") return null;
    const text = item.trim();
    if (!text) continue;
    if (text.length > YN_FACT_LINE_WIDTH || !ynFactStorable(text)) return null;
    lines.push(text);
    if (lines.length > YN_FACT_LINES_MAX) return null;
  }
  return lines.length ? lines : null;
}

/** The further labelled facts a page states: text values under short keys,
 * and only with a site named (the server checks the keys against that site's
 * own list, which only it holds). An entry that does not fit is skipped, since
 * the entries stand alone. */
function ynFactDetails(value, site) {
  if (!site || !value || typeof value !== "object" || Array.isArray(value)) return null;
  const keys = Object.keys(value);
  if (!keys.length || keys.length > YN_FACT_DETAILS_MAX) return null;
  const out = {};
  for (const key of keys) {
    if (!key || key.length > YN_FACT_DETAILS_KEY_WIDTH || !ynFactStorable(key)) continue;
    const text = ynFactText(value[key], YN_FACT_DETAILS_VALUE_WIDTH);
    if (text) out[key] = text;
  }
  return Object.keys(out).length ? out : null;
}

/** The facts on a captured job that the server would take, keyed by the
 * capture body's names. Anything the job does not state, or states in a form
 * the server would refuse, is absent. */
function ynCaptureFacts(job) {
  const j = job && typeof job === "object" ? job : {};
  const out = {};
  const put = (name, value) => {
    if (value !== "" && value !== null && value !== undefined) out[name] = value;
  };

  const site = ynFactClosed("site", j.site);
  put("site", site);
  put("site_job_id", ynFactText(j.site_job_id, YN_FACT_TEXT_WIDTH.site_job_id));
  put("apply_url", ynFactUrl(j.apply_url));

  let low = ynFactMoney(j.salary_min);
  let high = ynFactMoney(j.salary_max);
  if (low !== null && high !== null && low > high) {
    low = null;
    high = null;
  }
  put("salary_min", low);
  put("salary_max", high);
  put("salary_currency", ynFactText(j.salary_currency, YN_FACT_TEXT_WIDTH.salary_currency));
  put("salary_period", ynFactClosed("salary_period", j.salary_period));
  put("salary_text", ynFactText(j.salary_text, YN_FACT_TEXT_WIDTH.salary_text));

  put("contract_type", ynFactClosed("contract_type", j.contract_type));
  put("working_pattern", ynFactClosed("working_pattern", j.working_pattern));
  const hours = j.hours_per_week;
  if (typeof hours === "number" && Number.isFinite(hours) && hours > 0 && hours <= 100) {
    put("hours_per_week", hours);
  }
  put("remote_mode", ynFactClosed("remote_mode", j.remote_mode));
  put("level", ynFactClosed("level", j.level));

  put("posted_at", ynFactText(j.posted_at, YN_FACT_TEXT_WIDTH.posted_at));
  put("closing_at", ynFactText(j.closing_at, YN_FACT_TEXT_WIDTH.closing_at));
  put("department", ynFactText(j.department, YN_FACT_TEXT_WIDTH.department));
  put("grade", ynFactText(j.grade, YN_FACT_TEXT_WIDTH.grade));
  put("role_type", ynFactText(j.role_type, YN_FACT_TEXT_WIDTH.role_type));
  if (Number.isInteger(j.vacancies) && j.vacancies >= 1 && j.vacancies <= 9999) {
    put("vacancies", j.vacancies);
  }
  put("site_reference", ynFactText(j.site_reference, YN_FACT_TEXT_WIDTH.site_reference));
  put("requirements", ynFactLines(j.requirements));
  put("benefits", ynFactLines(j.benefits));
  put("details", ynFactDetails(j.details, site));
  return out;
}

export { YN_FACT_CLOSED, YN_FACT_TEXT_WIDTH, ynCaptureFacts };
