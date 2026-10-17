/**
 * TRACKING_SET is decided by who sent it, with each sender shaped as Chrome
 * shapes it, against the real built worker.
 *
 * Chrome opens the options page (manifest options_page) in a tab, so its
 * message carries sender.tab, and the worker refused it from 0.20.0 because
 * it took any tab for a content script: the options page's switches stayed
 * Off and nothing was stored. Every harness handed the worker a sender with no
 * tab, so nothing saw it. Here the options page in a tab and the popup must be
 * accepted, with the switch stored and the site's script registered; a
 * content script on a web page, with a tab or in a frame outside one, another
 * extension's page, a web address that names this extension's page, and an
 * empty sender must each be refused with nothing stored and nothing
 * registered, including a content script trying to switch tracking off.
 *
 * Run: node tests/ext_fixtures/run_tracking_set_sender.mjs
 * With YN_EXT_DIR set it runs against that built tree instead.
 */
import path from "node:path";
import {
  contentScriptSender,
  extensionPageSender,
  HARNESS_EXT_ID,
  HARNESS_EXT_ORIGIN,
  loadWorker,
  recorder,
  REPO_EXT,
} from "./ext_worker_harness.mjs";

const EXT = process.env.YN_EXT_DIR ? path.resolve(process.env.YN_EXT_DIR) : REPO_EXT;
const r = recorder("run_tracking_set_sender");

const ON = { on: true, sites: { reed: true }, sync: {}, autosave: true };
const SCRIPT = "yn-site-reed";
const LINKEDIN = "https://www.linkedin.com/jobs/view/4012345678/";

const ACCEPTED = [
  ["the options page in a tab", extensionPageSender("options.html", { id: 7 })],
  ["the popup, with no tab", extensionPageSender("popup.html")],
];
const REFUSED = [
  ["a content script on a LinkedIn jobs page", contentScriptSender(LINKEDIN)],
  ["a content script in a web frame outside any tab", contentScriptSender("https://www.reed.co.uk/jobs/1", null)],
  [
    "another extension's options page",
    { id: "ponmlkjihgfedcbaponmlkjihgfedcba", url: "chrome-extension://ponmlkjihgfedcbaponmlkjihgfedcba/options.html", tab: { id: 8 } },
  ],
  [
    "a web address that names this extension's options page",
    contentScriptSender("https://example.com/" + HARNESS_EXT_ORIGIN + "/options.html?id=" + HARNESS_EXT_ID),
  ],
  ["an empty sender", {}],
];

for (const [who, sender] of ACCEPTED) {
  const w = loadWorker({ extDir: EXT });
  const answer = await w.send({ type: "TRACKING_SET", tracking: ON }, sender);
  const stored = w.store.get("tracking");
  r.check(
    answer && answer.ok === true && stored && stored.on === true && stored.sites && stored.sites.reed === true && w.registered.has(SCRIPT),
    `${who}: accepted, stored on with Reed on, and Reed's script registered: ${JSON.stringify(answer).slice(0, 120)}`,
  );
}

for (const [who, sender] of REFUSED) {
  const w = loadWorker({ extDir: EXT });
  const answer = await w.send({ type: "TRACKING_SET", tracking: ON }, sender);
  r.check(
    answer && answer.ok === false && !w.store.has("tracking") && w.registered.size === 0,
    `${who}: refused, nothing stored and nothing registered: ${JSON.stringify(answer).slice(0, 120)}`,
  );
}

{
  // Switched on from the options page, then a content script asks for off.
  const w = loadWorker({ extDir: EXT });
  await w.send({ type: "TRACKING_SET", tracking: ON }, extensionPageSender("options.html", { id: 7 }));
  const before = JSON.stringify(w.store.get("tracking"));
  const answer = await w.send({ type: "TRACKING_SET", tracking: { ...ON, on: false } }, contentScriptSender(LINKEDIN));
  r.check(
    answer && answer.ok === false && JSON.stringify(w.store.get("tracking")) === before && w.registered.has(SCRIPT),
    `a content script switching tracking off: refused, the stored switch and Reed's script unchanged: ${JSON.stringify(answer).slice(0, 120)}`,
  );
}

r.done();
