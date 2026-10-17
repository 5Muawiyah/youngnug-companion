/**
 * the options page's own tracking card (extension/src/ui/options/
 * tracking_ui.js), proved against the REAL options.html + built options.js,
 * the same jsdom-plus-vm technique run_user_scripts.mjs already uses for
 * this page. Covers: the shape rendered on load (including migration from
 * the three old keys), ONE chrome.permissions.request call per master-on
 * carrying every enabled site's origin, and a refused permission turning
 * the site back off (never left showing a state that never happened).
 *
 * Run: node tests/ext_fixtures/run_tracking_options_ui.mjs
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..", "..");
const require = createRequire(path.join(root, "frontend", "package.json"));
const { JSDOM } = require("jsdom");
const EXT = path.join(root, "extension");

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
const tick = () => new Promise((r) => setTimeout(r, 0));

function loadOptions(storage, opts = {}) {
  const html = readFileSync(path.join(EXT, "options.html"), "utf8");
  const dom = new JSDOM(html, {
    url: "chrome-extension://abcdefgh/options.html",
    runScripts: "outside-only",
    pretendToBeVisual: true,
  });
  const win = dom.window;
  const listeners = {};
  win.EventTarget.prototype.addEventListener = function (type, fn) {
    const id = this.id || "";
    listeners[id] = listeners[id] || {};
    listeners[id][type] = fn;
  };
  const permissionRequests = [];
  const sentMessages = [];
  const onChangedListeners = [];
  win.chrome = {
    runtime: {
      id: "abcdefgh",
      lastError: null,
      sendMessage: async (msg) => {
        sentMessages.push(msg);
        if (msg.type === "TRACKING_SET") {
          if (opts.trackingSetResponder) return opts.trackingSetResponder(msg);
          // Default stub background: everything requested is achieved.
          return { ok: true, tracking: { ...msg.tracking, sites: { ...msg.tracking.sites } } };
        }
        return { ok: false };
      },
      onMessage: { addListener: () => {} },
    },
    storage: {
      local: {
        get: async (d) => {
          const out = { ...(d || {}) };
          for (const k of Object.keys(out)) if (k in storage) out[k] = storage[k];
          return out;
        },
        set: async (o) => Object.assign(storage, o),
        remove: async () => {},
      },
      onChanged: {
        addListener: (fn) => onChangedListeners.push(fn),
      },
    },
    commands: { getAll: async () => [] },
    permissions: {
      request: async (p) => {
        permissionRequests.push(p);
        return opts.grantPermissions !== false;
      },
    },
  };
  win.navigator.clipboard = { writeText: async () => {} };
  for (const rel of [
    "common/api.js",
    "common/tracking_settings.js",
    "common/own_rules.js",
    "common/user_scripts.js",
    "options.js",
  ]) {
    vm.runInContext(readFileSync(path.join(EXT, ...rel.split("/")), "utf8"), dom.getInternalVMContext(), {
      filename: rel,
    });
  }
  return {
    win,
    listeners,
    permissionRequests,
    sentMessages,
    storage,
    fireStorageChanged: (changes) => {
      for (const fn of onChangedListeners) fn(changes, "local");
    },
  };
}

function switchOn(win, id) {
  return win.document.getElementById(id).getAttribute("aria-checked") === "true";
}
function switchDisabled(win, id) {
  return win.document.getElementById(id).disabled;
}

async function main() {
  // ── 1. Fresh install: every switch off, sub-rows disabled, autosave on ──
  {
    const { win } = loadOptions({});
    await tick();
    await tick();
    check("fresh install: master is off", () => assert(!switchOn(win, "track-master")));
    check("fresh install: every site row is disabled", () => {
      for (const s of ["linkedin", "indeed", "reed", "gmail", "outlook"]) {
        assert(switchDisabled(win, "track-" + s), s + " should be disabled while master is off");
      }
    });
    check("fresh install: autosave defaults ON and can be switched while the master is off", () => {
      assert(switchOn(win, "track-autosave"));
      assert(!switchDisabled(win, "track-autosave"), "the autosave row is disabled while tracking is off");
    });
  }

  // ── 2. Migration: LinkedIn was already on under the OLD key ─────────────
  {
    const { win } = loadOptions({ linkedinTrackingOn: true });
    await tick();
    await tick();
    check("migrated: master reads on (LinkedIn was already tracked)", () => assert(switchOn(win, "track-master")));
    check("migrated: LinkedIn's own row reads on and is now enabled", () => {
      assert(switchOn(win, "track-linkedin"));
      assert(!switchDisabled(win, "track-linkedin"));
    });
    check("migrated: Indeed/Reed (no old key) read off", () => {
      assert(!switchOn(win, "track-indeed"));
      assert(!switchOn(win, "track-reed"));
    });
  }

  // ── 3. Turning the master on asks for every ALREADY-picked site's origin,
  //      in ONE chrome.permissions.request call ─────────────────────────
  {
    const storage = {
      tracking: {
        on: false,
        sites: { linkedin: true, indeed: false, reed: false, gmail: true, outlook: false },
        autosave: true,
      },
    };
    const { win, listeners, permissionRequests, sentMessages } = loadOptions(storage);
    await tick();
    await tick();
    // The master is OFF here, but LinkedIn and Gmail were already
    // stored on — their rows must still SHOW that stored value (and stay
    // disabled), never reset to off just because the master is off.
    check("master off: LinkedIn's row still shows its own stored on-value", () =>
      assert(switchOn(win, "track-linkedin") && switchDisabled(win, "track-linkedin")));
    check("master off: Gmail's row still shows its own stored on-value", () =>
      assert(switchOn(win, "track-gmail") && switchDisabled(win, "track-gmail")));
    check("master off: Reed's row shows its own stored off-value", () =>
      assert(!switchOn(win, "track-reed") && switchDisabled(win, "track-reed")));
    await listeners["track-master"].click();
    await tick();
    check("master-on: exactly one permissions.request call", () => assert(permissionRequests.length === 1, permissionRequests.length));
    check("master-on: it carries LinkedIn's AND Gmail's origins, nothing else", () => {
      const origins = new Set(permissionRequests[0].origins);
      assert(origins.has("https://www.linkedin.com/*"), JSON.stringify([...origins]));
      assert(origins.has("https://mail.google.com/*"), JSON.stringify([...origins]));
      assert(!origins.has("https://www.reed.co.uk/*"), "Reed was never picked, so its origin must not be asked for");
      assert(origins.size === 2, JSON.stringify([...origins]));
    });
    check("master-on: TRACKING_SET was sent with the master on", () => {
      const sent = sentMessages.filter((m) => m.type === "TRACKING_SET");
      assert(sent.length === 1 && sent[0].tracking.on === true, JSON.stringify(sent));
    });
    check("master-on: the master switch now reads on", () => assert(switchOn(win, "track-master")));
  }

  // ── 4. A refused permission on the MASTER leaves it off, never a lie ────
  {
    const storage = {
      tracking: { on: false, sites: { linkedin: true, indeed: false, reed: false, gmail: false, outlook: false }, autosave: true },
    };
    const { win, listeners, sentMessages } = loadOptions(storage, { grantPermissions: false });
    await tick();
    await tick();
    await listeners["track-master"].click();
    await tick();
    check("master refused: stays off", () => assert(!switchOn(win, "track-master")));
    check("master refused: says so in the message line", () =>
      assert(/permission was not granted/i.test(win.document.getElementById("track-msg").textContent)));
    check("master refused: TRACKING_SET is never sent", () =>
      assert(sentMessages.filter((m) => m.type === "TRACKING_SET").length === 0));
  }

  // ── 5. Turning ONE site on (master already on) asks for just that site's
  //      origin; a refusal turns that site back off, others untouched ─────
  {
    const storage = {
      tracking: { on: true, sites: { linkedin: true, indeed: false, reed: false, gmail: false, outlook: false }, autosave: true },
    };
    const { win, listeners, permissionRequests } = loadOptions(storage, { grantPermissions: false });
    await tick();
    await tick();
    check("site row: enabled while master is on", () => assert(!switchDisabled(win, "track-indeed")));
    await listeners["track-indeed"].click();
    await tick();
    check("site-on: the request carries only Indeed's own origins", () => {
      const last = permissionRequests[permissionRequests.length - 1];
      assert(
        JSON.stringify([...last.origins].sort()) ===
          JSON.stringify(["https://*.indeed.com/*", "https://uk.indeed.com/*"].sort()),
        JSON.stringify(last.origins),
      );
    });
    check("site refused: Indeed's row turns itself back off", () => assert(!switchOn(win, "track-indeed")));
    check("site refused: LinkedIn (untouched) stays exactly as it was", () => assert(switchOn(win, "track-linkedin")));
    check("site refused: says so, naming the site", () =>
      assert(/indeed stays off/i.test(win.document.getElementById("track-msg").textContent)));
  }

  // ── 6. A registerContentScripts failure AFTER permission is granted must
  //      still read as off (the achieved state, never the request) ───────
  {
    const storage = {
      tracking: { on: false, sites: { linkedin: false, indeed: false, reed: false, gmail: false, outlook: false }, autosave: true },
    };
    const { win, listeners } = loadOptions(storage, {
      trackingSetResponder: () => ({ ok: true, tracking: { on: false, sites: { linkedin: false, indeed: false, reed: false, gmail: false, outlook: false }, autosave: true } }),
    });
    await tick();
    await tick();
    await listeners["track-master"].click();
    await tick();
    check("achieved-state: the worker's own answer wins over the request", () => assert(!switchOn(win, "track-master")));
  }

  // ── 7. The other direction: the popup's mini switch writes the SAME
  //      storage key — this options page must repaint from that write via
  //      chrome.storage.onChanged, never stay on a stale first read ───────
  {
    const storage = {
      tracking: { on: false, sites: { linkedin: false, indeed: false, reed: false, gmail: false, outlook: false }, autosave: true },
    };
    const { win, fireStorageChanged } = loadOptions(storage);
    await tick();
    await tick();
    check("options before an external change: master reads off", () => assert(!switchOn(win, "track-master")));
    const changedTo = { on: true, sites: { linkedin: true, indeed: false, reed: false, gmail: false, outlook: false }, autosave: true };
    fireStorageChanged({ tracking: { newValue: changedTo, oldValue: storage.tracking } });
    await tick();
    check("options after the popup's own write: master now reads on", () => assert(switchOn(win, "track-master")));
    check("options after the popup's own write: LinkedIn's row reads on and is enabled", () => {
      assert(switchOn(win, "track-linkedin"));
      assert(!switchDisabled(win, "track-linkedin"));
    });
  }

  // ── 8. Saving answers has its own switch: with tracking never switched on,
  //      the autosave row still works, sends its own change to the worker,
  //      repaints from the answer, and the site rows stay disabled ────────
  {
    const storage = {
      tracking: { on: false, sites: { linkedin: false, indeed: false, reed: false, gmail: false, outlook: false }, autosave: true },
    };
    const { win, listeners, sentMessages } = loadOptions(storage);
    await tick();
    await tick();
    await listeners["track-autosave"].click();
    await tick();
    check("autosave with the master off: one TRACKING_SET turns autosave off and leaves the master off", () => {
      const sent = sentMessages.filter((m) => m.type === "TRACKING_SET");
      assert(sent.length === 1, JSON.stringify(sent));
      assert(sent[0].tracking.autosave === false && sent[0].tracking.on === false, JSON.stringify(sent[0]));
    });
    check("autosave with the master off: the row reads off and is still usable", () => {
      assert(!switchOn(win, "track-autosave"));
      assert(!switchDisabled(win, "track-autosave"));
    });
    check("autosave with the master off: every site row stays disabled", () => {
      for (const s of ["linkedin", "indeed", "reed", "gmail", "outlook"]) {
        assert(switchDisabled(win, "track-" + s), s + " became usable");
      }
    });
    await listeners["track-autosave"].click();
    await tick();
    check("autosave with the master off: a second click turns it back on", () => {
      const sent = sentMessages.filter((m) => m.type === "TRACKING_SET");
      assert(sent.length === 2 && sent[1].tracking.autosave === true, JSON.stringify(sent));
      assert(switchOn(win, "track-autosave"));
    });
  }

  if (failures) {
    console.error(failures + " failure(s)");
    process.exit(1);
  }
  console.log("run_tracking_options_ui: all pass");
}

main();
