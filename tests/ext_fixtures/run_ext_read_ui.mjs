/**
 * The daily read on the options page and in the popup, proved against the REAL
 * options.html, popup.html and the built options.js, popup.js and
 * common/read_notices.js, run in jsdom with a fake chrome:
 *
 *  - the Civil Service Jobs row, and a daily-read switch under each of the four
 *    job sites, disabled until the site's own switch is on;
 *  - a daily-read switch writes `sync[site]` through TRACKING_SET and asks for
 *    the site's address first; a refusal leaves it off; switching a site off
 *    takes its daily read with it;
 *  - each site's last notice (what the read changed, with an Undo, or why it
 *    was switched off) under its switch, and in the popup;
 *  - Undo sends YN_READ_UNDO with the notice id and shows the worker's answer;
 *    opening either page sends YN_READ_NOTICE_SEEN;
 *  - the disclosure is one sentence of at most 25 words, in British English,
 *    with no em-dash, beside icons drawn at stroke 1.6 and no raw colour.
 *
 * Run: node tests/ext_fixtures/run_ext_read_ui.mjs
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { recorder } from "./ext_worker_harness.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..", "..");
const require = createRequire(path.join(root, "frontend", "package.json"));
const { JSDOM } = require("jsdom");
const EXT = process.env.YN_EXT_DIR || path.join(root, "extension");

const { check, done } = recorder("run_ext_read_ui");
const settle = async () => {
  for (let i = 0; i < 8; i += 1) await new Promise((r) => setTimeout(r, 0));
};
const show = (v) => JSON.stringify(v);
const DAY = 24 * 60 * 60 * 1000;
const SITES = ["linkedin", "indeed", "reed", "civil_service"];
const LABELS = { linkedin: "LinkedIn", indeed: "Indeed", reed: "Reed", civil_service: "Civil Service Jobs" };
const DISCLOSURE = "Reads your applications page once a day and updates the tracker. Never clicks.";
const CIVIL_ORIGIN = "https://www.civilservicejobs.service.gov.uk/*";

/** A stored tracking object: the master, the sites on, the daily reads on. */
function stored(on, sitesOn = [], syncOn = []) {
  const sites = { linkedin: false, indeed: false, reed: false, civil_service: false, gmail: false, outlook: false };
  for (const s of sitesOn) sites[s] = true;
  const sync = { linkedin: false, indeed: false, reed: false, civil_service: false };
  for (const s of syncOn) sync[s] = true;
  return { on, sites, sync, autosave: true };
}

function makeChrome(win, storage, opts) {
  const sent = [];
  const permissionRequests = [];
  const changed = [];
  const chrome = {
    tabs: { query: async () => [{ id: 7, url: "https://example.com" }] },
    scripting: { executeScript: async () => [{}] },
    runtime: {
      id: "abcdefgh",
      lastError: null,
      sendMessage: async (msg) => {
        sent.push(msg);
        if (msg.type === "TRACKING_SET") {
          const tracking = win.ynTrackingSanitize(msg.tracking);
          storage.tracking = tracking;
          return { ok: true, tracking };
        }
        if (msg.type === "YN_READ_NOTICES") return { ok: true, notices: opts.notices || {} };
        if (msg.type === "YN_READ_NOTICE_SEEN") return { ok: true };
        if (msg.type === "YN_READ_UNDO") return opts.undo ? opts.undo(msg) : { ok: true, text: "Undone." };
        return opts.page === "popup"
          ? { ok: true, email: "student@example.com", first_name: null, killSwitch: false }
          : { ok: false };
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
      onChanged: { addListener: (fn) => changed.push(fn) },
    },
    commands: { getAll: async () => [] },
    permissions: {
      request: async (p) => {
        permissionRequests.push(p);
        return opts.grant !== false;
      },
    },
  };
  return { chrome, sent, permissionRequests, changed };
}

async function load(page, storage, opts = {}) {
  const file = page === "popup" ? "popup.html" : "options.html";
  const scripts =
    page === "popup"
      ? ["common/api.js", "common/tracking_settings.js", "common/read_notices.js", "common/inject_once.js", "popup.js"]
      : ["common/api.js", "common/tracking_settings.js", "common/read_notices.js", "common/own_rules.js", "common/user_scripts.js", "options.js"];
  const html = readFileSync(path.join(EXT, file), "utf8");
  const dom = new JSDOM(html, { url: `chrome-extension://abcdefgh/${file}`, runScripts: "outside-only", pretendToBeVisual: true });
  const win = dom.window;
  const harness = makeChrome(win, storage, { ...opts, page });
  win.chrome = harness.chrome;
  win.navigator.clipboard = { writeText: async () => {} };
  win.ynInjectOnce = async () => {};
  win.ynPingLiveness = async () => {};
  const ctx = dom.getInternalVMContext();
  // chrome must exist before any script runs; trackingSanitize is read by the
  // fake worker, so the settings file is loaded first and chrome patched in.
  for (const rel of scripts) {
    vm.runInContext(readFileSync(path.join(EXT, ...rel.split("/")), "utf8"), ctx, { filename: rel });
  }
  await settle();
  return { win, doc: win.document, ...harness, storage };
}

const el = (page, id) => page.doc.getElementById(id);
const on = (page, id) => el(page, id).getAttribute("aria-checked") === "true";
const messages = (page, type) => page.sent.filter((m) => m.type === type);
const words = (text) => text.trim().split(/\s+/).filter((t) => /[A-Za-z0-9]/.test(t)).length;

// ================================================================== the markup
console.log("the markup: one disclosure, icons at stroke 1.6, no raw colour");
{
  const html = readFileSync(path.join(EXT, "options.html"), "utf8");
  const popupHtml = readFileSync(path.join(EXT, "popup.html"), "utf8");
  for (const site of SITES) {
    const tag = new RegExp(`<button[^>]*id="sync-${site}"[^>]*>`, "s").exec(html);
    check(tag !== null, `a daily-read switch for ${LABELS[site]}`);
    const open = tag ? tag[0] : "";
    check(open.includes(`aria-label="Daily read: ${LABELS[site]}"`) && open.includes('role="switch"') && open.includes("disabled"), `${LABELS[site]}: named, a switch, disabled until the site is on`);
    check(open.includes('aria-describedby="sync-note"') && open.includes(`title="${DISCLOSURE}"`), `${LABELS[site]}: described by the disclosure, which is also its tooltip`);
    check(html.includes(`id="sync-${site}-notice"`), `${LABELS[site]}: a place for its last notice`);
  }
  check(html.includes('id="track-civil_service"') && html.includes(">Civil Service Jobs<"), "a Civil Service Jobs tracking row");
  const legend = /<li class="sync-legend" id="sync-note">([\s\S]*?)<\/li>/.exec(html);
  const legendText = legend ? legend[1].replace(/<svg[\s\S]*?<\/svg>/g, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() : "";
  check(legendText === DISCLOSURE, "the legend under the job sites is the disclosure: " + show(legendText));
  check(words(DISCLOSURE) <= 25 && words(DISCLOSURE) === 13, "the disclosure is " + words(DISCLOSURE) + " words, under the 25 allowed");
  // what a student can see or hover: the pages without their code comments
  const shownText = (html + popupHtml).replace(/<!--[\s\S]*?-->/g, "");
  check(!/—|–/.test(shownText), "no em-dash or en-dash in either page");
  check(!/#[0-9a-fA-F]{3,8}\b/.test(shownText), "no raw hex colour in either page");
  const svgs = [...shownText.matchAll(/<svg[^>]*class="(?:sync-ico|read-ico)"[\s\S]*?<\/svg>/g)].map((m) => m[0]);
  const tip = /<p[^>]*class="info-tip"[\s\S]*?<\/p>/.exec(shownText);
  if (tip) svgs.push(tip[0]);
  check(svgs.length === 7 && svgs.every((s) => s.includes('stroke-width="1.6"') && !/stroke-width="(?!1\.6")/.test(s)), `the ${svgs.length} icons this adds are drawn at stroke 1.6`);
  check(html.includes("no reader for one exists yet"), "the note about confirmation pages is kept, as the info icon's tooltip");
}

// ============================================================== the options page
console.log("options page: a switch under each job site");
{
  const p = await load("options", { tracking: stored(false) });
  for (const site of SITES) {
    check(el(p, "track-" + site) && el(p, "sync-" + site), `${LABELS[site]}: both rows are on the page`);
    check(!on(p, "sync-" + site) && el(p, "sync-" + site).disabled, `${LABELS[site]}: daily read off and disabled on a fresh install`);
  }
  check(show(messages(p, "YN_READ_NOTICE_SEEN")) === show([{ type: "YN_READ_NOTICE_SEEN" }]), "opening the page tells the worker the notices were seen, once");
  check(messages(p, "YN_READ_NOTICES").length >= 1, "and asks for them");
}
{
  const p = await load("options", { tracking: stored(true, ["linkedin"]) });
  check(!el(p, "sync-linkedin").disabled && el(p, "sync-indeed").disabled, "the master and the site on: that site's daily read can be used, the others cannot");
  el(p, "sync-linkedin").click();
  await settle();
  check(show(p.permissionRequests) === show([{ origins: ["https://www.linkedin.com/*"] }]), "turning a daily read on asks for the site's address: " + show(p.permissionRequests));
  const set = messages(p, "TRACKING_SET");
  check(set.length === 1 && set[0].tracking.sync.linkedin === true && set[0].tracking.sync.indeed === false && set[0].tracking.sites.linkedin === true, "it sends the whole setting with sync.linkedin true and nothing else changed");
  check(on(p, "sync-linkedin") && p.storage.tracking.sync.linkedin === true, "the switch shows On and the setting is stored");
  el(p, "sync-linkedin").click();
  await settle();
  check(!on(p, "sync-linkedin") && p.storage.tracking.sync.linkedin === false && p.storage.tracking.sites.linkedin === true, "turning it off leaves the site's own switch on");
}
{
  const p = await load("options", { tracking: stored(true, ["reed"]) }, { grant: false });
  el(p, "sync-reed").click();
  await settle();
  check(!on(p, "sync-reed") && messages(p, "TRACKING_SET").length === 0, "a refused permission leaves the daily read off and sends nothing");
  check(el(p, "track-msg").textContent === "Permission was not granted, so the daily read for Reed stays off.", "and says so: " + show(el(p, "track-msg").textContent));
}
{
  const p = await load("options", { tracking: stored(true, ["indeed"], ["indeed"]) });
  check(on(p, "sync-indeed"), "a stored daily read shows On");
  el(p, "track-indeed").click();
  await settle();
  const set = messages(p, "TRACKING_SET");
  check(set.length === 1 && set[0].tracking.sites.indeed === false && set[0].tracking.sync.indeed === false, "switching a site off takes its daily read with it");
  check(!on(p, "sync-indeed") && el(p, "sync-indeed").disabled, "and the row goes back to disabled");
  el(p, "track-indeed").click();
  await settle();
  check(on(p, "track-indeed") && !on(p, "sync-indeed"), "switching the site on again does not bring the daily read back");
}
{
  const p = await load("options", { tracking: stored(true, ["gmail"]) });
  el(p, "track-gmail").click();
  await settle();
  const set = messages(p, "TRACKING_SET");
  check(set.length === 1 && !("gmail" in set[0].tracking.sync), "switching Gmail off adds nothing to the daily-read flags");
}
{
  const p = await load("options", { tracking: stored(true) });
  check(!el(p, "track-civil_service").disabled && !on(p, "track-civil_service"), "the Civil Service Jobs row is usable once the master is on");
  el(p, "track-civil_service").click();
  await settle();
  check(show(p.permissionRequests) === show([{ origins: [CIVIL_ORIGIN] }]), "its switch asks for the Civil Service Jobs address: " + show(p.permissionRequests));
  check(p.storage.tracking.sites.civil_service === true && on(p, "track-civil_service"), "and turns the site on");
  el(p, "sync-civil_service").click();
  await settle();
  check(p.storage.tracking.sync.civil_service === true && on(p, "sync-civil_service"), "then its daily read");
  check(p.permissionRequests.length === 2 && show(p.permissionRequests[1]) === show({ origins: [CIVIL_ORIGIN] }), "which asks again, harmlessly, for the same address");
  el(p, "track-master").click();
  await settle();
  check(el(p, "sync-civil_service").disabled && !on(p, "sync-civil_service") && p.storage.tracking.sync.civil_service === true, "with the master off the row is disabled and shows Off, and the stored choice is kept");
}

// ===================================================== the options page: notices
console.log("options page: the site's last notice, with its Undo");
const NOW = Date.now();
{
  const notices = {
    "yn-read-done-linkedin-1": { kind: "updated", site: "linkedin", title: "LinkedIn: tracker updated", text: "Added 2, updated 1.", undo: true, at: NOW - 60000 },
    "yn-read-done-linkedin-0": { kind: "updated", site: "linkedin", title: "LinkedIn: tracker updated", text: "Added 9.", undo: true, at: NOW - 3 * DAY },
    "yn-read-stopped-reed": { kind: "stopped", site: "reed", title: "Daily read off: Reed", text: "Reed asked for a sign-in or a check, so the daily read is off until you switch it on again.", undo: false, at: NOW - 5000 },
    "yn-read-stopped-indeed": { kind: "stopped", site: "indeed", title: "Daily read off: Indeed", text: "Indeed asked for a sign-in or a check, so the daily read is off until you switch it on again.", undo: false, at: NOW - 7000 },
    "yn-read-done-civil_service-1": { kind: "updated", site: "civil_service", title: "Civil Service Jobs: tracker updated", text: "Updated 4.", undo: true, at: NOW - 9 * DAY },
    "bad-1": null,
    "bad-2": { kind: "updated", site: "linkedin", at: NOW },
    "bad-3": "text",
  };
  const p = await load("options", { tracking: stored(true, ["linkedin", "indeed", "reed", "civil_service"], ["indeed"]) }, { notices });
  const slot = (site) => el(p, `sync-${site}-notice`);
  check(!slot("linkedin").hidden && slot("linkedin").textContent.includes("Added 2, updated 1.") && !slot("linkedin").textContent.includes("Added 9."), "LinkedIn shows its newest notice only: " + show(slot("linkedin").textContent));
  check(slot("linkedin").querySelector("button.read-notice-undo") !== null, "an updated notice has an Undo");
  check(slot("linkedin").querySelector(".read-notice-undo").getAttribute("aria-label") === "Undo" && slot("linkedin").querySelector(".read-notice-undo").textContent === "", "which is an icon with its name as the label, no words");
  check(!slot("reed").hidden && slot("reed").textContent.includes("so the daily read is off until you switch it on again.") && slot("reed").querySelector("button") === null, "Reed shows why its daily read is off, with no Undo");
  check(slot("indeed").hidden && slot("indeed").textContent === "", "Indeed's stopped notice is spent once its daily read is on again");
  check(slot("civil_service").hidden, "an updated notice older than the week its Undo lasts is not shown");
  check(show(messages(p, "YN_READ_NOTICE_SEEN")) === show([{ type: "YN_READ_NOTICE_SEEN" }]), "the worker is told the notices were seen");

  slot("linkedin").querySelector(".read-notice-undo").click();
  await settle();
  const undo = messages(p, "YN_READ_UNDO");
  check(show(undo) === show([{ type: "YN_READ_UNDO", id: "yn-read-done-linkedin-1" }]), "Undo sends YN_READ_UNDO with the notice's id: " + show(undo));
  check(slot("linkedin").textContent.includes("Undone.") && slot("linkedin").querySelector("button") === null, "and shows the worker's answer, with the Undo gone");
}
{
  const notices = { "yn-read-done-reed-1": { kind: "updated", site: "reed", title: "Reed: tracker updated", text: "Added 1.", undo: true, at: NOW - 1000 } };
  let presses = 0;
  const p = await load("options", { tracking: stored(true, ["reed"], ["reed"]) }, { notices, undo: () => (++presses === 1 ? { ok: false, text: "Could not undo." } : { ok: true, text: "Undone." }) });
  p.doc.querySelector("#sync-reed-notice .read-notice-undo").click();
  await settle();
  check(el(p, "sync-reed-notice").textContent.includes("Could not undo."), "a failed Undo says so");
  const stay = p.doc.querySelector("#sync-reed-notice .read-notice-undo");
  check(stay !== null && stay.disabled === false, "and the Undo is still offered, ready to press again");
  stay.click();
  await settle();
  check(el(p, "sync-reed-notice").textContent.includes("Undone.") && p.doc.querySelector("#sync-reed-notice .read-notice-undo") === null, "pressed again and answered, it says Undone. and the Undo goes");
}
{
  const notices = { "yn-read-done-reed-1": { kind: "updated", site: "reed", title: "Reed: tracker updated", text: "Added 1.", undo: true, at: NOW - 1000 } };
  const p = await load("options", { tracking: stored(true, ["reed"], ["reed"]) }, { notices, undo: () => ({ ok: true, text: "Could not undo." }) });
  p.doc.querySelector("#sync-reed-notice .read-notice-undo").click();
  await settle();
  check(el(p, "sync-reed-notice").textContent.includes("Could not undo.") && p.doc.querySelector("#sync-reed-notice .read-notice-undo") === null, "an Undo the tracker answered, with nothing to take back, is spent: the Undo goes");
}
{
  const notices = { "yn-read-done-reed-1": { kind: "updated", site: "reed", title: "Reed: tracker updated", text: "<img src=x onerror=alert(1)>Added 1.", undo: true, at: NOW - 1000 } };
  const p = await load("options", { tracking: stored(true, ["reed"], ["reed"]) }, { notices });
  check(p.doc.querySelector("#sync-reed-notice img") === null && el(p, "sync-reed-notice").textContent.includes("<img src=x"), "a notice is drawn as text, never as markup");
}
{
  const notices = { "yn-read-stopped-reed": { kind: "stopped", site: "reed", title: "Daily read off: Reed", text: "Reed asked for a sign-in or a check, so the daily read is off until you switch it on again.", undo: false, at: NOW - 5000 } };
  const p = await load("options", { tracking: stored(true, ["reed"]) }, { notices });
  check(!el(p, "sync-reed-notice").hidden, "a stopped notice shows while the daily read is off");
  el(p, "sync-reed").click();
  await settle();
  check(el(p, "sync-reed-notice").hidden, "and goes once the student switches that daily read on again");
}

// ===================================================================== the popup
console.log("popup: the daily-read line and the notices");
{
  const p = await load("popup", { tracking: stored(true, ["linkedin", "reed", "gmail"], ["linkedin", "reed"]) });
  check(!el(p, "read-block").hidden && !el(p, "read-line").hidden, "the block shows when a daily read is on");
  check(el(p, "read-line-text").textContent === "Daily read: LinkedIn, Reed", "it names the sites: " + show(el(p, "read-line-text").textContent));
  check(el(p, "tracking-line-text").textContent === "Tracking: on · LinkedIn, Reed, Gmail", "beside the tracking line, which is unchanged: " + show(el(p, "tracking-line-text").textContent));
  check(show(messages(p, "YN_READ_NOTICE_SEEN")) === show([{ type: "YN_READ_NOTICE_SEEN" }]), "opening the popup tells the worker the notices were seen");
}
{
  const p = await load("popup", { tracking: stored(true, ["linkedin"]) });
  check(el(p, "read-block").hidden, "with no daily read on and no notice, the block is not there");
}
{
  const p = await load("popup", { tracking: stored(false, ["linkedin"], ["linkedin"]) });
  check(el(p, "read-block").hidden, "with the master off no daily read is shown as on");
}
{
  const notices = {
    "yn-read-done-indeed-5": { kind: "updated", site: "indeed", title: "Indeed: tracker updated", text: "Added 3.", undo: true, at: NOW - 2000 },
    "yn-read-stopped-civil_service": { kind: "stopped", site: "civil_service", title: "Daily read off: Civil Service Jobs", text: "Civil Service Jobs asked for a sign-in or a check, so the daily read is off until you switch it on again.", undo: false, at: NOW - 4000 },
    "yn-read-stopped-linkedin": { kind: "stopped", site: "linkedin", title: "Daily read off: LinkedIn", text: "LinkedIn asked for a sign-in or a check, so the daily read is off until you switch it on again.", undo: false, at: NOW - 6000 },
  };
  const p = await load("popup", { tracking: stored(true, ["indeed", "civil_service", "linkedin"], ["indeed", "linkedin"]) }, { notices });
  const shown = [...p.doc.querySelectorAll("#read-notices .read-notice")];
  check(shown.length === 2, "one line per site that has a notice to show: " + shown.length);
  check(shown[0].textContent.includes("Indeed: tracker updated") && shown[0].textContent.includes("Added 3."), "an updated notice names its site and what changed");
  check(shown[1].textContent.includes("Daily read off: Civil Service Jobs") && shown[1].querySelector("button") === null, "a stopped notice names its site and has no Undo");
  check(!p.doc.getElementById("read-notices").textContent.includes("LinkedIn asked"), "LinkedIn's stopped notice is spent, its daily read being on again");
  shown[0].querySelector(".read-notice-undo").click();
  await settle();
  check(show(messages(p, "YN_READ_UNDO")) === show([{ type: "YN_READ_UNDO", id: "yn-read-done-indeed-5" }]), "Undo in the popup sends YN_READ_UNDO with the id");
  check(p.doc.querySelector("#read-notices").textContent.includes("Undone.") && p.doc.querySelectorAll("#read-notices button").length === 0, "and shows the answer");
}
{
  const p = await load("popup", { tracking: stored(true, ["reed"], []) });
  check(el(p, "read-block").hidden, "nothing yet");
  p.storage.tracking = stored(true, ["reed"], ["reed"]);
  for (const fn of p.changed) fn({ tracking: { newValue: p.storage.tracking } }, "local");
  await settle();
  check(!el(p, "read-block").hidden && el(p, "read-line-text").textContent === "Daily read: Reed", "a change on the options page reaches an open popup");
}

// ====================================================== the helpers on their own
console.log("settings and notice helpers");
{
  const p = await load("options", { tracking: stored(false) });
  const w = p.win;
  check(w.ynTrackingDailyReadLine(stored(false, ["reed"], ["reed"])) === "", "master off: no line");
  check(w.ynTrackingDailyReadLine(stored(true, ["reed"], [])) === "", "site on, daily read off: no line");
  check(w.ynTrackingDailyReadLine(stored(true, [], ["reed"])) === "", "daily read on, site off: no line");
  check(w.ynTrackingDailyReadLine(stored(true, SITES, SITES)) === "Daily read: LinkedIn, Indeed, Reed, Civil Service Jobs", "all four, in the site order");
  check(w.ynTrackingDailyReadLine(null) === "" && w.ynTrackingDailyReadLine("junk") === "", "junk gives no line");

  const t = stored(true, SITES, []);
  const pick = (n, site) => w.ynReadNoticeForSite(n, site, t, NOW);
  check(pick({}, "reed") === null && pick(null, "reed") === null && pick(undefined, "reed") === null, "no notices: none");
  check(pick({ a: { kind: "updated", site: "indeed", text: "x", undo: false, at: NOW } }, "reed") === null, "another site's notice is not shown");
  check(pick({ a: { kind: "updated", site: "reed", text: "", undo: false, at: NOW } }, "reed") === null, "a notice with no words is not shown");
  const two = { old: { kind: "updated", site: "reed", text: "old", undo: true, at: NOW - 10 }, new: { kind: "updated", site: "reed", text: "new", undo: true, at: NOW - 5 } };
  check(pick(two, "reed").id === "new", "the newest wins");
  const mixed = { done: { kind: "updated", site: "reed", text: "Added 1.", undo: true, at: NOW - 100 }, stop: { kind: "stopped", site: "reed", text: "off", undo: false, at: NOW - 10 } };
  check(pick(mixed, "reed").id === "stop", "a later stop wins over an earlier update");
  check(pick({ s: { kind: "stopped", site: "reed", text: "off", undo: false, at: NOW - 400 * DAY } }, "reed") !== null, "a stopped notice does not expire while the daily read stays off");
}

done();
