/**
 * A fake browser around the REAL built service worker (extension/
 * background.js): a chrome object whose scripting, storage and runtime parts
 * remember what they were asked, a fetch that records every request and
 * answers from a table the test gives it, and a faithful importScripts (the
 * worker's real one runs each file in the same global scope, synchronously).
 *
 * Shared by the node suites that prove the worker's registry-driven
 * registration and its application-tracking messages. `extDir` points at a
 * built extension tree, so the same suite can run against a scratch copy that
 * has an extra site added to it.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const here = path.dirname(fileURLToPath(import.meta.url));
export const REPO_EXT = path.resolve(here, "..", "..", "extension");

// The extension's id and origin in this fake browser. A real id is 32
// letters from a to p; this one is too.
export const HARNESS_EXT_ID = "abcdefghijklmnopabcdefghijklmnop";
export const HARNESS_EXT_ORIGIN = "chrome-extension://" + HARNESS_EXT_ID;

/** What Chrome hands the worker's onMessage for a message from one of the
 * extension's own pages: its id, the page's address and origin. Pass `tab`
 * for a page Chrome opened in a tab (the options page, an options_page, is
 * one), and the sender then carries the tab and frame as Chrome's does; the
 * popup carries neither. */
export function extensionPageSender(page, tab) {
  const url = HARNESS_EXT_ORIGIN + "/" + page;
  const sender = { id: HARNESS_EXT_ID, url, origin: HARNESS_EXT_ORIGIN };
  if (tab) {
    sender.tab = { url, title: "YoungNug Companion", active: true, windowId: 1, index: 0, ...tab };
    sender.frameId = 0;
    sender.documentLifecycle = "active";
  }
  return sender;
}

/** What Chrome hands it for a content script running in a web page: the
 * extension's own id, but the web page's address and origin. `tab: null` is a
 * web frame outside any tab (inside an extension page), which carries none. */
export function contentScriptSender(url, tab = { id: 42 }) {
  const sender = { id: HARNESS_EXT_ID, url, origin: new URL(url).origin, frameId: 0, documentLifecycle: "active" };
  if (tab) sender.tab = { url, active: true, windowId: 1, index: 1, ...tab };
  return sender;
}

export function jsonResponse(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

/**
 * opts:
 *   extDir          built extension tree (default: this repository's)
 *   storage         extra storage.local entries
 *   respond(req)    -> response for a fetch ({url, method, body}); default 200 {}
 *   failRegister(r) -> true to make registerContentScripts throw for r
 *   delayRegister(r) -> milliseconds the browser takes over registering r
 *                     (the call lands after that long, as a slow real one would)
 *   fetch(url, init, api) -> the worker's fetch. `api(url, init)` is the
 *                     default one (records the request, answers from respond),
 *                     so a test can send pages elsewhere and the server here
 *   globals         extra or replacement globals for the worker (a fake Date,
 *                     a seeded Math, a time-warp setTimeout, ...)
 *   extendChrome(chrome, ctx) -> called before the worker's script runs, to
 *                     add browser APIs (alarms, offscreen, notifications, tabs);
 *                     ctx is {sandbox, store, registered, requests, listeners, pending}
 *
 * storage.onChanged is live: a set or remove tells every listener, as Chrome
 * does, and the promises the listeners return are collected in `pending` so a
 * test can `await w.idle()` for the worker to finish reacting.
 */
export function loadWorker(opts = {}) {
  const EXT = opts.extDir || REPO_EXT;
  const store = new Map(
    Object.entries({ apiBase: "https://youngnug.com", token: "test-token", ...(opts.storage || {}) }),
  );
  const registered = new Map(); // id -> the registration, as Chrome would hold it
  const scriptingCalls = [];
  const requests = [];
  const alarms = [];
  const listeners = { installed: [], startup: [], message: [] };
  const changeListeners = new Set();
  const pending = [];
  const emitChanged = (changes) => {
    if (!Object.keys(changes).length) return;
    for (const fn of [...changeListeners]) {
      const out = fn(changes, "local");
      if (out && typeof out.then === "function") pending.push(out);
    }
  };

  const read = (keys) => {
    const out = {};
    if (typeof keys === "string") keys = [keys];
    if (Array.isArray(keys)) {
      for (const k of keys) if (store.has(k)) out[k] = store.get(k);
    } else {
      for (const [k, def] of Object.entries(keys || {})) out[k] = store.has(k) ? store.get(k) : def;
    }
    return out;
  };

  const chrome = {
    scripting: {
      getRegisteredContentScripts: async (filter) =>
        [...registered.values()].filter((r) => !(filter && filter.ids) || filter.ids.includes(r.id)),
      registerContentScripts: async (regs) => {
        for (const r of regs) {
          const ms = opts.delayRegister ? opts.delayRegister(r) : 0;
          if (ms) await new Promise((resolve) => setTimeout(resolve, ms));
          if (opts.failRegister && opts.failRegister(r)) throw new Error("registration refused for " + r.id);
          // Chrome refuses a second registration under an id already held.
          if (registered.has(r.id)) throw new Error("Duplicate script ID '" + r.id + "'");
        }
        for (const r of regs) registered.set(r.id, r);
        scriptingCalls.push(["register", regs]);
      },
      unregisterContentScripts: async (o) => {
        for (const id of o.ids) registered.delete(id);
        scriptingCalls.push(["unregister", o]);
      },
    },
    storage: {
      local: {
        async get(keys) {
          return read(keys);
        },
        async set(obj) {
          const changes = {};
          for (const [k, v] of Object.entries(obj)) {
            changes[k] = { oldValue: store.get(k), newValue: v };
            store.set(k, v);
          }
          emitChanged(changes);
        },
        async remove(keys) {
          const changes = {};
          for (const k of Array.isArray(keys) ? keys : [keys]) {
            if (store.has(k)) changes[k] = { oldValue: store.get(k) };
            store.delete(k);
          }
          emitChanged(changes);
        },
      },
      onChanged: {
        addListener: (fn) => changeListeners.add(fn),
        removeListener: (fn) => changeListeners.delete(fn),
      },
    },
    runtime: {
      id: HARNESS_EXT_ID,
      getURL: (p = "") => HARNESS_EXT_ORIGIN + "/" + String(p).replace(/^\//, ""),
      // The manifest of the tree under test, as Chrome hands the worker the
      // one it loaded (a fresh object each call, so no caller can change it).
      getManifest: () => JSON.parse(readFileSync(path.join(EXT, "manifest.json"), "utf8")),
      onInstalled: { addListener: (fn) => listeners.installed.push(fn) },
      onStartup: { addListener: (fn) => listeners.startup.push(fn) },
      onMessage: { addListener: (fn) => listeners.message.push(fn) },
    },
    action: { setBadgeText() {} },
    alarms: {
      create: (name, info) => alarms.push(["create", name, info]),
      clear: async (name) => alarms.push(["clear", name]),
    },
  };

  const fetchImpl = async (url, init = {}) => {
    const req = {
      url: String(url),
      method: init.method || "GET",
      body: init.body ? JSON.parse(init.body) : undefined,
    };
    requests.push(req);
    return opts.respond ? opts.respond(req) : jsonResponse(200, {});
  };

  const sandbox = {
    chrome,
    console: { log() {}, warn() {}, error() {} },
    fetch: opts.fetch ? (url, init) => opts.fetch(url, init, fetchImpl) : fetchImpl,
    URL,
    Date,
    String,
    Number,
    Object,
    JSON,
    Promise,
    AbortController,
    AbortSignal,
    Array,
    Map,
    Set,
    Math,
    Error,
    RegExp,
    parseFloat,
    parseInt,
    isNaN,
    Infinity,
    undefined,
    setTimeout,
    clearTimeout,
    FileReader: class {},
  };
  Object.assign(sandbox, opts.globals || {});
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  sandbox.importScripts = (...paths) => {
    for (const p of paths) {
      vm.runInContext(readFileSync(path.join(EXT, p), "utf8"), sandbox, { filename: p });
    }
  };
  vm.createContext(sandbox);
  if (opts.extendChrome) opts.extendChrome(chrome, { sandbox, store, registered, requests, listeners, pending });
  vm.runInContext(readFileSync(path.join(EXT, "background.js"), "utf8"), sandbox, {
    filename: "background.js",
  });

  // With no sender given, the message is the popup's: what Chrome hands the
  // worker for it (no tab), so a handler that decides by sender sees a real one.
  const send = (msg, sender = extensionPageSender("popup.html")) => sandbox.handle(msg, sender);
  const idle = async () => {
    while (pending.length) await Promise.allSettled(pending.splice(0));
  };
  return { sandbox, chrome, store, registered, scriptingCalls, requests, alarms, listeners, send, idle, EXT };
}

/** A tiny pass/fail recorder in the style of the other suites. */
export function recorder(name) {
  let failures = 0;
  let passes = 0;
  return {
    check(cond, msg) {
      if (cond) {
        passes += 1;
        console.log("  ok   " + msg);
      } else {
        failures += 1;
        console.log("  FAIL " + msg);
      }
    },
    done() {
      if (failures) {
        console.error(failures + " failure(s)");
        process.exit(1);
      }
      console.log(name + ": all pass (" + passes + " checks)");
    },
  };
}
