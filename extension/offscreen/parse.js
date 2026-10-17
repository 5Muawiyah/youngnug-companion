(() => {
  // extension/src/ui/offscreen_parse/index.js
  var YN_OFFSCREEN_PARSE = "YN_PARSE_PAGE";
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
    }
  }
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
    if (sender && sender.tab) return false;
    let answer;
    try {
      answer = ynOffscreenParse(msg);
    } catch (e) {
      answer = { ok: false, error: String(e && e.message || e) };
    }
    sendResponse(answer);
    return false;
  });
  globalThis.ynOffscreenParse = ynOffscreenParse;
  globalThis.ynOffscreenSetBase = ynOffscreenSetBase;
})();
