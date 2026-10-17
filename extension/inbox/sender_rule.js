(() => {
  // extension/src/inbox/sender_rule/index.js
  var YN_INBOX_PLATFORM_DOMAINS = Object.freeze([
    "us.greenhouse-mail.io",
    "eu.greenhouse-mail.io",
    "greenhouse-mail.io",
    "hire.lever.co",
    "ashbyhq.com",
    "workablemail.com",
    "smartrecruiters.com",
    "icims.com",
    "indeed.com",
    "teamtailor-mail.com",
    "successfactors.com",
    "successfactors.eu",
    "recruitee.com",
    "m-personio.com",
    "pinpoint.email",
    "reed.co.uk",
    "linkedin.com",
    "criteriacorp.com",
    "shl.com"
  ]);
  function ynInboxIsPlatformSender(senderHost) {
    const reg = ynInboxRegistrableDomain(senderHost);
    if (!reg) return false;
    return YN_INBOX_PLATFORM_DOMAINS.some((d) => {
      const platformReg = ynInboxRegistrableDomain(d);
      return senderHost === d || reg === platformReg;
    });
  }
  function ynInboxVerifiedSender({ senderAddressOrHost, employerHost, employerNamed }) {
    const senderHost = ynInboxDomainOf(senderAddressOrHost);
    const senderReg = ynInboxRegistrableDomain(senderHost);
    if (!senderReg) {
      return { verdict: "none", matchedDomain: "", reasonCode: "no_match" };
    }
    const isEmployerOwn = ynInboxSameRegistrableDomain(senderHost, employerHost);
    const isPlatform = ynInboxIsPlatformSender(senderHost);
    if ((isEmployerOwn || isPlatform) && employerNamed) {
      return {
        verdict: "automatic",
        matchedDomain: senderReg,
        reasonCode: isEmployerOwn ? "employer_own_domain" : "platform_sender"
      };
    }
    if (employerNamed) {
      return { verdict: "suggestion", matchedDomain: senderReg, reasonCode: "name_only" };
    }
    if (isEmployerOwn) {
      return { verdict: "suggestion", matchedDomain: senderReg, reasonCode: "domain_only" };
    }
    return { verdict: "none", matchedDomain: senderReg, reasonCode: "no_match" };
  }
  var YN_INBOX_NAME_NOISE = Object.freeze([
    "ltd",
    "limited",
    "plc",
    "inc",
    "llc",
    "corp",
    "corporation",
    "uk",
    "the",
    "jobs",
    "careers",
    "career",
    "apply",
    "application",
    "applications",
    "notifications",
    "notification",
    "team",
    "recruitment",
    "recruiting",
    "talent",
    "hiring",
    "mail",
    "noreply",
    "no",
    "reply",
    "do",
    "not",
    "com",
    "co",
    "org",
    "gov"
  ]);
  var YN_INBOX_PLATFORM_NAMES = Object.freeze([
    "linkedin",
    "indeed",
    "reed",
    "civil service",
    "greenhouse",
    "lever",
    "workday",
    "myworkday",
    "ashby",
    "ashbyhq",
    "workable",
    "smartrecruiters",
    "smart recruiters",
    "icims",
    "teamtailor",
    "team tailor",
    "successfactors",
    "success factors",
    "sap",
    "recruitee",
    "personio",
    "pinpoint",
    "taleo",
    "oracle",
    "criteria",
    "criteria corp",
    "shl",
    "jobtrain",
    "hirevue",
    "hire vue",
    "arctic shores",
    "glassdoor",
    "totaljobs",
    "monster",
    "gradcracker",
    "bright network",
    "the trackr",
    "trackr",
    "universal jobmatch",
    "find a job"
  ]);
  var YN_INBOX_GENERIC_NAMES = Object.freeze([
    "us",
    "you",
    "we",
    "our",
    "company",
    "employer",
    "your employer",
    "this company",
    "recruiter",
    "candidate",
    "applicant",
    "position",
    "role",
    "job",
    "vacancy",
    "opportunity",
    "your application",
    "application",
    "job application",
    "your interest",
    "this role",
    "this position",
    "this job",
    "the role",
    "the position"
  ]);
  function ynInboxNameKey(text) {
    return String(text == null ? "" : text).toLowerCase().replace(/[^a-z0-9]+/g, " ").split(" ").filter((w) => w && !YN_INBOX_NAME_NOISE.includes(w)).join(" ");
  }
  function ynInboxIsPlatformName(name) {
    const key = ynInboxNameKey(name);
    return key !== "" && YN_INBOX_PLATFORM_NAMES.includes(key);
  }
  function ynInboxCleanName(raw, kind) {
    const text = String(raw == null ? "" : raw).replace(/\s+/g, " ").replace(/^[\s.,;:!·•|\-\u2013\u2014"'“”‘’(]+|[\s.,;:!·•|\-\u2013\u2014"'“”‘’)]+$/g, "");
    const max = kind === "title" ? 120 : 90;
    if (text.length < 2 || text.length > max) return "";
    if (!/[a-z]/i.test(text)) return "";
    if (/[@<>]|:\/\/|\bwww\./i.test(text)) return "";
    const key = ynInboxNameKey(text);
    if (!key || YN_INBOX_GENERIC_NAMES.includes(key) || YN_INBOX_GENERIC_NAMES.includes(text.toLowerCase())) return "";
    if (ynInboxIsPlatformName(text)) return "";
    return text;
  }
  function ynInboxEscape(text) {
    return String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  function ynInboxSameText(a, b) {
    return String(a).toLowerCase().replace(/\s+/g, " ") === String(b).toLowerCase().replace(/\s+/g, " ");
  }
  function ynInboxSiteOfSender(senderHost) {
    const reg = ynInboxRegistrableDomain(senderHost);
    if (reg === "linkedin.com") return "linkedin";
    if (reg === "indeed.com") return "indeed";
    if (reg === "reed.co.uk") return "reed";
    return "";
  }
  function ynInboxShapeLinkedIn(subject, body) {
    const sm = /(?:^|[,:]\s*)your application was sent to (.+)$/i.exec(subject.trim());
    const employer = ynInboxCleanName(sm && sm[1], "employer");
    if (!employer) return null;
    const lead = new RegExp(`your application was sent to ${ynInboxEscape(employer)}`, "i").exec(body);
    if (!lead) return null;
    const rest = body.slice(lead.index + lead[0].length);
    const tail = new RegExp(`\\s${ynInboxEscape(employer)}\\s*[·•]`, "i").exec(rest);
    if (!tail) return null;
    const title = ynInboxCleanName(rest.slice(0, tail.index), "title");
    return title && !ynInboxSameText(title, employer) ? { employer, title } : null;
  }
  function ynInboxShapeIndeed(subject, body) {
    const sm = /^indeed application:\s*(.+)$/i.exec(subject.trim());
    const title = ynInboxCleanName(sm && sm[1], "title");
    if (!title) return null;
    const sent = /were sent to (.+?)\.\s*good luck/i.exec(body);
    const line = new RegExp(`${ynInboxEscape(title)}\\s+(.+?)\\s+[-–]\\s`, "i").exec(body);
    const a = ynInboxCleanName(sent && sent[1], "employer");
    const b = ynInboxCleanName(line && line[1], "employer");
    if (!a || !b || !ynInboxSameText(a, b)) return null;
    return { employer: a, title };
  }
  function ynInboxSplitsAtWith(rest) {
    const out = [];
    const re = /\s(?:at|with)\s/gi;
    let m;
    while (m = re.exec(rest)) out.push([rest.slice(0, m.index), rest.slice(m.index + m[0].length)]);
    return out;
  }
  var YN_INBOX_TEAM_WORDS = "(?:early careers|graduate|recruitment|recruiting|talent acquisition|talent|hiring|people|hr|resourcing|careers)";
  function ynInboxEmployerNamedElsewhere(employer, body, senderDomain) {
    const e = ynInboxEscape(employer).replace(/ /g, "\\s+") + "(?![A-Za-z0-9])";
    const shapes = [
      `\\b(?:kind regards|best regards|warm regards|best wishes|yours sincerely|sincerely|regards)[,.!]?\\s+(?:the\\s+)?${e}`,
      `\\b(?:on behalf of|sent by|an email from|a message from)\\s+(?:the\\s+)?${e}`,
      `\\bjoin(?:ing)?\\s+(?:the\\s+)?${e}`,
      `\\b(?:work(?:ing)?|career|careers)\\s+(?:at|for|with)\\s+(?:the\\s+)?${e}`,
      `\\b(?:the\\s+)?${e}\\s+(?:${YN_INBOX_TEAM_WORDS}\\s+)+team\\b`,
      `\\b${YN_INBOX_TEAM_WORDS}\\s+team\\s+(?:at|of)\\s+(?:the\\s+)?${e}`
    ];
    if (shapes.some((src) => new RegExp(src, "i").test(body))) return true;
    if (!senderDomain || ynInboxIsPlatformSender(senderDomain)) return false;
    const label = (ynInboxRegistrableDomain(senderDomain) || "").split(".")[0].replace(/-/g, "");
    return label.length >= 4 && label === ynInboxNameKey(employer).replace(/ /g, "");
  }
  function ynInboxShapeApplicationFor(subject, body, senderDomain) {
    const sm = /^your application for (?:the )?(.+)$/i.exec(subject.trim());
    if (!sm) return null;
    const valid = [];
    for (const [t, e] of ynInboxSplitsAtWith(sm[1])) {
      const title = ynInboxCleanName(t, "title");
      const employer = ynInboxCleanName(e, "employer");
      if (title && employer && ynInboxEmployerNamedElsewhere(employer, body, senderDomain)) valid.push({ employer, title });
    }
    return valid.length === 1 ? valid[0] : null;
  }
  var YN_INBOX_TITLE_IN_BODY = [
    /\bappl(?:y|ied|ying|ication)\s+(?:for|to)\s+(?:the\s+)?(.+?)\s+(?:role|position|vacancy|job|opportunity)\b/i,
    /\b(?:position|role|vacancy) of\s+(.+?)\s+(?:at|with)\s/i,
    /\bfor the\s+(.+?)\s+(?:role|position|vacancy|job)\b/i
  ];
  function ynInboxShapeSystem(subject, body) {
    const s = subject.trim();
    const sm = /^(?:thank you|thanks) for (?:applying|your application|your interest)\s+(?:to|at|with|in)\s+(.+?)\s*(?:[-–:|]\s.*|!)?$/i.exec(s) || /^(?:we(?:'|’)ve|we have) received your application(?:\s+(?:to|at|for|with))?\s+(.+?)\s*(?:[-–:|]\s.*|!)?$/i.exec(s);
    const employer = ynInboxCleanName(sm && sm[1], "employer");
    if (!employer || !body.toLowerCase().includes(employer.toLowerCase())) return null;
    for (const re of YN_INBOX_TITLE_IN_BODY) {
      const m = re.exec(body);
      const title = ynInboxCleanName(m && m[1], "title");
      if (title && !ynInboxSameText(title, employer) && !title.toLowerCase().includes(employer.toLowerCase())) {
        return { employer, title };
      }
    }
    return null;
  }
  function ynInboxUnwrapLink(href) {
    let u;
    try {
      u = new URL(String(href || ""));
    } catch {
      return "";
    }
    if (!/^https?:$/.test(u.protocol)) return "";
    if (ynInboxRegistrableDomain(u.hostname) === "google.com" && u.pathname === "/url") {
      const inner = u.searchParams.get("q") || u.searchParams.get("url") || "";
      return inner ? ynInboxUnwrapLink(inner) : "";
    }
    return u.href;
  }
  function ynInboxJobIdFromLinks(site, links) {
    const ids = /* @__PURE__ */ new Set();
    for (const raw of Array.isArray(links) ? links : []) {
      const href = ynInboxUnwrapLink(raw);
      if (!href) continue;
      const u = new URL(href);
      const reg = ynInboxRegistrableDomain(u.hostname);
      let m = null;
      if (site === "linkedin" && reg === "linkedin.com") m = /^\/(?:comm\/)?jobs\/view\/(\d{5,})\/?$/.exec(u.pathname);
      else if (site === "reed" && reg === "reed.co.uk") m = /^\/jobs\/[^/]+\/(\d{5,})\/?$/.exec(u.pathname);
      else if (site === "indeed" && reg === "indeed.com") {
        const jk = u.searchParams.get("jk");
        m = jk && /^[0-9a-f]{8,20}$/i.test(jk) ? [null, jk.toLowerCase()] : null;
      }
      if (m) ids.add(m[1]);
    }
    return ids.size === 1 ? [...ids][0] : "";
  }
  var YN_INBOX_STATED_KIND = { interview_invite: "interview", assessment_invite: "assessment" };
  function ynInboxExtract({ senderDomain, subject, body, links, messageDate, klass }) {
    const sub = String(subject == null ? "" : subject).replace(/\s+/g, " ").trim();
    const text = String(body == null ? "" : body).replace(/\s+/g, " ").trim();
    const site = ynInboxSiteOfSender(senderDomain);
    let found = null;
    if (site === "linkedin") found = ynInboxShapeLinkedIn(sub, text);
    else if (site === "indeed") found = ynInboxShapeIndeed(sub, text);
    else if (site === "reed") found = ynInboxShapeApplicationFor(sub, text, senderDomain);
    else found = ynInboxShapeSystem(sub, text) || ynInboxShapeApplicationFor(sub, text, senderDomain);
    const messageDay = ynInboxMessageDay(messageDate);
    const statedKind = YN_INBOX_STATED_KIND[klass] || "";
    const statedDate = statedKind ? ynInboxStatedDate(`${sub} ${text}`, statedKind, messageDay) : null;
    return {
      employer: found ? found.employer : "",
      title: found ? found.title : "",
      site,
      siteJobId: site ? ynInboxJobIdFromLinks(site, links) : "",
      messageDay: messageDay || "",
      statedDate: statedDate || "",
      statedKind: statedDate ? statedKind : "",
      complete: Boolean(found)
    };
  }
  globalThis.YN_INBOX_PLATFORM_DOMAINS = YN_INBOX_PLATFORM_DOMAINS;
  globalThis.ynInboxIsPlatformSender = ynInboxIsPlatformSender;
  globalThis.ynInboxVerifiedSender = ynInboxVerifiedSender;
  globalThis.ynInboxIsPlatformName = ynInboxIsPlatformName;
  globalThis.ynInboxCleanName = ynInboxCleanName;
  globalThis.ynInboxSiteOfSender = ynInboxSiteOfSender;
  globalThis.ynInboxUnwrapLink = ynInboxUnwrapLink;
  globalThis.ynInboxJobIdFromLinks = ynInboxJobIdFromLinks;
  globalThis.ynInboxExtract = ynInboxExtract;
})();
if (typeof window !== "undefined") {
  window.YN_INBOX_PLATFORM_DOMAINS = globalThis.YN_INBOX_PLATFORM_DOMAINS;
  window.ynInboxIsPlatformSender = globalThis.ynInboxIsPlatformSender;
  window.ynInboxVerifiedSender = globalThis.ynInboxVerifiedSender;
}
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    YN_INBOX_PLATFORM_DOMAINS: globalThis.YN_INBOX_PLATFORM_DOMAINS,
    ynInboxIsPlatformSender: globalThis.ynInboxIsPlatformSender,
    ynInboxVerifiedSender: globalThis.ynInboxVerifiedSender,
  };
}
