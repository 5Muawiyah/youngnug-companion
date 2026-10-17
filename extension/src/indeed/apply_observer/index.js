// content/indeed_apply_observer.js — when the student clicks Apply on
// their OWN Indeed job view page, add the job to YoungNug and create the
// tracker row, automatically — built on the LinkedIn observer's shape (linkedin/apply_observer),
// registered at RUNTIME (chrome.scripting.registerContentScripts,
// background/msg_tracking.js) only while the Settings page's Indeed switch
// is on and the optional indeed.com host permission has been granted.
//
// The Companion only ever OBSERVES this click: it never calls
// preventDefault/stopPropagation, never dispatches a click of its own, and
// this file carries no fill/write path at all.
//
// The job is read with the SAME reader content/capture.js's "Save job"
// button already uses for this exact host (ynIndeedViewJob,
// extension/src/ui/capture/single_advert_core.js) — proven against a
// real fixture (tests/ext_fixtures/yn_fixture_indeed_jobview.json,
// run_indeed_apply_observer.mjs). Only the APPLY-CONTROL detection below is
// new for this file.
//
//   table (verified live, 26 September 2026 — Playwright, signed out, no
//   sign-in attempted: https://uk.indeed.com/jobs?q=graduate&l=London and
//   q=graduate+scheme&l=Manchester both answered the same shape)
//   -----------------------------------------------------------------------
//   what               | how it is found
//   -----------------------------------------------------------------------
//   Apply on company   | a <button> or <a role="link"> whose accessible
//   site / Apply now   | name matches /^apply\b/i — read live as either
//                      | aria-label="Apply on company site (opens in a new
//                      | tab)" on a <button> (already pinned in this repo's
//                      | tests/ext_fixtures/yn_fixture_indeed_viewjob.json)
//                      | or the visible text "Apply on company site" on an
//                      | <a data-testid="viewjob-apply">. Both start a
//                      | THIRD-PARTY apply (an external site, or a sign-in
//                      | wall the check never passed through, since
//                      | Indeed's own smartapply.indeed.com quick-apply
//                      | wizard needs a signed-in session): observing the
//                      | click is still the right moment to file the row,
//                      | exactly as the LinkedIn observer does for its own Easy Apply.
//   -----------------------------------------------------------------------

const YN_IN_APPLY_RE = /^apply\b/i;
const YN_IN_APPLY_EXCLUDE_RE = /no longer accepting|applied\b/i;
const YN_IN_REOBSERVE_MS = 4000; // one message pair per real click, not per bubble
const YN_IN_CONFIRM_CLOSE_MS = 2500; // read time before the card self-closes

function ynInAccessibleName(el) {
  if (!el) return "";
  return (
    el.getAttribute("aria-label") ||
    (el.textContent || "").replace(/\s+/g, " ").trim()
  ).trim();
}

/** Walk up from the click target to the nearest button/link-shaped
 * ancestor whose name says Apply. */
function ynInApplyClickTarget(target) {
  let el = target;
  let hops = 0;
  while (el && el !== document.body && hops < 8) {
    const role = (el.getAttribute && el.getAttribute("role")) || "";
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

/** The job the student is looking at, read the SAME way "Save job" reads
 * it on this host. Never guesses: no honest read -> null, nothing sent. */
function ynInReadCurrentJob() {
  return typeof ynIndeedViewJob === "function" ? ynIndeedViewJob() : null;
}

function ynInPaintOverlay(lines, undoHandler) {
  if (typeof ynOverlayClearDismissal === "function") ynOverlayClearDismissal();
  const body = typeof ynOverlayBox === "function" ? ynOverlayBox() : null;
  if (!body) return; // student closed this page's box already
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
      mode: "jobview",
    },
  });
}

async function ynInTrack(jobId) {
  return chrome.runtime.sendMessage({
    type: "YN_TRACK",
    jobId,
    method: "extension-indeed",
    applied: true,
  });
}

async function ynInUndo(undoToken) {
  return chrome.runtime.sendMessage({ type: "YN_UNDO", tokens: [undoToken] });
}

const YN_IN_RECENT = new Map(); // jobUrl -> ts, so one click sends one pair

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
    tracked.created
      ? "Added to your YoungNug tracker (Applied)."
      : "In your YoungNug tracker (" + tracked.stage + ").",
  ];
  ynInPaintOverlay(
    lines,
    tracked.undoToken
      ? async () => {
          ynInPaintOverlay(["Undoing…"]);
          try {
            const r = await ynInUndo(tracked.undoToken);
            const result = r && r.ok && r.results && r.results[0] && r.results[0].result;
            if (result === "restored" || result === "removed") {
              ynInPaintOverlay(["Undone."]);
              // The built confirmation line shows, then the card
              // closes itself.
              setTimeout(() => {
                if (typeof ynOverlayDismiss === "function") ynOverlayDismiss();
              }, YN_IN_CONFIRM_CLOSE_MS);
            } else {
              ynInPaintOverlay(["Could not undo."]);
            }
          } catch {
            ynInPaintOverlay(["Could not undo."]);
          }
        }
      : null,
  );
}

function ynInHandleClick(e) {
  const target = ynInApplyClickTarget(e.target);
  if (!target) return;
  const job = ynInReadCurrentJob();
  if (!job || !job.title) return; // nothing honest to file — never guess
  void ynInObserveApplyClick(job);
}

// One listener per world (this file is injected once per matching
// navigation by chrome.scripting.registerContentScripts) — the guard below
// is belt-and-braces against a double-injection re-running this top level,
// same pattern common/overlay_box.js's Escape listener uses.
if (
  typeof document !== "undefined" &&
  typeof document.addEventListener === "function" &&
  !globalThis.__ynInApplyObserverBound
) {
  globalThis.__ynInApplyObserverBound = true;
  // Capturing, never preventDefault/stopPropagation — an OBSERVE only. The
  // student's own click reaches Indeed's own handler completely unchanged.
  document.addEventListener("click", ynInHandleClick, true);
}

globalThis.ynInApplyClickTarget = ynInApplyClickTarget;
globalThis.ynInReadCurrentJob = ynInReadCurrentJob;
globalThis.ynInObserveApplyClick = ynInObserveApplyClick;
