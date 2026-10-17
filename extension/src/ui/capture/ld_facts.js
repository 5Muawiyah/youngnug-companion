// content/capture.js — the facts a JobPosting block states beyond its title,
// employer and description, put into the names (and the closed words) the
// capture body uses: closing_at, posted_at, contract_type, working_pattern,
// salary_min, salary_max, salary_period, salary_currency, site_reference,
// remote_mode and apply_url.
//
// Nothing here guesses. A field the block does not state, states in a shape
// this file does not recognise, or states twice with different answers (two
// contract types, two pay figures, two apply links) is simply absent from the
// answer, so the job page shows a dash rather than a fact the advert never
// made. Every word it does return is one of the closed words the server
// takes, spelled exactly; a page's own wording is matched to a closed word
// only when it says that word (FULL_TIME and "Full time" both say full_time).

// schema.org's employmentType (FULL_TIME, PART_TIME, CONTRACTOR, TEMPORARY,
// INTERN, OTHER) and the plain words UK adverts use for the same two facts.
const YN_LD_CONTRACT = {
  permanent: "permanent",
  "fixed term": "fixed_term",
  temporary: "temporary",
  contract: "contract",
  contractor: "contract",
  apprenticeship: "apprenticeship",
  internship: "internship",
  intern: "internship",
  placement: "placement",
  graduate: "graduate",
  other: "other",
};
const YN_LD_PATTERN = {
  "full time": "full_time",
  "part time": "part_time",
  flexible: "flexible",
  "job share": "job_share",
  shift: "shift",
  "term time": "term_time",
};
// schema.org's unitText is HOUR, DAY, WEEK, MONTH or YEAR; pages also write
// the adjective or "per annum".
const YN_LD_PERIOD = {
  hour: "hour",
  hourly: "hour",
  day: "day",
  daily: "day",
  week: "week",
  weekly: "week",
  month: "month",
  monthly: "month",
  year: "year",
  yearly: "year",
  annual: "year",
  annually: "year",
  annum: "year",
};

// No advert states pay above this; the server refuses a figure past it.
const YN_LD_MONEY_CEILING = 10000000;
const YN_LD_DATE_MAX = 80;
const YN_LD_REFERENCE_MAX = 120;
const YN_LD_URL_MAX = 2000;

function ynLdHasType(type, name) {
  return type === name || (Array.isArray(type) && type.includes(name));
}

// "FULL_TIME", "Fixed-term" and "fixed term" all read "full time" or
// "fixed term"; a value that lists several ("Full time, Permanent") is split.
function ynLdTokens(value) {
  const out = [];
  for (const item of Array.isArray(value) ? value : [value]) {
    if (typeof item !== "string") continue;
    for (const part of item.split(/[,;/|]/)) {
      const token = part
        .trim()
        .toLowerCase()
        .replace(/[\s_-]+/g, " ");
      if (token) out.push(token);
    }
  }
  return out;
}

// The one closed word the tokens say, or "" when they say none or disagree.
function ynLdPick(tokens, table) {
  const found = new Set();
  for (const token of tokens) {
    if (Object.prototype.hasOwnProperty.call(table, token)) found.add(table[token]);
  }
  return found.size === 1 ? [...found][0] : "";
}

// A pay figure: a JSON number, or a string that is only a number ("25,000",
// "12.50"). Zero is the placeholder many pages ship for "not stated", so it
// reads as absent; so does a figure the server would refuse.
function ynLdAmount(value) {
  let n = value;
  if (typeof value === "string") {
    const text = value.trim();
    if (!/^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/.test(text)) return null;
    n = Number(text.replace(/,/g, ""));
  }
  return typeof n === "number" && Number.isFinite(n) && n > 0 && n <= YN_LD_MONEY_CEILING ? n : null;
}

// baseSalary: the figures, their period and their currency. A range gives
// both ends; one end alone stays one end; a single figure is both ends. A
// block with two salaries (an hourly and an annual one, say) gives none.
function ynLdSalary(baseSalary) {
  const base = Array.isArray(baseSalary) ? (baseSalary.length === 1 ? baseSalary[0] : null) : baseSalary;
  if (!base || typeof base !== "object") return {};
  const inner = base.value && typeof base.value === "object" && !Array.isArray(base.value) ? base.value : null;
  const field = (name) => (inner && inner[name] !== undefined ? inner[name] : base[name]);
  const low = ynLdAmount(field("minValue"));
  const high = ynLdAmount(field("maxValue"));
  const single = ynLdAmount(inner ? inner.value : base.value);
  const out = {};
  if (low !== null && high !== null) {
    if (low > high) return {};
    out.salary_min = low;
    out.salary_max = high;
  } else if (low !== null) {
    out.salary_min = low;
  } else if (high !== null) {
    out.salary_max = high;
  } else if (single !== null) {
    out.salary_min = single;
    out.salary_max = single;
  } else {
    return {};
  }
  const unit = typeof field("unitText") === "string" ? field("unitText") : "";
  const period = ynLdPick(ynLdTokens(unit.trim().replace(/^(?:per|a|an|each)\s+/i, "")), YN_LD_PERIOD);
  if (period) out.salary_period = period;
  const currency = typeof base.currency === "string" ? base.currency.trim() : "";
  if (/^[A-Za-z]{3}$/.test(currency)) out.salary_currency = currency.toUpperCase();
  return out;
}

// A date as the page wrote it, within the width the server keeps it in. The
// server reads an ISO date or date-time and keeps any other wording as the
// page's own label, so nothing is parsed or reformatted here.
function ynLdDate(value) {
  const text = typeof value === "string" ? value.trim() : "";
  return text && text.length <= YN_LD_DATE_MAX ? text : "";
}

// identifier is a bare string or number, or a PropertyValue whose value is.
function ynLdReference(identifier) {
  const one = Array.isArray(identifier) ? (identifier.length === 1 ? identifier[0] : null) : identifier;
  let raw = one && typeof one === "object" ? one.value : one;
  if (typeof raw === "number" && Number.isSafeInteger(raw)) raw = String(raw);
  if (typeof raw !== "string") return "";
  raw = raw.trim();
  return raw && raw.length <= YN_LD_REFERENCE_MAX ? raw : "";
}

// Where applying happens, only when the block says so: an ApplyAction's
// target, or the application contact's url. The posting's own page address is
// never taken for it.
function ynLdApplyUrl(node, baseUrl) {
  const found = new Set();
  const add = (raw) => {
    if (typeof raw !== "string") return;
    const text = raw.trim();
    // A urlTemplate with a placeholder is not a link yet.
    if (!text || text.length > YN_LD_URL_MAX || /[{}\s]/.test(text)) return;
    let url;
    try {
      url = new URL(text, baseUrl || undefined);
    } catch {
      return;
    }
    if ((url.protocol !== "http:" && url.protocol !== "https:") || !url.hostname) return;
    const absolute = /^https?:\/\//i.test(text);
    // A browser repairs "https:///apply" into a host the page never wrote.
    if (absolute && !/^https?:\/\/[^/?#]/i.test(text)) return;
    found.add(absolute ? text : url.href);
  };
  for (const action of [].concat(node.potentialAction || [])) {
    if (!action || typeof action !== "object" || !ynLdHasType(action["@type"], "ApplyAction")) continue;
    for (const target of [].concat(action.target || [])) {
      add(typeof target === "string" ? target : target && (target.url || target.urlTemplate));
    }
  }
  for (const contact of [].concat(node.applicationContact || [])) {
    if (contact && typeof contact === "object") add(contact.url);
  }
  return found.size === 1 ? [...found][0] : "";
}

/** The facts this JobPosting node states, keyed by the capture body's names.
 * A key is present only when the block states it. */
function ynLdFacts(node, baseUrl) {
  const out = {};
  const closing = ynLdDate(node.validThrough);
  if (closing) out.closing_at = closing;
  const posted = ynLdDate(node.datePosted);
  if (posted) out.posted_at = posted;
  const tokens = ynLdTokens(node.employmentType);
  const contract = ynLdPick(tokens, YN_LD_CONTRACT);
  if (contract) out.contract_type = contract;
  const pattern = ynLdPick(tokens, YN_LD_PATTERN);
  if (pattern) out.working_pattern = pattern;
  Object.assign(out, ynLdSalary(node.baseSalary));
  const reference = ynLdReference(node.identifier);
  if (reference) out.site_reference = reference;
  // schema.org names one remote value, TELECOMMUTE; a page that is not
  // remote says nothing about hybrid or on-site, so nothing is returned.
  if (ynLdTokens(node.jobLocationType).includes("telecommute")) out.remote_mode = "remote";
  const apply = ynLdApplyUrl(node, baseUrl);
  if (apply) out.apply_url = apply;
  return out;
}

export { ynLdHasType, ynLdFacts };
