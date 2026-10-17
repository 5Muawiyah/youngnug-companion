// readJob for a Civil Service Jobs advert: every fact the page labels, under the
// capture body's own names, and nothing it does not state. A fact is read from
// the label the page gives it (a table row, a definition list, or a label beside
// its value); a value that is not exact, that is ambiguous, or that would not fit
// the capture body is left out, and the page's own words are kept in `details`.
import { tidy, textOf, collectLabelled, sectionOf } from "./text.js";
import { parseDate, parseSalary } from "./dates.js";
import { challenge } from "./markers.js";
import { externalApplyUrl } from "./apply.js";
import { advertUrl, jcodeFromHref } from "./ids.js";

const FACTS = {
  reference: ["reference number", "reference", "job reference", "vacancy reference", "reference code"],
  salary: ["salary", "pay", "salary range", "pay range"],
  grade: ["grade"],
  contract: ["contract type", "type of contract", "contract"],
  business: ["business area"],
  department: ["department", "organisation", "employer"],
  role: ["type of role", "role type"],
  pattern: ["working pattern", "working patterns"],
  jobs: ["number of jobs available", "number of jobs", "number of posts", "vacancies"],
  location: ["location", "locations", "work location", "work locations", "location of post"],
  closing: ["closing date", "closing date and time", "closes", "closing time"],
  hours: ["hours per week", "weekly hours", "working hours", "contracted hours"],
};
const WANTED = new Set(Object.values(FACTS).flat());
const SECTIONS = {
  summary: new Set(["summary", "job summary", "about the job"]),
  description: new Set(["job description", "description"]),
  person: new Set(["person specification", "who we're looking for"]),
  benefits: new Set(["benefits", "benefits and rewards"]),
};
const CONTRACT = [
  [/^permanent$/, "permanent"],
  [/^fixed[ -]?term( appointment)?$/, "fixed_term"],
  [/^temporary$/, "temporary"],
  [/^(loan|secondment)$/, "other"],
  [/^apprenticeship$/, "apprenticeship"],
  [/^internship$/, "internship"],
  [/^placement$/, "placement"],
  [/^graduate$/, "graduate"],
];
const PATTERN = [
  [/^full[ -]?time$/, "full_time"],
  [/^part[ -]?time$/, "part_time"],
  [/^job[ -]?share$/, "job_share"],
  [/^flexible( working)?$/, "flexible"],
  [/^term[ -]?time$/, "term_time"],
  [/^shifts?$/, "shift"],
];
const DESCRIPTION_LIMIT = 40000;

/** The one word of a closed set a label states; undefined when it states more
 * than one kind or one the set does not have. */
function single(text, table) {
  const parts = [...new Set(tidy(text).toLowerCase().split(/\s*(?:,|;|\/|\band\b|\bor\b)\s*/).filter(Boolean))];
  if (parts.length !== 1) return undefined;
  const hit = table.find(([re]) => re.test(parts[0]));
  return hit ? hit[1] : undefined;
}

/** The job code of the advert this page shows: its own address, else its
 * canonical link, else the one code its links name; "" when none is certain. */
function jcodeOf(doc) {
  const base = doc.location ? doc.location.href : undefined;
  let id = jcodeFromHref(base, base);
  if (id) return id;
  const canonical = doc.querySelector('link[rel="canonical"]');
  if (canonical) id = jcodeFromHref(canonical.getAttribute("href"), base);
  if (id) return id;
  const ids = new Set();
  for (const a of doc.querySelectorAll('a[href*="jcode="]')) {
    const code = jcodeFromHref(a.getAttribute("href"), base);
    if (code) ids.add(code);
  }
  return ids.size === 1 ? [...ids][0] : "";
}

const lines = (section, max) => {
  if (!section || !section.lines.length || section.lines.length > 40) return undefined;
  return section.lines.every((l) => l.length <= max) ? section.lines : undefined;
};

/** The advert's facts, or null when the page is not an advert, is a gate, or
 * names no job code (without one an advert cannot be told from another at the
 * same address). */
export function readJob(doc) {
  if (!doc || !doc.body || challenge(doc)) return null;
  const id = jcodeOf(doc);
  if (!id) return null;
  const title = Array.from(doc.querySelectorAll("h1"))
    .map(textOf)
    .find((t) => t && !/^civil service jobs$/i.test(t));
  if (!title) return null;
  const found = collectLabelled(doc, WANTED);
  const pick = (name) => FACTS[name].map((l) => found.get(l)).find(Boolean) || null;
  const text = (name) => (pick(name) ? pick(name).value : "");
  const sections = Object.fromEntries(Object.entries(SECTIONS).map(([k, keys]) => [k, sectionOf(doc, keys)]));
  const stated = Object.keys(FACTS).filter((k) => pick(k)).length;
  if (stated < 2 && !sections.description) return null;

  const job = { site: "civil_service", site_job_id: id, url: advertUrl(id), title: title.slice(0, 500) };
  const dept = text("department");
  const area = text("business");
  if (dept && dept.length <= 300) job.employer = dept;
  const department = area || dept;
  if (department && department.length <= 200) job.department = department;
  const place = pick("location");
  if (place) {
    const where = place.lines.length > 1 ? place.lines.join("; ") : place.value;
    if (where.length <= 300) job.location = where;
  }
  const pay = text("salary");
  if (pay) {
    const s = parseSalary(pay);
    if (pay.length <= 200) job.salary_text = pay;
    if (s.min !== undefined) Object.assign(job, { salary_min: s.min, salary_max: s.max });
    if (s.currency) job.salary_currency = s.currency;
    if (s.period) job.salary_period = s.period;
  }
  for (const [key, name, max] of [["grade", "grade", 100], ["role_type", "role", 100], ["site_reference", "reference", 120]]) {
    const v = text(name);
    if (v && v.length <= max) job[key] = v;
  }
  const contract = single(text("contract"), CONTRACT);
  if (contract) job.contract_type = contract;
  const pattern = single(text("pattern"), PATTERN);
  if (pattern) job.working_pattern = pattern;
  const hours = /^(\d{1,3}(?:\.\d{1,2})?)(?:\s*hours?(?:\s*(?:a|per)\s*week)?)?$/i.exec(text("hours"));
  if (hours && Number(hours[1]) > 0 && Number(hours[1]) <= 100) job.hours_per_week = Number(hours[1]);
  const vacancies = /^(\d{1,4})(?:\s*(?:jobs?|posts?|vacancies))?$/i.exec(text("jobs"));
  if (vacancies && Number(vacancies[1]) >= 1) job.vacancies = Number(vacancies[1]);
  const closing = text("closing");
  if (closing) {
    const when = parseDate(closing);
    if (when) job.closing_at = when.iso;
    else if (closing.length <= 80) job.closing_at = closing;
  }
  const blocks = [["summary"], ["description"], ["person"], ["benefits"]]
    .map(([k]) => sections[k])
    .filter(Boolean)
    .map((s) => s.heading + "\n" + s.text);
  if (blocks.length) {
    const all = blocks.join("\n\n");
    job.description = all.length > DESCRIPTION_LIMIT ? all.slice(0, all.lastIndexOf(" ", DESCRIPTION_LIMIT)) : all;
  }
  const requirements = lines(sections.person, 300);
  if (requirements) job.requirements = requirements;
  const benefits = lines(sections.benefits, 300);
  if (benefits) job.benefits = benefits;
  const details = {};
  const keep = (key, v) => {
    if (v && v.length <= 500) details[key] = v;
  };
  keep("job_reference", text("reference"));
  keep("contract_type_label", text("contract"));
  keep("working_pattern_label", text("pattern"));
  keep("number_of_jobs", text("jobs"));
  keep("location_label", place ? place.lines.join("; ") : "");
  keep("business_area", area && dept ? area : "");
  if (Object.keys(details).length) job.details = details;
  const apply = externalApplyUrl(doc);
  if (apply && apply.length <= 2000) job.apply_url = apply;
  return job;
}
