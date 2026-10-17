// common/site_wire.js — the page wiring every job site's content script
// shares. A site's content file hands it that site's module (readJob,
// findApplyControl, detectSubmitted, readApplications, applicationsPage,
// challenge); this file does the rest on the page:
//
//   * watches the student's own click, and when it lands on the site's Apply
//     control reads the job, saves it (CAPTURE_JOB), marks it applied
//     (YN_TRACK) and offers an Undo (YN_UNDO). It does this unless the module
//     says `legacyObserver: true`: then the older Apply-click observer does,
//     and the click is left to it, so one click is never watched twice;
//   * when the site shows its own confirmation or Applied badge, reports it
//     as evidence (YN_EVIDENCE) for the application it just marked;
//   * when the student opens the site's applications page, reads it (unless
//     it is a wall or a check, by the site's word or the generic detector's)
//     and sends what it found (YN_SYNC, origin "site_page"), then says what that
//     added or updated, with an Undo that takes exactly those changes back
//     (YN_UNDO).
//
// The module is also left in globalThis.ynSiteModules[id], where the daily
// read finds it when it opens the applications page in a tab of its own. That
// tab carries a fragment (YN_WIRE_READ_HASH) and the wiring does nothing in
// it: the daily read reads the page, so the tracker is sent the list once.
//
// It only ever observes. It never clicks, submits, types or dispatches an
// event; every listener returns without touching the event it was given,
// and every read is a read. Each thing it does first asks the student's own
// switches (common/tracking_settings.js, a bare global loaded before this
// file) at the moment it acts, so a page left open after tracking was
// switched off does nothing.
//
// A click is acted on only when it is the student's: an event the page's own
// script dispatched (isTrusted false) is ignored. `options.trustedOnly:
// false` lifts that for a test that has to dispatch the click itself.

const YN_WIRE_RECENT_MS = 10000; // one Apply click, one save and one mark
// The fragment of a page the daily read opened itself: the same string as the
// site registry's YN_READ_TAB_HASH (a test holds the two together).
const YN_WIRE_READ_HASH = "#yn-daily-read";

const YN_WIRE_TIMING = {
  debounceMs: 600, // after the page last changed
  retryMs: [1500, 3000, 6000, 12000], // an empty list may be a page still drawing
};

function ynWireSafe(fn) {
  try {
    return fn();
  } catch {
    return undefined;
  }
}

/** Is `url` the applications page `pageUrl` names? Same origin and path
 * (a trailing slash is not a difference), and every query parameter the
 * page url carries present with the same value. */
function ynWireSamePage(url, pageUrl) {
  const a = ynWireSafe(() => new URL(String(url)));
  const b = ynWireSafe(() => new URL(String(pageUrl)));
  if (!a || !b || a.origin !== b.origin) return false;
  if (a.pathname.replace(/\/+$/, "") !== b.pathname.replace(/\/+$/, "")) return false;
  for (const [k, v] of b.searchParams) {
    if (a.searchParams.get(k) !== v) return false;
  }
  return true;
}

/** The track method for a site id, the same rule the registry applies. */
function ynWireMethod(id) {
  return "extension-" + String(id).replace(/_/g, "");
}

function ynWireSend(message) {
  try {
    return Promise.resolve(chrome.runtime.sendMessage(message)).catch(() => null);
  } catch {
    return Promise.resolve(null);
  }
}

/** Paint lines (and an Undo, when there is one) on the shared on-page box. */
function ynWirePaint(lines, undoHandler) {
  if (typeof ynOverlayClearDismissal === "function") ynOverlayClearDismissal();
  const body = typeof ynOverlayBox === "function" ? ynOverlayBox() : null;
  if (!body || typeof ynOverlayMoveRow !== "function") return;
  body.replaceChildren(ynOverlayMoveRow(lines, undoHandler));
}

/** Is this page a wall or a check? By the site's own word, or by the generic
 * detector every reader shares (common/challenge_detect.js, loaded before this
 * file). A detector that is missing or cannot run has not cleared the page, so
 * the page is left alone. */
function ynWireChallenged(mod, doc) {
  if (ynWireSafe(() => mod.challenge(doc))) return true;
  const generic = ynWireSafe(() => (typeof ynBlockedReason === "function" ? ynBlockedReason(doc) : null));
  return typeof generic !== "string" || generic !== "";
}

/** Start one site's wiring on this page. `site` is {id, module}. Returns
 * {stop, check}: stop removes every listener, check runs the debounced look
 * now (for a test). A second start for the same site returns the first. */
function ynSiteStart(site, options) {
  const opts = options || {};
  const timing = { ...YN_WIRE_TIMING, ...(opts.timing || {}) };
  const trustedOnly = opts.trustedOnly !== false;
  const id = site.id;
  const mod = site.module;
  const modules = (globalThis.ynSiteModules = globalThis.ynSiteModules || {});
  modules[id] = mod;
  // A page the daily read opened in a tab of its own is left to that read.
  if (ynWireSafe(() => location.hash) === YN_WIRE_READ_HASH) return { stop() {}, check() {} };
  const started = (globalThis.__ynSiteStarted = globalThis.__ynSiteStarted || {});
  if (started[id]) return started[id];

  const state = {
    applicationId: null, // the row this page's Apply click marked
    evidence: new Set(),
    recent: new Map(),
    readUrl: "", // the applications page url already read
    tries: 0,
    timer: null,
  };

  async function siteOn() {
    if (typeof ynTrackingRead !== "function" || typeof ynTrackingSiteOn !== "function") return false;
    try {
      return ynTrackingSiteOn(await ynTrackingRead(chrome.storage.local), id);
    } catch {
      return false;
    }
  }

  /** Take `tokens` back. `afterApply` is true for the Apply click's own
   * change, whose row must not receive evidence once it is undone. */
  async function undo(tokens, afterApply) {
    ynWirePaint(["Undoing…"]);
    const r = await ynWireSend({ type: "YN_UNDO", tokens });
    const results = r && r.ok && Array.isArray(r.results) ? r.results : [];
    const undone = results.filter((x) => x.result === "restored" || x.result === "removed").length;
    if (undone && afterApply) state.applicationId = null;
    ynWirePaint([undone === 0 ? "Could not undo." : undone === tokens.length ? "Undone." : "Some could not be undone."]);
  }

  /** What the applications page read changed in the tracker, said once, with
   * an Undo for exactly those changes. Silent when nothing changed. */
  function paintSyncResults(answer) {
    const results = answer && answer.ok && Array.isArray(answer.results) ? answer.results : [];
    const changed = results.filter((r) => (r.result === "added" || r.result === "moved") && r.undoToken);
    if (!changed.length) return;
    const added = changed.filter((r) => r.result === "added").length;
    const updated = changed.length - added;
    const lines = [];
    if (added) lines.push("Added " + added + " to your YoungNug tracker.");
    if (updated) lines.push("Updated " + updated + " in your YoungNug tracker.");
    const tokens = [...new Set(changed.map((r) => r.undoToken))];
    ynWirePaint(lines, () => void undo(tokens, false));
  }

  async function applyClicked() {
    if (!(await siteOn())) return;
    const job = ynWireSafe(() => mod.readJob(document));
    if (!job || !job.title) return; // nothing honest to file
    const key = job.url || job.title;
    const now = Date.now();
    if (now - (state.recent.get(key) || 0) < YN_WIRE_RECENT_MS) return;
    state.recent.set(key, now);

    ynWirePaint(["Adding " + job.title + " to YoungNug…"]);
    const captured = await ynWireSend({
      type: "CAPTURE_JOB",
      job: {
        ...job,
        url: job.url || location.href.split("?")[0],
        source: "capture:" + location.hostname,
        mode: "jobview",
      },
    });
    if (!captured || !captured.ok) {
      ynWirePaint(["Could not save this job."]);
      return;
    }
    const tracked = await ynWireSend({
      type: "YN_TRACK",
      jobId: captured.id,
      method: ynWireMethod(id),
      applied: true,
    });
    if (!tracked || !tracked.ok) {
      ynWirePaint(["Saved the job, but could not add it to your tracker."]);
      return;
    }
    state.applicationId = tracked.applicationId;
    const line = tracked.created
      ? "Added to your YoungNug tracker (Applied)."
      : "In your YoungNug tracker (" + tracked.stage + ").";
    ynWirePaint([line], tracked.undoToken ? () => undo([tracked.undoToken], true) : null);
    void reportEvidence();
  }

  function onClick(e) {
    if (trustedOnly && e.isTrusted === false) return;
    const control = ynWireSafe(() => mod.findApplyControl(e.target));
    if (!control) return;
    void applyClicked().catch(() => {});
  }

  async function reportEvidence() {
    if (!state.applicationId) return;
    const found = ynWireSafe(() => mod.detectSubmitted(document));
    if (!found || !found.kind || !found.label) return;
    const key = found.kind + "|" + found.label;
    if (state.evidence.has(key)) return;
    if (!(await siteOn())) return;
    state.evidence.add(key);
    await ynWireSend({
      type: "YN_EVIDENCE",
      applicationId: state.applicationId,
      site: id,
      kind: found.kind,
      label: found.label,
    });
  }

  async function readApplicationsPage() {
    const page = mod.applicationsPage;
    if (!page || !ynWireSamePage(location.href, page.url)) return;
    if (state.readUrl === location.href) return;
    if (!(await siteOn())) return;
    if (ynWireChallenged(mod, document)) {
      state.readUrl = location.href; // a wall or a check: leave the page alone
      return;
    }
    const entries = ynWireSafe(() => mod.readApplications(document));
    if (!Array.isArray(entries) || entries.length === 0) {
      // Nothing yet may be a page still drawing itself: look again a few times.
      if (state.tries < timing.retryMs.length) {
        const wait = timing.retryMs[state.tries++];
        setTimeout(() => void readApplicationsPage().catch(() => {}), wait);
      }
      return;
    }
    state.readUrl = location.href;
    const answer = await ynWireSend({
      type: "YN_SYNC",
      origin: "site_page",
      site: id,
      readAt: new Date().toISOString(),
      entries,
    });
    ynWireSafe(() => paintSyncResults(answer));
    if (typeof opts.onSyncResult === "function") ynWireSafe(() => opts.onSyncResult(answer));
  }

  function look() {
    void readApplicationsPage().catch(() => {});
    void reportEvidence().catch(() => {});
  }

  function schedule() {
    clearTimeout(state.timer);
    state.timer = setTimeout(look, timing.debounceMs);
  }

  // A site is watched by one path: where the module says the older observer
  // still watches the Apply click, this wiring leaves the click alone.
  if (!(mod && mod.legacyObserver === true)) document.addEventListener("click", onClick, true);
  const observer =
    typeof MutationObserver === "function" && document.documentElement
      ? new MutationObserver(schedule)
      : null;
  if (observer) observer.observe(document.documentElement, { childList: true, subtree: true });
  schedule();

  const api = {
    stop() {
      document.removeEventListener("click", onClick, true);
      if (observer) observer.disconnect();
      clearTimeout(state.timer);
      delete started[id];
    },
    check: look,
  };
  started[id] = api;
  return api;
}

globalThis.ynSiteStart = ynSiteStart;
globalThis.ynWireSamePage = ynWireSamePage;
globalThis.ynWireMethod = ynWireMethod;

export { ynSiteStart, ynWireSamePage, ynWireMethod };
