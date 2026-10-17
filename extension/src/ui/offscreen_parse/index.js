// offscreen/parse.js — the Companion's offscreen page. A service worker has
// no DOM, so when the daily read has fetched a site's applications page as
// text it hands the text here. The text is parsed into a real Document that
// is inert (DOMParser runs no script and loads nothing), the site's module
// reads that document, and only the plain answer goes back. Nothing in the
// page is shown, clicked or sent anywhere, and the worker closes this page as
// soon as the answer is back.
//
// parse.html loads common/challenge_detect.js, common/site_registry.js and
// common/site_read.js before this file, so ynSiteById and ynSiteReadPage are
// bare globals here, like everywhere else in the extension.

const YN_OFFSCREEN_PARSE = "YN_PARSE_PAGE";

/** Make relative addresses in the parsed page resolve against the page it
 * was fetched from, not against this extension page. A page that sets its
 * own base keeps it, resolved against the fetched address. */
function ynOffscreenSetBase(doc, url) {
  let page;
  try {
    page = new URL(String(url));
  } catch {
    return;
  }
  if (page.protocol !== "https:" && page.protocol !== "http:") return;
  try {
    const own = doc.querySelector("base[href]");
    if (own) {
      own.setAttribute("href", new URL(own.getAttribute("href"), page).href);
      return;
    }
    const base = doc.createElement("base");
    base.setAttribute("href", page.href);
    (doc.head || doc.documentElement).prepend(base);
  } catch {
    /* an odd page keeps the default base */
  }
}

/** Parse the fetched page and read it with the site's module. Answers
 * {ok: true, stop, detail, entries} (see common/site_read.js) or {ok: false,
 * error}. */
function ynOffscreenParse(msg) {
  const site = ynSiteById(msg.site);
  if (!site) return { ok: false, error: "no such site" };
  if (typeof msg.html !== "string") return { ok: false, error: "no page" };
  const doc = new DOMParser().parseFromString(msg.html, "text/html");
  ynOffscreenSetBase(doc, msg.url);
  return { ok: true, ...ynSiteReadPage(site.module, doc) };
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.target !== "offscreen" || msg.type !== YN_OFFSCREEN_PARSE) return false;
  // Only the worker sends this; a message from a page's content script is not
  // for this document.
  if (sender && sender.tab) return false;
  let answer;
  try {
    answer = ynOffscreenParse(msg);
  } catch (e) {
    answer = { ok: false, error: String((e && e.message) || e) };
  }
  sendResponse(answer);
  return false;
});

globalThis.ynOffscreenParse = ynOffscreenParse;
globalThis.ynOffscreenSetBase = ynOffscreenSetBase;

export { ynOffscreenParse, ynOffscreenSetBase };
