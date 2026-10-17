// content/filler.js — on a page the Companion filled, or that it
// READ (ynCollectUserAnswers), whatever the student typed or changed SINCE
// THAT MOMENT is saved automatically when they click the site's own Next,
// Continue or Submit, or leave the page — no confirmation dialog for this
// path (that stays on the explicit "Save my answers" button, with its
// never-reuse categories only). Reuses the SAME SAVE_ANSWERS message and
// ADD/UPDATE semantics the explicit button already sends through
// (background/msg_save.js) — no new message type. The never-reuse
// category gate applies here (auto-save skips a sensitive free-text
// category; the explicit button still offers it), and the never-capture
// fields (answer_cache.js's ynIsNeverCaptureField) are already excluded by
// ynCollectUserAnswers itself, upstream of everything below.
//
// ARMED means: this page has been read at least once this load (a fill, or
// the explicit Save's own read) — the only two moments the engine bundle
// is actually present in the page (see fa_finish.js / fill_any_page.js for
// the two call sites). One document-level listener pair is bound ONCE per
// world (like common/overlay_box.js's Escape listener); ynAutosaveArm only
// (re)sets the baseline each time a fresh read happens.
import { ynSendWorker } from "./worker_cache.js";

// the retired standalone switch this constant named is migrated once,
// on its very first read, by common/tracking_settings.js's own copy of the
// same string — nothing in this file reads THIS key any more (see
// ynAutosaveTrigger below, which reads tracking.autosave through
// ynTrackingRead instead). Kept only so this file's own history is legible
// without opening a second file.
const YN_AUTOSAVE_KEY = "autosaveAnswersOn"; // ON by default
// Never the modal's own advance/refusal wording — ynSubmitGuard already
// refuses a real submit-shaped click for the Companion's OWN clicks; this
// is a SEPARATE, looser match for OBSERVING the student's own click, not
// performing one.
const YN_AUTOSAVE_TRIGGER_RE = /^(next|continue|save (and|&) continue|submit|review|apply)\b/i;

function ynAutosaveName(el) {
  if (!el) return "";
  return (
    el.getAttribute("aria-label") ||
    (el.textContent || "").replace(/\s+/g, " ").trim() ||
    ""
  ).trim();
}

function ynAutosaveIsTrigger(el) {
  if (!el) return false;
  const type = (el.type || "").toLowerCase();
  const role = (el.getAttribute && el.getAttribute("role")) || "";
  const isControl =
    el.tagName === "BUTTON" ||
    el.tagName === "A" ||
    role === "button" ||
    type === "submit";
  if (!isControl) return false;
  return YN_AUTOSAVE_TRIGGER_RE.test(ynAutosaveName(el));
}

function ynAutosaveClickTarget(target) {
  let el = target;
  let hops = 0;
  while (el && el !== document.body && hops < 8) {
    if (ynAutosaveIsTrigger(el)) return el;
    el = el.parentElement;
    hops += 1;
  }
  return null;
}

function ynAutosaveKey(item) {
  return item && item.freeText
    ? "free:" + item.fingerprint
    : "fact:" + (item && item.section) + "." + (item && item.key);
}

/** Items changed since baseline: unchanged Companion fills are dropped
 * (same key, same value), and an auto-save NEVER carries a free-text item
 * whose question falls in a NEVER_REUSE category — the fact-key
 * allowlist itself is the gate for the seven structured keys. */
function ynAutosaveDiff(baseline, current) {
  const changed = [];
  for (const item of current) {
    const key = ynAutosaveKey(item);
    const before = baseline.get(key);
    if (before && String(before.value) === String(item.value)) continue;
    if (item.freeText) {
      const family =
        typeof ynQuestionFamily === "function" ? ynQuestionFamily(item.question) : null;
      const category =
        typeof ynQuestionCategory === "function" ? ynQuestionCategory(family) : "general";
      if (
        typeof YN_NEVER_REUSE_CATEGORIES !== "undefined" &&
        YN_NEVER_REUSE_CATEGORIES.has(category)
      ) {
        continue;
      }
    }
    changed.push(item);
  }
  return changed;
}

function ynAutosaveSummaryLine(item) {
  if (item.freeText) return item.question.slice(0, 60);
  const value = String(item.value);
  return item.label + ": " + (value.length > 40 ? value.slice(0, 40) + "…" : value);
}

function ynAutosavePaint(changed, revertItems) {
  if (typeof ynOverlayClearDismissal === "function") ynOverlayClearDismissal();
  const body = typeof ynOverlayBox === "function" ? ynOverlayBox() : null;
  if (!body) return;
  const wrap = document.createElement("div");
  wrap.className = "yn-row";
  wrap.style.flexDirection = "column";
  wrap.style.alignItems = "flex-start";
  const head = document.createElement("div");
  head.className = "yn-row-label";
  head.textContent = "Saved automatically:";
  wrap.appendChild(head);
  for (const item of changed) {
    const row = document.createElement("div");
    row.className = "yn-row-value";
    row.textContent = ynAutosaveSummaryLine(item);
    wrap.appendChild(row);
  }
  if (revertItems.length) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "yn-summary";
    btn.style.marginTop = "6px";
    btn.textContent = "Undo";
    btn.addEventListener("click", async () => {
      await ynSendWorker({
        type: "SAVE_ANSWERS",
        items: revertItems,
        host: location.hostname,
      });
      ynAutosavePaintUndone();
    });
    wrap.appendChild(btn);
  }
  body.replaceChildren(wrap);
}

function ynAutosavePaintUndone() {
  const body = typeof ynOverlayBox === "function" ? ynOverlayBox() : null;
  if (!body) return;
  const p = document.createElement("div");
  p.className = "yn-row-value";
  p.textContent = "Undone.";
  body.replaceChildren(p);
}

async function ynAutosaveTrigger() {
  if (!globalThis.__ynAutosaveArmed) return;
  // the ONE switch this reads is common/tracking_settings.js's own
  // tracking.autosave field — ynTrackingRead is that file's bare global,
  // loaded into the SAME fill stack before this one (see
  // ui/popup/fill_report.js's YN_FILL_SCRIPTS), never the retired
  // autosaveAnswersOn key directly: the options page's switch and this
  // trigger must never be able to disagree about what "off" means. It fails
  // CLOSED: when the reader is missing or the read throws, the student's
  // choice cannot be known, so nothing is sent. The popup's "Save answers"
  // button stays there for a save they choose.
  let on = false;
  try {
    if (typeof ynTrackingRead === "function") {
      const tracking = await ynTrackingRead(chrome.storage.local);
      on = !!(tracking && tracking.autosave);
    }
  } catch {
    on = false;
  }
  if (!on) return; // the switch off stops this path outright
  if (typeof ynCollectUserAnswers !== "function") return;
  let current = [];
  try {
    current = ynCollectUserAnswers();
  } catch {
    return;
  }
  const baseline = globalThis.__ynAutosaveBaseline || new Map();
  const changed = ynAutosaveDiff(baseline, current);
  if (!changed.length) return;
  const revertItems = [];
  for (const item of changed) {
    const before = baseline.get(ynAutosaveKey(item));
    if (before && before.value !== null && before.value !== undefined) {
      revertItems.push({ ...item, value: before.value });
    }
  }
  // Re-baseline to the values just sent BEFORE the network call settles —
  // a page-leaving pagehide trigger has no guarantee its own response ever
  // arrives, and the next arm() (a fresh read) rebuilds the baseline from
  // the server's own truth (GET /api/profile) for facts regardless.
  for (const item of changed) baseline.set(ynAutosaveKey(item), { value: item.value });
  globalThis.__ynAutosaveBaseline = baseline;
  // the job this page is paired with (set by the arm() call that ran
  // right before this trigger became possible) — null on a generic fill,
  // never a guess.
  const pairedJobId =
    typeof globalThis.__ynAutosavePairedJobId === "number"
      ? globalThis.__ynAutosavePairedJobId
      : null;
  const r = await ynSendWorker({
    type: "SAVE_ANSWERS",
    items: changed,
    host: location.hostname,
    jobId: pairedJobId,
  });
  if (r && r.ok) ynAutosavePaint(changed, revertItems);
}

/** Call at the START of a successful fill/read (fa_finish.js,
 * fill_any_page.js, the explicit Save button) — (re)builds the baseline
 * from what is on the page RIGHT NOW (the filler's own just-written
 * values, or whatever the student had already typed), arms the trigger
 * listeners (bound once per world), and records which job (if any) this
 * page is paired with: a real job id when the caller has one (a fill
 * plan fetched with a job id), null for a generic fill or a page no
 * pairing was ever found for. Every later SAVE_ANSWERS on this page — the
 * automatic trigger above and the explicit Save button — reads this same
 * value, so the two can never disagree. */
function ynAutosaveArm(jobId) {
  if (typeof ynCollectUserAnswers !== "function") return;
  let items = [];
  try {
    items = ynCollectUserAnswers();
  } catch {
    items = [];
  }
  const baseline = new Map();
  for (const item of items) baseline.set(ynAutosaveKey(item), { value: item.value });
  globalThis.__ynAutosaveBaseline = baseline;
  globalThis.__ynAutosaveArmed = true;
  const numericJobId = Number(jobId);
  globalThis.__ynAutosavePairedJobId =
    Number.isFinite(numericJobId) && numericJobId > 0 ? numericJobId : null;
  if (
    typeof document !== "undefined" &&
    typeof document.addEventListener === "function" &&
    !globalThis.__ynAutosaveBound
  ) {
    globalThis.__ynAutosaveBound = true;
    document.addEventListener(
      "click",
      (e) => {
        if (ynAutosaveClickTarget(e.target)) void ynAutosaveTrigger();
      },
      true, // capturing, never preventDefault — observe only
    );
    window.addEventListener("pagehide", () => void ynAutosaveTrigger());
  }
}

export {
  YN_AUTOSAVE_KEY,
  ynAutosaveKey,
  ynAutosaveDiff,
  ynAutosaveIsTrigger,
  ynAutosaveClickTarget,
  ynAutosaveTrigger,
  ynAutosaveArm,
};
