// content/reed_apply_observer.js — when the student clicks "Apply now"
// on their OWN Reed job page, add the job to YoungNug and create the
// tracker row, automatically — built on the LinkedIn observer's shape (linkedin/apply_observer),
// registered at RUNTIME (chrome.scripting.registerContentScripts,
// background/msg_tracking.js) only while the Settings page's Reed switch
// is on and the optional reed.co.uk host permission has been granted.
//
// The Companion only ever OBSERVES this click: it never calls
// preventDefault/stopPropagation, never dispatches a click of its own, and
// this file carries no fill/write path at all.
//
// Reed carries no dedicated single-advert reader in content/capture.js (only
// Indeed and LinkedIn do) — the design calls for "the generic reader" here,
// so the job is read the same way ynCaptureCurrent's own rung 3 falls back
// for an unrecognised host: an ld+json JobPosting when the page serves one,
// merged with the generic DOM guess (ynLdJobPosting / ynGuessJob,
// extension/src/ui/capture/{single_advert_core,generic_and_dev}.js,
// already loaded alongside this file via content/capture.js).
//
//   table (verified live, 26 September 2026 — Playwright, signed out, no
//   sign-in attempted: https://www.reed.co.uk/jobs/graduate-jobs, one real
//   listing opened from it)
//   -----------------------------------------------------------------------
//   what               | how it is found
//   -----------------------------------------------------------------------
//   Apply now          | button[data-qa="apply-btn"].redirectApply — the
//                      | exact selector this repo's own
//                      | tests/ext_fixtures/reed_job.html already documents
//                      | ("Live-verified apply control only"), confirmed
//                      | again live. Signed out this button
//                      | navigates to Reed's own sign-in (the login-wall
//                      | adapters/reed/index.js's ynReedLoginWall already
//                      | reports for the FILL path) rather than opening the
//                      | in-page apply modal — observing the click is still
//                      | the right moment to file the row: the student's
//                      | own intent to apply is the same either way, and
//                      | Reed's sign-in wall is never bypassed by this file
//                      | (it reads nothing behind it).
//   -----------------------------------------------------------------------

const YN_RE_APPLY_RE = /^apply\b/i;
const YN_RE_APPLY_EXCLUDE_RE = /no longer accepting|applied\b/i;
const YN_RE_REOBSERVE_MS = 4000; // one message pair per real click, not per bubble
const YN_RE_CONFIRM_CLOSE_MS = 2500; // read time before the card self-closes

function ynReAccessibleName(el) {
  if (!el) return "";
  return (
    el.getAttribute("aria-label") ||
    (el.textContent || "").replace(/\s+/g, " ").trim()
  ).trim();
}

/** Walk up from the click target to the nearest button-shaped ancestor
 * whose name says Apply — never a click on the already-open apply/about-you
 * modal's OWN Submit/Save controls (a wizard step, not a fresh apply). */
function ynReApplyClickTarget(target) {
  let el = target;
  let hops = 0;
  while (el && el !== document.body && hops < 8) {
    const role = (el.getAttribute && el.getAttribute("role")) || "";
    if (el.tagName === "BUTTON" || el.tagName === "A" || role === "button") {
      const name = ynReAccessibleName(el);
      if (name && YN_RE_APPLY_RE.test(name) && !YN_RE_APPLY_EXCLUDE_RE.test(name)) {
        // never a click inside the already-open apply/about-you modal —
        // ynReedApplyModal/ynReedAboutYouModal are content/adapters/reed.js
        // globals, loaded alongside this file.
        const modal =
          (typeof ynReedApplyModal === "function" && ynReedApplyModal(document)) ||
          (typeof ynReedAboutYouModal === "function" && ynReedAboutYouModal(document));
        if (modal && modal.contains(el)) return null;
        return el;
      }
    }
    el = el.parentElement;
    hops += 1;
  }
  return null;
}

/** The job the student is looking at — the generic reader (no dedicated
 * Reed reader exists), never guesses beyond what ld+json/DOM actually say. */
function ynReReadCurrentJob() {
  const ld = typeof ynLdJobPosting === "function" ? ynLdJobPosting() : null;
  const guess = typeof ynGuessJob === "function" ? ynGuessJob() : null;
  const merged =
    typeof ynMergeJob === "function" ? ynMergeJob([ld, guess]) : ld || guess;
  if (!merged || !merged.title) return null;
  return merged;
}

function ynRePaintOverlay(lines, undoHandler) {
  if (typeof ynOverlayClearDismissal === "function") ynOverlayClearDismissal();
  const body = typeof ynOverlayBox === "function" ? ynOverlayBox() : null;
  if (!body) return; // student closed this page's box already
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
      mode: "jobview",
    },
  });
}

async function ynReTrack(jobId) {
  return chrome.runtime.sendMessage({
    type: "YN_TRACK",
    jobId,
    method: "extension-reed",
    applied: true,
  });
}

async function ynReUndo(undoToken) {
  return chrome.runtime.sendMessage({ type: "YN_UNDO", tokens: [undoToken] });
}

const YN_RE_RECENT = new Map(); // jobUrl -> ts, so one click sends one pair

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
    tracked.created
      ? "Added to your YoungNug tracker (Applied)."
      : "In your YoungNug tracker (" + tracked.stage + ").",
  ];
  ynRePaintOverlay(
    lines,
    tracked.undoToken
      ? async () => {
          ynRePaintOverlay(["Undoing…"]);
          try {
            const r = await ynReUndo(tracked.undoToken);
            const result = r && r.ok && r.results && r.results[0] && r.results[0].result;
            if (result === "restored" || result === "removed") {
              ynRePaintOverlay(["Undone."]);
              // The built confirmation line shows, then the card
              // closes itself.
              setTimeout(() => {
                if (typeof ynOverlayDismiss === "function") ynOverlayDismiss();
              }, YN_RE_CONFIRM_CLOSE_MS);
            } else {
              ynRePaintOverlay(["Could not undo."]);
            }
          } catch {
            ynRePaintOverlay(["Could not undo."]);
          }
        }
      : null,
  );
}

function ynReHandleClick(e) {
  const target = ynReApplyClickTarget(e.target);
  if (!target) return;
  const job = ynReReadCurrentJob();
  if (!job || !job.title) return; // nothing honest to file — never guess
  void ynReObserveApplyClick(job);
}

// One listener per world (this file is injected once per matching
// navigation by chrome.scripting.registerContentScripts) — the guard below
// is belt-and-braces against a double-injection re-running this top level,
// same pattern common/overlay_box.js's Escape listener uses.
if (
  typeof document !== "undefined" &&
  typeof document.addEventListener === "function" &&
  !globalThis.__ynReApplyObserverBound
) {
  globalThis.__ynReApplyObserverBound = true;
  // Capturing, never preventDefault/stopPropagation — an OBSERVE only. The
  // student's own click reaches Reed's own handler completely unchanged.
  document.addEventListener("click", ynReHandleClick, true);
}

globalThis.ynReApplyClickTarget = ynReApplyClickTarget;
globalThis.ynReReadCurrentJob = ynReReadCurrentJob;
globalThis.ynReObserveApplyClick = ynReObserveApplyClick;
