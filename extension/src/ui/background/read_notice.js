// background.js — what the daily read tells the student. Two notices, kept in
// storage for the popup and the options page to show, and signalled on the
// toolbar badge. Never a browser notification: the store build carries no
// notifications permission, and tests/test_extension_r.py pins that the worker
// does not reach for that API.
//
//   stopped   a site asked for a sign-in or a check, or showed a page the
//             Companion does not know, so its daily read was switched off.
//             Said once: the notice has one fixed id per site, so a repeat
//             replaces it, and the switch is already off, so there is no
//             later read to say it again.
//   updated   the read added or moved applications in the tracker. It carries
//             an Undo: the popup sends YN_READ_UNDO with the notice id, and
//             the worker sends YN_UNDO with exactly the tokens the sync handed
//             back. The tokens are kept in storage (the worker may be asleep
//             by then) for as long as the server takes an undo back.
//
// A build without chrome.action still keeps the notices; only the badge is
// not drawn.
import { ynHandleTrackMessages } from "./msg_track.js";

const YN_READ_UNDO_KEY = "ynReadUndo";
const YN_READ_NOTICE_KEY = "ynReadNotice";
const YN_READ_DONE_PREFIX = "yn-read-done-";
const YN_READ_STOPPED_PREFIX = "yn-read-stopped-";
const YN_READ_UNDO_KEEP_MS = 7 * 24 * 60 * 60 * 1000;
const YN_READ_UNDO_KEEP_MAX = 20;
const YN_READ_NOTICE_KEEP_MAX = 20;
const YN_READ_BADGE_IDLE = "YN";

/** What the "stopped" notice says. Plain, and under the 25-word limit. */
function ynReadStoppedText(site, stop) {
  return stop === "unrecognised"
    ? site.label + " showed a page the Companion does not recognise, so the daily read is off until you switch it on again."
    : site.label + " asked for a sign-in or a check, so the daily read is off until you switch it on again.";
}

/** "Added 2, updated 1." for the counts that are not zero. */
function ynReadSummary(added, updated) {
  const parts = [];
  if (added) parts.push("Added " + added);
  if (updated) parts.push((parts.length ? "updated " : "Updated ") + updated);
  return parts.join(", ") + ".";
}

/** Draw the badge, where there is one to draw. */
function ynReadBadge(text) {
  try {
    chrome.action?.setBadgeText?.({ text: String(text) });
  } catch {
    /* a build without the badge */
  }
}

async function ynReadNotices() {
  const got = await chrome.storage.local.get({ [YN_READ_NOTICE_KEY]: {} });
  const kept = got[YN_READ_NOTICE_KEY];
  return kept && typeof kept === "object" && !Array.isArray(kept) ? kept : {};
}

/** Keep a notice for the popup: newest first, at most twenty. */
async function ynReadNoticeKeep(id, notice) {
  const kept = await ynReadNotices();
  kept[id] = { ...notice, at: Date.now() };
  const live = Object.entries(kept)
    .filter(([, v]) => v && Number.isFinite(v.at))
    .sort((a, b) => b[1].at - a[1].at)
    .slice(0, YN_READ_NOTICE_KEEP_MAX);
  await chrome.storage.local.set({ [YN_READ_NOTICE_KEY]: Object.fromEntries(live) });
}

/** Keep the one "stopped" notice for the site, and mark the badge. Answers
 * true once the notice is kept. */
async function ynReadNoticeStopped(site, stop) {
  await ynReadNoticeKeep(YN_READ_STOPPED_PREFIX + site.id, {
    kind: "stopped",
    site: site.id,
    title: "Daily read off: " + site.label,
    text: ynReadStoppedText(site, stop),
    undo: false,
  });
  ynReadBadge("!");
  return true;
}

async function ynReadUndoKept() {
  const got = await chrome.storage.local.get({ [YN_READ_UNDO_KEY]: {} });
  const kept = got[YN_READ_UNDO_KEY];
  return kept && typeof kept === "object" && !Array.isArray(kept) ? kept : {};
}

async function ynReadUndoKeep(id, tokens) {
  const kept = await ynReadUndoKept();
  const now = Date.now();
  kept[id] = { tokens, at: now };
  const live = Object.entries(kept)
    .filter(([, v]) => v && Number.isFinite(v.at) && now - v.at < YN_READ_UNDO_KEEP_MS)
    .sort((a, b) => b[1].at - a[1].at)
    .slice(0, YN_READ_UNDO_KEEP_MAX);
  await chrome.storage.local.set({ [YN_READ_UNDO_KEY]: Object.fromEntries(live) });
}

/** Tell the student what the read added or moved, with an Undo for exactly
 * those changes. `results` is the sync's answer, one per entry. Answers
 * whether a notice was kept; nothing is kept when nothing changed. */
async function ynReadNoticeResults(site, results) {
  const list = Array.isArray(results) ? results : [];
  const added = list.filter((r) => r && r.result === "added" && r.undoToken);
  const updated = list.filter((r) => r && r.result === "moved" && r.undoToken);
  const tokens = [...new Set([...added, ...updated].map((r) => r.undoToken))];
  if (!tokens.length) return false;
  const id = YN_READ_DONE_PREFIX + site.id + "-" + Date.now();
  await ynReadUndoKeep(id, tokens);
  await ynReadNoticeKeep(id, {
    kind: "updated",
    site: site.id,
    title: site.label + ": tracker updated",
    text: ynReadSummary(added.length, updated.length),
    undo: true,
  });
  ynReadBadge(String(added.length + updated.length));
  return true;
}

/** The Undo on an "updated" notice: take those changes back, then say how it
 * went in the notice itself. Answers {ok, text}.
 *
 * When the tracker answered, the tokens are spent: what came back is said, and
 * the Undo goes. When the call did not answer (the tracker was down, a stop
 * was on) nothing was taken back, so the tokens stay, the notice says "Could
 * not undo." and the Undo is still offered; the answer is {ok: false, text}.
 * A notice that has already been settled is left as it is. */
async function ynReadNoticeUndo(id) {
  if (!String(id).startsWith(YN_READ_DONE_PREFIX)) return { ok: false, error: "not an undo notice" };
  const kept = await ynReadUndoKept();
  const entry = kept[id];
  const hasTokens = !!(entry && Array.isArray(entry.tokens) && entry.tokens.length);
  const notices = await ynReadNotices();
  const notice = notices[id];
  let text = "Could not undo.";
  let offered = false; // is the Undo still offered
  if (hasTokens) {
    const answer = await ynHandleTrackMessages({ type: "YN_UNDO", tokens: entry.tokens });
    if (answer && answer.ok && Array.isArray(answer.results)) {
      const undone = answer.results.filter((r) => r.result === "restored" || r.result === "removed").length;
      if (undone && undone === entry.tokens.length) text = "Undone.";
      else if (undone) text = "Some could not be undone.";
      delete kept[id];
      await chrome.storage.local.set({ [YN_READ_UNDO_KEY]: kept });
    } else {
      offered = true;
    }
  } else if (notice && notice.undo !== true && typeof notice.text === "string" && notice.text) {
    return { ok: true, text: notice.text };
  }
  if (notice) {
    notices[id] = { ...notice, text, undo: offered };
    await chrome.storage.local.set({ [YN_READ_NOTICE_KEY]: notices });
  }
  return { ok: !offered, text };
}

/** The popup has shown the notices: the badge goes back to idle. */
function ynReadNoticesSeen() {
  ynReadBadge(YN_READ_BADGE_IDLE);
}

export {
  YN_READ_UNDO_KEY,
  YN_READ_NOTICE_KEY,
  YN_READ_DONE_PREFIX,
  YN_READ_STOPPED_PREFIX,
  YN_READ_BADGE_IDLE,
  ynReadStoppedText,
  ynReadSummary,
  ynReadNotices,
  ynReadNoticeStopped,
  ynReadNoticeResults,
  ynReadNoticeUndo,
  ynReadNoticesSeen,
};
