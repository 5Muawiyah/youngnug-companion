(() => {
  var __defProp = Object.defineProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };

  // extension/src/sites/civil_service/index.js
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
  function tidy(value) {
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
    return tidy(out.join(""));
  }
  function textOf(node) {
    return node ? wordsOf(node, false) : "";
  }
  function captionOf(control) {
    return control ? wordsOf(control, true) : "";
  }
  function labelKey(text) {
    return tidy(text).toLowerCase().replace(/[‘’]/g, "'").replace(/\s*[:：]\s*$/, "").replace(/\s+/g, " ");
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
    return parts.map((p) => tidy(p.join(" "))).filter(Boolean);
  }
  var LABEL_TAGS = "th, td, dt, li, p, div, span, strong, b, label, h2, h3, h4, h5, h6, summary, legend";
  function collectLabelled(root, wanted) {
    const found = /* @__PURE__ */ new Map();
    const put = (key, valueEl, valueText) => {
      if (found.has(key)) return;
      const value = valueEl ? textOf(valueEl) : tidy(valueText);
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
      const text = textOf(el);
      if (!text || text.length > 600) continue;
      const key = labelKey(text);
      if (wanted.has(key)) {
        const next = el.nextElementSibling;
        if (next && !wanted.has(labelKey(textOf(next)))) put(key, next);
        continue;
      }
      const m = /^([^:]{2,40}):\s*(\S.*)$/.exec(text);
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
  var MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  var NAMED = /(\d{1,2})(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?,?\s+(\d{4})/;
  var NUMERIC = /\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/;
  var ISO = /\b(\d{4})-(\d{2})-(\d{2})\b/;
  var two = (n) => String(n).padStart(2, "0");
  function timeIn(text) {
    const m = /\b(\d{1,2}):(\d{2})\s*(am|pm)?\b/.exec(text) || /\b(\d{1,2})()\s*(am|pm)\b/.exec(text);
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
  function parseDate(text) {
    const t = tidy(text).toLowerCase();
    let y;
    let mo;
    let d;
    let m = NAMED.exec(t);
    if (m) {
      d = Number(m[1]);
      mo = MONTHS.indexOf(m[2].slice(0, 3));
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
  function parseSalary(text) {
    const t = tidy(text);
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
    if (/quick check needed/i.test(tidy(doc.title || ""))) return true;
    if (doc.querySelector("form#captcha-form, altcha-widget, .altcha, .altcha-label")) return true;
    const h1 = doc.querySelector("h1");
    if (h1 && /^quick check( needed)?$/i.test(textOf(h1))) return true;
    return false;
  }
  function isSignIn(doc) {
    if (!doc || !doc.documentElement) return false;
    if (doc.querySelector('input[type="password"]')) return true;
    const head = tidy(doc.title || "") + " " + textOf(doc.querySelector("h1"));
    return /^\s*(sign in|log in|login)\b/i.test(head) && !!doc.querySelector("form");
  }
  function isRefusal(doc) {
    if (!doc || !doc.body) return false;
    const head = tidy(doc.title || "") + " " + textOf(doc.querySelector("h1"));
    const says = /access denied|forbidden|too many requests|service unavailable|temporarily unavailable|something went wrong|session (has )?(expired|timed out)|maintenance/i;
    return says.test(head) && textOf(doc.body).length < 1500;
  }
  function challenge(doc) {
    if (!doc) return true;
    return isQuickCheck(doc) || isSignIn(doc) || isRefusal(doc);
  }

  // extension/src/sites/civil_service/apply.js
  var APPLY_LABEL = /^(apply( now| online| for (this|the) (job|vacancy|role|post|position))?|apply (at|on|via|through) (the )?advertiser'?s? (site|website))$/;
  var CONTROL = 'a, button, input[type="submit"], input[type="button"], [role="button"]';
  var CAPTION_INPUTS = /* @__PURE__ */ new Set(["submit", "button", "image", "reset"]);
  var FIELDS = 'textarea, select, input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="image"]):not([type="reset"])';
  function caption(el) {
    if (el.tagName.toUpperCase() === "INPUT") {
      const type = (el.getAttribute("type") || "").toLowerCase();
      return CAPTION_INPUTS.has(type) ? el.getAttribute("value") || el.getAttribute("alt") || "" : "";
    }
    return captionOf(el) || el.getAttribute("aria-label") || el.getAttribute("title") || "";
  }
  var normal = (text) => tidy(text).toLowerCase().replace(/[‘’]/g, "'").replace(/[.!]+$/, "");
  function findApplyControl(target) {
    if (!target || typeof target.closest !== "function") return null;
    const el = target.closest(CONTROL);
    if (!el || !APPLY_LABEL.test(normal(caption(el)))) return null;
    const form = el.closest("form");
    if (form && form.querySelector(FIELDS)) return null;
    return el;
  }
  function externalApplyUrl(doc) {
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
  function detectSubmitted(doc) {
    if (!doc || !doc.body) return null;
    const nodes = doc.querySelectorAll('h1, h2, h3, [role="status"], [role="alert"], .govuk-panel__title, .confirmation, .panel-title');
    for (const node of nodes) {
      const label = textOf(node);
      if (!label || label.length > 120) continue;
      const text = label.replace(/[‘’]/g, "'");
      if (CONFIRMATION.some((re) => re.test(text))) return { kind: "confirmation", label };
      if (APPLIED_BADGE.some((re) => re.test(text))) return { kind: "applied_badge", label };
    }
    return null;
  }

  // extension/src/sites/civil_service/ids.js
  var ORIGIN = "https://www.civilservicejobs.service.gov.uk";
  var CODE = /^\d{3,12}$/;
  function jcodeFromHref(href, base) {
    try {
      const value = new URL(String(href || ""), base || ORIGIN + "/").searchParams.get("jcode");
      return value && CODE.test(value) ? value : "";
    } catch {
      return "";
    }
  }
  function advertUrl(code) {
    return ORIGIN + "/csr/jobs.cgi?jcode=" + code;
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
  var CONTRACT = [
    [/^permanent$/, "permanent"],
    [/^fixed[ -]?term( appointment)?$/, "fixed_term"],
    [/^temporary$/, "temporary"],
    [/^(loan|secondment)$/, "other"],
    [/^apprenticeship$/, "apprenticeship"],
    [/^internship$/, "internship"],
    [/^placement$/, "placement"],
    [/^graduate$/, "graduate"]
  ];
  var PATTERN = [
    [/^full[ -]?time$/, "full_time"],
    [/^part[ -]?time$/, "part_time"],
    [/^job[ -]?share$/, "job_share"],
    [/^flexible( working)?$/, "flexible"],
    [/^term[ -]?time$/, "term_time"],
    [/^shifts?$/, "shift"]
  ];
  var DESCRIPTION_LIMIT = 4e4;
  function single(text, table) {
    const parts = [...new Set(tidy(text).toLowerCase().split(/\s*(?:,|;|\/|\band\b|\bor\b)\s*/).filter(Boolean))];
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
  function readJob(doc) {
    if (!doc || !doc.body || challenge(doc)) return null;
    const id = jcodeOf(doc);
    if (!id) return null;
    const title = Array.from(doc.querySelectorAll("h1")).map(textOf).find((t) => t && !/^civil service jobs$/i.test(t));
    if (!title) return null;
    const found = collectLabelled(doc, WANTED);
    const pick = (name) => FACTS[name].map((l) => found.get(l)).find(Boolean) || null;
    const text = (name) => pick(name) ? pick(name).value : "";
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
      if (s.min !== void 0) Object.assign(job, { salary_min: s.min, salary_max: s.max });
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
    keep("job_reference", text("reference"));
    keep("contract_type_label", text("contract"));
    keep("working_pattern_label", text("pattern"));
    keep("number_of_jobs", text("jobs"));
    keep("location_label", place ? place.lines.join("; ") : "");
    keep("business_area", area && dept ? area : "");
    if (Object.keys(details).length) job.details = details;
    const apply = externalApplyUrl(doc);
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
  var MAX_ENTRIES = 500;
  var appliedOn = (raw) => {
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
    const on = parts.applied_on ? appliedOn(parts.applied_on) : "";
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
        const pick = (name) => get(name) ? get(name).value : "";
        const e = build({ id, title: textOf(a), employer: pick("employer"), applied_on: pick("applied_on"), status_raw: pick("status_raw") });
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
    if (!doc || !doc.body || challenge(doc)) return [];
    const tabled = fromTables(doc);
    const done = new Set(tabled.map((e) => e.site_job_id).filter(Boolean));
    const all = [...tabled, ...fromCards(doc, done)];
    const keys = /* @__PURE__ */ new Set();
    return all.filter((e) => {
      const key = e.site_job_id || "t:" + tidy(e.title).toLowerCase();
      if (keys.has(key)) return false;
      keys.add(key);
      return true;
    }).slice(0, MAX_ENTRIES);
  }

  // extension/src/sites/civil_service/index.js
  var legacyObserver = false;
  var applicationsPage = {
    url: "https://www.civilservicejobs.service.gov.uk/csr/login.cgi",
    mode: "fetch"
  };
  function readApplications(document) {
    return readEntries(document);
  }

  // extension/src/sites/civil_service/content.js
  if (typeof globalThis.ynSiteStart === "function") {
    globalThis.ynSiteStart({ id: "civil_service", module: index_exports });
  }
})();
