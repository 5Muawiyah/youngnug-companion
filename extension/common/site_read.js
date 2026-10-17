(() => {
  // extension/src/common/site_read/index.js
  var YN_SITE_READ_MAX_ENTRIES = 500;
  var YN_SITE_READ_DETAIL_MAX = 120;
  function ynSiteReadStop(stop, detail) {
    return { stop, detail: String(detail || "").slice(0, YN_SITE_READ_DETAIL_MAX), entries: [] };
  }
  function ynSiteReadPage(mod, doc) {
    if (!mod || !doc) return ynSiteReadStop("unrecognised", "nothing to read");
    try {
      if (mod.challenge(doc)) return ynSiteReadStop("challenge", "the site's own check");
    } catch {
      return ynSiteReadStop("unrecognised", "the site's check could not run");
    }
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
})();
if (typeof window !== "undefined") {
  window.ynSiteReadPage = globalThis.ynSiteReadPage;
}
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    ynSiteReadPage: globalThis.ynSiteReadPage,
  };
}
