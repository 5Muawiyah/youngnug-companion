// background.js: which kind of page a message came from, read off the
// MessageSender Chrome itself fills in, never off anything the message says.
//
// sender.tab cannot tell an extension page from a content script. Chrome
// opens the options page (manifest "options_page") in a tab, so its messages
// carry sender.tab exactly as a content script's do, while the popup's carry
// none. What does tell them apart is the address: an extension page's
// sender.url sits under the extension's own origin (chrome.runtime.getURL("")),
// and a content script's is the web page it runs in. Both carry the
// extension's own id, so the id is checked as well but decides nothing alone.
//
// A positive check, not "no tab": a content script in a web frame embedded in
// an extension page carries no tab either, so the absence of a tab is no proof
// of an extension page. Anything unreadable (no sender, no id, no getURL) is
// not an extension page.
function ynSenderIsExtensionPage(sender) {
  if (!sender || typeof sender !== "object") return false;
  if (typeof chrome === "undefined" || !chrome.runtime) return false;
  const id = chrome.runtime.id;
  if (typeof id !== "string" || !id || sender.id !== id) return false;
  let base = "";
  try {
    base = chrome.runtime.getURL("");
  } catch {
    return false;
  }
  if (typeof base !== "string" || !base.endsWith("/")) return false;
  return typeof sender.url === "string" && sender.url.startsWith(base);
}

// The site bridge (content/app_bridge.js) is a content script on YoungNug's
// own pages. Its messages carry the extension's own id, a tab (the rule
// FANOUT_OPEN already holds the bridge to) and the web page's address. Which
// pages it runs on is the manifest's own content_scripts entry for it, so the
// address is held to that entry's patterns, read from the manifest Chrome
// loaded rather than copied here: one list of YoungNug's hosts, not two. A
// content script on any other page, an extension page and an unreadable
// sender are not the bridge.
const YN_BRIDGE_SCRIPT = "content/app_bridge.js";

// One manifest match pattern ("https://*.youngnug.com/*") against a parsed
// URL. Stricter than Chrome where the two could differ, never looser: the
// scheme is exact, "*." covers the bare host and its subdomains, a pattern
// without a port takes only the scheme's default port, and anything this does
// not read (a "*" scheme, "<all_urls>") matches nothing.
function ynUrlMatchesPattern(u, pattern) {
  const m = /^(https?):\/\/(\*\.)?([a-z0-9.-]+)(?::(\d+))?(\/.*)$/.exec(String(pattern));
  if (!m) return false;
  const [, scheme, wild, host, port, path] = m;
  if (u.protocol !== scheme + ":") return false;
  const okHost = wild ? u.hostname === host || u.hostname.endsWith("." + host) : u.hostname === host;
  if (!okHost) return false;
  if ((port || "") !== u.port) return false;
  const glob = path.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp("^" + glob + "$").test(u.pathname + u.search);
}

function ynSenderIsAppBridge(sender) {
  if (!sender || typeof sender !== "object") return false;
  if (typeof chrome === "undefined" || !chrome.runtime) return false;
  const id = chrome.runtime.id;
  if (typeof id !== "string" || !id || sender.id !== id) return false;
  if (!sender.tab) return false;
  let u;
  try {
    u = new URL(String(sender.url));
  } catch {
    return false;
  }
  let entries = [];
  try {
    entries = chrome.runtime.getManifest().content_scripts || [];
  } catch {
    return false;
  }
  const patterns = entries
    .filter((e) => e && Array.isArray(e.js) && e.js.includes(YN_BRIDGE_SCRIPT))
    .flatMap((e) => (Array.isArray(e.matches) ? e.matches : []));
  return patterns.some((p) => ynUrlMatchesPattern(u, p));
}

export { ynSenderIsExtensionPage, ynSenderIsAppBridge };
