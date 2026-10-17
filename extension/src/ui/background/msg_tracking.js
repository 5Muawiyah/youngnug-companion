// background.js — the ONE tracking switch's own message, TRACKING_SET
// {tracking}, sent by the options page and the popup (the sign-up onboarding
// card reaches it through the options page: the site bridge stores the
// card's intent and asks this worker to open that page, OPEN_OPTIONS_PAGE
// below, and the page sends this) after it has ALREADY
// secured whatever host permission each newly-enabled site needs —
// chrome.permissions.request
// must run from the caller's own user gesture, which this worker never has,
// so this file only ever registers or unregisters a runtime content script
// per site once the caller's permission request already answered.
//
// Every job site is registered from the site registry (common/
// site_registry.js, a bare global loaded by index.js's importScripts): one
// content script per site, id "yn-site-<id>", running on the site's hosts
// and carrying the shared page wiring plus that site's own content file. A
// site added to the registry is registered here with no edit to this file.
// A site whose module says `legacyObserver: true` also keeps the Apply-click
// observer it had before the registry existed (LinkedIn: ynLinkedInSetTracking,
// msg_linkedin.js; Indeed and Reed: below); its registration is tied to the
// site's own, so the two are on or off together. Whether a site has one is the
// module's word, not this file's (legacy_observer.js).
//
// The written tracking object always reflects what was ACTUALLY achieved,
// never the caller's request: a registerContentScripts call can still fail
// after permission was granted (a Chrome API error), and that must read as
// off, not as a lie the popup/options page would otherwise repeat back.
//
// ynTrackingWrite comes from common/tracking_settings.js, loaded by
// index.js's own importScripts alongside common/api.js — a bare global here,
// never a second ES-bundled copy of it, same convention as ynApi/ynSettings.
import { ynLinkedInSetTracking } from "./msg_linkedin.js";
import { ynSenderIsExtensionPage, ynSenderIsAppBridge } from "./sender_kind.js";
import { ynLegacyObserverWanted } from "./legacy_observer.js";
import {
  ynInboxRegisterGmail,
  ynInboxUnregisterGmail,
  ynInboxRegisterOutlook,
  ynInboxUnregisterOutlook,
} from "./msg_inbox.js";

const YN_IN_SCRIPT_ID = "yn-indeed-apply-observer";
const YN_IN_MATCHES = ["https://*.indeed.com/*", "https://uk.indeed.com/*"];
const YN_IN_OBSERVER_FILES = [
  "common/api.js",
  "common/overlay_box.js",
  "content/capture.js",
  "content/indeed_apply_observer.js",
];

const YN_RE_SCRIPT_ID = "yn-reed-apply-observer";
const YN_RE_MATCHES = ["https://www.reed.co.uk/*"];
const YN_RE_OBSERVER_FILES = [
  "common/api.js",
  "common/overlay_box.js",
  "content/capture.js",
  "content/adapters/reed.js",
  "content/reed_apply_observer.js",
];

// The registered script of every registry site. The shared files come first
// (the settings the wiring asks, the on-page box it paints on, the generic
// check it runs on an applications page, the wiring itself), then the site's
// own file.
const YN_SITE_SCRIPT_PREFIX = "yn-site-";
const YN_SITE_SHARED_FILES = [
  "common/tracking_settings.js",
  "common/overlay_box.js",
  "common/challenge_detect.js",
  "common/site_wire.js",
];

/** The registry's sites, or none when the registry did not load. */
function ynRegistrySites() {
  return Array.isArray(globalThis.YN_SITES) ? globalThis.YN_SITES : [];
}

function ynSiteScriptId(site) {
  return YN_SITE_SCRIPT_PREFIX + site.id;
}

function ynSiteScriptFiles(site) {
  return [...YN_SITE_SHARED_FILES, `content/sites/${site.id}.js`];
}

/** Register or unregister ONE runtime content script by id — the same
 * unregister-first, best-effort-register shape ynLinkedInSetTracking
 * already uses, generalised so Indeed and Reed do not need their own copy
 * of it. */
async function ynTrackingSetScript(id, matches, files, on) {
  if (typeof chrome === "undefined" || !chrome.scripting) {
    return { ok: false, on: false };
  }
  try {
    const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [id] });
    if (existing.length) await chrome.scripting.unregisterContentScripts({ ids: [id] });
  } catch {
    /* nothing registered yet — fine */
  }
  if (!on) return { ok: true, on: false };
  try {
    await chrome.scripting.registerContentScripts([
      { id, matches, js: files, runAt: "document_idle", persistAcrossSessions: true },
    ]);
    return { ok: true, on: true };
  } catch (e) {
    // No host permission yet (the caller's own permission request was
    // dismissed, or never ran) — this site stays off.
    return { ok: false, on: false, reason: String((e && e.message) || e) };
  }
}

// How each older Apply-click observer is put on or taken off, by site id (the
// wanted state in, {on} out). This only knows HOW. Whether a site is watched by
// one is the site's module's say-so (`legacyObserver`, see legacy_observer.js).
const YN_LEGACY_OBSERVER_SETTERS = {
  linkedin: (on) => ynLinkedInSetTracking(on),
  indeed: (on) => ynTrackingSetScript(YN_IN_SCRIPT_ID, YN_IN_MATCHES, YN_IN_OBSERVER_FILES, on),
  reed: (on) => ynTrackingSetScript(YN_RE_SCRIPT_ID, YN_RE_MATCHES, YN_RE_OBSERVER_FILES, on),
};

/** Register or unregister one registry site's scripts (its own, and the
 * older observer where its module says it still has one) and answer whether
 * it is on. The older observer is only registered where the site's own script
 * was, and a site whose older observer refused (or whose module claims one the
 * worker does not have, so that nothing would watch the click) is taken down
 * again, so the two never differ. A site whose module says it has none is told
 * to take any left over by an earlier build away, so one click is never watched
 * by both. */
async function ynTrackingSetSite(site, want) {
  const own = await ynTrackingSetScript(
    ynSiteScriptId(site),
    site.hosts,
    ynSiteScriptFiles(site),
    want,
  );
  let on = !!(own && own.on);
  const wanted = ynLegacyObserverWanted(site.id);
  const setLegacy = YN_LEGACY_OBSERVER_SETTERS[site.id];
  const old = setLegacy ? await setLegacy(wanted && want && on) : null;
  if (wanted && on && !(old && old.on)) {
    await ynTrackingSetScript(ynSiteScriptId(site), site.hosts, ynSiteScriptFiles(site), false);
    on = false;
  }
  return on;
}

/** Apply every site's desired on/off state and return what was actually
 * achieved, one flag per site — never the caller's request. */
async function ynTrackingApplySites(sites) {
  const wanted = sites || {};
  const achieved = {};
  for (const site of ynRegistrySites()) {
    achieved[site.id] = await ynTrackingSetSite(site, !!wanted[site.id]);
  }
  let gmailOn = false;
  try {
    if (wanted.gmail) {
      await ynInboxRegisterGmail();
      gmailOn = true;
    } else {
      await ynInboxUnregisterGmail();
    }
  } catch {
    gmailOn = false;
  }
  let outlookOn = false;
  try {
    if (wanted.outlook) {
      await ynInboxRegisterOutlook();
      outlookOn = true;
    } else {
      await ynInboxUnregisterOutlook();
    }
  } catch {
    outlookOn = false;
  }
  return { ...achieved, gmail: gmailOn, outlook: outlookOn };
}

/** Put every registry site's scripts back as the stored settings say: on
 * for a site whose tracking is on (master included), off for the rest. Run
 * at install and start-up, since a browser or extension update can drop a
 * runtime registration. Best-effort: a failure leaves that site as it was. */
async function ynTrackingReregisterSites() {
  if (typeof chrome === "undefined" || !chrome.storage) return;
  try {
    const tracking = await ynTrackingRead(chrome.storage.local);
    for (const site of ynRegistrySites()) {
      await ynTrackingSetSite(site, ynTrackingSiteOn(tracking, site.id));
    }
  } catch {
    /* best-effort re-apply */
  }
}

/** The daily-read flags to store: a site's sync switch sits under its own
 * tracking switch, which sits under the master, so a flag survives only when
 * the master was requested on, the site's own switch was ACHIEVED on, and the
 * sync flag itself was requested on. Anything else stores false. */
function ynTrackingSyncAchieved(requested, achieved) {
  const asked = requested.sync && typeof requested.sync === "object" ? requested.sync : {};
  const out = {};
  for (const site of YN_TRACKING_SYNC_SITES) {
    out[site] = !!requested.on && achieved[site] === true && asked[site] === true;
  }
  return out;
}

async function ynHandleTrackingSettingsMessages(msg, sender) {
  switch (msg.type) {
    case "TRACKING_GET": {
      // The site bridge's own announce (app_bridge.js's YN_EXT_READY) reads
      // the current state through here rather than chrome.storage.local
      // directly — app_bridge.js is a STATIC content script pinned by
      // tests/test_extension_inbox_manifest_pin.py, so it never gains a new
      // sibling script file; going through the worker needs no manifest
      // change at all.
      const tracking = await ynTrackingRead(chrome.storage.local);
      return { ok: true, tracking };
    }
    case "TRACKING_SET": {
      // The Companion's own pages only (the options page, which Chrome opens
      // in a tab, and the popup, which has none): a content script on some
      // web page has no business flipping every tracking switch at once.
      // Decided by the sender's address, not by sender.tab, which the
      // options page carries too (sender_kind.js).
      if (!ynSenderIsExtensionPage(sender)) {
        return { ok: false, error: "only the Companion's own pages can change this setting" };
      }
      const requested =
        msg.tracking && typeof msg.tracking === "object" ? msg.tracking : {};
      const achieved = requested.on
        ? await ynTrackingApplySites(requested.sites)
        : await ynTrackingApplySites({}); // master off: every site unregisters
      const tracking = await ynTrackingWrite(chrome.storage.local, {
        on: !!requested.on,
        sites: achieved,
        sync: ynTrackingSyncAchieved(requested, achieved),
        autosave: requested.autosave !== false,
      });
      return { ok: true, tracking };
    }
    case "OPEN_OPTIONS_PAGE": {
      // The site's two "open the Companion's settings" buttons (the Settings
      // page's YN_OPEN_SETTINGS and the sign-up onboarding card's
      // YN_TRACKING_ONBOARD_ON) reach the site bridge, a content script,
      // which has no chrome.runtime.openOptionsPage, so the bridge asks here.
      // Only the bridge on YoungNug's own hosts (sender_kind.js); any other
      // sender is refused. Opening the page is all this does: it switches
      // nothing on and stores nothing (the onboarding intent is the bridge's
      // own write, made before it asks).
      if (!ynSenderIsAppBridge(sender)) {
        return { ok: false, error: "only the YoungNug site can open the Companion's settings" };
      }
      try {
        await chrome.runtime.openOptionsPage();
      } catch {
        return { ok: false, error: "the Companion's settings could not be opened" };
      }
      return { ok: true };
    }
    default:
      return undefined;
  }
}

export {
  YN_IN_SCRIPT_ID,
  YN_IN_MATCHES,
  YN_IN_OBSERVER_FILES,
  YN_RE_SCRIPT_ID,
  YN_RE_MATCHES,
  YN_RE_OBSERVER_FILES,
  YN_SITE_SCRIPT_PREFIX,
  YN_SITE_SHARED_FILES,
  ynRegistrySites,
  ynSiteScriptId,
  ynSiteScriptFiles,
  ynTrackingSetScript,
  ynTrackingApplySites,
  ynTrackingReregisterSites,
  ynHandleTrackingSettingsMessages,
};
