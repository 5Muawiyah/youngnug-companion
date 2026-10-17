/**
 * The page wiring (common/site_wire.js) on the student's own tab: when they
 * open a site's applications page it reads the list, sends it (YN_SYNC) and
 * says what that added or updated, with an Undo for exactly those changes;
 * the Apply click still marks one application with its own Undo; a click the
 * page's own script dispatched is not acted on, as each site's shipped content
 * script starts the wiring; a page the daily read opened in a tab of its own is
 * left alone; and none of it clicks, submits or dispatches anything.
 *
 * Run: node tests/ext_fixtures/run_ext_visit.mjs
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { recorder, REPO_EXT } from "./ext_worker_harness.mjs";
import { installTripwire, trackingWith } from "./ext_page_helpers.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const EXT = process.env.YN_EXT_DIR ? path.resolve(process.env.YN_EXT_DIR) : REPO_EXT;
const { JSDOM } = createRequire(path.join(here, "..", "..", "frontend", "package.json"))("jsdom");
const registry = createRequire(import.meta.url)(path.join(EXT, "common", "site_registry.js"));
const { check, done } = recorder("run_ext_visit");

const json = (v) => JSON.stringify(v);
const APPS = "https://www.reed.co.uk/account/applications";
const FAST = { timing: { debounceMs: 5, retryMs: [5, 5] } };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(fn, ms = 1500) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return true;
    await wait(10);
  }
  return !!fn();
}

/** A page at `url` with the shipped wiring loaded and a fake worker behind
 * chrome.runtime.sendMessage. `answer(message)` is what the worker says. */
function makePage({ url = APPS, settings = trackingWith("reed"), answer, html = '<!doctype html><title>Reed</title><body><button id="apply">Apply</button></body>' }) {
  const dom = new JSDOM(html, {
    url,
    runScripts: "outside-only",
    pretendToBeVisual: true,
  });
  const win = dom.window;
  const sent = [];
  const store = { tracking: settings };
  win.chrome = {
    runtime: {
      sendMessage: async (m) => {
        sent.push(JSON.parse(JSON.stringify(m)));
        return JSON.parse(JSON.stringify((await answer(m)) ?? {}));
      },
    },
    storage: {
      local: {
        get: async (d) => (typeof d === "string" ? { [d]: store[d] } : Object.fromEntries(Object.entries(d || {}).map(([k, v]) => [k, k in store ? store[k] : v]))),
        set: async (o) => Object.assign(store, o),
      },
    },
  };
  for (const f of ["common/tracking_settings.js", "common/overlay_box.js", "common/challenge_detect.js", "common/site_wire.js"]) {
    win.eval(readFileSync(path.join(EXT, f), "utf8"));
  }
  return { win, sent, store };
}

const cardLines = (win) => {
  const host = win.document.getElementById("yn-overlay");
  const body = host && host.__ynShadow && host.__ynShadow.querySelector(".yn-body");
  return body ? [...body.querySelectorAll(".yn-row-value")].map((n) => n.textContent) : null;
};
const undoButton = (win) => {
  const host = win.document.getElementById("yn-overlay");
  return host && host.__ynShadow && host.__ynShadow.querySelector(".yn-inbox-undo");
};

/** What the worker would say to a sync of these results, and to an undo. */
function worker(results, undo) {
  return (m) => {
    if (m.type === "YN_SYNC") return { ok: true, results: results(m) };
    if (m.type === "YN_UNDO") return undo ? undo(m) : { ok: true, results: m.tokens.map((t) => ({ token: t, result: "restored" })) };
    if (m.type === "CAPTURE_JOB") return { ok: true, id: 42, duplicate: false };
    if (m.type === "YN_TRACK") return { ok: true, applicationId: 9, stage: "Applied", created: true, undoToken: "trk-9" };
    return { ok: true };
  };
}
const sync2 = (m) => [
  { index: 0, result: "added", applicationId: 1, stage: "Applied", undoToken: "new-0" },
  { index: 1, result: "moved", applicationId: 2, stage: "Interview", undoToken: "mv-1" },
  { index: 2, result: "matched", applicationId: 3, stage: "Applied", undoToken: null },
];
const reedModule = (extra = {}) => ({
  readJob: () => null,
  findApplyControl: () => null,
  detectSubmitted: () => null,
  challenge: () => false,
  applicationsPage: { url: APPS, mode: "fetch" },
  readApplications: () => [
    { site_job_id: "1", title: "Analyst", employer: "Acme" },
    { site_job_id: "2", title: "Engineer", employer: "Bolt" },
    { site_job_id: "3", title: "Clerk", employer: "Core" },
  ],
  ...extra,
});

console.log("the applications page the student opens");
{
  const calls = [];
  const { win, sent } = makePage({ answer: worker(sync2) });
  installTripwire(win, calls);
  const api = win.ynSiteStart({ id: "reed", module: reedModule() }, FAST);
  check(typeof api.stop === "function" && win.ynSiteModules && win.ynSiteModules.reed, "the module is left in ynSiteModules for the daily read to find");
  check(await until(() => cardLines(win) !== null && undoButton(win)), "the page is read and a card appears with an Undo");
  const syncs = sent.filter((m) => m.type === "YN_SYNC");
  check(syncs.length === 1 && syncs[0].origin === "site_page" && syncs[0].site === "reed" && syncs[0].entries.length === 3, "one YN_SYNC with origin site_page: " + json(syncs.map((s) => [s.origin, s.site, s.entries.length])));
  check(json(cardLines(win)) === json(["Added 1 to your YoungNug tracker.", "Updated 1 in your YoungNug tracker."]), "the card says what was added and what was updated: " + json(cardLines(win)));
  check(calls.length === 0, "reading the page clicked and dispatched nothing: " + json(calls));

  undoButton(win).click();
  check(await until(() => (cardLines(win) || [])[0] === "Undone."), "Undo takes the changes back: " + json(cardLines(win)));
  const undo = sent.find((m) => m.type === "YN_UNDO");
  check(undo && json(undo.tokens) === json(["new-0", "mv-1"]), "with exactly the two tokens the sync handed back (the matched one has none): " + json(undo));
  api.stop();
}
{
  const { win } = makePage({ answer: worker(sync2, (m) => ({ ok: true, results: [{ token: m.tokens[0], result: "removed" }, { token: m.tokens[1], result: "unknown" }] })) });
  const api = win.ynSiteStart({ id: "reed", module: reedModule() }, FAST);
  await until(() => undoButton(win));
  undoButton(win).click();
  check(await until(() => (cardLines(win) || [])[0] === "Some could not be undone."), "when only some come back the card says so: " + json(cardLines(win)));
  api.stop();
}
{
  const { win } = makePage({ answer: worker(sync2, () => ({ ok: false, error: "down" })) });
  const api = win.ynSiteStart({ id: "reed", module: reedModule() }, FAST);
  await until(() => undoButton(win));
  undoButton(win).click();
  check(await until(() => (cardLines(win) || [])[0] === "Could not undo."), "when none come back it says that: " + json(cardLines(win)));
  api.stop();
}
{
  const matched = (m) => m.entries.map((e, i) => ({ index: i, result: "matched", applicationId: i + 1, stage: "Applied", undoToken: null }));
  const { win, sent } = makePage({ answer: worker(matched) });
  const api = win.ynSiteStart({ id: "reed", module: reedModule() }, FAST);
  await until(() => sent.some((m) => m.type === "YN_SYNC"));
  await wait(60);
  check(win.document.getElementById("yn-overlay") === null, "a read that changed nothing paints nothing");
  api.stop();
}
{
  const { win, sent } = makePage({ settings: { ...trackingWith("reed"), sync: { ...trackingWith("reed").sync, reed: false } }, answer: worker(sync2) });
  const api = win.ynSiteStart({ id: "reed", module: reedModule() }, FAST);
  await until(() => cardLines(win));
  check(sent.some((m) => m.type === "YN_SYNC"), "the student's own visit needs no daily-read switch");
  api.stop();
  const off = makePage({ settings: { ...trackingWith("reed"), on: false }, answer: worker(sync2) });
  const api2 = off.win.ynSiteStart({ id: "reed", module: reedModule() }, FAST);
  await wait(80);
  check(off.sent.length === 0, "but with tracking off nothing is read or sent");
  api2.stop();
}

console.log("a wall or a check on the student's own visit");
// The same two questions the daily read asks of a page, the site's own and the
// generic detector's: a wall or a check is left alone, and so is a page the
// generic detector could not be asked about.
for (const [what, html, prepare, extra] of [
  ["a generic interstitial title", "<!doctype html><title>Just a moment...</title><body><p>Checking your browser</p></body>", null, {}],
  ["a generic captcha widget", '<!doctype html><title>My applications</title><body><iframe src="https://www.google.com/recaptcha/api2/anchor?size=normal"></iframe></body>', null, {}],
  ["the site's own check", undefined, null, { challenge: () => true }],
  ["a generic check that throws", undefined, (win) => { win.ynBlockedReason = () => { throw new Error("boom"); }; }, {}],
  ["a generic check that is not there", undefined, (win) => { win.ynBlockedReason = undefined; }, {}],
]) {
  let reads = 0;
  const base = reedModule(extra);
  const mod = { ...base, readApplications: () => (reads++, base.readApplications()) };
  const { win, sent } = makePage({ html, answer: worker(sync2) });
  if (prepare) prepare(win);
  const api = win.ynSiteStart({ id: "reed", module: mod }, FAST);
  await wait(150);
  check(reads === 0 && sent.length === 0 && cardLines(win) === null, `${what}: the page is left alone, nothing is read or sent: ${json({ reads, sent: sent.length })}`);
  api.stop();
}

console.log("a page the daily read opened itself");
{
  let reads = 0;
  const hash = registry.YN_READ_TAB_HASH;
  check(hash === "#yn-daily-read", "the registry names the fragment: " + hash);
  const quiet = makePage({ url: APPS + hash, answer: worker(sync2) });
  const api = quiet.win.ynSiteStart({ id: "reed", module: reedModule({ readApplications: () => (reads++, []) }) }, FAST);
  await wait(120);
  check(reads === 0 && quiet.sent.length === 0 && cardLines(quiet.win) === null, "the wiring does nothing there: " + json({ reads, sent: quiet.sent.length }));
  check(quiet.win.ynSiteModules.reed && typeof api.stop === "function", "yet the module is registered for the read, and the call still answers {stop, check}");
  const other = makePage({ url: APPS + "#other", answer: worker(sync2) });
  const api2 = other.win.ynSiteStart({ id: "reed", module: reedModule({ readApplications: () => (reads++, []) }) }, FAST);
  await until(() => reads > 0);
  check(reads > 0, "a different fragment is an ordinary visit");
  api2.stop();
}

console.log("the registry and the wiring ask the same question of an address");
{
  const wire = createRequire(import.meta.url)(path.join(EXT, "common", "site_wire.js"));
  const page = "https://www.linkedin.com/my-items/saved-jobs/?cardType=APPLIED";
  const table = [
    [page, true],
    ["https://www.linkedin.com/my-items/saved-jobs?cardType=APPLIED", true],
    ["https://www.linkedin.com/my-items/saved-jobs/?cardType=APPLIED&start=10", true],
    ["https://www.linkedin.com/my-items/saved-jobs/?cardType=SAVED", false],
    ["https://www.linkedin.com/my-items/saved-jobs/", false],
    ["https://www.linkedin.com/login", false],
    ["https://www.linkedin.com.evil.test/my-items/saved-jobs/?cardType=APPLIED", false],
    ["http://www.linkedin.com/my-items/saved-jobs/?cardType=APPLIED", false],
    ["not a url", false],
  ];
  for (const [url, expected] of table) {
    const a = registry.ynSiteSamePage(url, page);
    const b = wire.ynWireSamePage(url, page);
    check(a === expected && b === expected, `${url}: ${expected ? "is" : "is not"} the applications page (registry ${a}, wiring ${b})`);
  }
}

console.log("the Apply click");
{
  const calls = [];
  const mod = reedModule({
    readJob: () => ({ title: "Analyst", url: "https://www.reed.co.uk/jobs/analyst/1" }),
    findApplyControl: (t) => (t && t.id === "apply" ? t : null),
    detectSubmitted: () => ({ kind: "confirmation", label: "Application sent" }),
    applicationsPage: { url: "https://www.reed.co.uk/elsewhere", mode: "fetch" },
  });
  const { win, sent } = makePage({ url: "https://www.reed.co.uk/jobs/analyst/1", answer: worker(sync2) });
  const api = win.ynSiteStart({ id: "reed", module: mod }, { ...FAST, trustedOnly: false });
  win.document.getElementById("apply").dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
  check(await until(() => cardLines(win) && cardLines(win)[0] === "Added to your YoungNug tracker (Applied)." && undoButton(win)), "the click marks one application, with an Undo: " + json(cardLines(win)));
  const types = sent.map((m) => m.type);
  check(json(types.slice(0, 2)) === json(["CAPTURE_JOB", "YN_TRACK"]) && sent[1].applied === true && sent[1].method === "extension-reed", "CAPTURE_JOB then YN_TRACK {applied: true, method}: " + json(types));
  await until(() => sent.some((m) => m.type === "YN_EVIDENCE"));
  check(sent.filter((m) => m.type === "YN_EVIDENCE").length === 1, "the site's own confirmation is reported as evidence for that row");
  undoButton(win).click();
  check(await until(() => (cardLines(win) || [])[0] === "Undone."), "Undo takes that one change back: " + json(cardLines(win)));
  check(json(sent.find((m) => m.type === "YN_UNDO").tokens) === json(["trk-9"]), "by its own token");
  const before = sent.length;
  api.check();
  await wait(60);
  check(sent.length === before, "and nothing is attached to the row that was undone");
  api.stop();
}

console.log("who watches the Apply click: the module's word");
// A site is watched by one path. Where the module says the older observer
// still watches (legacyObserver: true) this wiring leaves the click alone;
// otherwise the wiring watches it. A module that does not say belongs to a
// site with no older observer, so the wiring watches.
for (const [what, extra, watches] of [
  ["says legacyObserver: true", { legacyObserver: true }, false],
  ["says legacyObserver: false", { legacyObserver: false }, true],
  ["does not say", {}, true],
]) {
  const mod = reedModule({
    readJob: () => ({ title: "Analyst", url: "https://www.reed.co.uk/jobs/analyst/1" }),
    findApplyControl: (t) => (t && t.id === "apply" ? t : null),
    applicationsPage: { url: "https://www.reed.co.uk/elsewhere", mode: "fetch" },
    ...extra,
  });
  const { win, sent } = makePage({ url: "https://www.reed.co.uk/jobs/analyst/1", answer: worker(sync2) });
  const listening = [];
  const addListener = win.document.addEventListener.bind(win.document);
  win.document.addEventListener = (type, fn, opts) => (listening.push(type), addListener(type, fn, opts));
  const api = win.ynSiteStart({ id: "reed", module: mod }, { ...FAST, trustedOnly: false });
  win.document.getElementById("apply").dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
  await wait(150);
  const marked = sent.filter((m) => m.type === "CAPTURE_JOB" || m.type === "YN_TRACK").map((m) => m.type);
  check(listening.includes("click") === watches, `a module that ${what}: the wiring ${watches ? "listens for" : "leaves alone"} the click`);
  check(json(marked) === json(watches ? ["CAPTURE_JOB", "YN_TRACK"] : []), `a module that ${what}: ${watches ? "the click is saved and marked" : "the click saves and marks nothing"}: ${json(marked)}`);
  api.stop();
}

console.log("a click the page's own script dispatched");
// The wiring acts on the student's own click and never on one a page's script
// dispatched (isTrusted false). jsdom cannot make a trusted click, so the
// student's half hands the wiring's own click listener the event a real click
// carries, and the page's half dispatches a real click on the control.
/** A job page at `origin` whose one button the module reads as its Apply
 * control, with the wiring `start(win)` starts; it keeps the click listener the
 * wiring adds to the document. */
function applyPage(origin, start, settings = trackingWith("reed")) {
  const page = makePage({ url: origin + "/jobs/analyst/1", settings, answer: worker(sync2) });
  const listeners = [];
  const add = page.win.document.addEventListener.bind(page.win.document);
  page.win.document.addEventListener = (type, fn, o) => (type === "click" && listeners.push(fn), add(type, fn, o));
  const api = start(page.win);
  return { ...page, api, listeners, button: page.win.document.getElementById("apply") };
}
const applyReads = (origin) => ({
  readJob: () => ({ title: "Analyst", url: origin + "/jobs/analyst/1" }),
  findApplyControl: (t) => (t && t.id === "apply" ? t : null),
  detectSubmitted: () => null,
});
const marks = (sent) => json(sent.filter((m) => m.type === "CAPTURE_JOB" || m.type === "YN_TRACK").map((m) => m.type));
const MARKED = json(["CAPTURE_JOB", "YN_TRACK"]);
{
  const reed = "https://www.reed.co.uk";
  const mod = reedModule({ ...applyReads(reed), applicationsPage: { url: reed + "/elsewhere", mode: "fetch" } });
  const p = applyPage(reed, (win) => win.ynSiteStart({ id: "reed", module: mod }, { ...FAST, trustedOnly: true }));
  p.button.dispatchEvent(new p.win.MouseEvent("click", { bubbles: true }));
  await wait(150);
  check(marks(p.sent) === "[]" && cardLines(p.win) === null, "with trustedOnly: true, a click the page dispatched on the Apply control saves and marks nothing: " + marks(p.sent));
  check(p.listeners.length === 1, "while the wiring listens for the click: " + p.listeners.length + " listener(s)");
  if (p.listeners[0]) p.listeners[0]({ isTrusted: true, target: p.button });
  check(await until(() => marks(p.sent) === MARKED), "and the student's own click on it is saved and marked: " + marks(p.sent));
  p.api.stop();
}

console.log("each shipped content script starts the wiring with the filter on");
// A site's built content script hands its module to ynSiteStart as the browser
// loads it, with whatever options it passes. Started that way, a click the page
// dispatched on the Apply control must save and mark nothing. Only the module's
// reading functions are stood in for (so the page's one button is its Apply
// control) and the timing shortened; the options are the script's own.
for (const site of registry.YN_SITES) {
  const origin = site.hosts[0].replace(/\/\*$/, "").replace("://*.", "://www.");
  const given = [];
  const p = applyPage(
    origin,
    (win) => {
      const real = win.ynSiteStart;
      let api = null;
      win.ynSiteStart = (s, o) => {
        given.push(o === undefined ? "no options" : o);
        api = real({ id: s.id, module: { ...s.module, ...applyReads(origin) } }, { ...(o || {}), timing: FAST.timing });
        return api;
      };
      win.eval(readFileSync(path.join(EXT, "content", "sites", site.id + ".js"), "utf8"));
      return api;
    },
    trackingWith(site.id),
  );
  p.button.dispatchEvent(new p.win.MouseEvent("click", { bubbles: true }));
  await wait(150);
  check(given.length === 1 && marks(p.sent) === "[]", `${site.id}: as its shipped content script starts the wiring (${json(given)}), a click the page dispatched on the Apply control saves and marks nothing: ${marks(p.sent)}`);
  if (site.module.legacyObserver === true) {
    check(p.listeners.length === 0, `${site.id}: the module says the older observer watches the click, and the wiring adds no listener`);
  } else {
    check(p.listeners.length === 1, `${site.id}: the wiring listens for the click: ${p.listeners.length} listener(s)`);
    if (p.listeners[0]) p.listeners[0]({ isTrusted: true, target: p.button });
    check(await until(() => marks(p.sent) === MARKED), `${site.id}: and the student's own click is saved and marked: ${marks(p.sent)}`);
  }
  if (p.api) p.api.stop();
}

done();
