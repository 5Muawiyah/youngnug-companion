(() => {
  // extension/src/common/tracking_settings/index.js
  var YN_TRACKING_KEY = "tracking";
  var YN_TRACKING_SITES = ["linkedin", "indeed", "reed", "civil_service", "gmail", "outlook"];
  var YN_TRACKING_SYNC_SITES = ["linkedin", "indeed", "reed", "civil_service"];
  var YN_TRACKING_SITE_LABELS = {
    linkedin: "LinkedIn",
    indeed: "Indeed",
    reed: "Reed",
    civil_service: "Civil Service Jobs",
    gmail: "Gmail",
    outlook: "Outlook"
  };
  var YN_TRACKING_OLD_KEYS = {
    inbox: "inboxTrackingEnabled",
    linkedin: "linkedinTrackingOn",
    autosave: "autosaveAnswersOn"
  };
  function ynTrackingDefaults() {
    const sites = {};
    for (const site of YN_TRACKING_SITES) sites[site] = false;
    const sync = {};
    for (const site of YN_TRACKING_SYNC_SITES) sync[site] = false;
    return { on: false, sites, sync, autosave: true };
  }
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
        if (typeof raw.sync[site] === "boolean") out.sync[site] = raw.sync[site] && out.sites[site];
      }
    }
    if (typeof raw.on === "boolean") out.on = raw.on;
    if (typeof raw.autosave === "boolean") out.autosave = raw.autosave;
    return out;
  }
  function ynTrackingSiteOn(tracking, site) {
    const t = ynTrackingSanitize(tracking);
    return t.on === true && t.sites[site] === true;
  }
  function ynTrackingSyncOn(tracking, site) {
    const t = ynTrackingSanitize(tracking);
    return t.on === true && t.sites[site] === true && t.sync[site] === true;
  }
  async function ynTrackingRead(storageLocal) {
    const got = await storageLocal.get({ [YN_TRACKING_KEY]: null });
    if (got[YN_TRACKING_KEY]) return ynTrackingSanitize(got[YN_TRACKING_KEY]);
    const oldKeys = Object.values(YN_TRACKING_OLD_KEYS);
    const oldDefaults = {};
    for (const k of oldKeys) oldDefaults[k] = void 0;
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
  async function ynTrackingReadSiteOn(storageLocal, site) {
    return ynTrackingSiteOn(await ynTrackingRead(storageLocal), site);
  }
  async function ynTrackingReadSyncOn(storageLocal, site) {
    return ynTrackingSyncOn(await ynTrackingRead(storageLocal), site);
  }
  function ynTrackingOnChange(callback, chromeApi) {
    const api = chromeApi || globalThis.chrome;
    const onChanged = api && api.storage && api.storage.onChanged;
    if (!onChanged || typeof onChanged.addListener !== "function") return () => {
    };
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
  function ynTrackingSummaryLine(tracking) {
    if (!tracking || !tracking.on) return "Tracking: off";
    const on = YN_TRACKING_SITES.filter((s) => tracking.sites && tracking.sites[s]).map(
      (s) => YN_TRACKING_SITE_LABELS[s]
    );
    return on.length ? `Tracking: on · ${on.join(", ")}` : "Tracking: on";
  }
  function ynTrackingDailyReadLine(tracking) {
    const t = ynTrackingSanitize(tracking);
    const on = YN_TRACKING_SYNC_SITES.filter((s) => ynTrackingSyncOn(t, s)).map(
      (s) => YN_TRACKING_SITE_LABELS[s]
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
})();
if (typeof window !== "undefined") {
  window.YN_TRACKING_KEY = globalThis.YN_TRACKING_KEY;
  window.YN_TRACKING_SITES = globalThis.YN_TRACKING_SITES;
  window.YN_TRACKING_SYNC_SITES = globalThis.YN_TRACKING_SYNC_SITES;
  window.YN_TRACKING_SITE_LABELS = globalThis.YN_TRACKING_SITE_LABELS;
  window.ynTrackingDefaults = globalThis.ynTrackingDefaults;
  window.ynTrackingMigrateFromOldKeys = globalThis.ynTrackingMigrateFromOldKeys;
  window.ynTrackingSanitize = globalThis.ynTrackingSanitize;
  window.ynTrackingSiteOn = globalThis.ynTrackingSiteOn;
  window.ynTrackingSyncOn = globalThis.ynTrackingSyncOn;
  window.ynTrackingRead = globalThis.ynTrackingRead;
  window.ynTrackingWrite = globalThis.ynTrackingWrite;
  window.ynTrackingReadSiteOn = globalThis.ynTrackingReadSiteOn;
  window.ynTrackingReadSyncOn = globalThis.ynTrackingReadSyncOn;
  window.ynTrackingOnChange = globalThis.ynTrackingOnChange;
  window.ynTrackingSummaryLine = globalThis.ynTrackingSummaryLine;
  window.ynTrackingDailyReadLine = globalThis.ynTrackingDailyReadLine;
}
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    YN_TRACKING_KEY: globalThis.YN_TRACKING_KEY,
    YN_TRACKING_SITES: globalThis.YN_TRACKING_SITES,
    YN_TRACKING_SYNC_SITES: globalThis.YN_TRACKING_SYNC_SITES,
    YN_TRACKING_SITE_LABELS: globalThis.YN_TRACKING_SITE_LABELS,
    ynTrackingDefaults: globalThis.ynTrackingDefaults,
    ynTrackingMigrateFromOldKeys: globalThis.ynTrackingMigrateFromOldKeys,
    ynTrackingSanitize: globalThis.ynTrackingSanitize,
    ynTrackingSiteOn: globalThis.ynTrackingSiteOn,
    ynTrackingSyncOn: globalThis.ynTrackingSyncOn,
    ynTrackingRead: globalThis.ynTrackingRead,
    ynTrackingWrite: globalThis.ynTrackingWrite,
    ynTrackingReadSiteOn: globalThis.ynTrackingReadSiteOn,
    ynTrackingReadSyncOn: globalThis.ynTrackingReadSyncOn,
    ynTrackingOnChange: globalThis.ynTrackingOnChange,
    ynTrackingSummaryLine: globalThis.ynTrackingSummaryLine,
    ynTrackingDailyReadLine: globalThis.ynTrackingDailyReadLine,
  };
}
