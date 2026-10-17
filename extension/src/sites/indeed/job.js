// Indeed: the job an open advert states, as the capture body's own names.
//
// Indeed shows the same advert in three places: the standalone /viewjob page,
// the right-hand pane of a results page, and the pane on the signed-in home
// page. They share one layout (title, company, an icon-and-text summary of
// pay, job type and place, the description) and differ in how the page says
// which advert it is. A reader that took the id from the address alone would
// file the wrong advert whenever the pane shows something else than the
// address names (the home page does), so the id here is read from the advert
// itself and the address only has to agree with it.
//
// A fact the page does not state is absent from the answer, never empty and
// never guessed. A heading that is not a job (the home page's greeting) is
// never read as a title because the title is found only by the advert's own
// hooks.

import { agree, ldEmployment, ldPay, parseJobType, parsePay, parsePlace, parsePosted, tidy } from "./facts.js";

const PANE = "#jobsearch-ViewjobPaneWrapper";
const APPLY_HOOKS = '[data-testid="viewjob-apply"], [data-testid="viewjob-indeed-apply"]';
const TITLE_HOOKS = '[data-testid="vj-job-title"], h1.jobsearch-JobInfoHeader-title, [data-testid="jobsearch-JobInfoHeader-title"]';
const COMPANY_HOOKS = '[data-testid="vj-company-name"], [data-testid="inlineHeader-companyName"], [data-company-name]';
// Indeed's branded layout has no company hook of its own: the company is named
// only by the link to its page inside the header's metadata block, and every
// such link in the advert carries the advert's id as `fromjk`.
const COMPANY_LINK = '[data-testid="company-info-metadata"] a[href*="/cmp/"]';
const COMPANY_LINKS = 'a[href*="/cmp/"]';
const ID_RE = /^[A-Za-z0-9_-]{6,64}$/;
// The icons that tell the summary's rows apart. A row whose icon is not one of
// these is not read: a row nobody has identified is no source of a fact.
const ICON_PAY = "M3.98188 19";
const ICON_TYPE = "M13.0896 11";
const ICON_PLACE = "M11.9984 21";

export function docLocation(document) {
  const view = document && document.defaultView;
  return (document && document.location) || (view && view.location) || null;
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

/** The advert's id as its own links to the company page state it, or "". */
function idFromCompanyLinks(root, base) {
  for (const link of root.querySelectorAll(COMPANY_LINKS)) {
    try {
      const id = new URL(link.getAttribute("href") || "", base).searchParams.get("fromjk") || "";
      if (ID_RE.test(id)) return id;
    } catch {
      /* a link with no readable address names no advert */
    }
  }
  return "";
}

/** The company the advert names: its own hook, else the company page link in
 * the header's metadata block, else "". */
function companyOf(root) {
  const hook = root.querySelector(COMPANY_HOOKS);
  if (hook) return tidy(hook.getAttribute("data-company-name") || hook.textContent);
  const link = root.querySelector(COMPANY_LINK);
  return link ? tidy(link.textContent) : "";
}

/** Where the advert is: the pane, when the page has one and is not the
 * standalone page; else the whole page. */
function advertRoot(document, loc) {
  if (isStandalone(loc)) return document;
  return document.querySelector(PANE);
}

function titleOf(root) {
  const el = root.querySelector(TITLE_HOOKS);
  if (!el) return "";
  return tidy(el.textContent).replace(/\s*-\s*job post$/i, "");
}

/** The id of the advert in `root`, or "" when the page does not let it be
 * established. The standalone page is the advert its address names. In a pane
 * the apply link's own id wins, whatever the address says (the home page shows
 * a different advert than its address names); with none, the address's id
 * counts only if the card it names shows this title. */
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
  return [...el.querySelectorAll("div, span")]
    .filter((n) => !n.children.length && tidy(n.textContent))
    .map((n) => tidy(n.textContent));
}

function rowIcon(row) {
  const path = row.querySelector("svg path");
  return path ? (path.getAttribute("d") || "").slice(0, 11) : "";
}

/** The summary's rows: {pay, type, place}, each the row's leaf texts. */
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

/** The posted-date label the advert's own header or summary carries, if any. */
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

/** The description as lines: paragraphs and list items on their own lines. */
export function describe(el) {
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

/** Every JobPosting the page carries (the standalone page has one). */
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
      /* a block that is not JSON states nothing */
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
  // Indeed's own redirect carries a search session's tracking in its query;
  // the advert's id is all the address needs.
  const id = u.searchParams.get("jk");
  return u.origin + u.pathname + (id && ID_RE.test(id) ? "?jk=" + id : "");
}

/** The full facts of the advert the page is showing, or null when the page
 * is no advert (or the advert's identity cannot be established). */
export function readIndeedJob(document) {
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
    placeText = legacy
      ? tidy(legacy.textContent)
      : meta
        ? leafTexts(meta).filter((t) => t !== employer)[0] || ""
        : "";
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
    contract_type: type.mixed_contract ? undefined : type.contract_type || fromLd.contract_type,
    working_pattern: patternAgrees && !type.mixed_pattern ? type.working_pattern || fromLd.working_pattern : undefined,
    remote_mode: place.remote_mode,
    apply_url: applyUrl(root, loc) || undefined,
    posted_at: postedLabel(root) || (posting && tidy(posting.datePosted)) || undefined,
    closing_at: (posting && tidy(posting.validThrough)) || undefined,
  };
  if (rows.pay && rows.pay[1] && /^[^£$€\d]/.test(rows.pay[1])) {
    const benefits = rows.pay[1]
      .split(",")
      .map((b) => tidy(b))
      .filter(Boolean)
      .slice(0, 40);
    if (benefits.length) facts.benefits = benefits;
  }
  const details = {};
  if (type.label) details.job_type_label = type.label;
  if (type.schedule) details.shift_and_schedule = type.schedule;
  if (place.remote_mode && place.label) details.work_location_label = place.label;
  if (Object.keys(details).length) facts.details = details;
  for (const [k, v] of Object.entries(facts)) if (v !== undefined && v !== "") job[k] = v;
  return job;
}

/** The id of the advert the page shows, or "". */
export function shownJobId(document) {
  const loc = docLocation(document);
  if (!document || !onIndeed(loc)) return "";
  const root = advertRoot(document, loc);
  if (!root) return "";
  return advertId(document, root, loc, titleOf(root));
}
