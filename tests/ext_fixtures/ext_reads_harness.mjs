/**
 * The browser around the REAL built service worker for the daily read: a fake
 * clock (the worker's Date and timers, and chrome.alarms that fire when the
 * test moves time), real pages served over HTTP on this machine (the worker's
 * fetch sends a site's address to the local server), the offscreen page run
 * from the shipped parse.html in jsdom (with the shipped scripts, evaluated in
 * the order the page lists them), tabs that load a served page into jsdom and
 * run the site's registered content script the way Chrome would, and
 * the badge, permissions and tab groups that remember what they were asked.
 *
 * Built on ext_worker_harness.mjs, which supplies the worker, storage and the
 * fake server for the YoungNug API.
 */
import http from "node:http";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadWorker, REPO_EXT } from "./ext_worker_harness.mjs";

export { installTripwire, trackingWith, wrapEveryElement } from "./ext_page_helpers.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..", "..");
const { JSDOM } = createRequire(path.join(root, "frontend", "package.json"))("jsdom");

/** The hosts the options page asks for, one list per site. */
export const SITE_HOSTS = {
  linkedin: ["https://www.linkedin.com/*"],
  indeed: ["https://*.indeed.com/*", "https://uk.indeed.com/*"],
  reed: ["https://www.reed.co.uk/*"],
  civil_service: ["https://www.civilservicejobs.service.gov.uk/*"],
};
export const ALL_HOSTS = Object.values(SITE_HOSTS).flat();

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

/** Pages served over HTTP on this machine. `serve(path, response)` sets what a
 * path answers: {status, headers, body}, or a function of the request. */
export async function startPages() {
  const routes = new Map();
  const hits = [];
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, "http://127.0.0.1");
    hits.push({ method: req.method, path: u.pathname + u.search, headers: req.headers });
    const route = routes.get(u.pathname);
    const r = typeof route === "function" ? route(req) : route;
    if (r === "destroy") {
      req.socket.destroy(); // the connection drops, as a network error would
      return;
    }
    if (!r) {
      res.writeHead(404, { "content-type": "text/html" });
      res.end("<title>Not found</title>");
      return;
    }
    res.writeHead(r.status || 200, { "content-type": "text/html; charset=utf-8", ...(r.headers || {}) });
    res.end(r.body || "");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    port: server.address().port,
    hits,
    serve: (pathname, response) => routes.set(pathname, response),
    close: () =>
      new Promise((resolve) => {
        if (server.closeAllConnections) server.closeAllConnections();
        server.close(resolve);
      }),
  };
}

function covers(granted, wanted) {
  if (granted === wanted) return true;
  const g = /^https:\/\/\*\.([^/]+)\/\*$/.exec(granted);
  const o = /^https:\/\/([^/]+)\/\*$/.exec(wanted);
  return !!(g && o && o[1].endsWith("." + g[1]));
}

/** Open the shipped offscreen page in jsdom and run its scripts in order. */
function openOffscreen(EXT, params, onWindow) {
  const file = path.join(EXT, params.url);
  const html = readFileSync(file, "utf8");
  const dom = new JSDOM(html, { url: "chrome-extension://test/" + params.url, runScripts: "outside-only" });
  const listeners = [];
  dom.window.chrome = { runtime: { onMessage: { addListener: (fn) => listeners.push(fn) } } };
  const srcs = [...html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1]);
  for (const src of srcs) dom.window.eval(readFileSync(path.resolve(path.dirname(file), src), "utf8"));
  if (onWindow) onWindow(dom.window);
  return { window: dom.window, listeners, scripts: srcs };
}

/**
 * opts: everything loadWorker takes, plus
 *   pages              from startPages(), where the sites' addresses are served
 *   granted            host patterns the extension holds (default: all four sites)
 *   noAction           leave chrome.action undefined (a build without the badge)
 *   onOffscreenWindow  (window) after the offscreen page's scripts have run
 *   onTabWindow        (window, tab) after a tab's page and content scripts have run
 *   onTabInject        (window, tab) after the worker has injected files into a tab
 *   tabNeverLoads      a tab opens but never finishes loading
 *   random             a number or function: what Math.random answers
 */
export async function loadReadsWorker(opts = {}) {
  const EXT = opts.extDir || REPO_EXT;
  const clock = { now: Date.UTC(2026, 9, 12, 9, 0, 0) };
  let randomFn = typeof opts.random === "function" ? opts.random : () => (opts.random === undefined ? 0.5 : opts.random);
  const FakeDate = class extends Date {
    constructor(...args) {
      if (args.length === 0) super(clock.now);
      else super(...args);
    }
    static now() {
      return clock.now;
    }
  };
  const FakeMath = Object.create(Math, { random: { value: () => randomFn() } });
  // A wait of n milliseconds takes n/100 in real time and moves the fake clock
  // on by n: long enough that a timeout never beats the served page it races,
  // short enough that a test of a 45-second limit does not wait 45 seconds.
  const warp = (fn, ms, ...args) =>
    setTimeout(() => {
      clock.now += Number(ms) || 0;
      fn(...args);
    }, Math.max(1, (Number(ms) || 0) / 100));

  const alarms = new Map();
  const alarmLog = [];
  const alarmListeners = [];
  const badge = { text: "", log: [] };
  const granted = new Set(opts.granted === undefined ? ALL_HOSTS : opts.granted);
  const offscreen = { doc: null, created: [], closed: 0 };
  const tabs = new Map();
  const tabLog = { created: [], removed: [], groups: new Map(), scripts: [], messages: [] };
  const updatedListeners = new Set();
  const pageRequests = [];
  let nextTab = 100;
  let nextGroup = 500;
  let w = null;

  /** The worker's fetch for a site's page: the address is kept as the worker
   * asked, the bytes come from the local server. */
  async function pageFetch(url, init = {}) {
    const asked = new URL(String(url));
    pageRequests.push({ url: String(url), credentials: init.credentials, redirect: init.redirect, headers: init.headers });
    const local = `http://127.0.0.1:${opts.pages.port}${asked.pathname}${asked.search}`;
    const r = await fetch(local, { redirect: "follow", headers: { accept: "text/html" } });
    const there = new URL(r.url);
    const pretend = r.headers.get("x-pretend-url");
    return {
      ok: r.ok,
      status: r.status,
      url: pretend || new URL(there.pathname + there.search, asked.origin).href,
      redirected: r.redirected,
      headers: { get: (k) => r.headers.get(k) },
      text: () => r.text(),
    };
  }
  const workerFetch = (url, init, api) => (String(url).startsWith("https://youngnug.com") ? api(url, init) : pageFetch(url, init));

  async function loadTab(tab) {
    const page = await pageFetch(tab.url, {});
    // After a redirect the tab stands at the address it was sent to, and a
    // fragment carries across the redirect, as it does in a browser.
    const landed = new URL(page.url);
    landed.hash = new URL(tab.url).hash;
    tab.url = landed.href;
    const dom = new JSDOM(await page.text(), { url: tab.url, runScripts: "outside-only" });
    const win = dom.window;
    win.chrome = {
      runtime: {
        sendMessage: async (m) => {
          tabLog.messages.push(clone(m));
          return clone(await w.send(clone(m), { tab: { id: tab.id } }));
        },
      },
      storage: { local: w.chrome.storage.local },
    };
    tab.window = win;
    // The site's registered content scripts run where Chrome would run them.
    for (const reg of w.registered.values()) {
      if (!reg.matches.some((m) => w.sandbox.ynMatchesPattern(m, tab.url))) continue;
      for (const f of reg.js) {
        try {
          win.eval(readFileSync(path.join(EXT, f), "utf8"));
        } catch (e) {
          console.log("  (a registered script threw in the tab: " + f + ": " + e.message + ")");
        }
      }
    }
    if (opts.onTabWindow) opts.onTabWindow(win, tab);
    // The page's wiring takes its look as soon as the page is ready (its own
    // debounce, collapsed), so a wiring that should stay quiet is seen to.
    for (const api of Object.values(win.__ynSiteStarted || {})) api.check();
    await new Promise((resolve) => setTimeout(resolve, 40));
    tab.status = "complete";
    for (const fn of [...updatedListeners]) fn(tab.id, { status: "complete" }, { id: tab.id, url: tab.url, status: "complete" });
  }

  const extendChrome = (chrome) => {
    chrome.alarms = {
      create: async (name, info) => {
        alarmLog.push(["create", name, clone(info)]);
        alarms.set(name, {
          name,
          scheduledTime: info.when !== undefined ? info.when : clock.now + (info.delayInMinutes || 0) * 60000,
          periodInMinutes: info.periodInMinutes,
        });
      },
      get: async (name) => (alarms.has(name) ? { ...alarms.get(name) } : undefined),
      getAll: async () => [...alarms.values()].map((a) => ({ ...a })),
      clear: async (name) => {
        alarmLog.push(["clear", name]);
        return alarms.delete(name);
      },
      onAlarm: { addListener: (fn) => alarmListeners.push(fn) },
    };
    chrome.permissions = {
      contains: async ({ origins = [] }) => origins.every((o) => [...granted].some((g) => covers(g, o))),
    };
    if (opts.noAction) delete chrome.action;
    else chrome.action = { setBadgeText: async ({ text }) => { badge.text = String(text); badge.log.push(String(text)); } };
    chrome.offscreen = {
      createDocument: async (params) => {
        if (offscreen.doc) throw new Error("Only a single offscreen document may be created.");
        offscreen.created.push(clone(params));
        offscreen.doc = openOffscreen(EXT, params, opts.onOffscreenWindow);
      },
      closeDocument: async () => {
        if (!offscreen.doc) throw new Error("No current offscreen document.");
        offscreen.doc.window.close();
        offscreen.doc = null;
        offscreen.closed += 1;
      },
    };
    chrome.runtime.sendMessage = async (msg) => {
      const m = clone(msg);
      if (!m || m.target !== "offscreen") return undefined;
      if (!offscreen.doc) throw new Error("Could not establish connection. Receiving end does not exist.");
      return new Promise((resolve) => {
        let replied = false;
        for (const fn of offscreen.doc.listeners) {
          fn(m, { id: "test" }, (r) => {
            replied = true;
            resolve(clone(r));
          });
          if (replied) return;
        }
        resolve(undefined);
      });
    };
    chrome.tabs = {
      create: async ({ url, active }) => {
        const tab = { id: nextTab++, url, active: !!active, status: "loading", groupId: -1, window: null };
        tabs.set(tab.id, tab);
        tabLog.created.push({ id: tab.id, url, active: !!active });
        if (!opts.tabNeverLoads) {
          setImmediate(() => void loadTab(tab).catch((e) => console.log("  (tab load failed: " + e.message + ")")));
        }
        return { id: tab.id, url, active: tab.active, status: tab.status };
      },
      get: async (id) => {
        const t = tabs.get(id);
        if (!t) throw new Error("No tab with id: " + id);
        return { id: t.id, url: t.url, status: t.status, groupId: t.groupId };
      },
      remove: async (id) => {
        const t = tabs.get(id);
        if (!t) throw new Error("No tab with id: " + id);
        if (t.window) t.window.close();
        tabs.delete(id);
        tabLog.removed.push(id);
      },
      group: async ({ tabIds }) => {
        const id = nextGroup++;
        tabLog.groups.set(id, { id, tabIds: [...tabIds] });
        for (const t of tabIds) if (tabs.has(t)) tabs.get(t).groupId = id;
        return id;
      },
      onUpdated: { addListener: (fn) => updatedListeners.add(fn), removeListener: (fn) => updatedListeners.delete(fn) },
    };
    chrome.tabGroups = {
      update: async (id, props) => {
        Object.assign(tabLog.groups.get(id), clone(props));
      },
    };
    chrome.scripting.executeScript = async ({ target, files, func, args }) => {
      const tab = tabs.get(target.tabId);
      if (!tab || !tab.window) throw new Error("No tab with id: " + target.tabId);
      tabLog.scripts.push({ tabId: target.tabId, files: files || null, func: func ? func.name : null });
      if (files) {
        for (const f of files) tab.window.eval(readFileSync(path.join(EXT, f), "utf8"));
        if (opts.onTabInject) opts.onTabInject(tab.window, tab);
        return files.map(() => ({ result: undefined }));
      }
      const fn = tab.window.eval("(" + func.toString() + ")");
      return [{ result: clone(await fn(...(args || []))) }];
    };
  };

  w = loadWorker({
    ...opts,
    fetch: workerFetch,
    extendChrome,
    globals: { Date: FakeDate, Math: FakeMath, setTimeout: warp, ...(opts.globals || {}) },
  });

  /** Fire an alarm by name now, whatever time it says, and wait for the worker. */
  async function fire(name) {
    await Promise.all(alarmListeners.map((fn) => fn({ name, scheduledTime: clock.now })));
    await w.idle();
  }

  /** Move the clock on, firing each alarm that falls due on the way (a
   * repeating one again each period). Answers the names fired, in order. */
  async function advance(ms) {
    const target = clock.now + ms;
    const fired = [];
    for (;;) {
      const due = [...alarms.values()].filter((a) => a.scheduledTime <= target).sort((a, b) => a.scheduledTime - b.scheduledTime)[0];
      if (!due) break;
      clock.now = Math.max(clock.now, due.scheduledTime);
      if (due.periodInMinutes) due.scheduledTime += due.periodInMinutes * 60000;
      else alarms.delete(due.name);
      fired.push(due.name);
      await fire(due.name);
    }
    clock.now = target;
    return fired;
  }

  /** Undo a notice, as the popup would: YN_READ_UNDO with the notice id. */
  async function undo(id) {
    const r = await w.send({ type: "YN_READ_UNDO", id });
    await w.idle();
    return r;
  }

  const siteOn = (settings) => w.store.set("tracking", settings);

  return {
    w,
    clock,
    alarms,
    alarmLog,
    badge,
    granted,
    offscreen,
    tabs,
    tabLog,
    pageRequests,
    fire,
    advance,
    undo,
    siteOn,
    setRandom: (v) => {
      randomFn = typeof v === "function" ? v : () => v;
    },
    hasBadge: !opts.noAction,
  };
}
