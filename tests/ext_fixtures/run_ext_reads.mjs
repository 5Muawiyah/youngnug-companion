/**
 * The daily read, proved against the REAL built service worker, the real
 * offscreen page (the shipped parse.html and the scripts it lists, run in
 * jsdom), a fake clock, and pages served over HTTP on this machine.
 *
 *   * the alarm: one per site, created when the daily-read switch goes on at a
 *     random time between one and twenty-four hours away, repeating every 1440
 *     minutes, cleared when the switch, the site or the master goes off, and
 *     put back at start-up;
 *   * one read a day: a second alarm inside the day reads nothing;
 *   * a fetched page reaches the site's reader as a parsed Document through
 *     the runner (inert, relative addresses resolved against the page), and
 *     what the reader returns is what YN_SYNC posts;
 *   * a challenge page, a refusal, a redirect away or a page the reader does
 *     not know stops that site's read, switches it off, clears its alarm and
 *     says so once; a server error or a dropped connection stops nothing;
 *   * one test for each gate, with a read that does go ahead as the control;
 *   * results with Undo, kept in storage so a restarted worker can still undo;
 *   * a tab read for a site whose page draws itself: a background tab in a
 *     collapsed group, closed afterwards, read once;
 *   * a tripwire over click, dispatchEvent, submit and requestSubmit.
 *
 * Run: node tests/ext_fixtures/run_ext_reads.mjs
 *
 * With YN_EXT_DIR set it runs against that built tree. With YN_BUNDLED_READER
 * =<site> it runs only the section that proves a reader BUNDLED into that
 * tree is the one the runner calls (no stand-in). With YN_PLANT_CLICK=1 the
 * stand-in reader clicks a link, and the tripwire section must fail.
 */
import path from "node:path";
import { createRequire } from "node:module";
import { jsonResponse, recorder, REPO_EXT } from "./ext_worker_harness.mjs";
import { ALL_HOSTS, installTripwire, loadReadsWorker, startPages, trackingWith, wrapEveryElement } from "./ext_reads_harness.mjs";

const EXT = process.env.YN_EXT_DIR ? path.resolve(process.env.YN_EXT_DIR) : REPO_EXT;
const BUNDLED = process.env.YN_BUNDLED_READER || "";
const PLANT_CLICK = process.env.YN_PLANT_CLICK === "1";
const { check, done } = recorder("run_ext_reads");
const require = createRequire(import.meta.url);

const HOUR = 3600 * 1000;
// The applications pages come from the registry, so a site reader that moves
// its own address or mode passes this file unchanged.
const registry = require(path.join(EXT, "common", "site_registry.js"));
const pageOf = (id) => new URL(registry.ynSiteById(id).applicationsPage.url);
const APPS = pageOf("reed").pathname;
const APPS_URL = pageOf("reed").href;
const INDEED_APPS = pageOf("indeed").pathname;
const INDEED_READ_URL = (() => { const u = pageOf("indeed"); u.hash = "yn-daily-read"; return u.href; })();
const json = (v) => JSON.stringify(v);

const pages = await startPages();

// ----------------------------------------------------------------- fixtures
const GOOD_PAGE = `<!doctype html><html><head><title>My applications | Reed</title></head><body>
<script>window.__pageScriptRan = true;</script>
<ul id="apps">
<li class="application" data-job="1001"><a href="/jobs/assistant-analyst/1001">Assistant Analyst</a> <span class="e">Acme Ltd</span> <span class="s">Application sent</span></li>
<li class="application" data-job="1002"><a href="/jobs/trainee-engineer/1002">Trainee Engineer</a> <span class="e">Bolt plc</span> <span class="s">Viewed</span></li>
</ul></body></html>`;

function resetPages(body = GOOD_PAGE) {
  pages.hits.length = 0;
  pages.serve(APPS, { body });
}

/** The fake tracker: a sync adds a row for each entry (a "Viewed" one is a
 * move instead) and hands back an undo token. */
function server(extra = {}) {
  return (req) => {
    if (req.url.endsWith("/api/applications/sync/undo")) {
      if (extra.undo) {
        const answer = extra.undo(req);
        if (answer) return answer;
      }
      return jsonResponse(200, {
        results: req.body.tokens.map((t) => ({ token: t, result: t.startsWith("gone") ? "unknown" : t.startsWith("new") ? "removed" : "restored" })),
      });
    }
    if (req.url.endsWith("/api/applications/sync")) {
      if (extra.sync) return extra.sync(req);
      return jsonResponse(200, {
        results: req.body.entries.map((e, i) => ({
          index: i,
          result: e.status_raw === "Viewed" ? "moved" : "added",
          application_id: 100 + i,
          stage: "Applied",
          undo_token: (e.status_raw === "Viewed" ? "mv-" : "new-") + i,
          label: null,
          reason: "applied",
        })),
      });
    }
    return jsonResponse(404, { detail: "no such route" });
  };
}

/** A site reader written the way a site's own folder writes one: it takes only a Document. */
function reader(seen = [], hooks = {}) {
  return {
    challenge(document) {
      if (hooks.onChallenge) hooks.onChallenge(document);
      return !!document.getElementById("wall");
    },
    readApplications(document) {
      if (hooks.throws) throw new Error("not the page I know");
      seen.push({ nodeType: document.nodeType, live: document.defaultView !== null, base: document.baseURI, title: document.title });
      return [...document.querySelectorAll("li.application")].map((li) => ({
        site_job_id: li.getAttribute("data-job"),
        url: li.querySelector("a").href,
        title: li.querySelector("a").textContent.trim(),
        employer: li.querySelector(".e").textContent.trim(),
        status_raw: li.querySelector(".s").textContent.trim(),
      }));
    },
  };
}

function standIn(win, site, r) {
  if (!r) return;
  const entry = win.ynSiteById(site);
  entry.module = { ...entry.module, ...r };
}

const syncPosts = (env) => env.w.requests.filter((q) => q.url.endsWith("/api/applications/sync"));
const undoPosts = (env) => env.w.requests.filter((q) => q.url.endsWith("/api/applications/sync/undo"));
const tracking = (env) => env.w.sandbox.ynTrackingSanitize(env.w.store.get("tracking"));
const notices = (env) => Object.entries(env.w.store.get("ynReadNotice") || {});
const settle = async (env) => {
  await new Promise((resolve) => setTimeout(resolve, 60));
  await env.w.idle();
};

/** A worker with `settings` stored, the reed reader standing in, and the
 * ordinary served page. */
async function makeEnv({ settings = trackingWith("reed"), r = reader(), harness = {}, serverExtra, storage = {} } = {}) {
  resetPages();
  const { onOffscreenWindow, ...rest } = harness;
  const env = await loadReadsWorker({
    pages,
    extDir: EXT,
    respond: server(serverExtra),
    storage: settings ? { tracking: settings, ...storage } : { ...storage },
    onOffscreenWindow: (win) => {
      standIn(win, "reed", r);
      if (onOffscreenWindow) onOffscreenWindow(win);
    },
    ...rest,
  });
  // These sections prove the runner's fetch path with a stand-in reader, so the
  // mode is this harness's choice, as tabEnv's is for the tab path: a site
  // module that moves its own mode passes this file unchanged.
  env.w.sandbox.ynSiteById("reed").applicationsPage.mode = "fetch";
  return env;
}
const readReed = (env) => env.w.sandbox.ynReadRunSite("reed");

/** Raise the kill switch at the moment the runner stamps a read as started:
 * after every gate has passed and before the request or the tab. */
function raiseStopWhenReadIsStamped(env) {
  const set = env.w.chrome.storage.local.set;
  env.w.chrome.storage.local.set = async (o) => {
    const out = await set(o);
    if (o && o.ynDailyRead) env.w.store.set("killSwitch", true);
    return out;
  };
}

// =============================================================== bundled
if (BUNDLED) {
  // The build under test has real readers (written into its site modules), so
  // there is no stand-in: whatever the runner calls is what shipped.
  const ids = BUNDLED.split(",");
  for (const id of ids) {
    console.log("a reader bundled into the build is the one the runner calls: " + id);
    resetPages();
    const env = await loadReadsWorker({ pages, extDir: EXT, respond: server(), storage: { tracking: trackingWith(id) } });
    for (const fn of env.w.listeners.startup) fn(); // registers the site's content script
    await settle(env);
    const site = env.w.sandbox.ynSiteById(id);
    const url = new URL(site.applicationsPage.url);
    pages.serve(url.pathname, { body: GOOD_PAGE });
    const r = await env.w.sandbox.ynReadRunSite(id);
    const posted = syncPosts(env);
    check(r.ran === true && r.outcome === "read" && r.entries === 2, `${id} (${site.applicationsPage.mode}): the read ran: ${json(r)}`);
    check(posted.length === 1 && posted[0].body.site === id && posted[0].body.entries.length === 2, `${id}: the bundled reader's two entries were posted once: ${json(posted.map((p) => p.body.entries.length))}`);
    check(
      posted[0] && posted[0].body.entries[0].url === `${url.origin}/jobs/assistant-analyst/1001`,
      `${id}: its relative link was resolved against the page it was fetched from: ${posted[0] && posted[0].body.entries[0].url}`,
    );
    check(pages.hits.length === 1 && pages.hits[0].path === url.pathname, `${id}: one request reached the site`);
    if (site.applicationsPage.mode === "tab") {
      check(env.tabLog.created.length === 1 && env.tabs.size === 0, `${id}: one tab, closed again`);
      check(env.tabLog.messages.length === 0, `${id}: the page's own wiring, reading the same list, stayed quiet in that tab: ${json(env.tabLog.messages)}`);
    } else {
      check(env.offscreen.created.length === 1 && env.offscreen.closed === 1, `${id}: parsed in the offscreen page, which was closed again`);
    }
  }
  await pages.close();
  done();
  process.exit(0);
}

// ================================================================== alarms
console.log("the alarm");
{
  const env = await makeEnv({ settings: null });
  const set = (t) => env.w.send({ type: "TRACKING_SET", tracking: t }).then(() => env.w.idle());
  const t0 = env.clock.now;

  env.setRandom(0);
  await set({ on: true, sites: { reed: true }, sync: { reed: true }, autosave: true });
  const created = env.alarmLog.filter((e) => e[0] === "create");
  check(created.length === 1 && created[0][1] === "yn-read-reed", "switching Reed's daily read on makes one alarm, yn-read-reed: " + json(created));
  check(created[0][2].periodInMinutes === 1440, "it repeats every 1440 minutes");
  check(created[0][2].when === t0 + HOUR, "with the dice at 0 the first read is exactly one hour away");
  check(!env.alarms.has("yn-read-linkedin") && !env.alarms.has("yn-read-indeed") && !env.alarms.has("yn-read-civil_service"), "no other site has an alarm");

  await set({ on: true, sites: { reed: true }, sync: { reed: true }, autosave: true });
  check(env.alarmLog.filter((e) => e[0] === "create").length === 1, "saving the same settings again does not move the alarm");

  await set({ on: true, sites: { reed: true }, sync: { reed: false }, autosave: true });
  check(!env.alarms.has("yn-read-reed"), "switching the daily read off clears the alarm");

  env.setRandom(0.9999999);
  await set({ on: true, sites: { reed: true }, sync: { reed: true }, autosave: true });
  const late = env.alarms.get("yn-read-reed").scheduledTime - env.clock.now;
  check(late < 24 * HOUR && late > 23 * HOUR + 59 * 60 * 1000, "with the dice at the top the first read is just under twenty-four hours away: " + late / HOUR + " h");

  await set({ on: false, sites: { reed: true }, sync: { reed: true }, autosave: true });
  check(!env.alarms.has("yn-read-reed"), "the master off clears the alarm");

  await set({ on: true, sites: { reed: true }, sync: { reed: true }, autosave: true });
  await set({ on: true, sites: { reed: false }, sync: { reed: true }, autosave: true });
  check(!env.alarms.has("yn-read-reed"), "the site's own switch off clears the alarm (its daily read cannot outlive it)");

  // any writer: the alarm follows the stored settings, not only the options page
  await env.w.chrome.storage.local.set({ tracking: trackingWith("indeed") });
  await env.w.idle();
  check(env.alarms.has("yn-read-indeed") && !env.alarms.has("yn-read-reed"), "a plain write to the stored settings is followed too");
}
{
  // start-up puts back an alarm the browser dropped, and leaves a live one alone
  const env = await makeEnv({ settings: trackingWith("reed") });
  check(!env.alarms.has("yn-read-reed"), "(before start-up there is no alarm)");
  for (const fn of env.w.listeners.startup) fn();
  await settle(env);
  check(env.alarms.has("yn-read-reed"), "start-up creates the alarm the stored settings call for");
  const before = env.alarms.get("yn-read-reed").scheduledTime;
  env.setRandom(0.123);
  for (const fn of env.w.listeners.startup) fn();
  await settle(env);
  check(env.alarms.get("yn-read-reed").scheduledTime === before, "a second start-up leaves the live alarm's time alone");
}

// ============================================================== one a day
console.log("one read a day");
{
  const env = await makeEnv({ settings: null });
  await env.w.send({ type: "TRACKING_SET", tracking: { on: true, sites: { reed: true }, sync: { reed: true }, autosave: true } });
  await env.w.idle();
  const when = env.alarms.get("yn-read-reed").scheduledTime;
  const t0 = env.clock.now;

  check((await env.advance(when - t0 - 1000)).length === 0 && pages.hits.length === 0, "nothing is read before the alarm is due");
  const fired = await env.advance(2000);
  check(json(fired) === json(["yn-read-reed"]) && pages.hits.length === 1, "the alarm falls due and the page is read once: " + pages.hits.length);
  check(syncPosts(env).length === 1, "and what it found is sent once");

  const again = await env.w.sandbox.ynReadRunSite("reed");
  check(again.ran === false && again.stoppedAt === "today" && pages.hits.length === 1, "a second alarm the same day reads nothing: " + json(again));
  await env.advance(3 * HOUR);
  await env.fire("yn-read-reed");
  check(pages.hits.length === 1, "nor does a stray alarm three hours later");

  const next = await env.advance(24 * HOUR);
  check(json(next) === json(["yn-read-reed"]) && pages.hits.length === 2, "a day later the alarm reads again: " + pages.hits.length);
  check(pages.hits.every((h) => h.path === APPS), "every request was for the applications page and nothing else: " + json(pages.hits.map((h) => h.path)));
}

// ================================================== the page, as a Document
console.log("a fetched page reaches the reader as a parsed document");
{
  const seen = [];
  let win = null;
  const env = await makeEnv({ r: reader(seen), harness: { onOffscreenWindow: (w) => (win = w) } });
  const r = await readReed(env);
  const asked = env.pageRequests;
  check(asked.length === 1 && asked[0].url === APPS_URL && asked[0].credentials === "include", "one request, for the applications page, with the student's cookies: " + json(asked));
  check(/text\/html/.test(asked[0].headers.Accept), "it asks for a web page");
  check(r.ran && r.outcome === "read" && r.entries === 2, "the read went through: " + json(r));
  check(seen.length === 1 && seen[0].nodeType === 9, "the reader was handed a Document");
  check(seen[0].live === false && seen[0].title === "My applications | Reed", "a parsed copy (no window of its own), with the page's own title");
  check(seen[0].base === APPS_URL, "relative addresses resolve against the page it was fetched from, not the extension: " + seen[0].base);
  check(win && win.__pageScriptRan === undefined, "the page's own script did not run in the parsed copy");
  check(env.offscreen.created.length === 1 && json(env.offscreen.created[0].reasons) === json(["DOM_PARSER"]) && env.offscreen.created[0].url === "offscreen/parse.html", "the offscreen page was opened for DOM_PARSER from offscreen/parse.html");
  check(env.offscreen.doc === null && env.offscreen.closed === 1, "and closed again once the page was read");
  const body = syncPosts(env)[0].body;
  check(body.origin === "site_page" && body.site === "reed" && body.read_at === new Date(env.clock.now).toISOString(), "YN_SYNC posts {origin: site_page, site, read_at}: " + json({ o: body.origin, s: body.site, r: body.read_at }));
  check(
    json(body.entries[0]) === json({ site_job_id: "1001", url: "https://www.reed.co.uk/jobs/assistant-analyst/1001", title: "Assistant Analyst", employer: "Acme Ltd", status_raw: "Application sent" }),
    "the first entry is what the reader returned: " + json(body.entries[0]),
  );
  const rec = env.w.store.get("ynDailyRead").reed;
  check(rec.outcome === "read" && rec.entries === 2 && rec.added === 1 && rec.updated === 1 && rec.at === env.clock.now, "the read is recorded: " + json(rec));
}
{
  // an empty list is a read of an empty page, not a stop
  const env = await makeEnv();
  resetPages('<!doctype html><title>My applications</title><ul id="apps"></ul>');
  const r = await readReed(env);
  check(r.outcome === "empty" && syncPosts(env).length === 0, "a page that lists nothing is read and sends nothing: " + json(r));
}

// ============================================================== the stop
console.log("a challenge stops the read and switches the site off");
const STOPS = [
  ["a captcha widget", { body: '<title>My applications</title><iframe src="https://www.google.com/recaptcha/api2/anchor?size=normal"></iframe>' }, "challenge"],
  ["an interstitial title", { body: "<title>Just a moment...</title><p>Checking your browser</p>" }, "challenge"],
  ["a sign-in page at the same address", { body: "<title>Sign in | Reed</title><form><input name=email></form>" }, "challenge"],
  ["a live password form", { body: '<title>Account</title><form action="/login"><input type="password"></form>' }, "challenge"],
  ["the site's own check (module.challenge)", { body: '<title>Reed</title><div id="wall">Please confirm</div>' }, "challenge"],
  ["an HTTP 403", { status: 403, body: "<title>Forbidden</title>" }, "challenge"],
  ["an HTTP 429", { status: 429, body: "<title>Slow down</title>" }, "challenge"],
  // A bot gate can be served as a 5xx: the body is read before a 5xx is called an error.
  ["an HTTP 503 with a bot check", { status: 503, body: "<title>Just a moment...</title><p>Checking your browser</p>" }, "challenge"],
  ["an HTTP 502 with a captcha widget", { status: 502, body: '<title>Bad gateway</title><iframe src="https://www.google.com/recaptcha/api2/anchor?size=normal"></iframe>' }, "challenge"],
  ["an HTTP 500 with the site's own check (module.challenge)", { status: 500, body: '<title>Reed</title><div id="wall">Please confirm</div>' }, "challenge"],
  ["a redirect to a sign-in page", { status: 302, headers: { location: "/signin" }, body: "" }, "challenge"],
  ["a redirect off the site", { headers: { "x-pretend-url": "https://secure.example.test/auth" }, body: "<title>Reed</title>" }, "challenge"],
  ["a page that is not a web page", { headers: { "content-type": "application/json" }, body: "{}" }, "unrecognised"],
  ["an HTTP 404", { status: 404, body: "<title>Gone</title>" }, "unrecognised"],
];
pages.serve("/signin", { body: "<title>Reed</title><p>Welcome</p>" });
for (const [name, page, kind] of STOPS) {
  const env = await makeEnv();
  pages.serve(APPS, page);
  pages.serve("/signin", { body: "<title>Reed</title><p>Welcome</p>" });
  await env.w.chrome.storage.local.set({ tracking: trackingWith("reed") }); // alarm now exists
  await env.w.idle();
  const r = await readReed(env);
  const t = tracking(env);
  const notes = notices(env);
  check(r.ran && r.outcome === "stopped" && r.stop === kind, `${name}: the read stops (${kind}): ${json(r)}`);
  check(syncPosts(env).length === 0, `${name}: nothing was sent`);
  check(t.sync.reed === false && t.sites.reed === true && t.on === true, `${name}: Reed's daily read is off; its tracking and the master are as they were`);
  check(!env.alarms.has("yn-read-reed"), `${name}: its alarm is cleared`);
  check(notes.length === 1 && notes[0][0] === "yn-read-stopped-reed", `${name}: exactly one notice: ${json(notes.map((n) => n[0]))}`);
  if (name === "a captcha widget") {
    const text = notes[0][1].text;
    check(/Reed/.test(notes[0][1].title) && /Reed/.test(text), "the notice names the site: " + json(notes[0][1]));
    check(/daily read is off/.test(text) && /switch it on again/.test(text), "and says the daily read is off until the student switches it on again: " + text);
    check(text.split(/\s+/).length <= 25 && !/—/.test(text), "in under 25 words, with no em-dash");
    check(env.badge.text === "!", "and the badge marks it: " + json(env.badge));
  }
  const pagesBefore = pages.hits.length;
  const later = await readReed(env);
  check(later.ran === false && later.stoppedAt === "sync" && pages.hits.length === pagesBefore && notices(env).length === 1, `${name}: the next alarm reads nothing and says nothing more`);
  check(env.w.store.get("ynDailyRead").reed.outcome === "stopped", `${name}: the stop is on record`);
}
{
  const env = await makeEnv({ r: reader([], { throws: true }) });
  const r = await readReed(env);
  check(r.outcome === "stopped" && r.stop === "unrecognised" && /does not recognise/.test(notices(env)[0][1].text), "a reader that cannot make sense of the page stops it as unrecognised, with its own wording");
}
console.log("a generic check that cannot run is a stop, never a pass");
for (const [name, plant] of [
  ["a generic check that throws", (win) => { win.ynBlockedReason = () => { throw new Error("boom"); }; }],
  ["a generic check that is not there", (win) => { win.ynBlockedReason = undefined; }],
]) {
  const env = await makeEnv({ harness: { onOffscreenWindow: plant } });
  const r = await readReed(env);
  check(r.ran && r.outcome === "stopped" && r.stop === "unrecognised", `${name}: the read stops, it does not pass: ${json(r)}`);
  check(syncPosts(env).length === 0 && tracking(env).sync.reed === false && notices(env).length === 1, `${name}: nothing was sent, the daily read is off and the student is told once`);
}
console.log("a server error or a dropped connection stops nothing");
for (const [name, page] of [
  ["an HTTP 500", { status: 500, body: "<title>Error</title>" }],
  ["an HTTP 503 with no check on the page", { status: 503, body: "<title>Service Unavailable</title><p>Try again later</p>" }],
  ["an HTTP 502 whose body is not a web page", { status: 502, headers: { "content-type": "application/json" }, body: "{}" }],
  ["a dropped connection", "destroy"],
]) {
  const env = await makeEnv();
  await env.w.chrome.storage.local.set({ tracking: trackingWith("reed") });
  await env.w.idle();
  pages.serve(APPS, page);
  const r = await readReed(env);
  check(r.ran && r.outcome === "failed", `${name}: the read fails: ${json(r)}`);
  check(tracking(env).sync.reed === true && env.alarms.has("yn-read-reed") && notices(env).length === 0, `${name}: the daily read stays on, the alarm stays, nobody is told`);
  check(env.w.store.get("ynDailyRead").reed.outcome === "failed", `${name}: it is on record`);
  check(pages.hits.filter((h) => h.path === APPS).length === 1, `${name}: it was not tried again`);
}

console.log("a stop raised after the gates and before the request still wins");
{
  const env = await makeEnv();
  raiseStopWhenReadIsStamped(env);
  const r = await readReed(env);
  check(r.ran && r.outcome === "failed" && /stop is on/.test(r.detail) && pages.hits.length === 0 && syncPosts(env).length === 0, "fetch: no request is made: " + json(r));
}

// ================================================================== gates
console.log("the gates");
const GATES = [
  ["master", (e) => e.w.store.set("tracking", { ...trackingWith("reed"), on: false })],
  ["site", (e) => e.w.store.set("tracking", { ...trackingWith("reed"), sites: { ...trackingWith("reed").sites, reed: false } })],
  ["sync", (e) => e.w.store.set("tracking", { ...trackingWith("reed"), sync: { ...trackingWith("reed").sync, reed: false } })],
  ["permission", (e) => e.granted.clear()],
  ["signedin", (e) => e.w.store.set("token", "")],
  ["stopped", (e) => e.w.store.set("killSwitch", true)],
];
for (const [gate, breakIt] of GATES) {
  const control = await makeEnv();
  const ok = await readReed(control);
  check(ok.ran === true && pages.hits.length === 1, `${gate}: with every gate open the read goes ahead (control)`);

  const env = await makeEnv();
  breakIt(env);
  const r = await readReed(env);
  check(r.ran === false && r.stoppedAt === gate, `${gate}: the read stops at the ${gate} gate: ${json(r)}`);
  check(pages.hits.length === 0 && env.pageRequests.length === 0, `${gate}: not one request reached the site`);
  check(syncPosts(env).length === 0 && notices(env).length === 0 && env.offscreen.created.length === 0, `${gate}: nothing was sent, said or opened`);
  check(!env.w.store.has("ynDailyRead"), `${gate}: nothing was written down`);
}
{
  // through the alarm itself, and the order of the gates
  const env = await makeEnv();
  env.w.store.set("tracking", { ...trackingWith("reed"), on: false });
  env.granted.clear();
  env.w.store.set("token", "");
  await env.fire("yn-read-reed");
  check(pages.hits.length === 0, "an alarm that goes off with the master switch off reads nothing");
  const r = await readReed(env);
  check(r.stoppedAt === "master", "with the master, the permission and the sign-in all gone, the first gate named is the master: " + json(r));
  const unknown = await env.w.sandbox.ynReadRunSite("gmail");
  check(unknown.ran === false && unknown.stoppedAt === "unknown", "a site with no daily read has none to run");
}
{
  // switched off while the page was loading
  const env = await makeEnv();
  let off = false;
  pages.serve(APPS, () => {
    off = true;
    return { body: GOOD_PAGE };
  });
  const original = env.w.sandbox.fetch;
  env.w.sandbox.fetch = async (u, i) => {
    const out = await original(u, i);
    if (off) env.w.store.set("tracking", { ...trackingWith("reed"), sync: { ...trackingWith("reed").sync, reed: false } });
    return out;
  };
  const r = await readReed(env);
  check(r.outcome === "dropped" && r.stoppedAt === "sync" && syncPosts(env).length === 0, "a switch turned off while the page loads is obeyed before anything is sent: " + json(r));
}

// ====================================================== results with Undo
console.log("results with Undo");
{
  const env = await makeEnv();
  const r = await readReed(env);
  const [id, note] = notices(env)[0];
  check(r.added === 1 && r.updated === 1 && r.noticed === true, "one added and one moved, and the student is told: " + json(r));
  check(/^yn-read-done-reed-/.test(id) && note.kind === "updated" && note.title === "Reed: tracker updated" && note.text === "Added 1, updated 1.", "the notice says what changed: " + json(note));
  check(note.undo === true && env.badge.text === "2", "with an Undo, and the badge counts the two changes: " + json(env.badge));
  const kept = env.w.store.get("ynReadUndo");
  check(kept && json(kept[id].tokens) === json(["new-0", "mv-1"]), "the tokens are kept for the Undo: " + json(kept));

  // the worker is asleep when Undo is pressed: a fresh one, same storage
  const fresh = await loadReadsWorker({ pages, extDir: EXT, respond: server(), storage: Object.fromEntries(env.w.store) });
  const answer = await fresh.undo(id);
  const posted = undoPosts(fresh);
  check(posted.length === 1 && json(posted[0].body) === json({ tokens: ["new-0", "mv-1"] }), "Undo sends YN_UNDO with exactly those tokens: " + json(posted.map((p) => p.body)));
  const after = Object.fromEntries(notices(fresh))[id];
  check(answer && answer.ok === true && answer.text === "Undone." && after && after.text === "Undone." && after.undo === false, "the notice then says Undone. and loses its Undo: " + json({ answer, after }));
  check(!(fresh.w.store.get("ynReadUndo") || {})[id], "the kept tokens are gone");
  await fresh.undo(id);
  check(undoPosts(fresh).length === 1, "pressing again sends nothing more");
  await fresh.undo("yn-read-stopped-reed");
  check(undoPosts(fresh).length === 1, "a stopped notice has no Undo to answer");
  const settled = await fresh.undo(id);
  check(settled.ok === true && settled.text === "Undone." && Object.fromEntries(notices(fresh))[id].text === "Undone.", "a stale press on a notice already settled leaves it saying Undone.: " + json(settled));
}
{
  // the tracker does not answer the Undo: nothing was taken back
  let down = true;
  const env = await makeEnv({ serverExtra: { undo: () => (down ? jsonResponse(503, { detail: "down" }) : null) } });
  await readReed(env);
  const id = notices(env)[0][0];
  const kept = json(env.w.store.get("ynReadUndo")[id].tokens);
  const answer = await env.undo(id);
  const after = Object.fromEntries(notices(env))[id];
  check(answer && answer.ok === false && answer.text === "Could not undo.", "an Undo the tracker does not answer says it could not: " + json(answer));
  check(after.text === "Could not undo." && after.undo === true, "and the notice still offers the Undo: " + json(after));
  check(json((env.w.store.get("ynReadUndo") || {})[id]?.tokens) === kept, "the kept tokens stay: " + json(env.w.store.get("ynReadUndo")));
  down = false;
  const again = await env.undo(id);
  const settled = Object.fromEntries(notices(env))[id];
  check(again.ok === true && again.text === "Undone." && settled.undo === false && !(id in (env.w.store.get("ynReadUndo") || {})), "pressed again once the tracker answers, it takes those changes back and is spent: " + json({ again, settled }));
  const posted = undoPosts(env);
  check(posted.length === 2 && json(posted[0].body) === json(posted[1].body), "both presses sent the same tokens: " + json(posted.map((p) => p.body)));
}
{
  const env = await makeEnv({ serverExtra: { sync: (req) => jsonResponse(200, { results: req.body.entries.map((e, i) => ({ index: i, result: "matched", application_id: 7 + i, stage: "Applied", undo_token: null, label: null, reason: null })) }) } });
  const r = await readReed(env);
  check(r.outcome === "read" && r.noticed === false && notices(env).length === 0, "a read that changed nothing says nothing: " + json(r));
}
{
  const env = await makeEnv({ serverExtra: { sync: (req) => jsonResponse(200, { results: req.body.entries.map((e, i) => ({ index: i, result: "added", application_id: 7 + i, stage: "Applied", undo_token: i === 0 ? "gone-1" : "new-2", label: null, reason: null })) }) } });
  const r = await readReed(env);
  const id = notices(env)[0][0];
  const answer = await env.undo(id);
  check(answer && answer.text === "Some could not be undone." && Object.fromEntries(notices(env))[id].text === "Some could not be undone.", "when only some tokens are taken back the notice says so: " + json(answer));
}
{
  const env = await makeEnv({ serverExtra: { sync: () => jsonResponse(500, { detail: "boom" }) } });
  const r = await readReed(env);
  check(r.outcome === "failed" && /HTTP 500/.test(r.detail) && tracking(env).sync.reed === true, "a tracker that is down fails the read and switches nothing off: " + json(r));
}
console.log("a build without the badge (chrome.action)");
{
  const stop = await makeEnv({ harness: { noAction: true } });
  pages.serve(APPS, { body: "<title>Just a moment...</title>" });
  const r = await readReed(stop);
  check(r.outcome === "stopped" && r.noticed === true && tracking(stop).sync.reed === false && stop.w.store.get("ynDailyRead").reed.stop === "challenge" && notices(stop).length === 1, "the stop still switches the site off, is on record and keeps its notice, with no badge to draw: " + json(r));
  const ok = await makeEnv({ harness: { noAction: true } });
  const r2 = await readReed(ok);
  check(r2.outcome === "read" && r2.added === 1 && r2.noticed === true && notices(ok).length === 1, "results are still sent and kept, and nothing throws: " + json(r2));
}

// ================================================================ tripwire
console.log("the read dispatches nothing");
{
  const calls = [];
  const clickReader = reader([], {
    onChallenge: (document) => {
      wrapEveryElement(document, calls);
      if (PLANT_CLICK) document.querySelector("a").click();
    },
  });
  const env = await makeEnv({ r: clickReader, harness: { onOffscreenWindow: (win) => installTripwire(win, calls) } });
  const r = await readReed(env);
  check(r.outcome === "read" && r.entries === 2, "(the read itself went through)");
  check(calls.length === 0, "no click, dispatchEvent, submit or requestSubmit fired during a read: " + json(calls));
}
{
  // the tripwire is shown to work: the same read with a reader that clicks
  const calls = [];
  const clicker = reader([], { onChallenge: (document) => document.querySelector("a").click() });
  const env = await makeEnv({ r: clicker, harness: { onOffscreenWindow: (win) => installTripwire(win, calls) } });
  await readReed(env);
  check(calls.some((c) => /^click/.test(c)), "altered: a reader that clicks a link is caught by the tripwire: " + json(calls));
}

// ================================================================== tab
console.log("a site that draws its page by script is read in a background tab");
async function tabEnv({ settings = trackingWith("indeed"), r, harness = {} } = {}) {
  pages.hits.length = 0;
  pages.serve(INDEED_APPS, { body: GOOD_PAGE.replace("Reed", "Indeed") });
  const env = await loadReadsWorker({
    pages,
    extDir: EXT,
    respond: server(),
    storage: { tracking: settings },
    onTabInject: (win) => {
      if (r) {
        const mod = win.ynSiteModules.indeed;
        win.ynSiteModules.indeed = { ...mod, ...r };
      }
    },
    ...harness,
  });
  env.w.sandbox.ynSiteById("indeed").applicationsPage.mode = "tab";
  for (const fn of env.w.listeners.startup) fn(); // the site's content script is registered, as after any start-up
  await settle(env);
  return { env };
}
const readIndeed = (env) => env.w.sandbox.ynReadRunSite("indeed");
{
  const seen = [];
  const { env } = await tabEnv({ r: reader(seen) });
  check(env.w.registered.has("yn-site-indeed"), "(Indeed's content script is registered)");
  const r = await readIndeed(env);
  check(r.ran && r.outcome === "read" && r.entries === 2, "the tab read goes through: " + json(r));
  check(env.tabLog.created.length === 1 && env.tabLog.created[0].active === false, "one tab, opened in the background");
  check(env.tabLog.created[0].url === INDEED_READ_URL, "at the applications page, marked as the read's own: " + env.tabLog.created[0].url);
  const group = [...env.tabLog.groups.values()][0];
  check(group && group.collapsed === true && group.title === "YoungNug" && group.tabIds[0] === env.tabLog.created[0].id, "inside a collapsed tab group: " + json(group));
  check(json(env.tabLog.removed) === json([env.tabLog.created[0].id]) && env.tabs.size === 0, "and the tab is closed afterwards");
  check(syncPosts(env).length === 1 && syncPosts(env)[0].body.site === "indeed", "the list is sent once, by the runner");
  check(pages.hits.length === 1 && pages.hits[0].path === INDEED_APPS, "one request reached the site");
  check(env.tabLog.scripts.some((s) => s.files && s.files.includes("content/sites/indeed.js") && s.files[0] === "common/challenge_detect.js"), "the site's content file was injected, behind the shared reading code");
  check(seen.length >= 1 && seen[0].live === true, "the reader was handed the tab's live document");
}
{
  // a page that is empty at first and fills in: looked at again, waiting longer each time
  let looks = 0;
  const filling = reader([], {});
  const real = filling.readApplications;
  filling.readApplications = (document) => (++looks < 3 ? [] : real(document));
  const { env } = await tabEnv({ r: filling });
  const r = await readIndeed(env);
  check(looks === 3 && r.outcome === "read" && r.entries === 2, "an empty page is looked at again until it fills in: " + looks + " looks, " + json(r));
  check(env.tabLog.removed.length === 1, "one tab, closed");
}
{
  const { env } = await tabEnv({ r: reader() });
  raiseStopWhenReadIsStamped(env);
  const r = await readIndeed(env);
  check(r.ran && r.outcome === "failed" && /stop is on/.test(r.detail) && env.tabLog.created.length === 0 && pages.hits.length === 0, "tab: a stop raised after the gates and before the tab opens opens no tab: " + json({ r, created: env.tabLog.created.length }));
}
{
  const { env } = await tabEnv({ r: reader() });
  pages.serve(INDEED_APPS, { body: '<title>Indeed</title><div id="wall"></div>' });
  const r = await readIndeed(env);
  check(r.outcome === "stopped" && r.stop === "challenge" && tracking(env).sync.indeed === false && notices(env).length === 1, "a challenge in the tab stops the read, switches the site off and says so once: " + json(r));
  check(env.tabs.size === 0 && env.tabLog.removed.length === 1 && syncPosts(env).length === 0, "the tab is closed and nothing was sent");
}
{
  const { env } = await tabEnv({ r: reader() });
  pages.serve(INDEED_APPS, { status: 302, headers: { location: "/signin" }, body: "" });
  pages.serve("/signin", { body: "<title>Indeed</title><p>Hello</p>" });
  const r = await readIndeed(env);
  check(r.outcome === "stopped" && r.stop === "challenge", "a tab sent to another page is a stop: " + json(r));
}
{
  const { env } = await tabEnv({ r: reader([], { throws: true }) });
  const r = await readIndeed(env);
  check(r.outcome === "stopped" && r.stop === "unrecognised" && env.tabs.size === 0, "a reader that fails on the tab's page stops it, and the tab is still closed: " + json(r));
}
{
  const { env } = await tabEnv({ r: reader(), harness: { tabNeverLoads: true } });
  const r = await readIndeed(env);
  check(r.outcome === "failed" && /did not finish loading/.test(r.detail) && env.tabs.size === 0 && tracking(env).sync.indeed === true, "a page that never finishes loading fails the read, closes the tab and switches nothing off: " + json(r));
}
{
  const calls = [];
  const { env } = await tabEnv({
    r: reader([], { onChallenge: (document) => wrapEveryElement(document, calls) }),
    harness: { onTabWindow: (win) => installTripwire(win, calls) },
  });
  await readIndeed(env);
  check(calls.length === 0, "nothing was clicked or dispatched in the tab: " + json(calls));
}

done();
await pages.close();
