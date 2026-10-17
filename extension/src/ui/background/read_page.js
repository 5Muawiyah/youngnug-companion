// background.js — reading a site's applications page by fetch. The worker
// fetches the page once, with the student's own cookies for that site, and
// hands the text to the offscreen page (offscreen/parse.html), which parses it
// into a real Document and lets the site's module read it. A worker has no
// DOM of its own, so this is the only way a fetched page becomes a document.
//
// Every way the answer can come back is one of two things:
//
//   {kind: "read", stop, detail, entries}
//       the page was fetched and read. `stop` is "" (entries are what it
//       listed), "challenge" (a sign-in wall, a check, a refusal, or a page
//       other than the applications page) or "unrecognised".
//   {kind: "failed", detail}
//       nothing could be learned (offline, a server error, a page too big):
//       the read is tried again at the next alarm, and nothing is switched off.
//       A server error whose page shows a check is not this: it is a challenge.
//
// One request is made and it is never repeated: a read is one page, once.

const YN_READ_FETCH_MS = 30000;
const YN_READ_MAX_CHARS = 3000000;
const YN_READ_OFFSCREEN_URL = "offscreen/parse.html";

function ynReadFailed(detail) {
  return { kind: "failed", detail: String(detail || "").slice(0, 120) };
}

function ynReadStopped(stop, detail) {
  return { kind: "read", stop, detail: String(detail || "").slice(0, 120), entries: [] };
}

/** Is `url` on one of the site's own hosts? */
function ynReadOnSiteHosts(site, url) {
  return site.hosts.some((pattern) => ynMatchesPattern(pattern, url));
}

function ynReadType(resp) {
  return resp.headers && resp.headers.get ? String(resp.headers.get("content-type") || "") : "";
}

function ynReadLength(resp) {
  return resp.headers && resp.headers.get ? Number(resp.headers.get("content-length")) : NaN;
}

/** A 5xx is usually a server having a bad moment: nothing is learned and
 * nothing is switched off. But a bot gate can be served as a 5xx (a "Just a
 * moment..." page answers 503), and a gate is a stop. So the body is read
 * first, by the parser every page goes through: a web page that shows a check,
 * by the site's own word or the generic detector's, is a challenge stop. A 5xx
 * whose body shows none, or is not a web page, is an error and nothing more. */
async function ynReadServerError(site, resp, wanted) {
  const error = ynReadFailed("the site had an error (" + resp.status + ")");
  const type = ynReadType(resp);
  if (type && !/html|xml/i.test(type)) return error;
  const length = ynReadLength(resp);
  if (Number.isFinite(length) && length > YN_READ_MAX_CHARS) return error;
  let html;
  try {
    html = await resp.text();
  } catch {
    return error;
  }
  if (html.length > YN_READ_MAX_CHARS) return error;
  const landed = resp.url || wanted;
  const answer = await ynReadParseOffscreen(site, { url: ynReadOnSiteHosts(site, landed) ? landed : wanted, html });
  if (answer.kind === "read" && answer.stop === "challenge") {
    return ynReadStopped("challenge", answer.detail || "the site showed a check (" + resp.status + ")");
  }
  return error;
}

/** Fetch the applications page. Answers {kind: "page", html, url} or one of
 * the two answers above. */
async function ynReadFetchPage(site) {
  const wanted = site.applicationsPage.url;
  if (!ynReadOnSiteHosts(site, wanted)) return ynReadFailed("the page is not on the site");

  // The stop is checked at the egress itself, not only at the gate: a stop
  // raised between the gate and the request still wins, and nothing is sent.
  if (await ynStopReason()) return ynReadFailed("the stop is on");

  let resp;
  try {
    resp = await fetch(wanted, {
      credentials: "include",
      cache: "no-store",
      redirect: "follow",
      headers: { Accept: "text/html,application/xhtml+xml" },
      signal: AbortSignal.timeout(YN_READ_FETCH_MS),
    });
  } catch {
    return ynReadFailed("the page could not be fetched");
  }

  // A site that refuses us, or asks us to slow down, is asking for a stop.
  if (resp.status === 401 || resp.status === 403 || resp.status === 429) {
    return ynReadStopped("challenge", "the site refused the request (" + resp.status + ")");
  }
  if (resp.status >= 500) return ynReadServerError(site, resp, wanted);
  if (!resp.ok) return ynReadStopped("unrecognised", "the page answered " + resp.status);

  // Anywhere but the applications page itself is a sign-in page or something
  // else the reader does not know.
  const landed = resp.url || wanted;
  if (!ynReadOnSiteHosts(site, landed) || !ynSiteSamePage(landed, wanted)) {
    return ynReadStopped("challenge", "the site sent us to another page");
  }

  const type = ynReadType(resp);
  if (type && !/html|xml/i.test(type)) return ynReadStopped("unrecognised", "the page is not a web page");
  const length = ynReadLength(resp);
  if (Number.isFinite(length) && length > YN_READ_MAX_CHARS) return ynReadFailed("the page is too big");

  let html;
  try {
    html = await resp.text();
  } catch {
    return ynReadFailed("the page could not be read");
  }
  if (html.length > YN_READ_MAX_CHARS) return ynReadFailed("the page is too big");
  return { kind: "page", html, url: landed };
}

/** Hand the page text to the offscreen page and take its answer back. The
 * page exists only for the length of the call. */
async function ynReadParseOffscreen(site, page) {
  if (!chrome.offscreen || !chrome.offscreen.createDocument) return ynReadFailed("no offscreen page");
  let created = false;
  try {
    await chrome.offscreen.createDocument({
      url: YN_READ_OFFSCREEN_URL,
      reasons: ["DOM_PARSER"],
      justification: "Reads a page you asked YoungNug to check once a day.",
    });
    created = true;
  } catch (e) {
    // One offscreen page is allowed at a time; if another is open, use it.
    if (!/single|already/i.test(String((e && e.message) || e))) return ynReadFailed("the offscreen page did not open");
  }
  try {
    const answer = await chrome.runtime.sendMessage({
      type: "YN_PARSE_PAGE",
      target: "offscreen",
      site: site.id,
      url: page.url,
      html: page.html,
    });
    if (!answer || !answer.ok) return ynReadFailed((answer && answer.error) || "the page was not parsed");
    return {
      kind: "read",
      stop: answer.stop === "challenge" || answer.stop === "unrecognised" ? answer.stop : "",
      detail: String(answer.detail || "").slice(0, 120),
      entries: Array.isArray(answer.entries) ? answer.entries : [],
    };
  } catch {
    return ynReadFailed("the offscreen page did not answer");
  } finally {
    if (created) {
      try {
        await chrome.offscreen.closeDocument();
      } catch {
        /* already gone */
      }
    }
  }
}

/** Read a site's applications page by fetch. */
async function ynReadViaFetch(site) {
  const page = await ynReadFetchPage(site);
  if (page.kind !== "page") return page;
  return ynReadParseOffscreen(site, page);
}

export {
  YN_READ_FETCH_MS,
  YN_READ_MAX_CHARS,
  YN_READ_OFFSCREEN_URL,
  ynReadFailed,
  ynReadStopped,
  ynReadOnSiteHosts,
  ynReadFetchPage,
  ynReadParseOffscreen,
  ynReadViaFetch,
};
