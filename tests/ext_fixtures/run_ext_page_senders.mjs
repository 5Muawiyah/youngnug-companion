/**
 * Every message the options page sends gets the same answer from the worker
 * whether or not its sender carries a tab. Chrome opens the options page
 * (manifest options_page) in a tab, so each of its messages arrives with
 * sender.tab exactly as a content script's does, and a handler that refuses a
 * tab sender refuses the options page itself (TRACKING_SET did, from 0.20.0).
 *
 * The messages are read off the scripts options.html loads, as built, so a
 * message added there is covered with no edit here. Each one goes to a fresh
 * copy of the real built worker twice, as Chrome hands it from the popup (no
 * tab) and from the options page in a tab, and the two answers must be equal.
 * A message built somewhere other than a literal sendMessage({ type: "..." })
 * call is not found; the list is printed so a reader can see what was.
 *
 * Run: node tests/ext_fixtures/run_ext_page_senders.mjs
 * With YN_EXT_DIR set it runs against that built tree instead.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { extensionPageSender, loadWorker, recorder, REPO_EXT } from "./ext_worker_harness.mjs";

const EXT = process.env.YN_EXT_DIR ? path.resolve(process.env.YN_EXT_DIR) : REPO_EXT;
const r = recorder("run_ext_page_senders");

// The body each message carries where the bare type is not what the page sends.
const BODIES = {
  TRACKING_SET: { tracking: { on: true, sites: { reed: true }, sync: {}, autosave: true } },
  YN_READ_UNDO: { id: "n-1" },
};

function sentBy(page) {
  const html = readFileSync(path.join(EXT, page), "utf8");
  const scripts = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+\.js)"/g)].map((m) => m[1]);
  const types = new Set();
  for (const src of scripts) {
    const js = readFileSync(path.join(EXT, src), "utf8");
    for (const m of js.matchAll(/sendMessage\(\s*\{\s*type:\s*"([A-Z_]+)"/g)) types.add(m[1]);
  }
  return { scripts, types: [...types].sort() };
}

const { scripts, types } = sentBy("options.html");
console.log("options.html loads " + scripts.join(", "));
console.log("and sends " + types.join(", "));
r.check(
  scripts.includes("options.js") && types.includes("TRACKING_SET"),
  "the page's scripts and messages were found, TRACKING_SET among them",
);

const POPUP = extensionPageSender("popup.html");
const OPTIONS_TAB = extensionPageSender("options.html", { id: 7 });
for (const type of types) {
  const msg = { type, ...(BODIES[type] || {}) };
  const asPopup = await loadWorker({ extDir: EXT }).send(msg, POPUP);
  const inTab = await loadWorker({ extDir: EXT }).send(msg, OPTIONS_TAB);
  r.check(
    JSON.stringify(inTab) === JSON.stringify(asPopup),
    `${type}: the options page in a tab gets the answer the popup gets: ${JSON.stringify(inTab).slice(0, 160)}`,
  );
}
r.done();
