/**
 * the worker-side wiring itself (dispatch.js's registration,
 * background/index.js's importScripts order) proved against the REAL
 * built background.js, not the options-page mock in run_tracking_options_
 * ui.mjs — that file never loads background.js at all, so a dispatch.js
 * typo or a missing import would pass it silently. TRACKING_GET/TRACKING_SET
 * actually reach ynTrackingRead/ynTrackingApplySites and issue REAL
 * chrome.scripting.registerContentScripts/unregisterContentScripts calls;
 * YN_TRACK/YN_UNDO reach the application-tracking group.
 *
 * Run: node tests/ext_fixtures/run_tracking_background_wiring.mjs
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { extensionPageSender, HARNESS_EXT_ID, HARNESS_EXT_ORIGIN } from "./ext_worker_harness.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");
const EXT = path.join(ROOT, "extension");
const BG_PATH = path.join(EXT, "background.js");

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function loadBackground() {
  const store = new Map([
    ["apiBase", "https://youngnug.com"],
    ["token", "test-token"],
  ]);
  const scriptingCalls = [];
  const chrome = {
    scripting: {
      getRegisteredContentScripts: async () => [],
      registerContentScripts: async (regs) => {
        scriptingCalls.push(["register", regs]);
      },
      unregisterContentScripts: async (o) => {
        scriptingCalls.push(["unregister", o]);
      },
    },
    storage: {
      local: {
        async get(keys) {
          const out = {};
          for (const [k, def] of Object.entries(keys)) {
            out[k] = store.has(k) ? store.get(k) : def;
          }
          return out;
        },
        async set(obj) {
          for (const [k, v] of Object.entries(obj)) store.set(k, v);
        },
        async remove(keys) {
          for (const k of Array.isArray(keys) ? keys : [keys]) store.delete(k);
        },
      },
    },
    runtime: {
      id: HARNESS_EXT_ID,
      getURL: (p = "") => HARNESS_EXT_ORIGIN + "/" + p,
      onInstalled: { addListener() {} },
      onMessage: { addListener() {} },
    },
    action: { setBadgeText() {} },
  };
  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.endsWith("/api/applications/track")) {
      return {
        ok: true,
        status: 201,
        json: async () => ({ application_id: 1, stage: "Applied", created: true, undo_token: "tok-1" }),
      };
    }
    if (u.endsWith("/api/applications/sync/undo")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ results: [{ token: "tok-1", result: "removed" }] }),
      };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  };
  const sandbox = {
    chrome,
    console: { log() {}, warn() {}, error() {} },
    fetch: fetchImpl,
    URL,
    Date,
    String,
    Number,
    Object,
    JSON,
    Promise,
    Array,
    Math,
    Error,
    parseFloat,
    parseInt,
    isNaN,
    Infinity,
    undefined,
    setTimeout,
    clearTimeout,
    FileReader: class {},
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  // A faithful importScripts: MV3's real one fetches and runs each classic
  // script synchronously in this SAME global scope — unlike
  // run_save_answers_bank.mjs's own no-op stub (that file never needed
  // anything importScripts defines), this suite's whole point is proving
  // that loading actually happens.
  sandbox.importScripts = (...paths) => {
    for (const p of paths) {
      vm.runInContext(readFileSync(path.join(EXT, p), "utf8"), sandbox, { filename: p });
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(readFileSync(BG_PATH, "utf8"), sandbox, { filename: "background.js" });
  return { sandbox, scriptingCalls };
}

let failures = 0;
function check(cond, msg) {
  if (cond) {
    console.log("  ok   " + msg);
  } else {
    failures += 1;
    console.log("  FAIL " + msg);
  }
}

// TRACKING_SET as the options page sends it: Chrome opens that page in a
// tab, so its sender carries one.
const OPTIONS_TAB = extensionPageSender("options.html", { id: 7 });

async function main() {
  const { sandbox, scriptingCalls } = loadBackground();

  const got = await sandbox.handle({ type: "TRACKING_GET" }, {});
  check(got.ok === true && !!got.tracking, "TRACKING_GET reaches ynTrackingRead: " + JSON.stringify(got));

  const set = await sandbox.handle(
    {
      type: "TRACKING_SET",
      tracking: {
        on: true,
        sites: { linkedin: true, indeed: true, reed: false, gmail: false, outlook: false },
        autosave: true,
      },
    },
    OPTIONS_TAB,
  );
  check(set.ok === true, "TRACKING_SET succeeds: " + JSON.stringify(set));
  check(set.tracking?.sites?.linkedin === true, "LinkedIn achieved on");
  check(set.tracking?.sites?.indeed === true, "Indeed achieved on");
  check(set.tracking?.sites?.reed === false, "Reed stays off (never requested)");

  // The daily read sits under the site's own switch, which sits under the
  // master: it is stored only for a site that was achieved on.
  const withSync = await sandbox.handle(
    {
      type: "TRACKING_SET",
      tracking: {
        on: true,
        sites: { linkedin: true, indeed: true, reed: false, gmail: false, outlook: false },
        sync: { linkedin: true, indeed: false, reed: true, gmail: true },
        autosave: true,
      },
    },
    OPTIONS_TAB,
  );
  check(withSync.ok === true && withSync.tracking?.sync?.linkedin === true, "LinkedIn's daily read is stored on");
  check(withSync.tracking?.sync?.indeed === false, "Indeed's daily read stays off (not asked for)");
  check(
    withSync.tracking?.sync?.reed === false,
    "Reed's daily read is refused: its own switch is off, so it cannot be on",
  );
  check(!("gmail" in (withSync.tracking?.sync || {})), "the inbox sites have no daily read");
  const stored = await sandbox.handle({ type: "TRACKING_GET" }, {});
  check(stored.tracking?.sync?.linkedin === true, "TRACKING_GET reads the daily read back");
  const otherSwitch = await sandbox.handle(
    {
      type: "TRACKING_SET",
      tracking: { ...stored.tracking, autosave: false },
    },
    OPTIONS_TAB,
  );
  check(
    otherSwitch.tracking?.sync?.linkedin === true && otherSwitch.tracking?.autosave === false,
    "changing another switch keeps the daily read",
  );

  // Every job site's page scripts are registered from the site registry: one
  // script per site, id "yn-site-<id>", on that site's own hosts, carrying the
  // shared page wiring and the site's own built file. The older Apply-click
  // observer is registered beside it exactly when the site's own module says
  // legacyObserver: true, so one path watches the click. LinkedIn and Indeed
  // said true until their own modules took the click over; with false, the
  // registry's script is the only one, and it must still be registered.
  const registered = scriptingCalls.filter((c) => c[0] === "register").flatMap((c) => c[1]);
  const registeredById = (id) => registered.find((r) => r && r.id === id);
  for (const [siteId, label, domain, olderId] of [
    ["linkedin", "LinkedIn", "linkedin.com", "yn-linkedin-apply-observer"],
    ["indeed", "Indeed", "indeed.com", "yn-indeed-apply-observer"],
  ]) {
    const own = registeredById("yn-site-" + siteId);
    const files = (own && own.js) || [];
    const hosts = (own && own.matches) || [];
    check(
      hosts.length > 0 &&
        hosts.every((m) => m.startsWith("https://") && m.split("/")[2].endsWith(domain)) &&
        files.includes("common/site_wire.js") &&
        files.includes(`content/sites/${siteId}.js`) &&
        files.every((f) => existsSync(path.join(EXT, f))),
      `a real registerContentScripts call was made for ${label}, on its own hosts, carrying the page wiring ` +
        "and its own built file: " +
        JSON.stringify(own || null),
    );
    const site = (sandbox.YN_SITES || []).find((s) => s && s.id === siteId);
    const legacy = !!(site && site.module && site.module.legacyObserver === true);
    const older = registeredById(olderId);
    check(
      !!older === legacy && (!older || older.js.every((f) => existsSync(path.join(EXT, f)))),
      `${label}'s older Apply-click observer is registered exactly when its module says legacyObserver (${legacy})`,
    );
  }
  const unregisters = scriptingCalls.filter((c) => c[0] === "unregister");
  check(
    unregisters.some((c) => c[1].ids.includes("yn-inbox-gmail")) &&
      unregisters.some((c) => c[1].ids.includes("yn-inbox-outlook")),
    "Gmail and Outlook (never requested) were unregistered, not left dangling",
  );

  // The master gates every reader regardless of a site's OWN stored
  // value — a site kept "on" in storage while the master is off must never
  // get its content script registered. This is the proof the options UI's
  // own dimmed/disabled row cannot give by itself: the reader's actual
  // entry check (registerContentScripts), not the page that draws it.
  scriptingCalls.length = 0;
  const masterOff = await sandbox.handle(
    {
      type: "TRACKING_SET",
      tracking: {
        on: false,
        sites: { linkedin: true, indeed: true, reed: false, gmail: false, outlook: false },
        sync: { linkedin: true, indeed: true },
        autosave: true,
      },
    },
    OPTIONS_TAB,
  );
  check(masterOff.ok === true && masterOff.tracking?.on === false, "master-off TRACKING_SET achieves on:false");
  check(
    Object.values(masterOff.tracking?.sync || {}).every((v) => v === false),
    "master off: every daily read is stored off, even one asked for: " +
      JSON.stringify(masterOff.tracking?.sync),
  );
  const registersAfterMasterOff = scriptingCalls.filter((c) => c[0] === "register");
  check(
    registersAfterMasterOff.length === 0,
    "master off: no reader is registered for ANY site, even one stored as on: " +
      JSON.stringify(registersAfterMasterOff),
  );
  const unregistersAfterMasterOff = scriptingCalls.filter((c) => c[0] === "unregister");
  check(
    unregistersAfterMasterOff.some((c) => c[1].ids.includes("yn-inbox-gmail")) &&
      unregistersAfterMasterOff.some((c) => c[1].ids.includes("yn-inbox-outlook")),
    "master off: Gmail and Outlook readers are unregistered, not left running",
  );

  const track = await sandbox.handle(
    { type: "YN_TRACK", jobId: 1, method: "extension-indeed", applied: true },
    {},
  );
  check(
    track.ok === true && track.stage === "Applied" && track.undoToken === "tok-1",
    "YN_TRACK reaches the tracker POST and answers the undo token: " + JSON.stringify(track),
  );

  const undo = await sandbox.handle({ type: "YN_UNDO", tokens: [track.undoToken] }, {});
  check(
    undo.ok === true && undo.results[0].result === "removed",
    "YN_UNDO reaches the undo POST: " + JSON.stringify(undo),
  );

  if (failures) {
    console.error(failures + " failure(s)");
    process.exit(1);
  }
  console.log("run_tracking_background_wiring: all pass");
}

main();
