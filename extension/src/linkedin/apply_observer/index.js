// content/linkedin_apply_observer.js — when the student clicks Apply or
// Easy Apply on their OWN LinkedIn job page, add the job to YoungNug and
// create the tracker row, automatically. This file is registered at RUNTIME
// (chrome.scripting.registerContentScripts, background/msg_linkedin.js)
// only while the popup's "Track my LinkedIn applications" switch is on
// (off by default) and only after the optional linkedin.com host
// permission has been granted — never shipped in content_scripts, and
// never touching a page the student has not opted this feature into.
//
// The Companion only ever OBSERVES this click: it never calls
// preventDefault/stopPropagation, never dispatches a click of its own, and
// this file carries no fill/write path at all (no dom_fill_kit, no engine).
//
// Field reads (title/employer/location/description) reuse the SAME
// content/capture.js readers the "Save job" button already uses
// (ynLinkedInJobView / ynLinkedInOpenPaneJob, extension/src/ui/capture/
// single_advert_core.js) — proven against a real signed-in fixture
// (tests/ext_fixtures/yn_fixture_linkedin_jobview.json,
// run_capture_extractors.mjs). Only the APPLY-BUTTON detection below is new
// for this file. Its structure was read on a live, signed-in /jobs/view
// page on 27 September 2026 (read only, never clicked): the control is a
// plain <button type="button"> whose aria-label is "Easy Apply to <title>",
// with the visible words in a <span>, no data attributes and hashed-class
// div ancestors, so the accessible-name match below is the anchor that
// holds. That structure, text replaced, is
// tests/ext_fixtures/linkedin_jobview_live_structure.html, and
// run_linkedin_apply_observer.mjs proves the click on it (on the span and on
// the button) and the reads beside it.
//
//   table (the button row read on a live page, 27 September 2026)
//   -----------------------------------------------------------------------
//   what              | how it is found
//   -----------------------------------------------------------------------
//   Apply / Easy Apply| a <button> (or role="button") whose accessible
//   button on a job   | name matches /^(apply|easy apply)\b/i — the same
//   view page         | visible text LinkedIn's own Easy Apply adapter
//                     | (adapters/linkedin_easy_apply/index.js) already
//                     | keys its modal off, one layer earlier (the button
//                     | that OPENS that modal, not a field inside it)
//   -----------------------------------------------------------------------
//   already-open modal| (unverified on a live page: the modal opens only
//   (never clicked)   | on a click, and the read never clicks)
//                     | div[role="dialog"].jobs-easy-apply-modal (ynLiModal,
//                     | same adapter) — a click on the modal's OWN "Next"/
//                     | "Review"/"Submit" controls is never treated as a
//                     | fresh Apply (ynLiAdvance/ynSubmitGuard already name
//                     | those; this file only needs to exclude them, not
//                     | detect them)
//   -----------------------------------------------------------------------

const YN_LI_APPLY_RE = /^(apply|easy apply)\b/i;
// LinkedIn's own "no longer accepting applications" state re-uses "Apply"-
// shaped chrome; never observed as a real click.
const YN_LI_APPLY_EXCLUDE_RE = /no longer accepting|applied\b/i;
const YN_LI_REOBSERVE_MS = 4000; // one message pair per real click, not per bubble

function ynLiAccessibleName(el) {
  if (!el) return "";
  return (
    el.getAttribute("aria-label") ||
    (el.textContent || "").replace(/\s+/g, " ").trim()
  ).trim();
}

/** Walk up from the click target to the nearest button-shaped ancestor
 * whose name says Apply/Easy Apply — never a field inside an ALREADY OPEN
 * modal (that is a wizard step, not a fresh apply). */
function ynLiApplyClickTarget(target) {
  let el = target;
  let hops = 0;
  while (el && el !== document.body && hops < 8) {
    const role = (el.getAttribute && el.getAttribute("role")) || "";
    if (el.tagName === "BUTTON" || el.tagName === "A" || role === "button") {
      const name = ynLiAccessibleName(el);
      if (
        name &&
        YN_LI_APPLY_RE.test(name) &&
        !YN_LI_APPLY_EXCLUDE_RE.test(name)
      ) {
        // never a click inside the modal itself (Next/Review/Submit) —
        // ynLiModal/ynSubmitGuard are content/adapters/linkedin_easy_apply.js
        // globals, loaded alongside this file.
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

/** The job the student is looking at, read the SAME way "Save job" reads
 * it. Never guesses: no honest read -> null, and nothing is sent. */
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
  if (!body) return; // student closed this page's box already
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
      mode: "jobview",
    },
  });
}

async function ynLiTrack(jobId) {
  return chrome.runtime.sendMessage({
    type: "YN_TRACK",
    jobId,
    method: "extension-linkedin",
    applied: true,
  });
}

async function ynLiUndo(undoToken) {
  return chrome.runtime.sendMessage({ type: "YN_UNDO", tokens: [undoToken] });
}

const YN_LI_RECENT = new Map(); // jobUrl -> ts, so one click sends one pair
const YN_LI_CONFIRM_CLOSE_MS = 2500; // read time before the card self-closes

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
    tracked.created
      ? "Added to your YoungNug tracker (Applied)."
      : "In your YoungNug tracker (" + tracked.stage + ").",
  ];
  ynLiPaintOverlay(
    lines,
    tracked.undoToken
      ? async () => {
          ynLiPaintOverlay(["Undoing…"]);
          try {
            const r = await ynLiUndo(tracked.undoToken);
            const result = r && r.ok && r.results && r.results[0] && r.results[0].result;
            if (result === "restored" || result === "removed") {
              ynLiPaintOverlay(["Undone."]);
              // The built confirmation line shows, then the card
              // closes itself — no further tap needed to clear it.
              setTimeout(() => {
                if (typeof ynOverlayDismiss === "function") ynOverlayDismiss();
              }, YN_LI_CONFIRM_CLOSE_MS);
            } else {
              ynLiPaintOverlay(["Could not undo."]);
            }
          } catch {
            ynLiPaintOverlay(["Could not undo."]);
          }
        }
      : null,
  );
}

function ynLiHandleClick(e) {
  const target = ynLiApplyClickTarget(e.target);
  if (!target) return;
  const job = ynLiReadCurrentJob();
  if (!job || !job.title) return; // nothing honest to file — never guess
  void ynLiObserveApplyClick(job);
}

// One listener per world (this file is injected once per matching
// navigation by chrome.scripting.registerContentScripts) — the guard below
// is belt-and-braces against a double-injection re-running this top level,
// same pattern common/overlay_box.js's Escape listener uses.
if (
  typeof document !== "undefined" &&
  typeof document.addEventListener === "function" &&
  !globalThis.__ynLiApplyObserverBound
) {
  globalThis.__ynLiApplyObserverBound = true;
  // Capturing, never preventDefault/stopPropagation — an OBSERVE only. The
  // student's own click reaches LinkedIn's own handler completely unchanged.
  document.addEventListener("click", ynLiHandleClick, true);
}

globalThis.ynLiApplyClickTarget = ynLiApplyClickTarget;
globalThis.ynLiReadCurrentJob = ynLiReadCurrentJob;
globalThis.ynLiObserveApplyClick = ynLiObserveApplyClick;
