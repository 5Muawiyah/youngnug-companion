// background.js — the LinkedIn-tracking message group: the popup's
// "Track my LinkedIn applications" switch (LINKEDIN_TRACKING_SET,
// registers/unregisters content/linkedin_apply_observer.js at runtime, off
// by default). LINKEDIN_TRACK and LINKEDIN_UNDO_TRACK are handled in
// msg_track.js, as aliases of the one track message and the one undo
// message every site shares.

import { ynLegacyObserverWanted } from "./legacy_observer.js";

const YN_LI_TRACKING_KEY = "linkedinTrackingOn";
const YN_LI_SCRIPT_ID = "yn-linkedin-apply-observer";
// The observer needs the SAME proven capture readers "Save job" uses
// (content/capture.js), the Easy Apply adapter's ynLiModal (to exclude a
// click inside an already-open modal) and the shared overlay box.
const YN_LI_OBSERVER_FILES = [
  "common/api.js",
  "common/overlay_box.js",
  "content/capture.js",
  "content/adapters/linkedin_easy_apply.js",
  "content/linkedin_apply_observer.js",
];

/**
 * Register or unregister the observer. `chrome.scripting` is the extension's
 * own "scripting" permission (already granted, unconditionally); the host
 * match itself only ever fires where the OPTIONAL linkedin.com permission
 * has actually been granted — Chrome refuses a registration whose match
 * pattern the extension has no host permission for, so an unregister-first,
 * best-effort register is enough here; no separate permission check needed.
 */
async function ynLinkedInSetTracking(on) {
  if (typeof chrome === "undefined" || !chrome.scripting) {
    return { ok: false, reason: "unavailable" };
  }
  try {
    const existing = await chrome.scripting.getRegisteredContentScripts({
      ids: [YN_LI_SCRIPT_ID],
    });
    if (existing.length) {
      await chrome.scripting.unregisterContentScripts({ ids: [YN_LI_SCRIPT_ID] });
    }
  } catch {
    /* nothing registered yet — fine */
  }
  await chrome.storage.local.set({ [YN_LI_TRACKING_KEY]: !!on });
  if (!on) return { ok: true, on: false };
  // Whichever route asked (the popup's switch, start-up, the tracking
  // settings), the observer is registered only while the LinkedIn module says
  // it still watches the Apply click (sites/linkedin/index.js, legacyObserver).
  if (!ynLegacyObserverWanted("linkedin")) return { ok: true, on: false };
  try {
    await chrome.scripting.registerContentScripts([
      {
        id: YN_LI_SCRIPT_ID,
        matches: ["https://www.linkedin.com/jobs/*"],
        js: YN_LI_OBSERVER_FILES,
        runAt: "document_idle",
      },
    ]);
    return { ok: true, on: true };
  } catch (e) {
    // No host permission yet (student toggled the switch but the browser's
    // own permission prompt was dismissed) — stored preference stays off.
    await chrome.storage.local.set({ [YN_LI_TRACKING_KEY]: false });
    return { ok: false, reason: String((e && e.message) || e) };
  }
}

/** Re-apply the stored preference — called on install/startup, the same
 * pattern common/user_scripts.js's ynRegisterAllUserScripts uses, since
 * Chrome does not persist a registerContentScripts call across a worker
 * restart on its own. */
async function ynLinkedInReregisterIfOn() {
  if (typeof chrome === "undefined" || !chrome.storage) return;
  try {
    const got = await chrome.storage.local.get({ [YN_LI_TRACKING_KEY]: false });
    if (got[YN_LI_TRACKING_KEY]) await ynLinkedInSetTracking(true);
  } catch {
    /* best-effort re-apply */
  }
}

async function ynHandleLinkedInMessages(msg, sender) {
  switch (msg.type) {
    case "LINKEDIN_TRACKING_SET": {
      // Popup only — a page has no business flipping this switch.
      if (sender && sender.tab) {
        return { ok: false, error: "only the popup can change this setting" };
      }
      return ynLinkedInSetTracking(msg.on === true);
    }
    default:
      return undefined;
  }
}

export {
  YN_LI_TRACKING_KEY,
  YN_LI_SCRIPT_ID,
  YN_LI_OBSERVER_FILES,
  ynLinkedInSetTracking,
  ynLinkedInReregisterIfOn,
  ynHandleLinkedInMessages,
};
