// common/tracking_settings.js — the ONE shape every tracking reader and
// writer agrees on. Before this file, three unrelated boolean keys
// (inboxTrackingEnabled, linkedinTrackingOn, autosaveAnswersOn) each owned
// their own popup switch; this module is the single place that shape lives
// now, so a reader never has to know the three old keys existed.
//
// Storage: ONE object, chrome.storage.local["tracking"] = {on, sites:
// {linkedin, indeed, reed, civil_service, gmail, outlook}, sync: {linkedin,
// indeed, reed, civil_service}, autosave}. Every function here takes the
// storage.local object explicitly (never reaches for chrome.storage.local
// itself) so it runs the same in a background page, the options page, and a
// plain Node/jsdom test with a fake storage object.
//
// Three levels of switch, each one under the one above it:
//   on              the master. Off, nothing reads anything, anywhere.
//   sites[site]     the site's own tracking switch: its page reader and its
//                   Apply-click observer run only while this is on.
//   sync[site]      the site's daily read, a SECOND switch under the site's
//                   own: the Companion opens the applications page once a
//                   day and updates the tracker. Only the four job sites
//                   have one; the inbox readers (gmail, outlook) do not.
//
// Every flag is false until the student switches it on. A stored object
// from an older build (no `sync`, no `civil_service`) reads with the missing
// keys false; a key this build does not know, and a value that is not a
// boolean, is dropped on read and again on write. A `sync` flag under a site
// whose own switch is off reads false: the daily read never outlives the
// switch above it, and switching the site back on does not bring it back.
//
// Reading never writes the upgraded shape back (a read that writes can lose
// a concurrent write); the next write stores the clean object.
//
// Migration: a first read with no "tracking" key yet builds one from
// whatever the three old keys already held (a fresh install reads all
// three as their own defaults — off, off, on — which is exactly the shape
// ynTrackingDefaults() already returns) and writes it back, once. Every
// later read just returns the stored object. Indeed, Reed and Civil Service
// Jobs are newer sites with no old key to migrate from, so they start off.
//
// No "application system confirmation page" switch exists here, or
// anywhere in this shape: no reader for one exists on a real capture, so
// there is nothing honest for a switch like that to turn on or off.

const YN_TRACKING_KEY = "tracking";
const YN_TRACKING_SITES = ["linkedin", "indeed", "reed", "civil_service", "gmail", "outlook"];
// The sites that have a daily read: the four job sites. A subset of
// YN_TRACKING_SITES, in the same order.
const YN_TRACKING_SYNC_SITES = ["linkedin", "indeed", "reed", "civil_service"];
const YN_TRACKING_SITE_LABELS = {
  linkedin: "LinkedIn",
  indeed: "Indeed",
  reed: "Reed",
  civil_service: "Civil Service Jobs",
  gmail: "Gmail",
  outlook: "Outlook",
};

// The three keys this shape replaces — read once, on migration, and never
// written to again by any code that loads this module.
const YN_TRACKING_OLD_KEYS = {
  inbox: "inboxTrackingEnabled",
  linkedin: "linkedinTrackingOn",
  autosave: "autosaveAnswersOn",
};

function ynTrackingDefaults() {
  const sites = {};
  for (const site of YN_TRACKING_SITES) sites[site] = false;
  const sync = {};
  for (const site of YN_TRACKING_SYNC_SITES) sync[site] = false;
  return { on: false, sites, sync, autosave: true };
}

/** Pure: given whatever the three old keys held (any of the three may be
 * undefined — an install that never touched one of them), build the new
 * shape. The old inbox switch requested Gmail AND every Outlook origin
 * together as one grant, so it maps to BOTH new site flags — a student who
 * had it on already granted both, so this never asks Chrome again for
 * either. The job sites other than LinkedIn have no old key: always false
 * here, never guessed on, and no daily read existed before this shape, so
 * every sync flag is false. The master itself reads on if ANY old
 * per-feature switch was already on, since that student was already being
 * tracked somewhere. */
function ynTrackingMigrateFromOldKeys(old) {
  const inboxOn = !!(old && old[YN_TRACKING_OLD_KEYS.inbox]);
  const linkedinOn = !!(old && old[YN_TRACKING_OLD_KEYS.linkedin]);
  const autosaveOn = !old || old[YN_TRACKING_OLD_KEYS.autosave] !== false;
  const out = ynTrackingDefaults();
  out.on = inboxOn || linkedinOn;
  out.sites.linkedin = linkedinOn;
  out.sites.gmail = inboxOn;
  out.sites.outlook = inboxOn;
  out.autosave = autosaveOn;
  return out;
}

function ynTrackingIsPlainObject(v) {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

/** Defence in depth against a hand-edited/corrupted storage blob (and the
 * way an older build's shape is brought up to date): never trust a stored
 * value's shape blindly, always rebuild it field by field from the known
 * names, taking a value only when it is a real boolean. */
function ynTrackingSanitize(raw) {
  const out = ynTrackingDefaults();
  if (!ynTrackingIsPlainObject(raw)) return out;
  if (ynTrackingIsPlainObject(raw.sites)) {
    for (const site of YN_TRACKING_SITES) {
      if (typeof raw.sites[site] === "boolean") out.sites[site] = raw.sites[site];
    }
  }
  if (ynTrackingIsPlainObject(raw.sync)) {
    for (const site of YN_TRACKING_SYNC_SITES) {
      // Under its site's own switch: never on while the site is off.
      if (typeof raw.sync[site] === "boolean") out.sync[site] = raw.sync[site] && out.sites[site];
    }
  }
  if (typeof raw.on === "boolean") out.on = raw.on;
  if (typeof raw.autosave === "boolean") out.autosave = raw.autosave;
  return out;
}

/** Is this site's tracking running? False whenever the master is off,
 * whatever the site's own flag holds. Pure: takes a tracking object (or
 * anything, which reads as everything off). */
function ynTrackingSiteOn(tracking, site) {
  const t = ynTrackingSanitize(tracking);
  return t.on === true && t.sites[site] === true;
}

/** Is this site's daily read allowed? Needs the master, the site's own
 * switch and its sync switch, all three. */
function ynTrackingSyncOn(tracking, site) {
  const t = ynTrackingSanitize(tracking);
  return t.on === true && t.sites[site] === true && t.sync[site] === true;
}

/** Read the merged setting, migrating from the three old keys the FIRST
 * time this runs on a given profile. `storageLocal` is chrome.storage.local
 * (or a fake with the same get/set shape, for a Node test). */
async function ynTrackingRead(storageLocal) {
  const got = await storageLocal.get({ [YN_TRACKING_KEY]: null });
  if (got[YN_TRACKING_KEY]) return ynTrackingSanitize(got[YN_TRACKING_KEY]);
  const oldKeys = Object.values(YN_TRACKING_OLD_KEYS);
  const oldDefaults = {};
  for (const k of oldKeys) oldDefaults[k] = undefined;
  const oldGot = await storageLocal.get(oldDefaults);
  const migrated = ynTrackingMigrateFromOldKeys(oldGot);
  await storageLocal.set({ [YN_TRACKING_KEY]: migrated });
  return migrated;
}

async function ynTrackingWrite(storageLocal, tracking) {
  const clean = ynTrackingSanitize(tracking);
  await storageLocal.set({ [YN_TRACKING_KEY]: clean });
  return clean;
}

/** ynTrackingSiteOn over what is stored right now. */
async function ynTrackingReadSiteOn(storageLocal, site) {
  return ynTrackingSiteOn(await ynTrackingRead(storageLocal), site);
}

/** ynTrackingSyncOn over what is stored right now. */
async function ynTrackingReadSyncOn(storageLocal, site) {
  return ynTrackingSyncOn(await ynTrackingRead(storageLocal), site);
}

/** Call `callback(next, previous)` whenever the stored tracking object
 * changes, from any page of the extension. Both arguments are clean (a
 * removed key reads as everything off). Returns a function that stops
 * listening. `chromeApi` is chrome, or a fake with storage.onChanged. */
function ynTrackingOnChange(callback, chromeApi) {
  const api = chromeApi || globalThis.chrome;
  const onChanged = api && api.storage && api.storage.onChanged;
  if (!onChanged || typeof onChanged.addListener !== "function") return () => {};
  const listener = (changes, area) => {
    if (area !== "local" || !changes || !changes[YN_TRACKING_KEY]) return;
    const change = changes[YN_TRACKING_KEY];
    callback(ynTrackingSanitize(change.newValue), ynTrackingSanitize(change.oldValue));
  };
  onChanged.addListener(listener);
  return () => {
    if (typeof onChanged.removeListener === "function") onChanged.removeListener(listener);
  };
}

/** The popup's one-line summary: "Tracking: on · LinkedIn, Gmail" or
 * "Tracking: off" — never lists autosave (a fill-time behaviour, not a
 * site being watched). */
function ynTrackingSummaryLine(tracking) {
  if (!tracking || !tracking.on) return "Tracking: off";
  const on = YN_TRACKING_SITES.filter((s) => tracking.sites && tracking.sites[s]).map(
    (s) => YN_TRACKING_SITE_LABELS[s],
  );
  return on.length ? `Tracking: on · ${on.join(", ")}` : "Tracking: on";
}

/** The popup's second line: "Daily read: LinkedIn, Reed" for the sites whose
 * daily read is allowed right now (master, site and sync switches all on), or
 * "" when there are none. */
function ynTrackingDailyReadLine(tracking) {
  const t = ynTrackingSanitize(tracking);
  const on = YN_TRACKING_SYNC_SITES.filter((s) => ynTrackingSyncOn(t, s)).map(
    (s) => YN_TRACKING_SITE_LABELS[s],
  );
  return on.length ? `Daily read: ${on.join(", ")}` : "";
}

globalThis.YN_TRACKING_KEY = YN_TRACKING_KEY;
globalThis.YN_TRACKING_SITES = YN_TRACKING_SITES;
globalThis.YN_TRACKING_SYNC_SITES = YN_TRACKING_SYNC_SITES;
globalThis.YN_TRACKING_SITE_LABELS = YN_TRACKING_SITE_LABELS;
globalThis.ynTrackingDefaults = ynTrackingDefaults;
globalThis.ynTrackingMigrateFromOldKeys = ynTrackingMigrateFromOldKeys;
globalThis.ynTrackingSanitize = ynTrackingSanitize;
globalThis.ynTrackingSiteOn = ynTrackingSiteOn;
globalThis.ynTrackingSyncOn = ynTrackingSyncOn;
globalThis.ynTrackingRead = ynTrackingRead;
globalThis.ynTrackingWrite = ynTrackingWrite;
globalThis.ynTrackingReadSiteOn = ynTrackingReadSiteOn;
globalThis.ynTrackingReadSyncOn = ynTrackingReadSyncOn;
globalThis.ynTrackingOnChange = ynTrackingOnChange;
globalThis.ynTrackingSummaryLine = ynTrackingSummaryLine;
globalThis.ynTrackingDailyReadLine = ynTrackingDailyReadLine;

export {
  YN_TRACKING_KEY,
  YN_TRACKING_SITES,
  YN_TRACKING_SYNC_SITES,
  YN_TRACKING_SITE_LABELS,
  ynTrackingDefaults,
  ynTrackingMigrateFromOldKeys,
  ynTrackingSanitize,
  ynTrackingSiteOn,
  ynTrackingSyncOn,
  ynTrackingRead,
  ynTrackingWrite,
  ynTrackingReadSiteOn,
  ynTrackingReadSyncOn,
  ynTrackingOnChange,
  ynTrackingSummaryLine,
  ynTrackingDailyReadLine,
};
