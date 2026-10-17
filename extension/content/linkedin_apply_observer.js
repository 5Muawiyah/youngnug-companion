(() => {
  // extension/src/linkedin/apply_observer/index.js
  var YN_LI_APPLY_RE = /^(apply|easy apply)\b/i;
  var YN_LI_APPLY_EXCLUDE_RE = /no longer accepting|applied\b/i;
  var YN_LI_REOBSERVE_MS = 4e3;
  function ynLiAccessibleName(el) {
    if (!el) return "";
    return (el.getAttribute("aria-label") || (el.textContent || "").replace(/\s+/g, " ").trim()).trim();
  }
  function ynLiApplyClickTarget(target) {
    let el = target;
    let hops = 0;
    while (el && el !== document.body && hops < 8) {
      const role = el.getAttribute && el.getAttribute("role") || "";
      if (el.tagName === "BUTTON" || el.tagName === "A" || role === "button") {
        const name = ynLiAccessibleName(el);
        if (name && YN_LI_APPLY_RE.test(name) && !YN_LI_APPLY_EXCLUDE_RE.test(name)) {
          const modal = typeof ynLiModal === "function" ? ynLiModal(document) : null;
          if (modal && modal.contains(el)) return null;
          return el;
        }
      }
      el = el.parentElement;
      hops += 1;
    }
    return null;
  }
  function ynLiReadCurrentJob() {
    if (typeof ynLinkedInJobView === "function") {
      const j = ynLinkedInJobView();
      if (j) return j;
    }
    if (typeof ynLinkedInOpenPaneJob === "function") {
      const j = ynLinkedInOpenPaneJob();
      if (j) return j;
    }
    return null;
  }
  function ynLiPaintOverlay(lines, undoHandler) {
    if (typeof ynOverlayClearDismissal === "function") ynOverlayClearDismissal();
    const body = typeof ynOverlayBox === "function" ? ynOverlayBox() : null;
    if (!body) return;
    body.replaceChildren(ynOverlayMoveRow(lines, undoHandler));
  }
  async function ynLiSendJob(job) {
    return chrome.runtime.sendMessage({
      type: "CAPTURE_JOB",
      job: {
        title: job.title || "",
        employer: job.employer || "",
        url: job.url || location.href.split("?")[0],
        source: "capture:" + location.hostname,
        description: job.description || "",
        location: job.location || "",
        mode: "jobview"
      }
    });
  }
  async function ynLiTrack(jobId) {
    return chrome.runtime.sendMessage({
      type: "YN_TRACK",
      jobId,
      method: "extension-linkedin",
      applied: true
    });
  }
  async function ynLiUndo(undoToken) {
    return chrome.runtime.sendMessage({ type: "YN_UNDO", tokens: [undoToken] });
  }
  var YN_LI_RECENT = /* @__PURE__ */ new Map();
  var YN_LI_CONFIRM_CLOSE_MS = 2500;
  async function ynLiObserveApplyClick(job) {
    const key = job.url || job.title;
    const now = Date.now();
    const last = YN_LI_RECENT.get(key) || 0;
    if (now - last < YN_LI_REOBSERVE_MS) return;
    YN_LI_RECENT.set(key, now);
    ynLiPaintOverlay(["Adding " + (job.title || "this job") + " to YoungNug…"]);
    let captured;
    try {
      captured = await ynLiSendJob(job);
    } catch (e) {
      ynLiPaintOverlay(["Could not save this job: " + String(e && e.message ? e.message : e)]);
      return;
    }
    if (!captured || !captured.ok) {
      ynLiPaintOverlay(["Could not save this job."]);
      return;
    }
    let tracked;
    try {
      tracked = await ynLiTrack(captured.id);
    } catch (e) {
      ynLiPaintOverlay(["Saved the job, but could not add it to your tracker."]);
      return;
    }
    if (!tracked || !tracked.ok) {
      ynLiPaintOverlay(["Saved the job, but could not add it to your tracker."]);
      return;
    }
    const lines = [
      tracked.created ? "Added to your YoungNug tracker (Applied)." : "In your YoungNug tracker (" + tracked.stage + ")."
    ];
    ynLiPaintOverlay(
      lines,
      tracked.undoToken ? async () => {
        ynLiPaintOverlay(["Undoing…"]);
        try {
          const r = await ynLiUndo(tracked.undoToken);
          const result = r && r.ok && r.results && r.results[0] && r.results[0].result;
          if (result === "restored" || result === "removed") {
            ynLiPaintOverlay(["Undone."]);
            setTimeout(() => {
              if (typeof ynOverlayDismiss === "function") ynOverlayDismiss();
            }, YN_LI_CONFIRM_CLOSE_MS);
          } else {
            ynLiPaintOverlay(["Could not undo."]);
          }
        } catch {
          ynLiPaintOverlay(["Could not undo."]);
        }
      } : null
    );
  }
  function ynLiHandleClick(e) {
    const target = ynLiApplyClickTarget(e.target);
    if (!target) return;
    const job = ynLiReadCurrentJob();
    if (!job || !job.title) return;
    void ynLiObserveApplyClick(job);
  }
  if (typeof document !== "undefined" && typeof document.addEventListener === "function" && !globalThis.__ynLiApplyObserverBound) {
    globalThis.__ynLiApplyObserverBound = true;
    document.addEventListener("click", ynLiHandleClick, true);
  }
  globalThis.ynLiApplyClickTarget = ynLiApplyClickTarget;
  globalThis.ynLiReadCurrentJob = ynLiReadCurrentJob;
  globalThis.ynLiObserveApplyClick = ynLiObserveApplyClick;
})();
