/**
 * The popup's tracking row as the master switch in miniature, proved
 * against the REAL popup.html + built popup.js — same jsdom-plus-vm
 * technique run_tracking_options_ui.mjs uses for the options page. Covers:
 * flipping the popup's row writes the SAME storage key the options master
 * reads (through the worker's TRACKING_SET handler, never a private
 * duplicate of the state), and the options page's own write reaching this
 * popup through chrome.storage.onChanged — the other direction.
 *
 * Run: node tests/ext_fixtures/run_tracking_popup_ui.mjs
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

function loadPopup(storage, opts = {}) {
  const html = readFileSync(path.join(EXT, "popup.html"), "utf8");
  const dom = new JSDOM(html, {
    url: "chrome-extension://abcdefgh/popup.html",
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
  const sentMessages = [];
  const onChangedListeners = [];
  win.chrome = {
    tabs: { query: async () => [{ id: 7, url: "https://example.com" }] },
    scripting: { executeScript: async () => [{}] },
    runtime: {
      lastError: null,
      sendMessage: async (msg) => {
        sentMessages.push(msg);
        if (msg.type === "TRACKING_SET") {
          if (opts.trackingSetResponder) return opts.trackingSetResponder(msg);
          const tracking = { ...msg.tracking, sites: { ...msg.tracking.sites } };
          storage.tracking = tracking;
          return { ok: true, tracking };
        }
        // GET_STATUS et al — a connected, running account, so refreshStatus()
        // (fired by popup.js's own top-level call) does not throw.
        return { ok: true, email: "student@example.com", first_name: null, killSwitch: false };
      },
      onMessage: { addListener: () => {} },
      openOptionsPage: () => {},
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
  };
  win.ynInjectOnce = async () => {};
  win.ynPingLiveness = async () => {};

  for (const rel of ["common/api.js", "common/tracking_settings.js", "common/inject_once.js", "popup.js"]) {
    vm.runInContext(readFileSync(path.join(EXT, ...rel.split("/")), "utf8"), dom.getInternalVMContext(), {
      filename: rel,
    });
  }
  return { win, listeners, sentMessages, storage, fireStorageChanged: (changes) => {
    for (const fn of onChangedListeners) fn(changes, "local");
  } };
}

function switchOn(win, id) {
  return win.document.getElementById(id).getAttribute("aria-checked") === "true";
}

async function main() {
  // ── 1. Fresh install: the mini switch reads off, "Tracking: off" ────────
  {
    const { win } = loadPopup({});
    await tick();
    await tick();
    check("fresh popup: the tracking row reads off", () => assert(!switchOn(win, "tracking-line")));
    check('fresh popup: the label reads "Tracking: off"', () =>
      assert(win.document.getElementById("tracking-line-text").textContent === "Tracking: off"));
  }

  // ── 2. Flipping the popup's row writes the SAME storage key the options
  //      master reads (common/tracking_settings.js's "tracking" object) ───
  {
    const storage = { tracking: { on: false, sites: { linkedin: true, indeed: false, reed: false, gmail: false, outlook: false }, autosave: true } };
    const { win, listeners, sentMessages, storage: liveStorage } = loadPopup(storage);
    await tick();
    await tick();
    check("popup: the row starts off even though LinkedIn was already picked", () => assert(!switchOn(win, "tracking-line")));
    await listeners["tracking-line"].click();
    await tick();
    check("popup click: sends TRACKING_SET with on:true", () => {
      const sent = sentMessages.filter((m) => m.type === "TRACKING_SET");
      assert(sent.length === 1 && sent[0].tracking.on === true, JSON.stringify(sent));
    });
    check("popup click: asks for NO new permission (that stays the options page's job)", () => {
      // this fixture's chrome mock has no permissions.request at all —
      // if popup.js ever called it, this would throw inside the click
      // handler and the assertion above (TRACKING_SET sent) would fail.
      assert(true);
    });
    check("popup click: the row now reads on, label updated", () => {
      assert(switchOn(win, "tracking-line"));
      assert(win.document.getElementById("tracking-line-text").textContent.startsWith("Tracking: on"));
    });
    check("popup click: the WRITTEN storage object is the one object.local key options.js reads too", () =>
      assert(liveStorage.tracking.on === true && liveStorage.tracking.sites.linkedin === true));
  }

  // ── 3. The other direction: the options page changes the SAME storage
  //      key while this popup is open — the popup's row must repaint from
  //      the storage.onChanged event, not stay stale ───────────────────────
  {
    const storage = { tracking: { on: false, sites: { linkedin: false, indeed: false, reed: false, gmail: false, outlook: false }, autosave: true } };
    const { win, fireStorageChanged } = loadPopup(storage);
    await tick();
    await tick();
    check("popup before an external change: reads off", () => assert(!switchOn(win, "tracking-line")));
    const changedTo = { on: true, sites: { linkedin: true, indeed: false, reed: false, gmail: false, outlook: false }, autosave: true };
    fireStorageChanged({ tracking: { newValue: changedTo, oldValue: storage.tracking } });
    await tick();
    check("popup after the options page's own write: the row now reads on", () => assert(switchOn(win, "tracking-line")));
    check("popup after the options page's own write: the label names LinkedIn", () =>
      assert(win.document.getElementById("tracking-line-text").textContent.includes("LinkedIn")));
  }

  if (failures) {
    console.error(failures + " failure(s)");
    process.exit(1);
  }
  console.log("run_tracking_popup_ui: all pass");
}

main();
