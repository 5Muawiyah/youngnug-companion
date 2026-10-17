(() => {
  var __defProp = Object.defineProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };

  // extension/src/sites/indeed/index.js
  var index_exports = {};
  __export(index_exports, {
    applicationsPage: () => applicationsPage,
    challenge: () => challenge,
    detectSubmitted: () => detectSubmitted2,
    findApplyControl: () => findApplyControl2,
    legacyObserver: () => legacyObserver,
    readApplications: () => readApplications,
    readJob: () => readJob
  });

  // extension/src/sites/indeed/facts.js
  var PERIODS = { hour: "hour", day: "day", week: "week", month: "month", year: "year" };
  var CONTRACT_WORDS = {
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
    "zero-hours contract": "other"
  };
  var PATTERN_WORDS = {
    "full-time": "full_time",
    "full time": "full_time",
    "part-time": "part_time",
    "part time": "part_time",
    "flexible hours": "flexible",
    "flexible schedule": "flexible",
    flexitime: "flexible",
    "job share": "job_share",
    "term time": "term_time",
    "term-time": "term_time"
  };
  var SCHEDULE_RE = /\bshift\b|\bmonday\b|\bfriday\b|weekend|on call|overtime|\bholidays?\b|\bhours?\b|\bevenings?\b|\bnights?\b/i;
  function tidy(text) {
    return String(text == null ? "" : text).replace(/\s+/g, " ").trim();
  }
  function amount(raw) {
    const n = Number(String(raw).replace(/,/g, ""));
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  function parsePay(text) {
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
  function parseJobType(text) {
    const line = tidy(text);
    if (!line) return {};
    const tokens = line.split(",").map((t) => tidy(t)).filter(Boolean);
    const contract = /* @__PURE__ */ new Set();
    const pattern = /* @__PURE__ */ new Set();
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
  function parsePlace(text) {
    const line = tidy(text);
    if (!line) return {};
    const remote = /^remote(?:\s+in\s+(.+))?$/i.exec(line);
    if (remote) return { remote_mode: "remote", location: remote[1] ? tidy(remote[1]) : "", label: line };
    const hybrid = /^hybrid(?:\s+(?:work|working|remote))?(?:\s+in\s+(.+))?$/i.exec(line);
    if (hybrid) return { remote_mode: "hybrid", location: hybrid[1] ? tidy(hybrid[1]) : "", label: line };
    return { location: line };
  }
  function parsePosted(text) {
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
  function ldPay(ld) {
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
  function ldEmployment(ld) {
    const list = [].concat(ld && ld.employmentType || []).map((t) => String(t).toUpperCase());
    const out = {};
    const pattern = new Set(list.filter((t) => t === "FULL_TIME" || t === "PART_TIME").map((t) => t.toLowerCase()));
    if (pattern.size === 1) out.working_pattern = [...pattern][0];
    const contract = new Set(
      list.map((t) => ({ TEMPORARY: "temporary", CONTRACTOR: "contract", INTERN: "internship" })[t]).filter(Boolean)
    );
    if (contract.size === 1) out.contract_type = [...contract][0];
    return out;
  }
  function agree(a, b, keys) {
    return keys.every((k) => a[k] === void 0 || b[k] === void 0 || a[k] === b[k]);
  }

  // extension/src/sites/indeed/job.js
  var PANE = "#jobsearch-ViewjobPaneWrapper";
  var APPLY_HOOKS = '[data-testid="viewjob-apply"], [data-testid="viewjob-indeed-apply"]';
  var TITLE_HOOKS = '[data-testid="vj-job-title"], h1.jobsearch-JobInfoHeader-title, [data-testid="jobsearch-JobInfoHeader-title"]';
  var COMPANY_HOOKS = '[data-testid="vj-company-name"], [data-testid="inlineHeader-companyName"], [data-company-name]';
  var COMPANY_LINK = '[data-testid="company-info-metadata"] a[href*="/cmp/"]';
  var COMPANY_LINKS = 'a[href*="/cmp/"]';
  var ID_RE = /^[A-Za-z0-9_-]{6,64}$/;
  var ICON_PAY = "M3.98188 19";
  var ICON_TYPE = "M13.0896 11";
  var ICON_PLACE = "M11.9984 21";
  function docLocation(document) {
    const view = document && document.defaultView;
    return document && document.location || view && view.location || null;
  }
  function onIndeed(loc) {
    return !!loc && /(^|\.)indeed\.[a-z.]+$/i.test(loc.hostname || "");
  }
  function isStandalone(loc) {
    return /^\/viewjob(\/|$)/.test(loc.pathname || "");
  }
  function idFromHref(href, base) {
    if (!href) return "";
    try {
      const q = new URL(href, base).searchParams;
      const id = q.get("jk") || "";
      return ID_RE.test(id) ? id : "";
    } catch {
      return "";
    }
  }
  function norm(text) {
    return tidy(text).toLowerCase();
  }
  function idFromCompanyLinks(root, base) {
    for (const link of root.querySelectorAll(COMPANY_LINKS)) {
      try {
        const id = new URL(link.getAttribute("href") || "", base).searchParams.get("fromjk") || "";
        if (ID_RE.test(id)) return id;
      } catch {
      }
    }
    return "";
  }
  function companyOf(root) {
    const hook = root.querySelector(COMPANY_HOOKS);
    if (hook) return tidy(hook.getAttribute("data-company-name") || hook.textContent);
    const link = root.querySelector(COMPANY_LINK);
    return link ? tidy(link.textContent) : "";
  }
  function advertRoot(document, loc) {
    if (isStandalone(loc)) return document;
    return document.querySelector(PANE);
  }
  function titleOf(root) {
    const el = root.querySelector(TITLE_HOOKS);
    if (!el) return "";
    return tidy(el.textContent).replace(/\s*-\s*job post$/i, "");
  }
  function advertId(document, root, loc, title) {
    const query = new URLSearchParams(loc.search || "");
    const named = query.get("jk") || query.get("vjk") || "";
    const idOfAddress = ID_RE.test(named) ? named : "";
    if (isStandalone(loc)) return idOfAddress;
    const link = root.querySelector(APPLY_HOOKS);
    const own = link ? idFromHref(link.getAttribute("href"), loc.href) : "";
    if (own) return own;
    const viaCompany = idFromCompanyLinks(root, loc.href);
    if (viaCompany) return viaCompany;
    if (!idOfAddress || !title) return "";
    for (const card of document.querySelectorAll("[data-jk]")) {
      if (card.getAttribute("data-jk") !== idOfAddress) continue;
      const shown = norm((card.closest("li") || card).textContent);
      if (shown.includes(norm(title))) return idOfAddress;
    }
    return "";
  }
  function leafTexts(el) {
    return [...el.querySelectorAll("div, span")].filter((n) => !n.children.length && tidy(n.textContent)).map((n) => tidy(n.textContent));
  }
  function rowIcon(row) {
    const path = row.querySelector("svg path");
    return path ? (path.getAttribute("d") || "").slice(0, 11) : "";
  }
  function summaryRows(root) {
    const box = root.querySelector('[data-testid="structured-job-summary"]');
    const out = {};
    if (!box) return out;
    for (const row of box.children) {
      const icon = rowIcon(row);
      const texts = leafTexts(row);
      if (!texts.length) continue;
      if (icon.startsWith(ICON_PAY) && !out.pay) out.pay = texts;
      else if (icon.startsWith(ICON_TYPE) && !out.type) out.type = texts;
      else if (icon.startsWith(ICON_PLACE) && !out.place) out.place = texts;
    }
    return out;
  }
  function postedLabel(root) {
    const zones = root.querySelectorAll('[data-testid="desktop-job-header"], [data-testid="structured-job-summary"]');
    for (const zone of zones) {
      for (const text of leafTexts(zone)) {
        const posted = parsePosted(text);
        if (posted) return posted;
      }
    }
    return "";
  }
  function describe(el) {
    if (!el) return "";
    const lines = [];
    let current = "";
    const flush = () => {
      const line = current.replace(/[ \t ]+/g, " ").trim();
      if (line) lines.push(line);
      current = "";
    };
    const walk = (node) => {
      if (node.nodeType === 3) {
        current += node.textContent;
        return;
      }
      if (node.nodeType !== 1) return;
      const tag = node.tagName.toLowerCase();
      if (tag === "script" || tag === "style") return;
      if (tag === "br") return flush();
      const block = /^(p|div|ul|ol|li|h[1-6]|tr|table|section)$/.test(tag);
      if (block) flush();
      if (tag === "li") current += "- ";
      node.childNodes.forEach(walk);
      if (block) flush();
    };
    walk(el);
    flush();
    return lines.join("\n");
  }
  function postings(document) {
    const found = [];
    const take = (v) => {
      if (!v || typeof v !== "object") return;
      if (Array.isArray(v)) return v.forEach(take);
      const type = [].concat(v["@type"] || []);
      if (type.includes("JobPosting")) found.push(v);
      if (v["@graph"]) take(v["@graph"]);
    };
    for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        take(JSON.parse(s.textContent));
      } catch {
      }
    }
    return found;
  }
  function applyUrl(root, loc) {
    const link = root.querySelector('a[data-testid="viewjob-apply"]');
    if (!link) return "";
    let u;
    try {
      u = new URL(link.getAttribute("href") || "", loc.href);
    } catch {
      return "";
    }
    if (!/^https?:$/.test(u.protocol) || !u.hostname) return "";
    u.hash = "";
    if (!/(^|\.)indeed\.[a-z.]+$/i.test(u.hostname)) return u.toString();
    const id = u.searchParams.get("jk");
    return u.origin + u.pathname + (id && ID_RE.test(id) ? "?jk=" + id : "");
  }
  function readIndeedJob(document) {
    const loc = docLocation(document);
    if (!document || !onIndeed(loc)) return null;
    const root = advertRoot(document, loc);
    if (!root) return null;
    const title = titleOf(root);
    const posting = isStandalone(loc) ? postings(document)[0] : null;
    const shownTitle = title || (posting ? tidy(posting.title) : "");
    if (!shownTitle) return null;
    const id = advertId(document, root, loc, title);
    if (!id) return null;
    const job = { title: shownTitle };
    const company = companyOf(root);
    const org = posting && posting.hiringOrganization && tidy(posting.hiringOrganization.name);
    const employer = company || org || "";
    if (employer) job.employer = employer;
    const rows = summaryRows(root);
    let placeText = rows.place ? rows.place[0] : "";
    if (!placeText) {
      const legacy = root.querySelector('[data-testid="inlineHeader-companyLocation"]');
      const meta = root.querySelector('[data-testid="company-info-metadata"]');
      placeText = legacy ? tidy(legacy.textContent) : meta ? leafTexts(meta).filter((t) => t !== employer)[0] || "" : "";
    }
    const place = parsePlace(placeText);
    job.location = place.location || "";
    const descEl = root.querySelector(".react-native-html-content, #jobDescriptionText");
    job.description = describe(descEl);
    const pay = rows.pay ? parsePay(rows.pay[0]) : {};
    const legacyPay = root.querySelector("#salaryInfoAndJobType");
    job.salary = pay.salary_text || (legacyPay ? tidy(legacyPay.textContent) : "");
    job.url = loc.origin + "/viewjob?jk=" + id;
    job.site = "indeed";
    job.site_job_id = id;
    const type = rows.type ? parseJobType(rows.type[0]) : {};
    const stated = { ...pay };
    const fromLd = posting ? { ...ldPay(posting), ...ldEmployment(posting) } : {};
    const ldMoney = ldPay(posting || {});
    const moneyKeys = ["salary_min", "salary_max", "salary_period"];
    const money = agree(stated, ldMoney, moneyKeys) ? { ...ldMoney, ...stated } : { salary_text: stated.salary_text };
    const patternAgrees = agree({ w: type.working_pattern }, { w: fromLd.working_pattern }, ["w"]);
    const facts = {
      ...money,
      contract_type: type.mixed_contract ? void 0 : type.contract_type || fromLd.contract_type,
      working_pattern: patternAgrees && !type.mixed_pattern ? type.working_pattern || fromLd.working_pattern : void 0,
      remote_mode: place.remote_mode,
      apply_url: applyUrl(root, loc) || void 0,
      posted_at: postedLabel(root) || posting && tidy(posting.datePosted) || void 0,
      closing_at: posting && tidy(posting.validThrough) || void 0
    };
    if (rows.pay && rows.pay[1] && /^[^£$€\d]/.test(rows.pay[1])) {
      const benefits = rows.pay[1].split(",").map((b) => tidy(b)).filter(Boolean).slice(0, 40);
      if (benefits.length) facts.benefits = benefits;
    }
    const details = {};
    if (type.label) details.job_type_label = type.label;
    if (type.schedule) details.shift_and_schedule = type.schedule;
    if (place.remote_mode && place.label) details.work_location_label = place.label;
    if (Object.keys(details).length) facts.details = details;
    for (const [k, v] of Object.entries(facts)) if (v !== void 0 && v !== "") job[k] = v;
    return job;
  }
  function shownJobId(document) {
    const loc = docLocation(document);
    if (!document || !onIndeed(loc)) return "";
    const root = advertRoot(document, loc);
    if (!root) return "";
    return advertId(document, root, loc, titleOf(root));
  }

  // extension/src/sites/indeed/apply.js
  var APPLY_NAME = /^apply\b/i;
  var NOT_APPLY = /no longer accepting|applied\b/i;
  var APPLY_HOOKS2 = ["viewjob-indeed-apply", "viewjob-apply"];
  var APPLY_CONTEXT = '[data-testid="primary-apply-action"], [data-testid="job-header-actions"], #jobsearch-ViewjobPaneWrapper, .jobsearch-ViewJobLayout';
  var MAX_HOPS = 8;
  var clicked = "";
  function nameOf(el) {
    return tidy(el.getAttribute("aria-label") || el.textContent);
  }
  function isControl(el) {
    const tag = el.tagName;
    const role = el.getAttribute("role");
    return tag === "A" || tag === "BUTTON" || role === "link" || role === "button";
  }
  function inertControl(el) {
    return el.hasAttribute("disabled") || el.getAttribute("aria-disabled") === "true";
  }
  function findApplyControl(target) {
    let el = target && target.nodeType === 1 ? target : target && target.parentElement;
    for (let hops = 0; el && hops < MAX_HOPS && el.tagName !== "BODY"; hops += 1, el = el.parentElement) {
      if (!isControl(el)) continue;
      const name = nameOf(el);
      if (!name || !APPLY_NAME.test(name) || NOT_APPLY.test(name) || inertControl(el)) continue;
      const hooked = APPLY_HOOKS2.includes(el.getAttribute("data-testid") || "");
      const path = el.ownerDocument && el.ownerDocument.location && el.ownerDocument.location.pathname || "";
      if (!hooked && !el.closest(APPLY_CONTEXT) && !/^\/viewjob/.test(path)) continue;
      clicked = shownJobId(el.ownerDocument) || "";
      return el;
    }
    return null;
  }
  function detectSubmitted(document) {
    if (!clicked || !document) return null;
    const selector = APPLY_HOOKS2.map((h) => `[data-testid="${h}"]`).join(", ");
    const control = [...document.querySelectorAll(selector)].find(
      (el) => inertControl(el) && /^applied$/i.test(tidy(el.textContent))
    );
    if (!control || shownJobId(document) !== clicked) return null;
    return { kind: "applied_badge", label: "Applied" };
  }

  // extension/src/sites/indeed/applications.js
  var ID_RE2 = /^[A-Za-z0-9_-]{6,64}$/;
  var DATE_PREFIX = /^applied on indeed on\s+/i;
  function idOf(link, card, base) {
    try {
      const url = new URL(link.getAttribute("href") || "", base);
      const id = url.searchParams.get("jk") || "";
      if (ID_RE2.test(id)) return { id, origin: url.origin };
    } catch {
    }
    const own = card.getAttribute("data-jobkey") || "";
    return ID_RE2.test(own) ? { id: own, origin: "" } : null;
  }
  function ownText(link) {
    return tidy(
      [...link.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(" ")
    );
  }
  function appliedTabShowing(document) {
    const tabs = [...document.querySelectorAll('[role="tab"]')];
    if (!tabs.length) return true;
    const open = tabs.find((t) => t.getAttribute("aria-selected") === "true");
    return !open || (open.id || open.getAttribute("data-testid")) === "APPLIED";
  }
  function readApplicationEntries(document) {
    if (!document || !appliedTabShowing(document)) return [];
    const base = document.location && document.location.href || "https://myjobs.indeed.com/applied";
    const seen = /* @__PURE__ */ new Set();
    const entries = [];
    for (const card of document.querySelectorAll(".atw-AppCard")) {
      const link = card.querySelector("a.atw-JobInfo-jobTitle");
      if (!link) continue;
      const found = idOf(link, card, base);
      if (!found || seen.has(found.id)) continue;
      seen.add(found.id);
      const spans = [...card.querySelectorAll(".atw-JobInfo-companyLocation > span")].map((s) => tidy(s.textContent));
      const tag = card.querySelector(".atw-StatusTag-description");
      const date = card.querySelector('[data-testid="jobStatusDateShort"]');
      const entry = { site_job_id: found.id };
      if (found.origin) entry.url = found.origin + "/viewjob?jk=" + found.id;
      const fields = {
        title: ownText(link),
        employer: spans[0],
        location: spans[1],
        applied_on: date ? tidy(date.textContent).replace(DATE_PREFIX, "") : "",
        status_raw: tag ? tidy(tag.textContent) : ""
      };
      for (const [k, v] of Object.entries(fields)) if (v) entry[k] = v;
      entries.push(entry);
    }
    return entries;
  }

  // extension/src/sites/indeed/gates.js
  var GATE_TITLE = /additional verification|verify (that )?you are (a )?human|verification required|just a moment|attention required|security check|access denied|are you a robot|captcha|checking your browser/i;
  var GATE_TEXT = /additional verification|verify (that )?you are (a )?human|checking your browser|unusual traffic|complete the security check/i;
  var GATE_ELEMENTS = [
    'iframe[src*="hcaptcha"]',
    'iframe[src*="recaptcha"]',
    'iframe[src*="challenges.cloudflare.com"]',
    ".cf-turnstile",
    "#challenge-form",
    "#cf-challenge-running",
    'script[src*="challenge-platform"]',
    '[class*="h-captcha"]',
    'form[action*="/auth"]',
    'input[type="password"]'
  ].join(", ");
  var SIGN_IN_HOST = /^(secure|accounts?)\.indeed\./i;
  var SIGN_IN_PATH = /^\/(auth|account\/login|login|signin)\b/i;
  var MY_JOBS_PAGE = '#app, main#stage, .atw-HomePage-pageTitle, [data-testid="APPLIED"]';
  function indeedChallenge(document) {
    if (!document) return true;
    const loc = document.location;
    if (loc && (SIGN_IN_HOST.test(loc.hostname || "") || SIGN_IN_PATH.test(loc.pathname || ""))) return true;
    if (GATE_TITLE.test(tidy(document.title))) return true;
    if (document.querySelector(GATE_ELEMENTS)) return true;
    const body = document.body;
    if (body && GATE_TEXT.test(tidy(body.textContent).slice(0, 800))) return true;
    if (!body || !body.children.length && !tidy(body.textContent)) return false;
    return !document.querySelector(MY_JOBS_PAGE);
  }

  // extension/src/sites/indeed/index.js
  var legacyObserver = false;
  function readJob(document) {
    return readIndeedJob(document);
  }
  function findApplyControl2(target) {
    return findApplyControl(target);
  }
  function detectSubmitted2(document) {
    return detectSubmitted(document);
  }
  function readApplications(document) {
    return readApplicationEntries(document);
  }
  var applicationsPage = {
    url: "https://myjobs.indeed.com/applied",
    mode: "tab"
  };
  function challenge(document) {
    return indeedChallenge(document);
  }

  // extension/src/sites/indeed/content.js
  if (typeof globalThis.ynSiteStart === "function") {
    globalThis.ynSiteStart({ id: "indeed", module: index_exports });
  }
})();
