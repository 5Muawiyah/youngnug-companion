(() => {
  // extension/src/indeed/apply_observer/index.js
  var YN_IN_APPLY_RE = /^apply\b/i;
  var YN_IN_APPLY_EXCLUDE_RE = /no longer accepting|applied\b/i;
  var YN_IN_REOBSERVE_MS = 4e3;
  var YN_IN_CONFIRM_CLOSE_MS = 2500;
  function ynInAccessibleName(el) {
    if (!el) return "";
    return (el.getAttribute("aria-label") || (el.textContent || "").replace(/\s+/g, " ").trim()).trim();
  }
  function ynInApplyClickTarget(target) {
    let el = target;
    let hops = 0;
    while (el && el !== document.body && hops < 8) {
      const role = el.getAttribute && el.getAttribute("role") || "";
      if (el.tagName === "BUTTON" || el.tagName === "A" || role === "button" || role === "link") {
        const name = ynInAccessibleName(el);
        if (name && YN_IN_APPLY_RE.test(name) && !YN_IN_APPLY_EXCLUDE_RE.test(name)) {
          return el;
        }
      }
      el = el.parentElement;
      hops += 1;
    }
    return null;
  }
  function ynInReadCurrentJob() {
    return typeof ynIndeedViewJob === "function" ? ynIndeedViewJob() : null;
  }
  function ynInPaintOverlay(lines, undoHandler) {
    if (typeof ynOverlayClearDismissal === "function") ynOverlayClearDismissal();
    const body = typeof ynOverlayBox === "function" ? ynOverlayBox() : null;
    if (!body) return;
    body.replaceChildren(ynOverlayMoveRow(lines, undoHandler));
  }
  async function ynInSendJob(job) {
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
  async function ynInTrack(jobId) {
    return chrome.runtime.sendMessage({
      type: "YN_TRACK",
      jobId,
      method: "extension-indeed",
      applied: true
    });
  }
  async function ynInUndo(undoToken) {
    return chrome.runtime.sendMessage({ type: "YN_UNDO", tokens: [undoToken] });
  }
  var YN_IN_RECENT = /* @__PURE__ */ new Map();
  async function ynInObserveApplyClick(job) {
    const key = job.url || job.title;
    const now = Date.now();
    const last = YN_IN_RECENT.get(key) || 0;
    if (now - last < YN_IN_REOBSERVE_MS) return;
    YN_IN_RECENT.set(key, now);
    ynInPaintOverlay(["Adding " + (job.title || "this job") + " to YoungNug…"]);
    let captured;
    try {
      captured = await ynInSendJob(job);
    } catch (e) {
      ynInPaintOverlay(["Could not save this job: " + String(e && e.message ? e.message : e)]);
      return;
    }
    if (!captured || !captured.ok) {
      ynInPaintOverlay(["Could not save this job."]);
      return;
    }
    let tracked;
    try {
      tracked = await ynInTrack(captured.id);
    } catch (e) {
      ynInPaintOverlay(["Saved the job, but could not add it to your tracker."]);
      return;
    }
    if (!tracked || !tracked.ok) {
      ynInPaintOverlay(["Saved the job, but could not add it to your tracker."]);
      return;
    }
    const lines = [
      tracked.created ? "Added to your YoungNug tracker (Applied)." : "In your YoungNug tracker (" + tracked.stage + ")."
    ];
    ynInPaintOverlay(
      lines,
      tracked.undoToken ? async () => {
        ynInPaintOverlay(["Undoing…"]);
        try {
          const r = await ynInUndo(tracked.undoToken);
          const result = r && r.ok && r.results && r.results[0] && r.results[0].result;
          if (result === "restored" || result === "removed") {
            ynInPaintOverlay(["Undone."]);
            setTimeout(() => {
              if (typeof ynOverlayDismiss === "function") ynOverlayDismiss();
            }, YN_IN_CONFIRM_CLOSE_MS);
          } else {
            ynInPaintOverlay(["Could not undo."]);
          }
        } catch {
          ynInPaintOverlay(["Could not undo."]);
        }
      } : null
    );
  }
  function ynInHandleClick(e) {
    const target = ynInApplyClickTarget(e.target);
    if (!target) return;
    const job = ynInReadCurrentJob();
    if (!job || !job.title) return;
    void ynInObserveApplyClick(job);
  }
  if (typeof document !== "undefined" && typeof document.addEventListener === "function" && !globalThis.__ynInApplyObserverBound) {
    globalThis.__ynInApplyObserverBound = true;
    document.addEventListener("click", ynInHandleClick, true);
  }
  globalThis.ynInApplyClickTarget = ynInApplyClickTarget;
  globalThis.ynInReadCurrentJob = ynInReadCurrentJob;
  globalThis.ynInObserveApplyClick = ynInObserveApplyClick;
})();
