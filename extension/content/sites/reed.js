(() => {
  var __defProp = Object.defineProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };

  // extension/src/sites/reed/index.js
  var index_exports = {};
  __export(index_exports, {
    applicationsPage: () => applicationsPage,
    challenge: () => challenge2,
    detectSubmitted: () => detectSubmitted2,
    findApplyControl: () => findApplyControl2,
    legacyObserver: () => legacyObserver,
    readApplications: () => readApplications2,
    readJob: () => readJob2
  });

  // extension/src/sites/reed/text.js
  function text(el) {
    return el ? (el.textContent || "").replace(/\s+/g, " ").trim() : "";
  }
  function visibleText(el) {
    if (!el) return "";
    const raw = el.innerText == null ? el.textContent : el.innerText;
    return String(raw || "").replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
  }
  var MONTHS = [
    "january",
    "february",
    "march",
    "april",
    "may",
    "june",
    "july",
    "august",
    "september",
    "october",
    "november",
    "december"
  ];
  function iso(year, month, day) {
    if (year < 2e3 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return "";
    const d = new Date(Date.UTC(year, month - 1, day));
    if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return "";
    return [year, String(month).padStart(2, "0"), String(day).padStart(2, "0")].join("-");
  }
  function exactDate(raw) {
    const s = String(raw || "").trim();
    let m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
    if (m) return iso(Number(m[3]), Number(m[2]), Number(m[1]));
    m = /(?:^|\s)(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})(?:\s|$)/.exec(s);
    if (m) {
      const name = m[2].toLowerCase();
      const index = MONTHS.findIndex((full) => full === name || name.length >= 3 && full.startsWith(name));
      if (index >= 0) return iso(Number(m[3]), index + 1, Number(m[1]));
    }
    return "";
  }
  function dayDate(raw) {
    const exact = exactDate(raw);
    if (exact) return exact;
    const s = String(raw || "").toLowerCase();
    if (/\btoday\b/.test(s)) return "today";
    if (/\byesterday\b/.test(s)) return "yesterday";
    const m = /\b(\d{1,3})\s+days?\s+ago\b/.exec(s);
    return m ? m[1] + " days ago" : "";
  }

  // extension/src/sites/reed/applications.js
  var ORIGIN = "https://www.reed.co.uk";
  function cards(document) {
    const found = [];
    for (const link of document.querySelectorAll('h2[class*="job-card_heading__title"] a[href]')) {
      const card = link.closest(".card");
      if (card && !found.includes(card)) found.push(card);
    }
    return found;
  }
  function statusOf(card) {
    const badges = [...card.querySelectorAll('[data-qa="job-badges"] .badge')].map(text).filter(Boolean);
    const progress = badges.find((b) => !/^ended$/i.test(b) && !/^promoted$/i.test(b));
    if (progress) return progress;
    const applied = card.querySelector('[class*="metadata__item--applied"]');
    if (applied && /^applied/i.test(text(applied))) return "Applied";
    return badges.find((b) => /^ended$/i.test(b)) || "";
  }
  function appliedOn(card) {
    const applied = card.querySelector('[class*="metadata__item--applied"]');
    if (!applied) return "";
    const rest = text(applied).replace(/^applied\s*/i, "");
    return exactDate(rest) || "";
  }
  function readApplications(document) {
    const out = [];
    for (const card of cards(document)) {
      const link = card.querySelector('h2[class*="job-card_heading__title"] a[href]');
      const title = text(link);
      const m = /^\/jobs\/([^/?#]+)\/(\d{5,12})\/?(?:[?#].*)?$/.exec(link.getAttribute("href") || "");
      if (!title || !m) continue;
      const entry = { site_job_id: m[2], url: ORIGIN + "/jobs/" + m[1] + "/" + m[2], title };
      const employer = text(card.querySelector('[class*="heading__company"]'));
      if (employer) entry.employer = employer;
      const place = text(card.querySelector('[class*="metadata__item--location"]'));
      if (place) entry.location = place;
      const when = appliedOn(card);
      if (when) entry.applied_on = when;
      const status = statusOf(card);
      if (status) entry.status_raw = status;
      out.push(entry);
    }
    return out;
  }

  // extension/src/sites/reed/ld.js
  var CONTRACT = {
    permanent: "permanent",
    "fixed term": "fixed_term",
    temporary: "temporary",
    contract: "contract",
    contractor: "contract",
    apprenticeship: "apprenticeship",
    internship: "internship",
    intern: "internship",
    placement: "placement",
    graduate: "graduate"
  };
  var PATTERN = {
    "full time": "full_time",
    "part time": "part_time",
    flexible: "flexible",
    "job share": "job_share",
    shift: "shift",
    "term time": "term_time"
  };
  var PERIOD = {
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
    annum: "year"
  };
  var MONEY_CEILING = 1e7;
  function tokens(value) {
    const out = [];
    for (const item of Array.isArray(value) ? value : [value]) {
      if (typeof item !== "string") continue;
      for (const part of item.split(/[,;/|]/)) {
        const t = part.trim().toLowerCase().replace(/[\s_-]+/g, " ");
        if (t) out.push(t);
      }
    }
    return out;
  }
  function pick(list, table) {
    const found = /* @__PURE__ */ new Set();
    for (const t of list) if (Object.prototype.hasOwnProperty.call(table, t)) found.add(table[t]);
    return found.size === 1 ? [...found][0] : "";
  }
  function employment(value) {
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
    const base = Array.isArray(baseSalary) ? baseSalary.length === 1 ? baseSalary[0] : null : baseSalary;
    if (!base || typeof base !== "object") return {};
    const inner = base.value && typeof base.value === "object" && !Array.isArray(base.value) ? base.value : null;
    const field = (name) => inner && inner[name] !== void 0 ? inner[name] : base[name];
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
    return type === name || Array.isArray(type) && type.includes(name);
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
  function jobPosting(document) {
    const found = [];
    for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        collect(JSON.parse(script.textContent || ""), found);
      } catch {
      }
    }
    return found.length === 1 ? found[0] : null;
  }
  function dateText(value) {
    const t = typeof value === "string" ? value.trim() : "";
    return t && t.length <= 80 ? t : "";
  }
  function postingFacts(node) {
    const out = {};
    if (!node) return out;
    const closing = dateText(node.validThrough);
    if (closing) out.closing_at = closing;
    const posted = dateText(node.datePosted);
    if (posted) out.posted_at = posted;
    Object.assign(out, employment(node.employmentType), salary(node.baseSalary));
    const ident = Array.isArray(node.identifier) ? node.identifier.length === 1 ? node.identifier[0] : null : node.identifier;
    const isJobId = ident && typeof ident === "object" && /^jobid$/i.test(String(ident.propertyID || ""));
    let ref = ident && typeof ident === "object" ? ident.value : ident;
    if (typeof ref === "number" && Number.isSafeInteger(ref)) ref = String(ref);
    if (!isJobId && typeof ref === "string" && ref.trim() && ref.trim().length <= 120) out.site_reference = ref.trim();
    if (tokens(node.jobLocationType).includes("telecommute")) out.remote_mode = "remote";
    return out;
  }
  function nameOf(value) {
    const v = Array.isArray(value) ? value.length === 1 ? value[0] : null : value;
    const raw = v && typeof v === "object" ? v.name : v;
    return typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
  }

  // extension/src/sites/reed/job.js
  var ORIGIN2 = "https://www.reed.co.uk";
  var ADVERT_PATH = /^\/jobs\/([^/?#]+)\/(\d{5,12})\/?$/;
  function pageAddress(document) {
    const view = document.defaultView;
    const here = view && view.location && view.location.href || document.location && document.location.href || "";
    try {
      return new URL(here || document.URL || "https://www.reed.co.uk/");
    } catch {
      return null;
    }
  }
  function advertAddress(document) {
    const url = pageAddress(document);
    if (!url || url.hostname !== "www.reed.co.uk") return null;
    const m = ADVERT_PATH.exec(url.pathname);
    return m ? { id: m[2], url: ORIGIN2 + "/jobs/" + m[1] + "/" + m[2] } : null;
  }
  function salaryFromText(raw) {
    const s = String(raw || "").replace(/\s+/g, " ");
    const money = "£\\s?(\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.(\\d{1,2}))?\\s?(k)?";
    const re = new RegExp(money + "(?:\\s?(?:-|–|to)\\s?" + money + ")?", "i");
    const m = re.exec(s);
    if (!m) return {};
    const figure = (whole, pence, k) => {
      if (!whole) return null;
      const n = Number(whole.replace(/,/g, "") + (pence ? "." + pence : "")) * (k ? 1e3 : 1);
      return n > 0 && n <= 1e7 ? n : null;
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
  function typeLine(document) {
    const list = document.querySelector('[data-qa="job-metadata"]');
    if (!list) return "";
    for (const li of list.querySelectorAll("li")) {
      const icon = li.querySelector('[aria-label="Clock"]');
      if (icon) return text(li);
    }
    return "";
  }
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
    return visibleText(body).slice(0, 2e4);
  }
  function titleElement(document) {
    const marked = document.querySelector('h1[data-qa="job-title"]');
    if (marked) return marked;
    const headings = [...document.querySelectorAll("h1")].filter((h) => !h.closest('[class*="error_"]'));
    return headings.length === 1 ? headings[0] : null;
  }
  function readJob(document) {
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
      if (facts.salary_min === void 0) Object.assign(facts, salaryFromText(salaryShown));
    }
    const kind = typeLine(document);
    if (kind) {
      const said = employment(kind);
      if (facts.contract_type === void 0 && said.contract_type) facts.contract_type = said.contract_type;
      if (facts.working_pattern === void 0 && said.working_pattern) facts.working_pattern = said.working_pattern;
    }
    if (facts.posted_at === void 0 && by.posted) facts.posted_at = by.posted;
    const mode = remoteMode(document);
    if (mode && facts.remote_mode === void 0) facts.remote_mode = mode;
    Object.assign(job, facts);
    const details = {};
    if (kind) details.job_type_label = kind;
    if (Object.keys(details).length) job.details = details;
    return job;
  }

  // extension/src/sites/reed/markers.js
  var APPLY_NAME = /^apply\b/i;
  var NOT_APPLY = /applied\b|no longer accepting|closed/i;
  var APPLY_FORM = '[data-qa="apply-job-modal"], [data-qa="about-you-modal"], [role="dialog"], [aria-modal="true"]';
  function nameOf2(el) {
    return (el.getAttribute("aria-label") || text(el)).trim();
  }
  function findApplyControl(target) {
    let el = target && target.nodeType === 1 ? target : target && target.parentElement;
    for (let hops = 0; el && hops < 8; hops += 1, el = el.parentElement) {
      if (!el.getAttribute) continue;
      const role = el.getAttribute("role") || "";
      if (el.tagName !== "BUTTON" && el.tagName !== "A" && role !== "button") continue;
      const name = nameOf2(el);
      const marked = el.getAttribute("data-qa") === "apply-btn";
      if (!marked && !(APPLY_NAME.test(name) && !NOT_APPLY.test(name))) continue;
      if (marked && NOT_APPLY.test(name)) continue;
      if (el.closest && el.closest(APPLY_FORM)) return null;
      return el;
    }
    return null;
  }
  function detectSubmitted(document) {
    if (!document.querySelector('h1[data-qa="job-title"]')) return null;
    for (const badge of document.querySelectorAll('[data-qa="job-badges"] .badge')) {
      if (badge.closest('[data-qa="similar-jobs-container"]')) continue;
      if (/^applied$/i.test(text(badge))) return { kind: "applied_badge", label: "Applied" };
    }
    const line = document.querySelector('[class*="job-applied-card_appliedText"]');
    if (line && /^you applied for this job/i.test(text(line))) return { kind: "applied_badge", label: "Applied" };
    return null;
  }
  var GATE_TITLE = /just a moment|access denied|attention required|verify you are|are you a robot|security check|unusual traffic|pardon our interruption|sign in|log in/i;
  var GATE_BODY = /verify you are (?:a )?human|checking your browser|unusual activity|prove you are not a robot/i;
  var GATE_MARKS = [
    'input[type="password"]',
    'form[action*="authentication/login"]',
    'iframe[src*="captcha"]',
    'iframe[src*="challenges.cloudflare.com"]',
    '[class*="g-recaptcha"]',
    '[class*="h-captcha"]',
    ".cf-turnstile",
    "#challenge-form",
    "#cf-challenge-running"
  ];
  function challenge(document) {
    if (!document || !document.querySelector) return true;
    const title = text(document.querySelector("title"));
    if (GATE_TITLE.test(title)) return true;
    if (GATE_MARKS.some((selector) => document.querySelector(selector))) return true;
    const body = document.body ? text(document.body) : "";
    if (body.length < 3e3 && GATE_BODY.test(body)) return true;
    const drawnElsewhere = !!document.querySelector("main, h1, form");
    return drawnElsewhere && !document.querySelector('[class*="applications_container"], #sort-by-applications');
  }

  // extension/src/sites/reed/index.js
  var legacyObserver = false;
  function readJob2(document) {
    return readJob(document);
  }
  function findApplyControl2(target) {
    return findApplyControl(target);
  }
  function detectSubmitted2(document) {
    return detectSubmitted(document);
  }
  function readApplications2(document) {
    return readApplications(document);
  }
  var applicationsPage = {
    url: "https://www.reed.co.uk/account/jobs/applications",
    mode: "tab"
  };
  function challenge2(document) {
    return challenge(document);
  }

  // extension/src/sites/reed/content.js
  if (typeof globalThis.ynSiteStart === "function") {
    globalThis.ynSiteStart({ id: "reed", module: index_exports });
  }
})();
