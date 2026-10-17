(() => {
  // extension/src/common/site_wire/index.js
  var YN_WIRE_RECENT_MS = 1e4;
  var YN_WIRE_READ_HASH = "#yn-daily-read";
  var YN_WIRE_TIMING = {
    debounceMs: 600,
    // after the page last changed
    retryMs: [1500, 3e3, 6e3, 12e3]
    // an empty list may be a page still drawing
  };
  function ynWireSafe(fn) {
    try {
      return fn();
    } catch {
      return void 0;
    }
  }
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
  function ynWirePaint(lines, undoHandler) {
    if (typeof ynOverlayClearDismissal === "function") ynOverlayClearDismissal();
    const body = typeof ynOverlayBox === "function" ? ynOverlayBox() : null;
    if (!body || typeof ynOverlayMoveRow !== "function") return;
    body.replaceChildren(ynOverlayMoveRow(lines, undoHandler));
  }
  function ynWireChallenged(mod, doc) {
    if (ynWireSafe(() => mod.challenge(doc))) return true;
    const generic = ynWireSafe(() => typeof ynBlockedReason === "function" ? ynBlockedReason(doc) : null);
    return typeof generic !== "string" || generic !== "";
  }
  function ynSiteStart(site, options) {
    const opts = options || {};
    const timing = { ...YN_WIRE_TIMING, ...opts.timing || {} };
    const trustedOnly = opts.trustedOnly !== false;
    const id = site.id;
    const mod = site.module;
    const modules = globalThis.ynSiteModules = globalThis.ynSiteModules || {};
    modules[id] = mod;
    if (ynWireSafe(() => location.hash) === YN_WIRE_READ_HASH) return { stop() {
    }, check() {
    } };
    const started = globalThis.__ynSiteStarted = globalThis.__ynSiteStarted || {};
    if (started[id]) return started[id];
    const state = {
      applicationId: null,
      // the row this page's Apply click marked
      evidence: /* @__PURE__ */ new Set(),
      recent: /* @__PURE__ */ new Map(),
      readUrl: "",
      // the applications page url already read
      tries: 0,
      timer: null
    };
    async function siteOn() {
      if (typeof ynTrackingRead !== "function" || typeof ynTrackingSiteOn !== "function") return false;
      try {
        return ynTrackingSiteOn(await ynTrackingRead(chrome.storage.local), id);
      } catch {
        return false;
      }
    }
    async function undo(tokens, afterApply) {
      ynWirePaint(["Undoing…"]);
      const r = await ynWireSend({ type: "YN_UNDO", tokens });
      const results = r && r.ok && Array.isArray(r.results) ? r.results : [];
      const undone = results.filter((x) => x.result === "restored" || x.result === "removed").length;
      if (undone && afterApply) state.applicationId = null;
      ynWirePaint([undone === 0 ? "Could not undo." : undone === tokens.length ? "Undone." : "Some could not be undone."]);
    }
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
      if (!await siteOn()) return;
      const job = ynWireSafe(() => mod.readJob(document));
      if (!job || !job.title) return;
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
          mode: "jobview"
        }
      });
      if (!captured || !captured.ok) {
        ynWirePaint(["Could not save this job."]);
        return;
      }
      const tracked = await ynWireSend({
        type: "YN_TRACK",
        jobId: captured.id,
        method: ynWireMethod(id),
        applied: true
      });
      if (!tracked || !tracked.ok) {
        ynWirePaint(["Saved the job, but could not add it to your tracker."]);
        return;
      }
      state.applicationId = tracked.applicationId;
      const line = tracked.created ? "Added to your YoungNug tracker (Applied)." : "In your YoungNug tracker (" + tracked.stage + ").";
      ynWirePaint([line], tracked.undoToken ? () => undo([tracked.undoToken], true) : null);
      void reportEvidence();
    }
    function onClick(e) {
      if (trustedOnly && e.isTrusted === false) return;
      const control = ynWireSafe(() => mod.findApplyControl(e.target));
      if (!control) return;
      void applyClicked().catch(() => {
      });
    }
    async function reportEvidence() {
      if (!state.applicationId) return;
      const found = ynWireSafe(() => mod.detectSubmitted(document));
      if (!found || !found.kind || !found.label) return;
      const key = found.kind + "|" + found.label;
      if (state.evidence.has(key)) return;
      if (!await siteOn()) return;
      state.evidence.add(key);
      await ynWireSend({
        type: "YN_EVIDENCE",
        applicationId: state.applicationId,
        site: id,
        kind: found.kind,
        label: found.label
      });
    }
    async function readApplicationsPage() {
      const page = mod.applicationsPage;
      if (!page || !ynWireSamePage(location.href, page.url)) return;
      if (state.readUrl === location.href) return;
      if (!await siteOn()) return;
      if (ynWireChallenged(mod, document)) {
        state.readUrl = location.href;
        return;
      }
      const entries = ynWireSafe(() => mod.readApplications(document));
      if (!Array.isArray(entries) || entries.length === 0) {
        if (state.tries < timing.retryMs.length) {
          const wait = timing.retryMs[state.tries++];
          setTimeout(() => void readApplicationsPage().catch(() => {
          }), wait);
        }
        return;
      }
      state.readUrl = location.href;
      const answer = await ynWireSend({
        type: "YN_SYNC",
        origin: "site_page",
        site: id,
        readAt: (/* @__PURE__ */ new Date()).toISOString(),
        entries
      });
      ynWireSafe(() => paintSyncResults(answer));
      if (typeof opts.onSyncResult === "function") ynWireSafe(() => opts.onSyncResult(answer));
    }
    function look() {
      void readApplicationsPage().catch(() => {
      });
      void reportEvidence().catch(() => {
      });
    }
    function schedule() {
      clearTimeout(state.timer);
      state.timer = setTimeout(look, timing.debounceMs);
    }
    if (!(mod && mod.legacyObserver === true)) document.addEventListener("click", onClick, true);
    const observer = typeof MutationObserver === "function" && document.documentElement ? new MutationObserver(schedule) : null;
    if (observer) observer.observe(document.documentElement, { childList: true, subtree: true });
    schedule();
    const api = {
      stop() {
        document.removeEventListener("click", onClick, true);
        if (observer) observer.disconnect();
        clearTimeout(state.timer);
        delete started[id];
      },
      check: look
    };
    started[id] = api;
    return api;
  }
  globalThis.ynSiteStart = ynSiteStart;
  globalThis.ynWireSamePage = ynWireSamePage;
  globalThis.ynWireMethod = ynWireMethod;
})();
if (typeof window !== "undefined") {
  window.ynSiteStart = globalThis.ynSiteStart;
  window.ynWireSamePage = globalThis.ynWireSamePage;
  window.ynWireMethod = globalThis.ynWireMethod;
}
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    ynSiteStart: globalThis.ynSiteStart,
    ynWireSamePage: globalThis.ynWireSamePage,
    ynWireMethod: globalThis.ynWireMethod,
  };
}
