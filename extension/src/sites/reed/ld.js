// Reed: the JobPosting block a Reed advert serves, read into the capture
// body's names. A fact is returned only when the block states it once, in a
// shape recognised here; an absent, doubled or unfamiliar one is left out.

const CONTRACT = {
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
};
const PATTERN = {
  "full time": "full_time",
  "part time": "part_time",
  flexible: "flexible",
  "job share": "job_share",
  shift: "shift",
  "term time": "term_time",
};
const PERIOD = {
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
const MONEY_CEILING = 10000000;

function tokens(value) {
  const out = [];
  for (const item of Array.isArray(value) ? value : [value]) {
    if (typeof item !== "string") continue;
    for (const part of item.split(/[,;/|]/)) {
      const t = part
        .trim()
        .toLowerCase()
        .replace(/[\s_-]+/g, " ");
      if (t) out.push(t);
    }
  }
  return out;
}

function pick(list, table) {
  const found = new Set();
  for (const t of list) if (Object.prototype.hasOwnProperty.call(table, t)) found.add(table[t]);
  return found.size === 1 ? [...found][0] : "";
}

/** The closed contract type and working pattern a phrase such as "Permanent,
 * full-time" or FULL_TIME says. */
export function employment(value) {
  const list = tokens(value);
  const out = {};
  const contract = pick(list, CONTRACT);
  if (contract) out.contract_type = contract;
  const pattern = pick(list, PATTERN);
  if (pattern) out.working_pattern = pattern;
  return out;
}

function amount(value) {
  let n = value;
  if (typeof value === "string") {
    const t = value.trim();
    if (!/^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/.test(t)) return null;
    n = Number(t.replace(/,/g, ""));
  }
  return typeof n === "number" && Number.isFinite(n) && n > 0 && n <= MONEY_CEILING ? n : null;
}

function salary(baseSalary) {
  const base = Array.isArray(baseSalary) ? (baseSalary.length === 1 ? baseSalary[0] : null) : baseSalary;
  if (!base || typeof base !== "object") return {};
  const inner = base.value && typeof base.value === "object" && !Array.isArray(base.value) ? base.value : null;
  const field = (name) => (inner && inner[name] !== undefined ? inner[name] : base[name]);
  const low = amount(field("minValue"));
  const high = amount(field("maxValue"));
  const single = amount(inner ? inner.value : base.value);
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
  const period = pick(tokens(unit.trim().replace(/^(?:per|a|an|each)\s+/i, "")), PERIOD);
  if (period) out.salary_period = period;
  const currency = typeof base.currency === "string" ? base.currency.trim() : "";
  if (/^[A-Za-z]{3}$/.test(currency)) out.salary_currency = currency.toUpperCase();
  return out;
}

function hasType(type, name) {
  return type === name || (Array.isArray(type) && type.includes(name));
}

function collect(json, out) {
  if (Array.isArray(json)) {
    json.forEach((j) => collect(j, out));
  } else if (json && typeof json === "object") {
    if (hasType(json["@type"], "JobPosting")) out.push(json);
    if (json["@graph"]) collect(json["@graph"], out);
  }
  return out;
}

/** The page's single JobPosting node, or null (none, or more than one). */
export function jobPosting(document) {
  const found = [];
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      collect(JSON.parse(script.textContent || ""), found);
    } catch {
      /* a block that does not parse states nothing */
    }
  }
  return found.length === 1 ? found[0] : null;
}

function dateText(value) {
  const t = typeof value === "string" ? value.trim() : "";
  return t && t.length <= 80 ? t : "";
}

/** The facts the JobPosting states, keyed by the capture body's names. */
export function postingFacts(node) {
  const out = {};
  if (!node) return out;
  const closing = dateText(node.validThrough);
  if (closing) out.closing_at = closing;
  const posted = dateText(node.datePosted);
  if (posted) out.posted_at = posted;
  Object.assign(out, employment(node.employmentType), salary(node.baseSalary));
  // Reed's identifier is its own job id (propertyID "JobId"), which the
  // advert's address already gives; only another kind of identifier is the
  // employer's reference.
  const ident = Array.isArray(node.identifier) ? (node.identifier.length === 1 ? node.identifier[0] : null) : node.identifier;
  const isJobId = ident && typeof ident === "object" && /^jobid$/i.test(String(ident.propertyID || ""));
  let ref = ident && typeof ident === "object" ? ident.value : ident;
  if (typeof ref === "number" && Number.isSafeInteger(ref)) ref = String(ref);
  if (!isJobId && typeof ref === "string" && ref.trim() && ref.trim().length <= 120) out.site_reference = ref.trim();
  if (tokens(node.jobLocationType).includes("telecommute")) out.remote_mode = "remote";
  return out;
}

/** A name given as a plain string or as an object with a name. */
export function nameOf(value) {
  const v = Array.isArray(value) ? (value.length === 1 ? value[0] : null) : value;
  const raw = v && typeof v === "object" ? v.name : v;
  return typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
}
