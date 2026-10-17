(() => {
  // extension/src/reed/apply_observer/index.js
  var YN_RE_APPLY_RE = /^apply\b/i;
  var YN_RE_APPLY_EXCLUDE_RE = /no longer accepting|applied\b/i;
  var YN_RE_REOBSERVE_MS = 4e3;
  var YN_RE_CONFIRM_CLOSE_MS = 2500;
  function ynReAccessibleName(el) {
    if (!el) return "";
    return (el.getAttribute("aria-label") || (el.textContent || "").replace(/\s+/g, " ").trim()).trim();
  }
  function ynReApplyClickTarget(target) {
    let el = target;
    let hops = 0;
    while (el && el !== document.body && hops < 8) {
      const role = el.getAttribute && el.getAttribute("role") || "";
      if (el.tagName === "BUTTON" || el.tagName === "A" || role === "button") {
        const name = ynReAccessibleName(el);
        if (name && YN_RE_APPLY_RE.test(name) && !YN_RE_APPLY_EXCLUDE_RE.test(name)) {
          const modal = typeof ynReedApplyModal === "function" && ynReedApplyModal(document) || typeof ynReedAboutYouModal === "function" && ynReedAboutYouModal(document);
          if (modal && modal.contains(el)) return null;
          return el;
        }
      }
      el = el.parentElement;
      hops += 1;
    }
    return null;
  }
  function ynReReadCurrentJob() {
    const ld = typeof ynLdJobPosting === "function" ? ynLdJobPosting() : null;
    const guess = typeof ynGuessJob === "function" ? ynGuessJob() : null;
    const merged = typeof ynMergeJob === "function" ? ynMergeJob([ld, guess]) : ld || guess;
    if (!merged || !merged.title) return null;
    return merged;
  }
  function ynRePaintOverlay(lines, undoHandler) {
    if (typeof ynOverlayClearDismissal === "function") ynOverlayClearDismissal();
    const body = typeof ynOverlayBox === "function" ? ynOverlayBox() : null;
    if (!body) return;
    body.replaceChildren(ynOverlayMoveRow(lines, undoHandler));
  }
  async function ynReSendJob(job) {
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
  async function ynReTrack(jobId) {
    return chrome.runtime.sendMessage({
      type: "YN_TRACK",
      jobId,
      method: "extension-reed",
      applied: true
    });
  }
  async function ynReUndo(undoToken) {
    return chrome.runtime.sendMessage({ type: "YN_UNDO", tokens: [undoToken] });
  }
  var YN_RE_RECENT = /* @__PURE__ */ new Map();
  async function ynReObserveApplyClick(job) {
    const key = job.url || job.title;
    const now = Date.now();
    const last = YN_RE_RECENT.get(key) || 0;
    if (now - last < YN_RE_REOBSERVE_MS) return;
    YN_RE_RECENT.set(key, now);
    ynRePaintOverlay(["Adding " + (job.title || "this job") + " to YoungNug…"]);
    let captured;
    try {
      captured = await ynReSendJob(job);
    } catch (e) {
      ynRePaintOverlay(["Could not save this job: " + String(e && e.message ? e.message : e)]);
      return;
    }
    if (!captured || !captured.ok) {
      ynRePaintOverlay(["Could not save this job."]);
      return;
    }
    let tracked;
    try {
      tracked = await ynReTrack(captured.id);
    } catch (e) {
      ynRePaintOverlay(["Saved the job, but could not add it to your tracker."]);
      return;
    }
    if (!tracked || !tracked.ok) {
      ynRePaintOverlay(["Saved the job, but could not add it to your tracker."]);
      return;
    }
    const lines = [
      tracked.created ? "Added to your YoungNug tracker (Applied)." : "In your YoungNug tracker (" + tracked.stage + ")."
    ];
    ynRePaintOverlay(
      lines,
      tracked.undoToken ? async () => {
        ynRePaintOverlay(["Undoing…"]);
        try {
          const r = await ynReUndo(tracked.undoToken);
          const result = r && r.ok && r.results && r.results[0] && r.results[0].result;
          if (result === "restored" || result === "removed") {
            ynRePaintOverlay(["Undone."]);
            setTimeout(() => {
              if (typeof ynOverlayDismiss === "function") ynOverlayDismiss();
            }, YN_RE_CONFIRM_CLOSE_MS);
          } else {
            ynRePaintOverlay(["Could not undo."]);
          }
        } catch {
          ynRePaintOverlay(["Could not undo."]);
        }
      } : null
    );
  }
  function ynReHandleClick(e) {
    const target = ynReApplyClickTarget(e.target);
    if (!target) return;
    const job = ynReReadCurrentJob();
    if (!job || !job.title) return;
    void ynReObserveApplyClick(job);
  }
  if (typeof document !== "undefined" && typeof document.addEventListener === "function" && !globalThis.__ynReApplyObserverBound) {
    globalThis.__ynReApplyObserverBound = true;
    document.addEventListener("click", ynReHandleClick, true);
  }
  globalThis.ynReApplyClickTarget = ynReApplyClickTarget;
  globalThis.ynReReadCurrentJob = ynReReadCurrentJob;
  globalThis.ynReObserveApplyClick = ynReObserveApplyClick;
})();
