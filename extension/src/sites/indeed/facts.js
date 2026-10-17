// Indeed: turning the short texts an advert shows (the pay line, the job type
// line, the place line) into the capture body's facts. Every function answers
// only what its text states; a text it does not understand gives nothing, so
// no fact is ever guessed. Pure functions: no document, no location.

const PERIODS = { hour: "hour", day: "day", week: "week", month: "month", year: "year" };

const CONTRACT_WORDS = {
  permanent: "permanent",
  temporary: "temporary",
  contract: "contract",
  contractor: "contract",
  "fixed term": "fixed_term",
  "fixed-term": "fixed_term",
  "fixed term contract": "fixed_term",
  "fixed-term contract": "fixed_term",
  apprenticeship: "apprenticeship",
  internship: "internship",
  placement: "placement",
  graduate: "graduate",
  "self-employed": "other",
  freelance: "other",
  casual: "other",
  "zero hours contract": "other",
  "zero-hours contract": "other",
};

const PATTERN_WORDS = {
  "full-time": "full_time",
  "full time": "full_time",
  "part-time": "part_time",
  "part time": "part_time",
  "flexible hours": "flexible",
  "flexible schedule": "flexible",
  flexitime: "flexible",
  "job share": "job_share",
  "term time": "term_time",
  "term-time": "term_time",
};

const SCHEDULE_RE = /\bshift\b|\bmonday\b|\bfriday\b|weekend|on call|overtime|\bholidays?\b|\bhours?\b|\bevenings?\b|\bnights?\b/i;

function tidy(text) {
  return String(text == null ? "" : text)
    .replace(/\s+/g, " ")
    .trim();
}

function amount(raw) {
  const n = Number(String(raw).replace(/,/g, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** The pay line ("£30,000 - £35,000 a year", "From £12 an hour", "Up to
 * £40,000 a year", "£18,000 a year"). Figures are read only for pounds; a pay
 * line in another currency, or one that states nothing ("Pay information not
 * provided"), still gives its own words as salary_text when it has any figure
 * and gives no numbers. One figure stands for both ends of the range. */
export function parsePay(text) {
  const line = tidy(text);
  if (!line || !/\d/.test(line)) return {};
  const out = { salary_text: line.slice(0, 200) };
  const period = /\b(?:a|an|per)\s+(hour|day|week|month|year)\b/i.exec(line);
  if (period) out.salary_period = PERIODS[period[1].toLowerCase()];
  if (/[$€]/.test(line) || !/£/.test(line)) return out;
  const found = [...line.matchAll(/£\s?(\d[\d,]*(?:\.\d+)?)/g)].map((m) => amount(m[1]));
  if (!found.length || found.length > 2 || found.includes(null)) return out;
  if (found.length === 2) {
    if (found[0] > found[1]) return out;
    out.salary_min = found[0];
    out.salary_max = found[1];
  } else if (/\bup to\b/i.test(line)) {
    out.salary_max = found[0];
  } else if (/\bfrom\b/i.test(line)) {
    out.salary_min = found[0];
  } else {
    out.salary_min = found[0];
    out.salary_max = found[0];
  }
  out.salary_currency = "GBP";
  return out;
}

/** The job type line ("Full-time", "Part-time, Permanent", "Self-employed,
 * Full-time"). The closed words are set only when the line states exactly one
 * of a kind; two kinds that disagree ("Part-time, Full-time") set neither. The
 * line itself is kept as its label, and what describes hours or shifts as the
 * schedule. */
export function parseJobType(text) {
  const line = tidy(text);
  if (!line) return {};
  const tokens = line
    .split(",")
    .map((t) => tidy(t))
    .filter(Boolean);
  const contract = new Set();
  const pattern = new Set();
  const shift = [];
  const schedule = [];
  for (const token of tokens) {
    const key = token.toLowerCase();
    if (CONTRACT_WORDS[key]) contract.add(CONTRACT_WORDS[key]);
    else if (PATTERN_WORDS[key]) pattern.add(PATTERN_WORDS[key]);
    else if (SCHEDULE_RE.test(token)) {
      schedule.push(token);
      if (/\bshift\b/i.test(token)) shift.push(token);
    }
  }
  const out = { label: line.slice(0, 500) };
  if (contract.size === 1) out.contract_type = [...contract][0];
  if (contract.size > 1) out.mixed_contract = true;
  if (pattern.size > 1) out.mixed_pattern = true;
  if (pattern.size === 1) out.working_pattern = [...pattern][0];
  else if (pattern.size === 0 && shift.length) out.working_pattern = "shift";
  if (schedule.length) out.schedule = schedule.join(", ").slice(0, 500);
  return out;
}

/** The place line ("Exampletown EX1", "Remote", "Remote in Exampletown",
 * "Hybrid work in Exampletown"). A remote or hybrid line sets the mode and
 * keeps the town only when the line names one. */
export function parsePlace(text) {
  const line = tidy(text);
  if (!line) return {};
  const remote = /^remote(?:\s+in\s+(.+))?$/i.exec(line);
  if (remote) return { remote_mode: "remote", location: remote[1] ? tidy(remote[1]) : "", label: line };
  const hybrid = /^hybrid(?:\s+(?:work|working|remote))?(?:\s+in\s+(.+))?$/i.exec(line);
  if (hybrid) return { remote_mode: "hybrid", location: hybrid[1] ? tidy(hybrid[1]) : "", label: line };
  return { location: line };
}

/** A posted-date label read as the capture body takes one: "today",
 * "yesterday" or "N days ago" at day precision; anything vaguer ("Posted 30+
 * days ago", "Posted 3 weeks ago") is handed over as the raw label, which the
 * server keeps for display and never turns into a date. Nothing else is read
 * as a posted date ("Active 3 days ago" says when the employer was last
 * seen). */
export function parsePosted(text) {
  const line = tidy(text);
  if (/^just posted$/i.test(line)) return "today";
  const m = /^posted\s+(.+?)[.!]*$/i.exec(line);
  if (!m) return "";
  const rest = m[1].toLowerCase();
  if (rest === "today" || rest === "just now") return "today";
  if (rest === "yesterday") return "yesterday";
  const days = /^(\d{1,3})\s+days?\s+ago$/.exec(rest);
  if (days) return days[1] === "1" ? "yesterday" : days[1] + " days ago";
  return line.slice(0, 80);
}

/** A JobPosting's own statement of pay, as the capture body names it. */
export function ldPay(ld) {
  const salary = ld && ld.baseSalary;
  const value = salary && typeof salary === "object" ? salary.value : null;
  if (!value || typeof value !== "object") return {};
  const out = {};
  const min = amount(value.minValue);
  const max = amount(value.maxValue != null ? value.maxValue : value.value);
  if (min != null && max != null && min <= max) {
    out.salary_min = min;
    out.salary_max = max;
  } else if (min == null && max != null) {
    out.salary_min = max;
    out.salary_max = max;
  } else return {};
  const unit = String(value.unitText || "").toLowerCase();
  if (PERIODS[unit]) out.salary_period = PERIODS[unit];
  if (salary.currency === "GBP") out.salary_currency = "GBP";
  return out;
}

/** A JobPosting's employmentType as a working pattern or contract kind. */
export function ldEmployment(ld) {
  const list = [].concat((ld && ld.employmentType) || []).map((t) => String(t).toUpperCase());
  const out = {};
  const pattern = new Set(list.filter((t) => t === "FULL_TIME" || t === "PART_TIME").map((t) => t.toLowerCase()));
  if (pattern.size === 1) out.working_pattern = [...pattern][0];
  const contract = new Set(
    list.map((t) => ({ TEMPORARY: "temporary", CONTRACTOR: "contract", INTERN: "internship" })[t]).filter(Boolean),
  );
  if (contract.size === 1) out.contract_type = [...contract][0];
  return out;
}

/** Do two statements of the same facts agree? Only the keys both state count. */
export function agree(a, b, keys) {
  return keys.every((k) => a[k] === undefined || b[k] === undefined || a[k] === b[k]);
}

export { tidy };
