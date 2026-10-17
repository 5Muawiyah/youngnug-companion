// inbox/sender_rule.js — the verified-sender rule. Decides whether an
// opened message's sender proves it came from the employer (or one of the
// employer's application systems) closely enough to move the row
// automatically, or only closely enough to offer a suggestion. Mirrored
// (same rule, same sources) on the server — see that file's own
// header for why a server-side copy exists at all.
//
// Nothing here ever tells the student an email is "verified" — that word
// names a security property this rule cannot promise (a compromised or
// spoofed platform account would still pass it), so the UI only ever shows
// the plain fact that was checked (see inbox/gmail_reader.js's reason
// string), never a verdict word implying more certainty than that fact
// carries.
// ynInboxRegistrableDomain / ynInboxSameRegistrableDomain / ynInboxDomainOf
// are inbox/common.js globals — referenced here as bare names, never
// imported: this file is loaded AFTER common.js in the content-script
// registration list (ui/background/msg_inbox.js's YN_INBOX_GMAIL_FILES),
// the same bare-global convention every migrated shipped file in this tree
// uses for a cross-file call (see content/adapters/ashby.js calling
// ynAdaLabelOf, and extension/src/index.js's own "cross-file calling
// stays on globalThis" note).

/**
 * Application-system sending domains this rule trusts for an AUTOMATIC
 * move, each entry citing the vendor's own documentation page for its
 * sending domain (see SENDERS.md next to this file for the full citation
 * list — this array is generated from that table's "sourced" rows, kept in
 * sync by hand since it is short and changes rarely). A domain that could
 * not be sourced from the vendor's own page is deliberately left OUT: it
 * still reaches the student, only ever as a name-matched SUGGESTION, never
 * an automatic move (see SENDERS.md's "Not on the automatic list" section).
 */
const YN_INBOX_PLATFORM_DOMAINS = Object.freeze([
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
  "shl.com",
]);

/** True when `senderHost`'s registrable domain equals, or is a subdomain
 * whose registrable domain equals, one of the platform domains above. */
function ynInboxIsPlatformSender(senderHost) {
  const reg = ynInboxRegistrableDomain(senderHost);
  if (!reg) return false;
  return YN_INBOX_PLATFORM_DOMAINS.some((d) => {
    const platformReg = ynInboxRegistrableDomain(d);
    // A platform entry may itself be a subdomain apex (us.greenhouse-mail.io
    // is not a registrable domain on its own — greenhouse-mail.io is — so
    // compare the FULL platform string too, not only its registrable
    // domain, or "us.greenhouse-mail.io" would wrongly also match any OTHER
    // subdomain of greenhouse-mail.io that nothing here actually lists.
    return senderHost === d || reg === platformReg;
  });
}

/**
 * The verified-sender decision for one opened message.
 *
 * @param {object} args
 * @param {string} args.senderAddressOrHost - the opened message's From
 *   address (or bare host — the reader passes whichever it read).
 * @param {string} args.employerHost - the registrable-domain source for
 *   "the employer's own site": the job advert's own URL host
 *   (Application.job_url), never the apply-tracking link, which is often a
 *   third-party redirect and would make every application look like it
 *   came from the SAME employer.
 * @param {boolean} args.employerNamed - true when the message's subject or
 *   body names this application's employer (matched by the caller — this
 *   function stays a pure decision, no text reading of its own).
 * @returns {{verdict: "automatic"|"suggestion"|"none", matchedDomain: string,
 *   reasonCode: string}}
 *   reasonCode is one of: "employer_own_domain", "platform_sender",
 *   "name_only", "domain_only", "no_match" — the short, storable fact set
 *   stage_history's evidence allowlist accepts (never free text).
 */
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
      reasonCode: isEmployerOwn ? "employer_own_domain" : "platform_sender",
    };
  }
  if (employerNamed) {
    // The name matched but the domain proof did not (a platform sender that
    // names a DIFFERENT employer, or a lookalike domain) — a suggestion,
    // never a guess presented as a move.
    return { verdict: "suggestion", matchedDomain: senderReg, reasonCode: "name_only" };
  }
  if (isEmployerOwn) {
    // The employer's own domain sent it, but the message never names the
    // employer the way the tracker spells it ("our team", a brand name, a
    // group company). The domain is real proof, the missing name is not a
    // refusal: a suggestion the student confirms with one click.
    return { verdict: "suggestion", matchedDomain: senderReg, reasonCode: "domain_only" };
  }
  return { verdict: "none", matchedDomain: senderReg, reasonCode: "no_match" };
}

// ---------------------------------------------------------------------------
// Employer and title extraction. Every automatic add depends on it, so
// it is deliberately conservative: a value is read only where the message
// states it in a shape this file knows AND a second place in the same message
// agrees (the subject and the body, or two lines of the body). A platform's own
// name (LinkedIn, Indeed, Reed, Civil Service Jobs, an application system) is
// never the employer, and an employer or a title that is missing means no add
// (`complete` is false). Nothing here leaves the browser as text: the caller
// sends the two values the student's own tracker will hold, and the site's job
// id, never a link.
// ---------------------------------------------------------------------------

// Words that decorate a name without being part of it ("Indeed Apply",
// "LinkedIn Corporation", "Reed.co.uk Jobs").
const YN_INBOX_NAME_NOISE = Object.freeze([
  "ltd", "limited", "plc", "inc", "llc", "corp", "corporation", "uk", "the", "jobs", "careers", "career",
  "apply", "application", "applications", "notifications", "notification", "team", "recruitment", "recruiting",
  "talent", "hiring", "mail", "noreply", "no", "reply", "do", "not", "com", "co", "org", "gov",
]);

// A platform's own name, as ynInboxNameKey leaves it: never an employer, never
// a job title.
const YN_INBOX_PLATFORM_NAMES = Object.freeze([
  "linkedin", "indeed", "reed", "civil service", "greenhouse", "lever", "workday", "myworkday", "ashby", "ashbyhq",
  "workable", "smartrecruiters", "smart recruiters", "icims", "teamtailor", "team tailor", "successfactors",
  "success factors", "sap", "recruitee", "personio", "pinpoint", "taleo", "oracle", "criteria", "criteria corp", "shl",
  "jobtrain", "hirevue", "hire vue", "arctic shores", "glassdoor", "totaljobs", "monster", "gradcracker",
  "bright network", "the trackr", "trackr", "universal jobmatch", "find a job",
]);

// What a pattern can catch that is not a name at all.
const YN_INBOX_GENERIC_NAMES = Object.freeze([
  "us", "you", "we", "our", "company", "employer", "your employer", "this company", "recruiter", "candidate",
  "applicant", "position", "role", "job", "vacancy", "opportunity", "your application", "application",
  "job application", "your interest", "this role", "this position", "this job", "the role", "the position",
]);

function ynInboxNameKey(text) {
  return String(text == null ? "" : text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((w) => w && !YN_INBOX_NAME_NOISE.includes(w))
    .join(" ");
}

/** True when `name` is a platform's own name (any spelling that differs only
 * by decoration: "Indeed Apply", "LinkedIn Corporation", "Reed.co.uk"). */
function ynInboxIsPlatformName(name) {
  const key = ynInboxNameKey(name);
  return key !== "" && YN_INBOX_PLATFORM_NAMES.includes(key);
}

/** One value, cleaned, or "" when it cannot be a name: too short or long, no
 * letter, a link or an address, a platform's name, or a generic word. */
function ynInboxCleanName(raw, kind) {
  const text = String(raw == null ? "" : raw)
    .replace(/\s+/g, " ")
    .replace(/^[\s.,;:!·•|\-\u2013\u2014"'“”‘’(]+|[\s.,;:!·•|\-\u2013\u2014"'“”‘’)]+$/g, "");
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

/** The site a platform sender stands for, or "" (an application system or an
 * employer's own domain stands for no site). */
function ynInboxSiteOfSender(senderHost) {
  const reg = ynInboxRegistrableDomain(senderHost);
  if (reg === "linkedin.com") return "linkedin";
  if (reg === "indeed.com") return "indeed";
  if (reg === "reed.co.uk") return "reed";
  return "";
}

// "Your application was sent to Acme Ltd" in the subject; the body repeats the
// employer after the title ("... sent to Acme Ltd Junior Analyst Acme Ltd ·
// Leeds ..."), so the title is what sits between the two mentions.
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

// Subject "Indeed Application: <title>"; the body names the employer twice,
// once on the title line ("<title> <employer> - <place>") and once in "The
// following items were sent to <employer>. Good luck!"; both must agree.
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

/** Every way "<title> at <employer>" splits at an " at " or " with ". */
function ynInboxSplitsAtWith(rest) {
  const out = [];
  const re = /\s(?:at|with)\s/gi;
  let m;
  while ((m = re.exec(rest))) out.push([rest.slice(0, m.index), rest.slice(m.index + m[0].length)]);
  return out;
}

// in "Your application for <title> at <place>" the place may be a store or a
// site, and the body repeats it in the same sentence, so that is no second
// reading. The place is the employer only when another shape names it: a
// sign-off, "on behalf of", a recruitment team, "joining" or "working at" it, or
// the sender's own domain spelling it. Otherwise nothing is read (no add).
const YN_INBOX_TEAM_WORDS = "(?:early careers|graduate|recruitment|recruiting|talent acquisition|talent|hiring|people|hr|resourcing|careers)";

function ynInboxEmployerNamedElsewhere(employer, body, senderDomain) {
  const e = ynInboxEscape(employer).replace(/ /g, "\\s+") + "(?![A-Za-z0-9])";
  const shapes = [
    `\\b(?:kind regards|best regards|warm regards|best wishes|yours sincerely|sincerely|regards)[,.!]?\\s+(?:the\\s+)?${e}`,
    `\\b(?:on behalf of|sent by|an email from|a message from)\\s+(?:the\\s+)?${e}`,
    `\\bjoin(?:ing)?\\s+(?:the\\s+)?${e}`,
    `\\b(?:work(?:ing)?|career|careers)\\s+(?:at|for|with)\\s+(?:the\\s+)?${e}`,
    `\\b(?:the\\s+)?${e}\\s+(?:${YN_INBOX_TEAM_WORDS}\\s+)+team\\b`,
    `\\b${YN_INBOX_TEAM_WORDS}\\s+team\\s+(?:at|of)\\s+(?:the\\s+)?${e}`,
  ];
  if (shapes.some((src) => new RegExp(src, "i").test(body))) return true;
  // The sender's own domain spells the employer ("calderestates.co.uk"), never a platform's.
  if (!senderDomain || ynInboxIsPlatformSender(senderDomain)) return false;
  const label = (ynInboxRegistrableDomain(senderDomain) || "").split(".")[0].replace(/-/g, "");
  return label.length >= 4 && label === ynInboxNameKey(employer).replace(/ /g, "");
}

// "Your application for <title> at <employer>": read only when exactly one
// split of the subject leaves a clean title and a clean employer that the body
// also names in a second shape (see above); "Support Worker at Home Care at
// Elm Court" has two and gives nothing.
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

const YN_INBOX_TITLE_IN_BODY = [
  /\bappl(?:y|ied|ying|ication)\s+(?:for|to)\s+(?:the\s+)?(.+?)\s+(?:role|position|vacancy|job|opportunity)\b/i,
  /\b(?:position|role|vacancy) of\s+(.+?)\s+(?:at|with)\s/i,
  /\bfor the\s+(.+?)\s+(?:role|position|vacancy|job)\b/i,
];

// An application system's acknowledgement: the subject names the employer
// ("Thank you for applying to <employer>"), and the body repeats the employer
// and names the role. The employer must be in the body too.
function ynInboxShapeSystem(subject, body) {
  const s = subject.trim();
  const sm =
    /^(?:thank you|thanks) for (?:applying|your application|your interest)\s+(?:to|at|with|in)\s+(.+?)\s*(?:[-–:|]\s.*|!)?$/i.exec(s) ||
    /^(?:we(?:'|’)ve|we have) received your application(?:\s+(?:to|at|for|with))?\s+(.+?)\s*(?:[-–:|]\s.*|!)?$/i.exec(s);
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

/** The link a Gmail message carries, with Google's redirect wrapper taken
 * off ("https://www.google.com/url?q=<link>"). "" for anything that is not
 * an http(s) link. */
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

/** The site's own job id from the links an email carries, or "" when none
 * names one or two links name different ones. Only the id leaves; the link and
 * its query string never do. */
function ynInboxJobIdFromLinks(site, links) {
  const ids = new Set();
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

const YN_INBOX_STATED_KIND = { interview_invite: "interview", assessment_invite: "assessment" };

/**
 * What one opened, classified message gives the tracker, and nothing else:
 *   {employer, title, site, siteJobId, messageDay, statedDate, statedKind,
 *    complete}
 * `complete` is true only when both an employer and a title were read; an add
 * needs it. `messageDay` is the day the header names (ISO), `statedDate` the one
 * day and time an interview or assessment states (ISO, Europe/London), each ""
 * when the message does not say.
 */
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
    complete: Boolean(found),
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
