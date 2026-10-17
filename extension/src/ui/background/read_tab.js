// background.js — reading a site's applications page in a tab. Some sites
// draw the page with script, so a fetch returns an empty shell; for those the
// site's module says mode "tab". The worker opens the page in a background
// tab, inside a collapsed tab group so it does not clutter the strip, reads it
// with the site's own module, and closes the tab whatever happened. The tab is
// never made the active one, and nothing in it is clicked or submitted: the
// worker injects the reader and asks it for the list.
//
// The tab's address carries a fragment (YN_READ_TAB_HASH, from the site
// registry) that never reaches the site's server; the page wiring sees it and
// leaves the page to this read, so the tracker is not sent the list twice.
//
// The answer has the same shape as a fetch read (see read_page.js).
import { ynReadFailed, ynReadStopped } from "./read_page.js";
import { ynSiteScriptFiles } from "./msg_tracking.js";

const YN_READ_TAB_LOAD_MS = 45000;
// A page that draws itself may be empty at first: look again a few times,
// waiting a little longer each time, before calling it empty.
const YN_READ_TAB_LOOKS_MS = [0, 2000, 4000, 8000];

function ynReadSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Put the tab in a collapsed group named for YoungNug. Cosmetic: a browser
 * that refuses it still reads the page. */
async function ynReadGroupTab(tabId) {
  try {
    if (!chrome.tabs.group || !chrome.tabGroups || !chrome.tabGroups.update) return;
    const groupId = await chrome.tabs.group({ tabIds: [tabId] });
    await chrome.tabGroups.update(groupId, { title: "YoungNug", color: "green", collapsed: true });
  } catch {
    /* grouping is a courtesy */
  }
}

/** Resolve true once the tab has finished loading, false after `ms`. */
function ynReadWaitForLoad(tabId, ms) {
  return new Promise((resolve) => {
    let settled = false;
    let timer = null;
    const finish = (loaded) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      resolve(loaded);
    };
    const onUpdated = (id, info) => {
      if (id === tabId && info && info.status === "complete") finish(true);
    };
    chrome.tabs.onUpdated.addListener(onUpdated);
    timer = setTimeout(() => finish(false), ms);
    // It may have finished before the listener was in place.
    Promise.resolve(chrome.tabs.get(tabId))
      .then((tab) => {
        if (tab && tab.status === "complete") finish(true);
      })
      .catch(() => {});
  });
}

/** The files injected into the tab: the readers' shared code, then exactly
 * what the site's registered content script is made of. Evaluating them again
 * where they are already loaded changes nothing. */
function ynReadTabFiles(site) {
  return [...new Set(["common/challenge_detect.js", "common/site_read.js", ...ynSiteScriptFiles(site)])];
}

/** Runs inside the tab, in the extension's own isolated world. It reads and
 * returns data; it touches nothing on the page. Self-contained on purpose:
 * it is sent to the tab as source. */
function ynReadInTab(siteId) {
  const modules = globalThis.ynSiteModules;
  const mod = modules && modules[siteId];
  if (!mod || typeof globalThis.ynSiteReadPage !== "function") {
    return { ok: false, error: "the reader did not load" };
  }
  const read = globalThis.ynSiteReadPage(mod, document);
  return { ok: true, href: location.href, stop: read.stop, detail: read.detail, entries: read.entries };
}

async function ynReadViaTab(site) {
  if (!chrome.tabs || !chrome.tabs.create || !chrome.scripting) return ynReadFailed("no tabs to read in");
  const page = site.applicationsPage;
  // The stop is checked at the egress itself, as the fetch read does: a stop
  // raised between the gate and the tab still wins, and no tab is opened.
  if (await ynStopReason()) return ynReadFailed("the stop is on");
  let tabId = null;
  try {
    const tab = await chrome.tabs.create({ url: page.url + YN_READ_TAB_HASH, active: false });
    tabId = tab && tab.id;
    if (tabId == null) return ynReadFailed("the tab did not open");
    await ynReadGroupTab(tabId);
    if (!(await ynReadWaitForLoad(tabId, YN_READ_TAB_LOAD_MS))) return ynReadFailed("the page did not finish loading");
    await chrome.scripting.executeScript({ target: { tabId }, files: ynReadTabFiles(site) });

    let seen = null;
    for (const wait of YN_READ_TAB_LOOKS_MS) {
      if (wait) await ynReadSleep(wait);
      const [injected] = await chrome.scripting.executeScript({
        target: { tabId },
        func: ynReadInTab,
        args: [site.id],
      });
      seen = injected && injected.result;
      if (!seen || !seen.ok) return ynReadFailed((seen && seen.error) || "the page could not be read");
      if (!ynSiteSamePage(seen.href, page.url)) {
        return ynReadStopped("challenge", "the site sent us to another page");
      }
      if (seen.stop || (Array.isArray(seen.entries) && seen.entries.length)) break;
    }
    return {
      kind: "read",
      stop: seen.stop === "challenge" || seen.stop === "unrecognised" ? seen.stop : "",
      detail: String(seen.detail || "").slice(0, 120),
      entries: Array.isArray(seen.entries) ? seen.entries : [],
    };
  } catch (e) {
    return ynReadFailed(String((e && e.message) || e));
  } finally {
    if (tabId != null) {
      try {
        await chrome.tabs.remove(tabId);
      } catch {
        /* already closed */
      }
    }
  }
}

export {
  YN_READ_TAB_LOAD_MS,
  YN_READ_TAB_LOOKS_MS,
  ynReadGroupTab,
  ynReadWaitForLoad,
  ynReadTabFiles,
  ynReadInTab,
  ynReadViaTab,
};
