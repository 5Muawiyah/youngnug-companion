(() => {
  var __defProp = Object.defineProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };

  // extension/src/sites/linkedin/index.js
  var index_exports = {};
  __export(index_exports, {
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
    const text = String(line || "").trim();
    const at = text.lastIndexOf(" · ");
    if (at < 0) return { employer: text, location: "" };
    const place = text.slice(at + 3).replace(/\s*\((?:on-site|hybrid|remote)\)\s*$/i, "").trim();
    return { employer: text.slice(0, at).trim(), location: place };
  }
  function statusOf(link) {
    const holder = link.parentElement;
    if (holder) {
      for (const p of holder.querySelectorAll("p")) {
        if (link.contains(p)) continue;
        const text = oneLine(p);
        if (text) return text;
      }
    }
    return "Applied";
  }
  function entryFor(link) {
    const id = jobIdFromUrl(link.getAttribute("href") || "");
    if (!id) return null;
    const lines = [...link.querySelectorAll("p")].map(oneLine).filter(Boolean);
    const plain = lines.filter((t) => !AGE_LINE.test(t) && !POSTED_LINE.test(t) && !CLOSED_LINE.test(t));
    const title = plain[0] || "";
    if (!title) return null;
    const entry = { site_job_id: id, url: canonicalJobUrl(id), title };
    if (plain[1]) {
      const { employer, location } = companyAndPlace(plain[1]);
      if (employer) entry.employer = employer;
      if (location) entry.location = location;
    }
    const age = lines.find((t) => AGE_LINE.test(t));
    const appliedOn = age ? appliedOnFromLabel(age) : "";
    if (appliedOn) entry.applied_on = appliedOn;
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
        const text = blockText(box);
        if (text) return text;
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
        const text = oneLine(link);
        if (text) return text;
      }
    }
    if (!/^\/jobs\/view\//.test(doc.location && doc.location.pathname || "")) return "";
    const parts = String(doc.title || "").replace(/^\(\d+\)\s*/, "").split(" | ");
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
  function metaParts(doc) {
    for (const p of doc.querySelectorAll("p")) {
      const text = oneLine(p);
      if (text.includes("·") && /\bago\b|\bapplicants?\b/i.test(text)) {
        return text.split("·").map((s) => s.trim()).filter(Boolean);
      }
    }
    return [];
  }
  function postedFromLabel(label) {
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
    return { salary_min: low, salary_max: high, salary_currency: currency, salary_period: period, salary_text: String(text).trim() };
  }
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

  // extension/src/sites/linkedin/content.js
  if (typeof globalThis.ynSiteStart === "function") {
    globalThis.ynSiteStart({ id: "linkedin", module: index_exports });
  }
})();
