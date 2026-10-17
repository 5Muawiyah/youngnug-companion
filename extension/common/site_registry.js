(() => {
  var __defProp = Object.defineProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };

  // extension/src/sites/linkedin/index.js
  var linkedin_exports = {};
  __export(linkedin_exports, {
    applicationsPage: () => applicationsPage,
    challenge: () => challenge,
    detectSubmitted: () => detectSubmitted,
    findApplyControl: () => findApplyControl,
    legacyObserver: () => legacyObserver,
    readApplications: () => readApplications,
    readJob: () => readJob
  });

  // extension/src/sites/linkedin/text.js
  function oneLine(node) {
    return node ? String(node.textContent || "").replace(/\s+/g, " ").trim() : "";
  }
  var BLOCKS = /* @__PURE__ */ new Set(["P", "DIV", "UL", "OL", "LI", "SECTION", "H1", "H2", "H3", "H4", "BR", "TR"]);
  function blockText(root) {
    const out = [];
    const walk = (node) => {
      for (const child of node.childNodes) {
        if (child.nodeType === 3) {
          out.push(child.nodeValue);
        } else if (child.nodeType === 1) {
          const tag = child.tagName;
          if (tag === "SCRIPT" || tag === "STYLE" || tag === "SVG" || tag === "BUTTON") continue;
          if (tag === "BR") {
            out.push("\n");
            continue;
          }
          const block = BLOCKS.has(tag);
          if (tag === "LI") out.push("\n- ");
          else if (block) out.push("\n");
          walk(child);
          if (block) out.push("\n");
        }
      }
    };
    walk(root);
    return out.join("").replace(/[ \t ]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  }
  function jobIdFromUrl(href2) {
    let url;
    try {
      url = new URL(String(href2));
    } catch {
      return "";
    }
    if (!/(^|\.)linkedin\.com$/.test(url.hostname)) return "";
    const view = /^\/jobs\/view\/(?:[^/]*-)?(\d{5,20})(?:\/|$)/.exec(url.pathname);
    if (view) return view[1];
    const current = url.searchParams.get("currentJobId");
    return current && /^\d{5,20}$/.test(current) ? current : "";
  }
  function canonicalJobUrl(id) {
    return "https://www.linkedin.com/jobs/view/" + id + "/";
  }

  // extension/src/sites/linkedin/apply.js
  var APPLY_NAME = /^(?:easy apply(?: to .+)?|apply(?: now| on .+| to .+)?)$/i;
  var NOT_AN_APPLY = /\bapplied\b|no longer accepting|applicants?\b|filters?\b/i;
  var FIELDS = /* @__PURE__ */ new Set(["INPUT", "SELECT", "TEXTAREA", "OPTION", "LABEL"]);
  var MAX_HOPS = 8;
  function nameOf(el) {
    return (el.getAttribute("aria-label") || oneLine(el)).trim();
  }
  function findLinkedInApplyControl(target) {
    if (!target || typeof target.getAttribute !== "function") return null;
    if (FIELDS.has(target.tagName) || target.closest && target.closest("input, select, textarea, label")) return null;
    if (target.closest && target.closest('[role="dialog"], [role="alertdialog"], dialog')) return null;
    let el = target;
    for (let hops = 0; el && el.nodeType === 1 && hops < MAX_HOPS; hops += 1, el = el.parentElement) {
      if (el.tagName === "BODY") return null;
      const role = el.getAttribute("role") || "";
      if (el.tagName !== "BUTTON" && el.tagName !== "A" && role !== "button") continue;
      const name = nameOf(el);
      if (name && APPLY_NAME.test(name) && !NOT_AN_APPLY.test(name)) return el;
      return null;
    }
    return null;
  }
  function textAfterHeading(doc, heading) {
    for (const h of doc.querySelectorAll("h2")) {
      if (oneLine(h) !== heading) continue;
      const block = h.closest("div");
      const holder = block && block.parentElement;
      return holder ? holder : null;
    }
    return null;
  }
  function findLinkedInSubmitted(doc) {
    const status = textAfterHeading(doc, "Application status");
    if (status) {
      for (const p of status.querySelectorAll("p")) {
        if (oneLine(p) === "Application submitted") return { kind: "applied_badge", label: "Application submitted" };
      }
    }
    for (const p of doc.querySelectorAll("p")) {
      if (/^Applied (?:today|yesterday|just now|\d+ (?:minutes?|hours?|days?|weeks?|months?) ago)$/i.test(oneLine(p))) {
        return { kind: "applied_badge", label: "Applied" };
      }
    }
    for (const dialog of doc.querySelectorAll('[role="dialog"], [role="alertdialog"], dialog')) {
      const heading = dialog.querySelector("h1, h2, h3");
      if (heading && /^(your application was sent|application sent|application submitted)\b/i.test(oneLine(heading))) {
        return { kind: "confirmation", label: "Application sent" };
      }
    }
    return null;
  }

  // extension/src/sites/linkedin/tracker.js
  var PILL = /^(Saved|In Progress|Applied|Interview|Archived)(?:\s*·\s*\d+)?$/;
  var OLD_VIEW = "[data-view-name^='opportunity-tracker']";
  var OLD_APPLIED = '[data-view-name="opportunity-tracker-applied-stage"]';
  var OLD_APPLIED_PILL = '[data-view-name="opportunity-tracker-click-applied"][aria-checked="true"]';
  function trackerPills(doc) {
    const out = [];
    for (const label of doc.querySelectorAll("label")) {
      const m = PILL.exec(oneLine(label));
      if (!m) continue;
      const input = label.htmlFor && doc.getElementById(label.htmlFor) || label.querySelector("input");
      out.push({ view: m[1], ticked: !!(input && input.checked) });
    }
    return out;
  }
  function isTracker(doc) {
    if (doc.querySelector(OLD_VIEW)) return true;
    return new Set(trackerPills(doc).map((p) => p.view)).size >= 2;
  }
  function isAppliedView(doc) {
    if (doc.querySelector(OLD_APPLIED) || doc.querySelector(OLD_APPLIED_PILL)) return true;
    return trackerPills(doc).some((p) => p.view === "Applied" && p.ticked);
  }

  // extension/src/sites/linkedin/applied.js
  var CARD_LINK = 'a[href*="/jobs/view/"]';
  var AGE_LINE = /^Applied\s+(.+)$/i;
  var POSTED_LINE = /^\(?Posted\b/i;
  var CLOSED_LINE = /^\(?No longer accepting applications\)?$/i;
  var MAX_ENTRIES = 500;
  function appliedOnFromLabel(label) {
    const m = AGE_LINE.exec(String(label || "").trim());
    if (!m) return "";
    const days = /^(\d{1,3})d ago$/i.exec(m[1].trim());
    if (days) return days[1] + " days ago";
    return m[1].trim();
  }
  function companyAndPlace(line) {
    const text2 = String(line || "").trim();
    const at = text2.lastIndexOf(" · ");
    if (at < 0) return { employer: text2, location: "" };
    const place = text2.slice(at + 3).replace(/\s*\((?:on-site|hybrid|remote)\)\s*$/i, "").trim();
    return { employer: text2.slice(0, at).trim(), location: place };
  }
  function statusOf(link) {
    const holder = link.parentElement;
    if (holder) {
      for (const p of holder.querySelectorAll("p")) {
        if (link.contains(p)) continue;
        const text2 = oneLine(p);
        if (text2) return text2;
      }
    }
    return "Applied";
  }
  function entryFor(link) {
    const id = jobIdFromUrl(link.getAttribute("href") || "");
    if (!id) return null;
    const lines2 = [...link.querySelectorAll("p")].map(oneLine).filter(Boolean);
    const plain = lines2.filter((t) => !AGE_LINE.test(t) && !POSTED_LINE.test(t) && !CLOSED_LINE.test(t));
    const title = plain[0] || "";
    if (!title) return null;
    const entry = { site_job_id: id, url: canonicalJobUrl(id), title };
    if (plain[1]) {
      const { employer, location } = companyAndPlace(plain[1]);
      if (employer) entry.employer = employer;
      if (location) entry.location = location;
    }
    const age = lines2.find((t) => AGE_LINE.test(t));
    const appliedOn3 = age ? appliedOnFromLabel(age) : "";
    if (appliedOn3) entry.applied_on = appliedOn3;
    entry.status_raw = statusOf(link);
    return entry;
  }
  function readLinkedInApplications(doc) {
    if (!isAppliedView(doc)) return [];
    const seen = /* @__PURE__ */ new Set();
    const out = [];
    for (const link of doc.querySelectorAll(CARD_LINK)) {
      const entry = entryFor(link);
      if (!entry || seen.has(entry.site_job_id)) continue;
      seen.add(entry.site_job_id);
      out.push(entry);
      if (out.length >= MAX_ENTRIES) break;
    }
    return out;
  }

  // extension/src/sites/linkedin/gates.js
  var GATE_PATH = /^\/(?:checkpoint|authwall|uas|login|signup|m\/login|m\/checkpoint|challenge|psettings\/security)(?:\/|$)/i;
  var GATE_TITLE = /^\s*(?:sign in|log in|join linkedin|linkedin login|sign up)\b|security (?:check|verification)|verify (?:your identity|it's you)|are you a human|quick security check|checkpoint/i;
  var GATE_HEADING = /quick security check|security verification|verify (?:your identity|it's you)|are you a human|prove you're not a robot|let's do a quick/i;
  var GATE_DOM = [
    "form.login__form",
    "form#join-form",
    ".authwall-join-form",
    "[data-test-id='authwall']",
    "[class*='authwall']",
    "input[name='session_key']",
    "input[name='session_password']",
    "#captcha-internal",
    "[id*='captcha-challenge']",
    "iframe[src*='checkpoint']",
    "form[action*='checkpoint']"
  ];
  function linkedInGateReason(doc) {
    const path = String(doc.location && doc.location.pathname || "");
    if (GATE_PATH.test(path)) return "a sign-in, checkpoint or auth wall address";
    const title = String(doc.title || "");
    if (GATE_TITLE.test(title)) return "a sign-in or security page title";
    for (const selector of GATE_DOM) {
      if (doc.querySelector(selector)) return "a sign-in, join or security form";
    }
    for (const h of doc.querySelectorAll("h1, h2")) {
      if (GATE_HEADING.test(oneLine(h))) return "a security check heading";
    }
    return "";
  }
  var DRAWN_TEXT = 400;
  function drawnButNotTheTracker(doc) {
    if (isTracker(doc)) return false;
    const main = doc.querySelector("main");
    return !!main && oneLine(main).length >= DRAWN_TEXT;
  }
  function linkedInChallenge(doc) {
    if (!doc || typeof doc.querySelector !== "function") return true;
    if (linkedInGateReason(doc)) return true;
    return drawnButNotTheTracker(doc);
  }

  // extension/src/sites/linkedin/job.js
  var WORKPLACE = { "on-site": "onsite", onsite: "onsite", hybrid: "hybrid", remote: "remote" };
  var JOB_TYPE = {
    "full-time": ["working_pattern", "full_time"],
    "part-time": ["working_pattern", "part_time"],
    contract: ["contract_type", "contract"],
    temporary: ["contract_type", "temporary"],
    internship: ["contract_type", "internship"]
  };
  var PERIOD = { hr: "hour", yr: "year", mo: "month", wk: "week", day: "day" };
  var SYMBOL = { "£": "GBP", $: "USD", "€": "EUR" };
  var MONEY_PART = String.raw`([£$€])?\s*([\d,]+(?:\.\d+)?)\s*([kK])?\s*([A-Z]{3})?\s*\/\s*(hr|yr|mo|wk|day)`;
  var MONEY = new RegExp("^" + MONEY_PART + String.raw`(?:\s*[-–]\s*` + MONEY_PART + ")?$");
  function href(doc) {
    return String(doc.location && doc.location.href || "");
  }
  function openJobId(doc) {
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
  function description(doc) {
    const heading = aboutHeading(doc);
    if (!heading) return "";
    for (const box of doc.querySelectorAll('[data-testid="expandable-text-box"]')) {
      if (heading.compareDocumentPosition(box) & 4) {
        const text2 = blockText(box);
        if (text2) return text2;
        break;
      }
    }
    let el = heading;
    while (el && el !== doc.body && oneLine(el).length <= 600) el = el.parentElement;
    return el && el !== doc.body ? blockText(el).replace(/^About the job\s*/, "") : "";
  }
  function titleOf(doc, id) {
    for (const link of doc.querySelectorAll('a[href*="/jobs/view/' + id + '"]')) {
      const holder = link.parentElement;
      if (holder && holder.tagName === "P") {
        const text2 = oneLine(link);
        if (text2) return text2;
      }
    }
    if (!/^\/jobs\/view\//.test(doc.location && doc.location.pathname || "")) return "";
    const parts = String(doc.title || "").replace(/^\(\d+\)\s*/, "").split(" | ");
    return parts.length >= 2 ? parts[0].trim() : "";
  }
  function employerOf(doc) {
    for (const a of doc.querySelectorAll('a[href*="/company/"]')) {
      const text2 = oneLine(a);
      if (text2) return text2;
    }
    const parts = String(doc.title || "").split(" | ");
    return parts.length >= 3 ? parts[parts.length - 2].trim() : "";
  }
  function metaParts(doc) {
    for (const p of doc.querySelectorAll("p")) {
      const text2 = oneLine(p);
      if (text2.includes("·") && /\bago\b|\bapplicants?\b/i.test(text2)) {
        return text2.split("·").map((s) => s.trim()).filter(Boolean);
      }
    }
    return [];
  }
  function postedFromLabel(label) {
    const text2 = String(label || "").trim();
    const days = /^(\d{1,3})\s+days?\s+ago$/i.exec(text2);
    if (days) return days[1] + " days ago";
    if (/^(today|yesterday)$/i.test(text2)) return text2.toLowerCase();
    return text2;
  }
  function salaryFrom(text2) {
    const m = MONEY.exec(String(text2 || "").trim());
    if (!m) return null;
    const figure = (n, k) => {
      const value = parseFloat(String(n).replace(/,/g, ""));
      return Number.isFinite(value) ? k ? value * 1e3 : value : NaN;
    };
    const low = figure(m[2], m[3]);
    const second = m[7] !== void 0;
    const high = second ? figure(m[7], m[8]) : low;
    const period = PERIOD[m[5]];
    const first = m[4] || SYMBOL[m[1]] || "";
    const last = second ? m[9] || SYMBOL[m[6]] || "" : "";
    const currency = first || last;
    if (!currency || first && last && first !== last) return null;
    if (!(low > 0) || !(high > 0) || low > high || !period) return null;
    if (second && PERIOD[m[10]] !== period) return null;
    return { salary_min: low, salary_max: high, salary_currency: currency, salary_period: period, salary_text: String(text2).trim() };
  }
  function chips(doc, id) {
    const out = [];
    for (const a of doc.querySelectorAll("a[href]")) {
      const h = a.getAttribute("href") || "";
      if (!h.includes(id)) continue;
      const text2 = oneLine(a);
      if (text2 && text2.length <= 60 && !a.getAttribute("aria-label")) out.push(text2);
    }
    return out;
  }
  function externalApplyUrl(doc) {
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
      }
    }
    return "";
  }
  function readLinkedInJob(doc) {
    const id = openJobId(doc);
    if (!id || !(aboutHeading(doc) || metaParts(doc).length)) return null;
    const title = titleOf(doc, id);
    if (!title) return null;
    const job = {
      site: "linkedin",
      site_job_id: id,
      url: canonicalJobUrl(id),
      title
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

  // extension/src/sites/linkedin/index.js
  var legacyObserver = false;
  function readJob(document) {
    return readLinkedInJob(document);
  }
  function findApplyControl(target) {
    return findLinkedInApplyControl(target);
  }
  function detectSubmitted(document) {
    return findLinkedInSubmitted(document);
  }
  function readApplications(document) {
    return readLinkedInApplications(document);
  }
  var applicationsPage = {
    url: "https://www.linkedin.com/jobs-tracker/?stage=applied",
    mode: "tab"
  };
  function challenge(document) {
    return linkedInChallenge(document);
  }

  // extension/src/sites/indeed/index.js
  var indeed_exports = {};
  __export(indeed_exports, {
    applicationsPage: () => applicationsPage2,
    challenge: () => challenge2,
    detectSubmitted: () => detectSubmitted3,
    findApplyControl: () => findApplyControl3,
    legacyObserver: () => legacyObserver2,
    readApplications: () => readApplications2,
    readJob: () => readJob2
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
  function tidy(text2) {
    return String(text2 == null ? "" : text2).replace(/\s+/g, " ").trim();
  }
  function amount(raw) {
    const n = Number(String(raw).replace(/,/g, ""));
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  function parsePay(text2) {
    const line = tidy(text2);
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
  function parseJobType(text2) {
    const line = tidy(text2);
    if (!line) return {};
    const tokens2 = line.split(",").map((t) => tidy(t)).filter(Boolean);
    const contract = /* @__PURE__ */ new Set();
    const pattern = /* @__PURE__ */ new Set();
    const shift = [];
    const schedule = [];
    for (const token of tokens2) {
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
  function parsePlace(text2) {
    const line = tidy(text2);
    if (!line) return {};
    const remote = /^remote(?:\s+in\s+(.+))?$/i.exec(line);
    if (remote) return { remote_mode: "remote", location: remote[1] ? tidy(remote[1]) : "", label: line };
    const hybrid = /^hybrid(?:\s+(?:work|working|remote))?(?:\s+in\s+(.+))?$/i.exec(line);
    if (hybrid) return { remote_mode: "hybrid", location: hybrid[1] ? tidy(hybrid[1]) : "", label: line };
    return { location: line };
  }
  function parsePosted(text2) {
    const line = tidy(text2);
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
    const salary2 = ld && ld.baseSalary;
    const value = salary2 && typeof salary2 === "object" ? salary2.value : null;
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
    if (salary2.currency === "GBP") out.salary_currency = "GBP";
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
  function idFromHref(href2, base) {
    if (!href2) return "";
    try {
      const q = new URL(href2, base).searchParams;
      const id = q.get("jk") || "";
      return ID_RE.test(id) ? id : "";
    } catch {
      return "";
    }
  }
  function norm(text2) {
    return tidy(text2).toLowerCase();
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
  function titleOf2(root) {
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
      for (const text2 of leafTexts(zone)) {
        const posted = parsePosted(text2);
        if (posted) return posted;
      }
    }
    return "";
  }
  function describe(el) {
    if (!el) return "";
    const lines2 = [];
    let current = "";
    const flush = () => {
      const line = current.replace(/[ \t ]+/g, " ").trim();
      if (line) lines2.push(line);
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
    return lines2.join("\n");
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
    const title = titleOf2(root);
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
    return advertId(document, root, loc, titleOf2(root));
  }

  // extension/src/sites/indeed/apply.js
  var APPLY_NAME2 = /^apply\b/i;
  var NOT_APPLY = /no longer accepting|applied\b/i;
  var APPLY_HOOKS2 = ["viewjob-indeed-apply", "viewjob-apply"];
  var APPLY_CONTEXT = '[data-testid="primary-apply-action"], [data-testid="job-header-actions"], #jobsearch-ViewjobPaneWrapper, .jobsearch-ViewJobLayout';
  var MAX_HOPS2 = 8;
  var clicked = "";
  function nameOf2(el) {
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
  function findApplyControl2(target) {
    let el = target && target.nodeType === 1 ? target : target && target.parentElement;
    for (let hops = 0; el && hops < MAX_HOPS2 && el.tagName !== "BODY"; hops += 1, el = el.parentElement) {
      if (!isControl(el)) continue;
      const name = nameOf2(el);
      if (!name || !APPLY_NAME2.test(name) || NOT_APPLY.test(name) || inertControl(el)) continue;
      const hooked = APPLY_HOOKS2.includes(el.getAttribute("data-testid") || "");
      const path = el.ownerDocument && el.ownerDocument.location && el.ownerDocument.location.pathname || "";
      if (!hooked && !el.closest(APPLY_CONTEXT) && !/^\/viewjob/.test(path)) continue;
      clicked = shownJobId(el.ownerDocument) || "";
      return el;
    }
    return null;
  }
  function detectSubmitted2(document) {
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
  var GATE_TITLE2 = /additional verification|verify (that )?you are (a )?human|verification required|just a moment|attention required|security check|access denied|are you a robot|captcha|checking your browser/i;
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
    if (GATE_TITLE2.test(tidy(document.title))) return true;
    if (document.querySelector(GATE_ELEMENTS)) return true;
    const body = document.body;
    if (body && GATE_TEXT.test(tidy(body.textContent).slice(0, 800))) return true;
    if (!body || !body.children.length && !tidy(body.textContent)) return false;
    return !document.querySelector(MY_JOBS_PAGE);
  }

  // extension/src/sites/indeed/index.js
  var legacyObserver2 = false;
  function readJob2(document) {
    return readIndeedJob(document);
  }
  function findApplyControl3(target) {
    return findApplyControl2(target);
  }
  function detectSubmitted3(document) {
    return detectSubmitted2(document);
  }
  function readApplications2(document) {
    return readApplicationEntries(document);
  }
  var applicationsPage2 = {
    url: "https://myjobs.indeed.com/applied",
    mode: "tab"
  };
  function challenge2(document) {
    return indeedChallenge(document);
  }

  // extension/src/sites/reed/index.js
  var reed_exports = {};
  __export(reed_exports, {
    applicationsPage: () => applicationsPage3,
    challenge: () => challenge4,
    detectSubmitted: () => detectSubmitted5,
    findApplyControl: () => findApplyControl5,
    legacyObserver: () => legacyObserver3,
    readApplications: () => readApplications4,
    readJob: () => readJob4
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
  function statusOf2(card) {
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
  function readApplications3(document) {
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
      const status = statusOf2(card);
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
  var PERIOD2 = {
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
  function amount2(value) {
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
    const low = amount2(field("minValue"));
    const high = amount2(field("maxValue"));
    const single2 = amount2(inner ? inner.value : base.value);
    const out = {};
    if (low !== null && high !== null) {
      if (low > high) return {};
      out.salary_min = low;
      out.salary_max = high;
    } else if (low !== null) {
      out.salary_min = low;
    } else if (high !== null) {
      out.salary_max = high;
    } else if (single2 !== null) {
      out.salary_min = single2;
      out.salary_max = single2;
    } else {
      return {};
    }
    const unit = typeof field("unitText") === "string" ? field("unitText") : "";
    const period = pick(tokens(unit.trim().replace(/^(?:per|a|an|each)\s+/i, "")), PERIOD2);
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
  function nameOf3(value) {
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
  function description2(document) {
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
  function readJob3(document) {
    const where = advertAddress(document);
    const title = text(titleElement(document));
    if (!where || !title) return null;
    const posting = jobPosting(document);
    const facts = postingFacts(posting);
    const by = postedBy(document);
    const job = { site: "reed", site_job_id: where.id, url: where.url, title };
    const employer = nameOf3(posting && posting.hiringOrganization) || by.employer;
    if (employer) job.employer = employer;
    const place = metadata(document, "job-metadata-location");
    if (place) job.location = place;
    const desc = description2(document);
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
  var APPLY_NAME3 = /^apply\b/i;
  var NOT_APPLY2 = /applied\b|no longer accepting|closed/i;
  var APPLY_FORM = '[data-qa="apply-job-modal"], [data-qa="about-you-modal"], [role="dialog"], [aria-modal="true"]';
  function nameOf4(el) {
    return (el.getAttribute("aria-label") || text(el)).trim();
  }
  function findApplyControl4(target) {
    let el = target && target.nodeType === 1 ? target : target && target.parentElement;
    for (let hops = 0; el && hops < 8; hops += 1, el = el.parentElement) {
      if (!el.getAttribute) continue;
      const role = el.getAttribute("role") || "";
      if (el.tagName !== "BUTTON" && el.tagName !== "A" && role !== "button") continue;
      const name = nameOf4(el);
      const marked = el.getAttribute("data-qa") === "apply-btn";
      if (!marked && !(APPLY_NAME3.test(name) && !NOT_APPLY2.test(name))) continue;
      if (marked && NOT_APPLY2.test(name)) continue;
      if (el.closest && el.closest(APPLY_FORM)) return null;
      return el;
    }
    return null;
  }
  function detectSubmitted4(document) {
    if (!document.querySelector('h1[data-qa="job-title"]')) return null;
    for (const badge of document.querySelectorAll('[data-qa="job-badges"] .badge')) {
      if (badge.closest('[data-qa="similar-jobs-container"]')) continue;
      if (/^applied$/i.test(text(badge))) return { kind: "applied_badge", label: "Applied" };
    }
    const line = document.querySelector('[class*="job-applied-card_appliedText"]');
    if (line && /^you applied for this job/i.test(text(line))) return { kind: "applied_badge", label: "Applied" };
    return null;
  }
  var GATE_TITLE3 = /just a moment|access denied|attention required|verify you are|are you a robot|security check|unusual traffic|pardon our interruption|sign in|log in/i;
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
  function challenge3(document) {
    if (!document || !document.querySelector) return true;
    const title = text(document.querySelector("title"));
    if (GATE_TITLE3.test(title)) return true;
    if (GATE_MARKS.some((selector) => document.querySelector(selector))) return true;
    const body = document.body ? text(document.body) : "";
    if (body.length < 3e3 && GATE_BODY.test(body)) return true;
    const drawnElsewhere = !!document.querySelector("main, h1, form");
    return drawnElsewhere && !document.querySelector('[class*="applications_container"], #sort-by-applications');
  }

  // extension/src/sites/reed/index.js
  var legacyObserver3 = false;
  function readJob4(document) {
    return readJob3(document);
  }
  function findApplyControl5(target) {
    return findApplyControl4(target);
  }
  function detectSubmitted5(document) {
    return detectSubmitted4(document);
  }
  function readApplications4(document) {
    return readApplications3(document);
  }
  var applicationsPage3 = {
    url: "https://www.reed.co.uk/account/jobs/applications",
    mode: "tab"
  };
  function challenge4(document) {
    return challenge3(document);
  }

  // extension/src/sites/civil_service/index.js
  var civil_service_exports = {};
  __export(civil_service_exports, {
    applicationsPage: () => applicationsPage4,
    challenge: () => challenge5,
    detectSubmitted: () => detectSubmitted6,
    findApplyControl: () => findApplyControl6,
    legacyObserver: () => legacyObserver4,
    readApplications: () => readApplications5,
    readJob: () => readJob5
  });

  // extension/src/sites/civil_service/text.js
  var BLOCK = /* @__PURE__ */ new Set([
    "P",
    "DIV",
    "LI",
    "UL",
    "OL",
    "BR",
    "TR",
    "TD",
    "TH",
    "H1",
    "H2",
    "H3",
    "H4",
    "H5",
    "H6",
    "TABLE",
    "SECTION",
    "ARTICLE",
    "DT",
    "DD",
    "DL",
    "HEADER",
    "FOOTER",
    "MAIN",
    "ASIDE",
    "FORM",
    "FIELDSET",
    "LEGEND",
    "THEAD",
    "TBODY"
  ]);
  var SKIP = /* @__PURE__ */ new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "SVG", "IFRAME"]);
  var FIELD_TAGS = /* @__PURE__ */ new Set(["TEXTAREA", "SELECT", "OPTION", "OPTGROUP", "INPUT", "OUTPUT", "BUTTON"]);
  var BLOCK_SELECTOR = "p, div, li, ul, ol, table, tr, dl, h1, h2, h3, h4, h5, h6, section, article, form";
  var isEditable = (n) => n.hasAttribute("contenteditable") && String(n.getAttribute("contenteditable")).trim().toLowerCase() !== "false";
  var FIELD_SELECTOR = 'textarea, select, option, optgroup, input, output, button, [contenteditable]:not([contenteditable="false"])';
  var isField = (n) => !!n && n.nodeType === 1 && (FIELD_TAGS.has(n.tagName.toUpperCase()) || isEditable(n));
  function tidy2(value) {
    return String(value == null ? "" : value).replace(/[ ​\s]+/g, " ").trim();
  }
  function wordsOf(node, asControl) {
    const out = [];
    (function walk(n) {
      if (n.nodeType === 3) {
        out.push(n.nodeValue);
        return;
      }
      if (n.nodeType !== 1) return;
      const tag = n.tagName.toUpperCase();
      const caption2 = asControl && tag === "BUTTON";
      if (SKIP.has(tag) || isField(n) && !caption2) return;
      if (n.hasAttribute("hidden") || n.getAttribute("aria-hidden") === "true") return;
      const block = BLOCK.has(tag);
      if (block) out.push(" ");
      for (const child of n.childNodes) walk(child);
      if (block) out.push(" ");
    })(node);
    return tidy2(out.join(""));
  }
  function textOf(node) {
    return node ? wordsOf(node, false) : "";
  }
  function captionOf(control) {
    return control ? wordsOf(control, true) : "";
  }
  function labelKey(text2) {
    return tidy2(text2).toLowerCase().replace(/[‘’]/g, "'").replace(/\s*[:：]\s*$/, "").replace(/\s+/g, " ");
  }
  function listLines(el) {
    if (isField(el)) return [];
    const items = Array.from(el.querySelectorAll("li")).filter((li) => !li.querySelector("li") && !(li.parentElement && li.parentElement.closest(FIELD_SELECTOR))).map(textOf).filter(Boolean);
    if (items.length) return items;
    const parts = [[]];
    (function walk(n) {
      for (const c of n.childNodes) {
        if (c.nodeType === 1 && isField(c)) continue;
        if (c.nodeType === 1 && c.tagName.toUpperCase() === "BR") parts.push([]);
        else if (c.nodeType === 1 && /^(P|DIV)$/i.test(c.tagName)) {
          parts.push([]);
          walk(c);
          parts.push([]);
        } else parts[parts.length - 1].push(c.nodeType === 1 ? textOf(c) : c.nodeValue);
      }
    })(el);
    return parts.map((p) => tidy2(p.join(" "))).filter(Boolean);
  }
  var LABEL_TAGS = "th, td, dt, li, p, div, span, strong, b, label, h2, h3, h4, h5, h6, summary, legend";
  function collectLabelled(root, wanted) {
    const found = /* @__PURE__ */ new Map();
    const put = (key, valueEl, valueText) => {
      if (found.has(key)) return;
      const value = valueEl ? textOf(valueEl) : tidy2(valueText);
      if (!value) return;
      found.set(key, { value, lines: valueEl ? listLines(valueEl) : [value] });
    };
    for (const tr of root.querySelectorAll("tr")) {
      const cells = Array.from(tr.children).filter((c) => /^(TH|TD)$/i.test(c.tagName));
      if (cells.length < 2) continue;
      const key = labelKey(textOf(cells[0]));
      if (wanted.has(key)) put(key, cells[1]);
    }
    for (const dt of root.querySelectorAll("dt")) {
      const key = labelKey(textOf(dt));
      if (!wanted.has(key)) continue;
      let n = dt.nextElementSibling;
      while (n && !/^(DD|DT)$/i.test(n.tagName)) n = n.nextElementSibling;
      if (n && n.tagName.toUpperCase() === "DD") put(key, n);
    }
    for (const el of root.querySelectorAll(LABEL_TAGS)) {
      const text2 = textOf(el);
      if (!text2 || text2.length > 600) continue;
      const key = labelKey(text2);
      if (wanted.has(key)) {
        const next = el.nextElementSibling;
        if (next && !wanted.has(labelKey(textOf(next)))) put(key, next);
        continue;
      }
      const m = /^([^:]{2,40}):\s*(\S.*)$/.exec(text2);
      if (m && wanted.has(labelKey(m[1])) && !el.querySelector(BLOCK_SELECTOR)) put(labelKey(m[1]), null, m[2]);
    }
    return found;
  }
  function sectionOf(root, keys) {
    const head = Array.from(root.querySelectorAll("h2, h3, h4, h5, h6")).find((h) => keys.has(labelKey(captionOf(h))));
    if (!head) return null;
    const rank = Number(head.tagName.slice(1));
    const nodes = [];
    for (let n = head.nextElementSibling; n; n = n.nextElementSibling) {
      if (/^H[1-6]$/i.test(n.tagName) && Number(n.tagName.slice(1)) <= rank) break;
      nodes.push(n);
    }
    const lines2 = nodes.flatMap((n) => listLines(n));
    if (!lines2.length) return null;
    return { heading: captionOf(head), text: lines2.join("\n"), lines: lines2 };
  }

  // extension/src/sites/civil_service/dates.js
  var MONTHS2 = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  var NAMED = /(\d{1,2})(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?,?\s+(\d{4})/;
  var NUMERIC = /\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/;
  var ISO = /\b(\d{4})-(\d{2})-(\d{2})\b/;
  var two = (n) => String(n).padStart(2, "0");
  function timeIn(text2) {
    const m = /\b(\d{1,2}):(\d{2})\s*(am|pm)?\b/.exec(text2) || /\b(\d{1,2})()\s*(am|pm)\b/.exec(text2);
    if (!m) return null;
    let h = Number(m[1]);
    const min = m[2] === "" ? 0 : Number(m[2]);
    if (m[3]) {
      if (h < 1 || h > 12) return null;
      h = h % 12 + (m[3] === "pm" ? 12 : 0);
    }
    if (h > 23 || min > 59) return null;
    return two(h) + ":" + two(min);
  }
  function parseDate(text2) {
    const t = tidy2(text2).toLowerCase();
    let y;
    let mo;
    let d;
    let m = NAMED.exec(t);
    if (m) {
      d = Number(m[1]);
      mo = MONTHS2.indexOf(m[2].slice(0, 3));
      y = Number(m[3]);
    } else if (m = NUMERIC.exec(t)) {
      d = Number(m[1]);
      mo = Number(m[2]) - 1;
      y = Number(m[3]);
    } else if (m = ISO.exec(t)) {
      y = Number(m[1]);
      mo = Number(m[2]) - 1;
      d = Number(m[3]);
    } else return null;
    const probe = new Date(Date.UTC(y, mo, d));
    if (mo < 0 || y < 2e3 || y > 2100 || probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo || probe.getUTCDate() !== d) return null;
    const date = `${y}-${two(mo + 1)}-${two(d)}`;
    const time = timeIn(t.replace(m[0], " "));
    return { date, iso: time ? `${date}T${time}:00` : date };
  }
  function parseSalary(text2) {
    const t = tidy2(text2);
    const out = {};
    const amounts = [];
    const re = /£\s?(\d[\d,]*(?:\.\d{1,2})?)\s*(k\b)?/gi;
    let m;
    while (m = re.exec(t)) {
      const v = Number(m[1].replace(/,/g, "")) * (m[2] ? 1e3 : 1);
      if (Number.isFinite(v) && v > 0 && v <= 1e7) amounts.push({ v, start: m.index, end: re.lastIndex });
    }
    if (amounts.length) out.currency = "GBP";
    if (amounts.length === 1) {
      out.min = amounts[0].v;
      out.max = amounts[0].v;
    } else if (amounts.length === 2) {
      const between = t.slice(amounts[0].end, amounts[1].start);
      if (/^\s*(-|–|—|to)\s*$/i.test(between)) {
        out.min = Math.min(amounts[0].v, amounts[1].v);
        out.max = Math.max(amounts[0].v, amounts[1].v);
      }
    }
    const periods = /* @__PURE__ */ new Set();
    if (/\b(per hour|an hour|hourly)\b/i.test(t)) periods.add("hour");
    if (/\b(per day|a day|daily)\b/i.test(t)) periods.add("day");
    if (/\b(per week|a week|weekly)\b/i.test(t)) periods.add("week");
    if (/\b(per month|a month|monthly)\b/i.test(t)) periods.add("month");
    if (/\b(per year|a year|annually|per annum|p\.?a\.?)\b/i.test(t)) periods.add("year");
    if (periods.size === 1 && out.min !== void 0) out.period = [...periods][0];
    return out;
  }

  // extension/src/sites/civil_service/markers.js
  function isQuickCheck(doc) {
    if (!doc || !doc.documentElement) return false;
    if (/quick check needed/i.test(tidy2(doc.title || ""))) return true;
    if (doc.querySelector("form#captcha-form, altcha-widget, .altcha, .altcha-label")) return true;
    const h1 = doc.querySelector("h1");
    if (h1 && /^quick check( needed)?$/i.test(textOf(h1))) return true;
    return false;
  }
  function isSignIn(doc) {
    if (!doc || !doc.documentElement) return false;
    if (doc.querySelector('input[type="password"]')) return true;
    const head = tidy2(doc.title || "") + " " + textOf(doc.querySelector("h1"));
    return /^\s*(sign in|log in|login)\b/i.test(head) && !!doc.querySelector("form");
  }
  function isRefusal(doc) {
    if (!doc || !doc.body) return false;
    const head = tidy2(doc.title || "") + " " + textOf(doc.querySelector("h1"));
    const says = /access denied|forbidden|too many requests|service unavailable|temporarily unavailable|something went wrong|session (has )?(expired|timed out)|maintenance/i;
    return says.test(head) && textOf(doc.body).length < 1500;
  }
  function challenge5(doc) {
    if (!doc) return true;
    return isQuickCheck(doc) || isSignIn(doc) || isRefusal(doc);
  }

  // extension/src/sites/civil_service/apply.js
  var APPLY_LABEL = /^(apply( now| online| for (this|the) (job|vacancy|role|post|position))?|apply (at|on|via|through) (the )?advertiser'?s? (site|website))$/;
  var CONTROL = 'a, button, input[type="submit"], input[type="button"], [role="button"]';
  var CAPTION_INPUTS = /* @__PURE__ */ new Set(["submit", "button", "image", "reset"]);
  var FIELDS2 = 'textarea, select, input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="image"]):not([type="reset"])';
  function caption(el) {
    if (el.tagName.toUpperCase() === "INPUT") {
      const type = (el.getAttribute("type") || "").toLowerCase();
      return CAPTION_INPUTS.has(type) ? el.getAttribute("value") || el.getAttribute("alt") || "" : "";
    }
    return captionOf(el) || el.getAttribute("aria-label") || el.getAttribute("title") || "";
  }
  var normal = (text2) => tidy2(text2).toLowerCase().replace(/[‘’]/g, "'").replace(/[.!]+$/, "");
  function findApplyControl6(target) {
    if (!target || typeof target.closest !== "function") return null;
    const el = target.closest(CONTROL);
    if (!el || !APPLY_LABEL.test(normal(caption(el)))) return null;
    const form = el.closest("form");
    if (form && form.querySelector(FIELDS2)) return null;
    return el;
  }
  function externalApplyUrl2(doc) {
    const here = doc.location ? doc.location.hostname : "";
    for (const a of doc.querySelectorAll("a[href]")) {
      if (!APPLY_LABEL.test(normal(caption(a)))) continue;
      try {
        const u = new URL(a.getAttribute("href"), doc.location ? doc.location.href : void 0);
        if (/^https?:$/.test(u.protocol) && u.hostname && u.hostname !== here) return u.href;
      } catch {
      }
    }
    return null;
  }
  var CONFIRMATION = [
    /^(your )?application (has been |was )?(submitted|received|sent)\b/i,
    /^thank you for (applying|your application)\b/i,
    /^application (complete|completed)\b/i
  ];
  var APPLIED_BADGE = [/^you(?:'ve| have) (?:already )?applied (?:for|to) this (job|vacancy|role|post)\b/i, /^application submitted$/i];
  function detectSubmitted6(doc) {
    if (!doc || !doc.body) return null;
    const nodes = doc.querySelectorAll('h1, h2, h3, [role="status"], [role="alert"], .govuk-panel__title, .confirmation, .panel-title');
    for (const node of nodes) {
      const label = textOf(node);
      if (!label || label.length > 120) continue;
      const text2 = label.replace(/[‘’]/g, "'");
      if (CONFIRMATION.some((re) => re.test(text2))) return { kind: "confirmation", label };
      if (APPLIED_BADGE.some((re) => re.test(text2))) return { kind: "applied_badge", label };
    }
    return null;
  }

  // extension/src/sites/civil_service/ids.js
  var ORIGIN3 = "https://www.civilservicejobs.service.gov.uk";
  var CODE = /^\d{3,12}$/;
  function jcodeFromHref(href2, base) {
    try {
      const value = new URL(String(href2 || ""), base || ORIGIN3 + "/").searchParams.get("jcode");
      return value && CODE.test(value) ? value : "";
    } catch {
      return "";
    }
  }
  function advertUrl(code) {
    return ORIGIN3 + "/csr/jobs.cgi?jcode=" + code;
  }

  // extension/src/sites/civil_service/job.js
  var FACTS = {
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
    hours: ["hours per week", "weekly hours", "working hours", "contracted hours"]
  };
  var WANTED = new Set(Object.values(FACTS).flat());
  var SECTIONS = {
    summary: /* @__PURE__ */ new Set(["summary", "job summary", "about the job"]),
    description: /* @__PURE__ */ new Set(["job description", "description"]),
    person: /* @__PURE__ */ new Set(["person specification", "who we're looking for"]),
    benefits: /* @__PURE__ */ new Set(["benefits", "benefits and rewards"])
  };
  var CONTRACT2 = [
    [/^permanent$/, "permanent"],
    [/^fixed[ -]?term( appointment)?$/, "fixed_term"],
    [/^temporary$/, "temporary"],
    [/^(loan|secondment)$/, "other"],
    [/^apprenticeship$/, "apprenticeship"],
    [/^internship$/, "internship"],
    [/^placement$/, "placement"],
    [/^graduate$/, "graduate"]
  ];
  var PATTERN2 = [
    [/^full[ -]?time$/, "full_time"],
    [/^part[ -]?time$/, "part_time"],
    [/^job[ -]?share$/, "job_share"],
    [/^flexible( working)?$/, "flexible"],
    [/^term[ -]?time$/, "term_time"],
    [/^shifts?$/, "shift"]
  ];
  var DESCRIPTION_LIMIT = 4e4;
  function single(text2, table) {
    const parts = [...new Set(tidy2(text2).toLowerCase().split(/\s*(?:,|;|\/|\band\b|\bor\b)\s*/).filter(Boolean))];
    if (parts.length !== 1) return void 0;
    const hit = table.find(([re]) => re.test(parts[0]));
    return hit ? hit[1] : void 0;
  }
  function jcodeOf(doc) {
    const base = doc.location ? doc.location.href : void 0;
    let id = jcodeFromHref(base, base);
    if (id) return id;
    const canonical = doc.querySelector('link[rel="canonical"]');
    if (canonical) id = jcodeFromHref(canonical.getAttribute("href"), base);
    if (id) return id;
    const ids = /* @__PURE__ */ new Set();
    for (const a of doc.querySelectorAll('a[href*="jcode="]')) {
      const code = jcodeFromHref(a.getAttribute("href"), base);
      if (code) ids.add(code);
    }
    return ids.size === 1 ? [...ids][0] : "";
  }
  var lines = (section, max) => {
    if (!section || !section.lines.length || section.lines.length > 40) return void 0;
    return section.lines.every((l) => l.length <= max) ? section.lines : void 0;
  };
  function readJob5(doc) {
    if (!doc || !doc.body || challenge5(doc)) return null;
    const id = jcodeOf(doc);
    if (!id) return null;
    const title = Array.from(doc.querySelectorAll("h1")).map(textOf).find((t) => t && !/^civil service jobs$/i.test(t));
    if (!title) return null;
    const found = collectLabelled(doc, WANTED);
    const pick2 = (name) => FACTS[name].map((l) => found.get(l)).find(Boolean) || null;
    const text2 = (name) => pick2(name) ? pick2(name).value : "";
    const sections = Object.fromEntries(Object.entries(SECTIONS).map(([k, keys]) => [k, sectionOf(doc, keys)]));
    const stated = Object.keys(FACTS).filter((k) => pick2(k)).length;
    if (stated < 2 && !sections.description) return null;
    const job = { site: "civil_service", site_job_id: id, url: advertUrl(id), title: title.slice(0, 500) };
    const dept = text2("department");
    const area = text2("business");
    if (dept && dept.length <= 300) job.employer = dept;
    const department = area || dept;
    if (department && department.length <= 200) job.department = department;
    const place = pick2("location");
    if (place) {
      const where = place.lines.length > 1 ? place.lines.join("; ") : place.value;
      if (where.length <= 300) job.location = where;
    }
    const pay = text2("salary");
    if (pay) {
      const s = parseSalary(pay);
      if (pay.length <= 200) job.salary_text = pay;
      if (s.min !== void 0) Object.assign(job, { salary_min: s.min, salary_max: s.max });
      if (s.currency) job.salary_currency = s.currency;
      if (s.period) job.salary_period = s.period;
    }
    for (const [key, name, max] of [["grade", "grade", 100], ["role_type", "role", 100], ["site_reference", "reference", 120]]) {
      const v = text2(name);
      if (v && v.length <= max) job[key] = v;
    }
    const contract = single(text2("contract"), CONTRACT2);
    if (contract) job.contract_type = contract;
    const pattern = single(text2("pattern"), PATTERN2);
    if (pattern) job.working_pattern = pattern;
    const hours = /^(\d{1,3}(?:\.\d{1,2})?)(?:\s*hours?(?:\s*(?:a|per)\s*week)?)?$/i.exec(text2("hours"));
    if (hours && Number(hours[1]) > 0 && Number(hours[1]) <= 100) job.hours_per_week = Number(hours[1]);
    const vacancies = /^(\d{1,4})(?:\s*(?:jobs?|posts?|vacancies))?$/i.exec(text2("jobs"));
    if (vacancies && Number(vacancies[1]) >= 1) job.vacancies = Number(vacancies[1]);
    const closing = text2("closing");
    if (closing) {
      const when = parseDate(closing);
      if (when) job.closing_at = when.iso;
      else if (closing.length <= 80) job.closing_at = closing;
    }
    const blocks = [["summary"], ["description"], ["person"], ["benefits"]].map(([k]) => sections[k]).filter(Boolean).map((s) => s.heading + "\n" + s.text);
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
    keep("job_reference", text2("reference"));
    keep("contract_type_label", text2("contract"));
    keep("working_pattern_label", text2("pattern"));
    keep("number_of_jobs", text2("jobs"));
    keep("location_label", place ? place.lines.join("; ") : "");
    keep("business_area", area && dept ? area : "");
    if (Object.keys(details).length) job.details = details;
    const apply = externalApplyUrl2(doc);
    if (apply && apply.length <= 2e3) job.apply_url = apply;
    return job;
  }

  // extension/src/sites/civil_service/applications.js
  var COLUMNS = [
    ["title", /^(job|vacancy|post|role|position)( title| name)?$|^title$|^application$/],
    ["employer", /^(department|organisation|employer)$/],
    ["applied_on", /^((date )?(applied|submitted)( on)?|application (date|submitted)|submitted)$/],
    ["status_raw", /^(application )?(status|progress|stage|outcome)$/]
  ];
  var CARD_LABELS = {
    status_raw: ["status", "application status", "progress", "outcome"],
    employer: ["department", "organisation", "employer"],
    applied_on: ["applied on", "date applied", "submitted", "date submitted", "application submitted", "submitted on"]
  };
  var CARD_WANTED = new Set(Object.values(CARD_LABELS).flat());
  var MAX_ENTRIES2 = 500;
  var appliedOn2 = (raw) => {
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
    const on = parts.applied_on ? appliedOn2(parts.applied_on) : "";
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
        const head = labelKey(captionOf(cell));
        for (const [name, re] of COLUMNS) if (col[name] === void 0 && re.test(head)) col[name] = i;
      });
      if (col.title === void 0 || col.status_raw === void 0) continue;
      for (const row of rows) {
        if (row === headRow) continue;
        const cells = Array.from(row.children).filter((c) => /^(TD|TH)$/i.test(c.tagName));
        if (cells.length <= Math.max(col.title, col.status_raw)) continue;
        const link = cells[col.title].querySelector("a[href]");
        const cell = (name) => col[name] === void 0 || !cells[col[name]] ? "" : textOf(cells[col[name]]);
        const e = build({
          id: jcodeFromHref(link ? link.getAttribute("href") : ""),
          title: link ? textOf(link) : cell("title"),
          employer: cell("employer"),
          applied_on: cell("applied_on"),
          status_raw: cell("status_raw")
        });
        if (e) entries.push(e);
      }
    }
    return entries;
  }
  function fromCards(doc, skip) {
    const entries = [];
    const seen = /* @__PURE__ */ new Set();
    for (const a of doc.querySelectorAll('a[href*="jcode="]')) {
      const id = jcodeFromHref(a.getAttribute("href"));
      if (!id || seen.has(id) || skip.has(id) || a.closest("table")) continue;
      for (let card = a.parentElement; card && card !== doc.body; card = card.parentElement) {
        const codes = new Set(Array.from(card.querySelectorAll('a[href*="jcode="]')).map((x) => jcodeFromHref(x.getAttribute("href"))));
        if (codes.size > 1) break;
        const found = collectLabelled(card, CARD_WANTED);
        const get = (name) => CARD_LABELS[name].map((l) => found.get(l)).find(Boolean);
        if (!get("status_raw")) continue;
        const pick2 = (name) => get(name) ? get(name).value : "";
        const e = build({ id, title: textOf(a), employer: pick2("employer"), applied_on: pick2("applied_on"), status_raw: pick2("status_raw") });
        if (e) {
          entries.push(e);
          seen.add(id);
        }
        break;
      }
    }
    return entries;
  }
  function readEntries(doc) {
    if (!doc || !doc.body || challenge5(doc)) return [];
    const tabled = fromTables(doc);
    const done = new Set(tabled.map((e) => e.site_job_id).filter(Boolean));
    const all = [...tabled, ...fromCards(doc, done)];
    const keys = /* @__PURE__ */ new Set();
    return all.filter((e) => {
      const key = e.site_job_id || "t:" + tidy2(e.title).toLowerCase();
      if (keys.has(key)) return false;
      keys.add(key);
      return true;
    }).slice(0, MAX_ENTRIES2);
  }

  // extension/src/sites/civil_service/index.js
  var legacyObserver4 = false;
  var applicationsPage4 = {
    url: "https://www.civilservicejobs.service.gov.uk/csr/login.cgi",
    mode: "fetch"
  };
  function readApplications5(document) {
    return readEntries(document);
  }

  // extension/src/sites/index.js
  function parseUrl(url) {
    try {
      return url instanceof URL ? url : new URL(String(url));
    } catch {
      return null;
    }
  }
  function hostIs(u, domain) {
    return u.hostname === domain || u.hostname.endsWith("." + domain);
  }
  function linkedinJobPage(url) {
    const u = parseUrl(url);
    if (!u || u.hostname !== "www.linkedin.com") return false;
    if (u.pathname.startsWith("/jobs/view/")) return true;
    return u.pathname.startsWith("/jobs/") && u.searchParams.has("currentJobId");
  }
  function indeedJobPage(url) {
    const u = parseUrl(url);
    if (!u || !hostIs(u, "indeed.com")) return false;
    return u.pathname.startsWith("/viewjob") || u.searchParams.has("jk") || u.searchParams.has("vjk");
  }
  function reedJobPage(url) {
    const u = parseUrl(url);
    if (!u || u.hostname !== "www.reed.co.uk") return false;
    return /^\/jobs\/[^/]+\/\d+/.test(u.pathname);
  }
  function civilServiceJobPage(url) {
    const u = parseUrl(url);
    if (!u || u.hostname !== "www.civilservicejobs.service.gov.uk") return false;
    return u.pathname.startsWith("/csr/jobs.cgi") && u.searchParams.has("jcode");
  }
  var YN_SITES = [
    {
      id: "linkedin",
      label: "LinkedIn",
      hosts: ["https://www.linkedin.com/*"],
      jobPage: linkedinJobPage,
      applicationsPage,
      module: linkedin_exports
    },
    {
      id: "indeed",
      label: "Indeed",
      hosts: ["https://*.indeed.com/*", "https://uk.indeed.com/*"],
      jobPage: indeedJobPage,
      applicationsPage: applicationsPage2,
      module: indeed_exports
    },
    {
      id: "reed",
      label: "Reed",
      hosts: ["https://www.reed.co.uk/*"],
      jobPage: reedJobPage,
      applicationsPage: applicationsPage3,
      module: reed_exports
    },
    {
      id: "civil_service",
      label: "Civil Service Jobs",
      hosts: ["https://www.civilservicejobs.service.gov.uk/*"],
      jobPage: civilServiceJobPage,
      applicationsPage: applicationsPage4,
      module: civil_service_exports
    }
  ];
  function ynSiteById(id) {
    return YN_SITES.find((s) => s.id === id) || null;
  }
  function ynSiteMethod(id) {
    return "extension-" + String(id).replace(/_/g, "");
  }
  function ynMatchesPattern(pattern, url) {
    const u = parseUrl(url);
    const m = /^(\*|https?):\/\/([^/]*)(\/.*)$/.exec(String(pattern));
    if (!u || !m) return false;
    const scheme = u.protocol.slice(0, -1);
    if (m[1] === "*" ? scheme !== "http" && scheme !== "https" : m[1] !== scheme) return false;
    const host = m[2];
    if (host.startsWith("*.")) {
      if (!hostIs(u, host.slice(2))) return false;
    } else if (host !== "*" && u.hostname !== host) {
      return false;
    }
    const path = m[3].replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
    return new RegExp("^" + path + "$").test(u.pathname + u.search);
  }
  var YN_READ_TAB_HASH = "#yn-daily-read";
  function ynSiteSamePage(url, pageUrl) {
    const a = parseUrl(url);
    const b = parseUrl(pageUrl);
    if (!a || !b || a.origin !== b.origin) return false;
    if (a.pathname.replace(/\/+$/, "") !== b.pathname.replace(/\/+$/, "")) return false;
    for (const [k, v] of b.searchParams) {
      if (a.searchParams.get(k) !== v) return false;
    }
    return true;
  }
  function ynSiteForUrl(url) {
    return YN_SITES.find((s) => s.hosts.some((p) => ynMatchesPattern(p, url))) || null;
  }
  function ynSiteForJobUrl(url) {
    const site = ynSiteForUrl(url);
    return site && site.jobPage(url) ? site : null;
  }
  globalThis.YN_SITES = YN_SITES;
  globalThis.ynSiteById = ynSiteById;
  globalThis.ynSiteMethod = ynSiteMethod;
  globalThis.ynMatchesPattern = ynMatchesPattern;
  globalThis.ynSiteForUrl = ynSiteForUrl;
  globalThis.ynSiteForJobUrl = ynSiteForJobUrl;
  globalThis.YN_READ_TAB_HASH = YN_READ_TAB_HASH;
  globalThis.ynSiteSamePage = ynSiteSamePage;
})();
if (typeof window !== "undefined") {
  window.YN_SITES = globalThis.YN_SITES;
  window.ynSiteById = globalThis.ynSiteById;
  window.ynSiteMethod = globalThis.ynSiteMethod;
  window.ynMatchesPattern = globalThis.ynMatchesPattern;
  window.ynSiteForUrl = globalThis.ynSiteForUrl;
  window.ynSiteForJobUrl = globalThis.ynSiteForJobUrl;
  window.YN_READ_TAB_HASH = globalThis.YN_READ_TAB_HASH;
  window.ynSiteSamePage = globalThis.ynSiteSamePage;
}
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    YN_SITES: globalThis.YN_SITES,
    ynSiteById: globalThis.ynSiteById,
    ynSiteMethod: globalThis.ynSiteMethod,
    ynMatchesPattern: globalThis.ynMatchesPattern,
    ynSiteForUrl: globalThis.ynSiteForUrl,
    ynSiteForJobUrl: globalThis.ynSiteForJobUrl,
    YN_READ_TAB_HASH: globalThis.YN_READ_TAB_HASH,
    ynSiteSamePage: globalThis.ynSiteSamePage,
  };
}
