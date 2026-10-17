/**
 * The site's two "open the Companion's settings" buttons, through the real
 * built bridge and the real built worker.
 *
 * The Settings page posts YN_OPEN_SETTINGS and the sign-up onboarding card
 * posts YN_TRACKING_ONBOARD_ON to the site bridge (content/app_bridge.js).
 * The bridge used to call chrome.runtime.openOptionsPage() itself, which a
 * content script does not have, and a try/catch hid it: neither button opened
 * anything. The bridge now asks the worker (OPEN_OPTIONS_PAGE), and the worker
 * opens the options page only for the bridge on YoungNug's own hosts, the
 * patterns of the manifest's own content_scripts entry for the bridge.
 *
 * Worker half: OPEN_OPTIONS_PAGE sent with senders shaped as Chrome shapes
 * them. The bridge on youngnug.com, on a subdomain and on a loopback dev port
 * opens the options page once and does nothing else (nothing stored, nothing
 * registered, nothing fetched); a content script on another site, on a
 * look-alike host, on the right host with the wrong scheme or port, a page
 * outside any tab, another extension's content script, the Companion's own
 * pages and an empty sender are each refused with nothing opened.
 *
 * Bridge half: the built bridge runs in a jsdom page on youngnug.com, its
 * chrome.runtime.sendMessage handed to the real worker with the bridge's
 * sender and its storage the worker's own, as in Chrome. Each button's
 * message must end with the options page opened once, tracking not switched
 * on, the card's intent stored before the page opens, and the bridge never
 * reaching for chrome.runtime.openOptionsPage.
 *
 * Run: node tests/ext_fixtures/run_open_options_sender.mjs
 * With YN_EXT_DIR set it runs against that built tree instead.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import {
  contentScriptSender,
  extensionPageSender,
  loadWorker,
  recorder,
  REPO_EXT,
} from "./ext_worker_harness.mjs";

const EXT = process.env.YN_EXT_DIR ? path.resolve(process.env.YN_EXT_DIR) : REPO_EXT;
const ROOT = path.resolve(REPO_EXT, "..");
const require = createRequire(path.join(ROOT, "frontend", "package.json"));
const r = recorder("run_open_options_sender");
const OTHER_ID = "ponmlkjihgfedcbaponmlkjihgfedcba";

/** A fresh worker whose chrome.runtime.openOptionsPage counts its calls into `log`. */
function worker(log) {
  return loadWorker({
    extDir: EXT,
    extendChrome(chrome) {
      chrome.runtime.openOptionsPage = async () => {
        log.push("open");
      };
    },
  });
}

const snapshot = (w) => JSON.stringify([...w.store.entries()].sort());

const ACCEPTED = [
  ["the bridge on youngnug.com's Settings page", contentScriptSender("https://youngnug.com/settings")],
  ["the bridge on a youngnug.com subdomain", contentScriptSender("https://www.youngnug.com/onboarding")],
  ["the bridge on the loopback dev site", contentScriptSender("http://127.0.0.1:5183/settings")],
];
const REFUSED = [
  ["a content script on a LinkedIn jobs page", contentScriptSender("https://www.linkedin.com/jobs/view/4012345678/")],
  ["a content script on a look-alike host", contentScriptSender("https://youngnug.com.example.net/settings")],
  ["a content script on a host ending in youngnug.com", contentScriptSender("https://notyoungnug.com/settings")],
  ["a content script on youngnug.com over http", contentScriptSender("http://youngnug.com/settings")],
  ["a content script on a loopback port the bridge does not run on", contentScriptSender("http://127.0.0.1:9999/")],
  ["a youngnug.com page outside any tab", contentScriptSender("https://youngnug.com/settings", null)],
  [
    "another extension's content script on youngnug.com",
    { ...contentScriptSender("https://youngnug.com/settings"), id: OTHER_ID },
  ],
  ["the Companion's own options page in a tab", extensionPageSender("options.html", { id: 7 })],
  ["the Companion's own popup", extensionPageSender("popup.html")],
  ["an empty sender", {}],
];

for (const [who, sender] of ACCEPTED) {
  const log = [];
  const w = worker(log);
  const before = snapshot(w);
  const asked = w.requests.length;
  const res = await w.send({ type: "OPEN_OPTIONS_PAGE" }, sender);
  r.check(
    res && res.ok === true &&
      log.length === 1 &&
      snapshot(w) === before &&
      w.registered.size === 0 &&
      w.requests.length === asked,
    who + ": the options page opened once, nothing stored, nothing registered, nothing fetched",
  );
}

for (const [who, sender] of REFUSED) {
  const log = [];
  const w = worker(log);
  const before = snapshot(w);
  const res = await w.send({ type: "OPEN_OPTIONS_PAGE" }, sender);
  r.check(
    res && res.ok === false && /only the YoungNug site/.test(res.error || "") && log.length === 0 && snapshot(w) === before,
    who + ": refused, the options page not opened and nothing stored",
  );
}

// ---- the built bridge in a page on youngnug.com, wired to the real worker ----
const { JSDOM } = require("jsdom");
const BRIDGE = readFileSync(path.join(EXT, "content", "app_bridge.js"), "utf8");

async function pressButton(pageUrl, type) {
  const log = [];
  const w = worker(log);
  await w.idle();
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: pageUrl, runScripts: "outside-only" });
  const win = dom.window;
  const sender = contentScriptSender(pageUrl);
  let reads = 0;
  const runtime = {
    id: w.chrome.runtime.id,
    sendMessage: (m) => w.send(m, sender),
    onMessage: { addListener() {} },
    getManifest: () => w.chrome.runtime.getManifest(),
  };
  // A content script has no openOptionsPage; count every time the bridge reaches for it.
  Object.defineProperty(runtime, "openOptionsPage", {
    get() {
      reads += 1;
      return undefined;
    },
  });
  win.chrome = {
    runtime,
    storage: {
      local: {
        get: (k) => w.chrome.storage.local.get(k),
        remove: (k) => w.chrome.storage.local.remove(k),
        set: async (o) => {
          log.push("set:" + Object.keys(o).sort().join(","));
          return w.chrome.storage.local.set(o);
        },
      },
      onChanged: w.chrome.storage.onChanged,
    },
  };
  win.eval(BRIDGE);
  // Let the bridge's own announce (GET_STATUS, TRACKING_GET) settle first,
  // so what the click changes is measured on its own.
  await new Promise((done) => setTimeout(done, 50));
  await w.idle();
  const withoutIntent = () =>
    JSON.stringify([...w.store.entries()].filter(([k]) => k !== "ynTrackingOnboardIntent").sort());
  const before = withoutIntent();
  const intentBefore = w.store.get("ynTrackingOnboardIntent");
  // A real MessageEvent from the page itself, on its own origin: the bridge
  // ignores anything else, and that refusal is load-bearing.
  const ev = new win.MessageEvent("message", { data: { type }, origin: new URL(pageUrl).origin });
  Object.defineProperty(ev, "source", { value: win });
  win.dispatchEvent(ev);
  for (let i = 0; i < 40 && !log.includes("open"); i += 1) await new Promise((done) => setTimeout(done, 25));
  await w.idle();
  const tracking = w.store.get("tracking");
  const result = {
    opened: log.filter((x) => x === "open").length,
    log,
    reads,
    storeSame: withoutIntent() === before,
    trackingOn: !!(tracking && tracking.on),
    intentBefore,
    intent: w.store.get("ynTrackingOnboardIntent"),
  };
  win.close();
  return result;
}

const settings = await pressButton("https://youngnug.com/settings", "YN_OPEN_SETTINGS");
r.check(
  settings.opened === 1 && settings.storeSame && !settings.trackingOn && settings.intent === undefined,
  "the Settings page's YN_OPEN_SETTINGS through the built bridge: the options page opened once, nothing stored, tracking not switched on",
);
const card = await pressButton("https://youngnug.com/onboarding", "YN_TRACKING_ONBOARD_ON");
r.check(
  card.opened === 1 &&
    card.intentBefore === undefined &&
    card.intent === true &&
    card.log.indexOf("set:ynTrackingOnboardIntent") !== -1 &&
    card.log.indexOf("set:ynTrackingOnboardIntent") < card.log.indexOf("open") &&
    card.storeSame &&
    !card.trackingOn,
  "the onboarding card's YN_TRACKING_ONBOARD_ON through the built bridge: the intent stored, then the options page opened once, nothing else stored, tracking not switched on",
);
r.check(
  settings.reads === 0 && card.reads === 0,
  "the built bridge never reaches for chrome.runtime.openOptionsPage (reads: " + settings.reads + ", " + card.reads + ")",
);

r.done();
