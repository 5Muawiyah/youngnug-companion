/**
 * common/tracking_settings.js's own shape — defaults, the migration from the
 * three old per-feature keys, the bringing-up-to-date of an older stored
 * shape, sanitize (defence in depth against a corrupted storage blob), the
 * master-gated siteOn/syncOn helpers, the change listener, and the
 * read/write round trip against a fake chrome.storage.local. Pure logic, no
 * DOM.
 *
 * Run: node tests/ext_fixtures/run_tracking_settings.mjs
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..", "..");
const require = createRequire(import.meta.url);
const {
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
} = require(path.join(root, "extension", "common", "tracking_settings.js"));

let failures = 0;
function check(name, fn) {
  try {
    fn();
    console.log("  ok   " + name);
  } catch (e) {
    failures += 1;
    console.error("  FAIL " + name + " — " + e.message);
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function fakeStorage(initial) {
  const store = { ...initial };
  return {
    store,
    get: async (defaults) => {
      const out = { ...defaults };
      for (const k of Object.keys(out)) if (k in store) out[k] = store[k];
      return out;
    },
    set: async (obj) => {
      Object.assign(store, obj);
    },
  };
}

// ── shape / defaults ──────────────────────────────────────────────────────
check("YN_TRACKING_SITES names exactly the six sites, in the stored order", () => {
  assert(
    JSON.stringify(YN_TRACKING_SITES) ===
      JSON.stringify(["linkedin", "indeed", "reed", "civil_service", "gmail", "outlook"]),
    JSON.stringify(YN_TRACKING_SITES),
  );
});

check("YN_TRACKING_SYNC_SITES is the four job sites, a subset of the sites", () => {
  assert(
    JSON.stringify(YN_TRACKING_SYNC_SITES) ===
      JSON.stringify(["linkedin", "indeed", "reed", "civil_service"]),
    JSON.stringify(YN_TRACKING_SYNC_SITES),
  );
  for (const s of YN_TRACKING_SYNC_SITES) assert(YN_TRACKING_SITES.includes(s), s);
});

check("every site has a label, Civil Service Jobs included", () => {
  for (const s of YN_TRACKING_SITES) {
    assert(typeof YN_TRACKING_SITE_LABELS[s] === "string" && YN_TRACKING_SITE_LABELS[s], s);
  }
  assert(YN_TRACKING_SITE_LABELS.civil_service === "Civil Service Jobs");
});

check("defaults: master off, every site off, every daily read off, autosave on", () => {
  const d = ynTrackingDefaults();
  assert(d.on === false, "master should default off");
  assert(d.autosave === true, "autosave should default on");
  for (const s of YN_TRACKING_SITES) {
    assert(d.sites[s] === false, `${s} should default off`);
  }
  for (const s of YN_TRACKING_SYNC_SITES) {
    assert(d.sync[s] === false, `${s} sync should default off`);
  }
  assert(
    JSON.stringify(Object.keys(d)) === JSON.stringify(["on", "sites", "sync", "autosave"]),
    JSON.stringify(Object.keys(d)),
  );
  assert(Object.keys(d.sync).length === 4, "sync names only the four job sites");
});

// ── migration from the three old keys ────────────────────────────────────
check("migration: a fresh install (no old keys at all) matches defaults", () => {
  const migrated = ynTrackingMigrateFromOldKeys({});
  assert(JSON.stringify(migrated) === JSON.stringify(ynTrackingDefaults()), JSON.stringify(migrated));
});

check("migration: LinkedIn-only maps to sites.linkedin, master on, nothing else", () => {
  const migrated = ynTrackingMigrateFromOldKeys({ linkedinTrackingOn: true });
  assert(migrated.on === true, "master should read on");
  assert(migrated.sites.linkedin === true);
  assert(migrated.sites.indeed === false && migrated.sites.reed === false);
  assert(migrated.sites.gmail === false && migrated.sites.outlook === false);
  assert(migrated.sites.civil_service === false, "a newer site is never guessed on");
  assert(migrated.autosave === true, "autosave key absent -> default on");
  for (const s of YN_TRACKING_SYNC_SITES) assert(migrated.sync[s] === false, `${s} sync`);
});

check("migration: the old inbox switch maps to BOTH gmail and outlook", () => {
  const migrated = ynTrackingMigrateFromOldKeys({ inboxTrackingEnabled: true });
  assert(migrated.on === true);
  assert(migrated.sites.gmail === true && migrated.sites.outlook === true);
  assert(migrated.sites.linkedin === false);
});

check("migration: autosaveAnswersOn=false carries through, never guessed back to true", () => {
  const migrated = ynTrackingMigrateFromOldKeys({ autosaveAnswersOn: false });
  assert(migrated.autosave === false, JSON.stringify(migrated));
});

check("migration: all three old keys on at once", () => {
  const migrated = ynTrackingMigrateFromOldKeys({
    linkedinTrackingOn: true,
    inboxTrackingEnabled: true,
    autosaveAnswersOn: true,
  });
  assert(migrated.on === true);
  assert(migrated.sites.linkedin && migrated.sites.gmail && migrated.sites.outlook);
  assert(migrated.sites.indeed === false && migrated.sites.reed === false);
  for (const s of YN_TRACKING_SYNC_SITES) assert(migrated.sync[s] === false, `${s} sync`);
});

// ── sanitize: defence in depth ────────────────────────────────────────────
check("sanitize: null/garbage input returns the safe defaults", () => {
  assert(JSON.stringify(ynTrackingSanitize(null)) === JSON.stringify(ynTrackingDefaults()));
  assert(JSON.stringify(ynTrackingSanitize("not an object")) === JSON.stringify(ynTrackingDefaults()));
});

check("sanitize: an unknown site key in a hand-edited blob is dropped, known ones kept", () => {
  const cleaned = ynTrackingSanitize({
    on: true,
    sites: { linkedin: true, made_up_site: true },
    autosave: false,
  });
  assert(cleaned.sites.linkedin === true);
  assert(!("made_up_site" in cleaned.sites), "an unknown site key must not survive sanitize");
  assert(cleaned.on === true && cleaned.autosave === false);
});

check("sanitize: the 0.20 shape (no sync, no civil_service) reads with the new keys false", () => {
  const olderStored = {
    on: true,
    sites: { linkedin: true, indeed: false, reed: true, gmail: true, outlook: false },
    autosave: false,
  };
  const cleaned = ynTrackingSanitize(olderStored);
  assert(cleaned.on === true && cleaned.autosave === false, JSON.stringify(cleaned));
  assert(cleaned.sites.linkedin === true && cleaned.sites.reed === true && cleaned.sites.gmail === true);
  assert(cleaned.sites.indeed === false && cleaned.sites.outlook === false);
  assert(cleaned.sites.civil_service === false, "the new site reads off");
  for (const s of YN_TRACKING_SYNC_SITES) assert(cleaned.sync[s] === false, `${s} sync reads off`);
  assert(
    JSON.stringify(Object.keys(cleaned)) === JSON.stringify(["on", "sites", "sync", "autosave"]),
    JSON.stringify(Object.keys(cleaned)),
  );
  assert(
    JSON.stringify(Object.keys(cleaned.sites)) === JSON.stringify(YN_TRACKING_SITES),
    JSON.stringify(Object.keys(cleaned.sites)),
  );
});

check("sanitize: a value that is not a boolean is dropped, never coerced", () => {
  const odd = [1, 0, "true", "false", "", null, undefined, {}, [], [true], NaN];
  for (const v of odd) {
    const cleaned = ynTrackingSanitize({
      on: v,
      sites: { linkedin: v, civil_service: v, gmail: v },
      sync: { linkedin: v, civil_service: v },
      autosave: v,
    });
    assert(cleaned.on === false, `on from ${JSON.stringify(v)}`);
    assert(cleaned.sites.linkedin === false && cleaned.sites.civil_service === false, "sites");
    assert(cleaned.sites.gmail === false, "gmail");
    assert(cleaned.sync.linkedin === false && cleaned.sync.civil_service === false, "sync");
    assert(cleaned.autosave === true, `autosave keeps its default for ${JSON.stringify(v)}`);
  }
});

check("sanitize: sites or sync that are not plain objects read as every flag off", () => {
  for (const bad of ["x", 7, true, [], [true, true], null]) {
    const cleaned = ynTrackingSanitize({ on: true, sites: bad, sync: bad });
    assert(cleaned.on === true, "the top level still reads");
    assert(Object.values(cleaned.sites).every((v) => v === false), JSON.stringify(cleaned.sites));
    assert(Object.values(cleaned.sync).every((v) => v === false), JSON.stringify(cleaned.sync));
  }
  const arr = ynTrackingSanitize([true, true]);
  assert(JSON.stringify(arr) === JSON.stringify(ynTrackingDefaults()), "an array is not a settings object");
});

check("sanitize: unknown keys are dropped at every level, sync included", () => {
  const cleaned = ynTrackingSanitize({
    on: true,
    extra: 1,
    sites: { civil_service: true, fifth: true },
    sync: { civil_service: true, gmail: true, outlook: true, fifth: true },
    autosave: true,
  });
  assert(!("extra" in cleaned), "top level");
  assert(!("fifth" in cleaned.sites) && !("fifth" in cleaned.sync), "unknown site");
  assert(!("gmail" in cleaned.sync) && !("outlook" in cleaned.sync), "the inbox readers have no daily read");
  assert(cleaned.sites.civil_service === true && cleaned.sync.civil_service === true);
});

check("sanitize: a daily read under a site that is off reads off", () => {
  const cleaned = ynTrackingSanitize({
    on: true,
    sites: { linkedin: false, indeed: true },
    sync: { linkedin: true, indeed: true },
  });
  assert(cleaned.sync.linkedin === false, "linkedin sync sits under linkedin's own switch");
  assert(cleaned.sync.indeed === true);
});

check("sanitize: reading twice changes nothing (idempotent)", () => {
  const once = ynTrackingSanitize({ on: true, sites: { reed: true }, sync: { reed: true } });
  assert(JSON.stringify(ynTrackingSanitize(once)) === JSON.stringify(once));
});

// ── siteOn / syncOn: the master gates everything ─────────────────────────
check("siteOn / syncOn: the master off makes every answer false, whatever the flags hold", () => {
  const everything = {
    on: false,
    sites: Object.fromEntries(YN_TRACKING_SITES.map((s) => [s, true])),
    sync: Object.fromEntries(YN_TRACKING_SYNC_SITES.map((s) => [s, true])),
    autosave: true,
  };
  for (const s of YN_TRACKING_SITES) {
    assert(ynTrackingSiteOn(everything, s) === false, `siteOn(${s}) with the master off`);
    assert(ynTrackingSyncOn(everything, s) === false, `syncOn(${s}) with the master off`);
  }
  const masterOn = { ...everything, on: true };
  for (const s of YN_TRACKING_SITES) assert(ynTrackingSiteOn(masterOn, s) === true, `siteOn(${s})`);
  for (const s of YN_TRACKING_SYNC_SITES) assert(ynTrackingSyncOn(masterOn, s) === true, `syncOn(${s})`);
});

check("siteOn / syncOn: the daily read needs the master, the site and its own switch", () => {
  const base = ynTrackingDefaults();
  base.on = true;
  base.sites.reed = true;
  assert(ynTrackingSiteOn(base, "reed") === true);
  assert(ynTrackingSyncOn(base, "reed") === false, "site on, daily read still off");
  base.sync.reed = true;
  assert(ynTrackingSyncOn(base, "reed") === true);
  assert(ynTrackingSiteOn(base, "indeed") === false && ynTrackingSyncOn(base, "indeed") === false);
  base.sites.reed = false;
  assert(ynTrackingSyncOn(base, "reed") === false, "the site switched off ends its daily read");
});

check("siteOn / syncOn: an unknown site, an inbox site's daily read and garbage are all false", () => {
  const all = ynTrackingSanitize({
    on: true,
    sites: Object.fromEntries(YN_TRACKING_SITES.map((s) => [s, true])),
    sync: Object.fromEntries(YN_TRACKING_SYNC_SITES.map((s) => [s, true])),
  });
  for (const unknown of ["fifth", "", "constructor", "__proto__", undefined, null, 3]) {
    assert(ynTrackingSiteOn(all, unknown) === false, `siteOn(${String(unknown)})`);
    assert(ynTrackingSyncOn(all, unknown) === false, `syncOn(${String(unknown)})`);
  }
  assert(ynTrackingSyncOn(all, "gmail") === false && ynTrackingSyncOn(all, "outlook") === false);
  for (const junk of [null, undefined, "on", 1, [], {}]) {
    assert(ynTrackingSiteOn(junk, "linkedin") === false, `siteOn over ${JSON.stringify(junk)}`);
    assert(ynTrackingSyncOn(junk, "linkedin") === false, `syncOn over ${JSON.stringify(junk)}`);
  }
});

// ── the change listener ──────────────────────────────────────────────────
function fakeChrome() {
  const listeners = new Set();
  return {
    listeners,
    storage: {
      onChanged: {
        addListener: (fn) => listeners.add(fn),
        removeListener: (fn) => listeners.delete(fn),
      },
    },
    fire: (changes, area = "local") => {
      for (const fn of [...listeners]) fn(changes, area);
    },
  };
}

check("change listener: calls back with clean next and previous for a local tracking change", () => {
  const api = fakeChrome();
  const seen = [];
  ynTrackingOnChange((next, prev) => seen.push([next, prev]), api);
  api.fire({
    [YN_TRACKING_KEY]: {
      oldValue: { on: false, sites: { reed: true }, autosave: true },
      newValue: { on: true, sites: { reed: true, civil_service: true }, sync: { reed: true }, junk: 1 },
    },
  });
  assert(seen.length === 1, "one call");
  const [next, prev] = seen[0];
  assert(next.on === true && next.sites.civil_service === true && next.sync.reed === true);
  assert(!("junk" in next), "the next value is clean");
  assert(prev.on === false && prev.sites.reed === true, "the previous value is clean too");
  assert(prev.sync.reed === false, "an old shape reads with its daily read off");
});

check("change listener: ignores other areas and other keys", () => {
  const api = fakeChrome();
  let calls = 0;
  ynTrackingOnChange(() => (calls += 1), api);
  api.fire({ [YN_TRACKING_KEY]: { newValue: { on: true } } }, "sync");
  api.fire({ [YN_TRACKING_KEY]: { newValue: { on: true } } }, "session");
  api.fire({ somethingElse: { newValue: 1 } });
  api.fire(undefined);
  assert(calls === 0, `calls: ${calls}`);
});

check("change listener: a removed key reads as everything off", () => {
  const api = fakeChrome();
  const seen = [];
  ynTrackingOnChange((next, prev) => seen.push([next, prev]), api);
  api.fire({ [YN_TRACKING_KEY]: { oldValue: { on: true, sites: { linkedin: true } } } });
  assert(seen.length === 1);
  assert(seen[0][0].on === false && Object.values(seen[0][0].sites).every((v) => v === false));
  assert(seen[0][1].on === true && seen[0][1].sites.linkedin === true);
});

check("change listener: the returned function stops it; no chrome.storage is a quiet no-op", () => {
  const api = fakeChrome();
  let calls = 0;
  const stop = ynTrackingOnChange(() => (calls += 1), api);
  api.fire({ [YN_TRACKING_KEY]: { newValue: { on: true } } });
  stop();
  api.fire({ [YN_TRACKING_KEY]: { newValue: { on: false } } });
  assert(calls === 1, `calls: ${calls}`);
  assert(api.listeners.size === 0, "the listener is removed");
  for (const none of [{}, { storage: {} }, { storage: { onChanged: {} } }]) {
    const noop = ynTrackingOnChange(() => {}, none);
    assert(typeof noop === "function");
    noop();
  }
});

// ── read/write round trip against a fake storage ─────────────────────────
async function main() {
  {
    const storage = fakeStorage({}); // nothing stored — a fresh install
    const tracking = await ynTrackingRead(storage);
    check("read: a fresh install migrates to (and persists) the defaults", () => {
      assert(JSON.stringify(tracking) === JSON.stringify(ynTrackingDefaults()), JSON.stringify(tracking));
      assert(storage.store.tracking, "the migrated object must be written back");
    });
  }
  {
    const storage = fakeStorage({ linkedinTrackingOn: true, autosaveAnswersOn: false });
    const tracking = await ynTrackingRead(storage);
    check("read: migrates the old keys exactly once and writes the merged object", () => {
      assert(tracking.on === true && tracking.sites.linkedin === true);
      assert(tracking.autosave === false);
      assert(storage.store.tracking.on === true);
    });
    // a second read must NOT re-migrate (it should just return the stored object)
    storage.store.linkedinTrackingOn = false; // even if the old key later changed
    const second = await ynTrackingRead(storage);
    check("read: a second read never re-migrates from the (now stale) old keys", () => {
      assert(second.on === true && second.sites.linkedin === true, JSON.stringify(second));
    });
  }
  {
    const storage = fakeStorage({ tracking: { on: true, sites: { linkedin: true }, autosave: true } });
    await ynTrackingWrite(storage, { on: false, sites: {}, autosave: true, extra: "dropped" });
    check("write: persists a sanitized object, drops unknown top-level fields", () => {
      assert(storage.store.tracking.on === false);
      assert(!("extra" in storage.store.tracking));
      assert(storage.store.tracking.sites.linkedin === false);
    });
  }
  {
    // A profile that last ran the 0.20 build: the stored object has no sync
    // block and no civil_service key.
    const olderStored = {
      on: true,
      sites: { linkedin: true, indeed: false, reed: true, gmail: true, outlook: false },
      autosave: false,
    };
    const storage = fakeStorage({ tracking: JSON.parse(JSON.stringify(olderStored)) });
    const tracking = await ynTrackingRead(storage);
    check("read: a stored 0.20 object comes back with the new keys false and nothing lost", () => {
      assert(tracking.on === true && tracking.autosave === false);
      assert(tracking.sites.linkedin === true && tracking.sites.reed === true && tracking.sites.gmail === true);
      assert(tracking.sites.civil_service === false);
      for (const s of YN_TRACKING_SYNC_SITES) assert(tracking.sync[s] === false, `${s} sync`);
    });
    check("read: the upgrade is not written back (a read never overwrites)", () => {
      assert(JSON.stringify(storage.store.tracking) === JSON.stringify(olderStored), JSON.stringify(storage.store.tracking));
    });
    const reedOn = await ynTrackingReadSiteOn(storage, "reed");
    const cs = await ynTrackingReadSiteOn(storage, "civil_service");
    const reedSync0 = await ynTrackingReadSyncOn(storage, "reed");
    check("siteOn / syncOn over storage: reed on, civil_service off, no daily read yet", () => {
      assert(reedOn === true && cs === false && reedSync0 === false, JSON.stringify([reedOn, cs, reedSync0]));
    });
    await ynTrackingWrite(storage, { ...tracking, sync: { reed: true } });
    check("write: the next write stores the clean new shape, daily read included", () => {
      assert(storage.store.tracking.sync.reed === true);
      assert(storage.store.tracking.sites.civil_service === false);
      assert(
        JSON.stringify(Object.keys(storage.store.tracking)) ===
          JSON.stringify(["on", "sites", "sync", "autosave"]),
      );
    });
    const reedSync1 = await ynTrackingReadSyncOn(storage, "reed");
    await ynTrackingWrite(storage, { ...tracking, on: false, sync: { reed: true } });
    const siteOff = await ynTrackingReadSiteOn(storage, "reed");
    const syncOff = await ynTrackingReadSyncOn(storage, "reed");
    check("siteOn / syncOn over storage: the daily read on, then the master off stops both", () => {
      assert(reedSync1 === true, "reed's daily read is on");
      assert(siteOff === false && syncOff === false, JSON.stringify([siteOff, syncOff]));
    });
  }
  {
    const storage = fakeStorage({});
    await ynTrackingWrite(storage, {
      on: true,
      sites: { civil_service: true, gmail: "yes" },
      sync: { civil_service: true, gmail: true, made_up: true },
      extra: 1,
    });
    check("write: drops unknown keys and non-boolean values in sites and sync", () => {
      const t = storage.store.tracking;
      assert(t.sites.civil_service === true && t.sites.gmail === false, JSON.stringify(t.sites));
      assert(t.sync.civil_service === true, JSON.stringify(t.sync));
      assert(!("gmail" in t.sync) && !("made_up" in t.sync) && !("extra" in t));
    });
  }

  check("summary line: off", () => {
    assert(ynTrackingSummaryLine({ on: false, sites: {} }) === "Tracking: off");
  });
  check("summary line: on with two sites named, comma separated", () => {
    const line = ynTrackingSummaryLine({ on: true, sites: { linkedin: true, gmail: true, indeed: false } });
    assert(line === "Tracking: on · LinkedIn, Gmail", line);
  });
  check("summary line: Civil Service Jobs is named by its label", () => {
    const line = ynTrackingSummaryLine({ on: true, sites: { reed: true, civil_service: true } });
    assert(line === "Tracking: on · Reed, Civil Service Jobs", line);
  });
  check("summary line: on with nothing selected yet", () => {
    assert(ynTrackingSummaryLine({ on: true, sites: {} }) === "Tracking: on");
  });

  if (failures) {
    console.error(failures + " failure(s)");
    process.exit(1);
  }
  console.log("run_tracking_settings: all pass");
}

main();
