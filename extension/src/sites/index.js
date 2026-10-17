// The site registry: one entry per job site the Companion can track, and the
// only list of them. The background worker registers each site's content
// script from this list and the daily read walks it, so adding a site means
// adding its folder under src/sites/ and its two lines here (the import and
// the entry) and nothing in the worker.
//
// An entry is data plus the site's module:
//   id                the site's key everywhere: the tracking settings, the
//                     sync message, the registered script id
//   label             what the student sees
//   hosts             the match patterns the site's content script runs on
//   jobPage(url)      true when the url is one of the site's job adverts
//   applicationsPage  {url, mode}, taken from the module so there is one
//                     place to correct it; mode is "fetch" or "tab"
//   module            ./<id>/index.js: readJob, findApplyControl,
//                     detectSubmitted, readApplications, applicationsPage,
//                     challenge
//
// This file is bundled on its own into common/site_registry.js and read as
// bare globals (YN_SITES and the helpers at the foot) by the worker and the
// extension's pages, like every other shared file.
import * as linkedin from "./linkedin/index.js";
import * as indeed from "./indeed/index.js";
import * as reed from "./reed/index.js";
import * as civilService from "./civil_service/index.js";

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
  // The open pane beside a search or a collection names its job in the query.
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

const YN_SITES = [
  {
    id: "linkedin",
    label: "LinkedIn",
    hosts: ["https://www.linkedin.com/*"],
    jobPage: linkedinJobPage,
    applicationsPage: linkedin.applicationsPage,
    module: linkedin,
  },
  {
    id: "indeed",
    label: "Indeed",
    hosts: ["https://*.indeed.com/*", "https://uk.indeed.com/*"],
    jobPage: indeedJobPage,
    applicationsPage: indeed.applicationsPage,
    module: indeed,
  },
  {
    id: "reed",
    label: "Reed",
    hosts: ["https://www.reed.co.uk/*"],
    jobPage: reedJobPage,
    applicationsPage: reed.applicationsPage,
    module: reed,
  },
  {
    id: "civil_service",
    label: "Civil Service Jobs",
    hosts: ["https://www.civilservicejobs.service.gov.uk/*"],
    jobPage: civilServiceJobPage,
    applicationsPage: civilService.applicationsPage,
    module: civilService,
  },
];

/** The registry entry for a site id, or null. */
function ynSiteById(id) {
  return YN_SITES.find((s) => s.id === id) || null;
}

/** The track method the tracker records for a site: extension-<id>, with the
 * underscore dropped (civil_service is extension-civilservice). */
function ynSiteMethod(id) {
  return "extension-" + String(id).replace(/_/g, "");
}

/** Does a url match a Chrome match pattern (scheme://host/path, the path
 * taken with its query)? */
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

/** The fragment a page carries when the daily read opened it in a tab of its
 * own. The page wiring leaves such a page to the read, so the student's
 * tracker is not sent the same list twice. A fragment never reaches the
 * site's server. */
const YN_READ_TAB_HASH = "#yn-daily-read";

/** Is `url` the applications page `pageUrl` names? Same origin and path (a
 * trailing slash is not a difference), and every query parameter the page
 * url carries present with the same value. The page wiring asks the same
 * question of the student's own tab. */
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

/** The entry whose hosts the url falls under, or null. */
function ynSiteForUrl(url) {
  return YN_SITES.find((s) => s.hosts.some((p) => ynMatchesPattern(p, url))) || null;
}

/** The entry whose hosts the url falls under and that calls it a job advert,
 * or null. */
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

export {
  YN_SITES,
  ynSiteById,
  ynSiteMethod,
  ynMatchesPattern,
  ynSiteForUrl,
  ynSiteForJobUrl,
  YN_READ_TAB_HASH,
  ynSiteSamePage,
};
