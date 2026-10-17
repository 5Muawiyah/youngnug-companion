// common/site_read.js — what the daily read does with one applications page
// once it is a real Document. The page may be a copy parsed from a fetch (in
// the offscreen page) or the live page of a tab the Companion opened; either
// way the site's own module answers, and this is the one place that decides
// what the answer means.
//
//   stop ""             the page was read; `entries` is what it listed
//   stop "challenge"    a sign-in wall, a captcha, a "quick check" or any
//                       other page the Companion must not touch: the read
//                       stops there and `detail` says which
//   stop "unrecognised" the module could not make sense of the page
//
// The site's own `challenge` is asked first, then the generic detector that
// every other reader shares (common/challenge_detect.js); a detector that is
// missing or cannot run is a stop, never a pass. Nothing here
// clicks, types, submits or dispatches an event: the document is only read.

const YN_SITE_READ_MAX_ENTRIES = 500;
const YN_SITE_READ_DETAIL_MAX = 120;

function ynSiteReadStop(stop, detail) {
  return { stop, detail: String(detail || "").slice(0, YN_SITE_READ_DETAIL_MAX), entries: [] };
}

/** Read one applications page. `mod` is the site's module (challenge and
 * readApplications) and `doc` the Document of the page. Answers {stop,
 * detail, entries}; entries are plain data, at most 500, ready to send. */
function ynSiteReadPage(mod, doc) {
  if (!mod || !doc) return ynSiteReadStop("unrecognised", "nothing to read");
  try {
    if (mod.challenge(doc)) return ynSiteReadStop("challenge", "the site's own check");
  } catch {
    return ynSiteReadStop("unrecognised", "the site's check could not run");
  }
  // A page the generic check did not clear has not been cleared: if it is not
  // loaded, throws, or answers something that is not a reason, the read stops.
  let generic = null;
  try {
    generic = typeof ynBlockedReason === "function" ? ynBlockedReason(doc) : null;
  } catch {
    generic = null;
  }
  if (typeof generic !== "string") return ynSiteReadStop("unrecognised", "the generic check could not run");
  if (generic) return ynSiteReadStop("challenge", generic);

  let entries;
  try {
    entries = mod.readApplications(doc);
  } catch {
    return ynSiteReadStop("unrecognised", "the reader could not read the page");
  }
  if (!Array.isArray(entries)) return ynSiteReadStop("unrecognised", "the reader gave no list");
  try {
    entries = JSON.parse(JSON.stringify(entries.slice(0, YN_SITE_READ_MAX_ENTRIES)));
  } catch {
    return ynSiteReadStop("unrecognised", "the reader gave something that cannot be sent");
  }
  return { stop: "", detail: "", entries };
}

globalThis.ynSiteReadPage = ynSiteReadPage;

export { ynSiteReadPage };
