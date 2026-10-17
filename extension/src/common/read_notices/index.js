// common/read_notices.js — what the daily read has to say, drawn the same way
// in the popup and on the options page. The service worker keeps the notices
// (a site's read was switched off, or a read changed the tracker) in storage
// and answers three messages about them: YN_READ_NOTICES (the notices),
// YN_READ_NOTICE_SEEN (they were shown, so the toolbar badge goes back to
// idle) and YN_READ_UNDO (take an "updated" notice's changes back). This file
// is the page side of those: it picks the notice a site should show, builds
// the one line for it (an icon, the notice's own words, and for an "updated"
// notice an icon-only Undo), and sends the three messages.
//
// Loaded as a classic script before popup.js and options.js, so every name
// below is a bare global there, like common/tracking_settings.js.

/** The storage key the worker keeps the notices under, for a page that wants
 * to repaint when they change. */
const YN_READ_NOTICE_KEY = "ynReadNotice";

// An "updated" notice offers an Undo for as long as the server takes one back.
const YN_READ_NOTICE_FRESH_MS = 7 * 24 * 60 * 60 * 1000;

const YN_READ_SVG_NS = "http://www.w3.org/2000/svg";
// Stroke icons on a 24 unit grid, stroke 1.6, like every icon in the product.
const YN_READ_ICON_PATHS = {
  updated: ["M5 12.5l4.5 4.5L19 7.5"],
  stopped: ["M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18z", "M12 8v5", "M12 16.2v.2"],
  undo: ["M9 14L4 9l5-5", "M4 9h10.5a5.5 5.5 0 0 1 0 11H11"],
};

function ynReadNoticeIcon(name) {
  const svg = document.createElementNS(YN_READ_SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "read-notice-ico read-notice-ico--" + name);
  for (const d of YN_READ_ICON_PATHS[name] || []) {
    const path = document.createElementNS(YN_READ_SVG_NS, "path");
    path.setAttribute("d", d);
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "1.6");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    svg.appendChild(path);
  }
  return svg;
}

/** The notice a site should show now, as {id, notice}, or null. It is the
 * site's newest notice, except that a "stopped" notice is spent once the
 * student has switched that site's daily read back on, and an "updated" one
 * is dropped after the week its Undo lasts. */
function ynReadNoticeForSite(notices, site, tracking, now = Date.now()) {
  let best = null;
  for (const [id, notice] of Object.entries(notices || {})) {
    if (!notice || typeof notice !== "object" || notice.site !== site) continue;
    if (typeof notice.text !== "string" || !notice.text) continue;
    if (!best || (Number(notice.at) || 0) > (Number(best.notice.at) || 0)) best = { id, notice };
  }
  if (!best) return null;
  const { notice } = best;
  if (notice.kind === "stopped") {
    if (typeof ynTrackingSyncOn === "function" && ynTrackingSyncOn(tracking, site)) return null;
  } else if (now - (Number(notice.at) || 0) > YN_READ_NOTICE_FRESH_MS) {
    return null;
  }
  return best;
}

/** Ask the worker to take an "updated" notice's changes back. Answers
 * {ok, text}; the text is the worker's own ("Undone.", "Some could not be
 * undone.", "Could not undo."). */
async function ynReadNoticeUndoSend(id) {
  const answer = await chrome.runtime.sendMessage({ type: "YN_READ_UNDO", id }).catch(() => null);
  const text = answer && typeof answer.text === "string" && answer.text ? answer.text : "Could not undo.";
  return { ok: !!(answer && answer.ok), text };
}

/** One line for a notice: icon, words, and for an "updated" notice an Undo.
 * options.withTitle adds the notice's title before its words (the popup lists
 * several sites together); options.onChange(id, answer) runs after an Undo. */
function ynReadNoticeBuild(entry, options = {}) {
  const { id, notice } = entry;
  const row = document.createElement("span");
  row.className = "read-notice read-notice--" + (notice.kind === "stopped" ? "stopped" : "updated");
  row.appendChild(ynReadNoticeIcon(notice.kind === "stopped" ? "stopped" : "updated"));
  const words = document.createElement("span");
  words.className = "read-notice-words";
  if (options.withTitle && typeof notice.title === "string" && notice.title) {
    const title = document.createElement("strong");
    title.className = "read-notice-title";
    title.textContent = notice.title;
    words.appendChild(title);
  }
  const text = document.createElement("span");
  text.className = "read-notice-text";
  text.textContent = notice.text;
  words.appendChild(text);
  row.appendChild(words);
  if (notice.kind === "updated" && notice.undo === true) {
    const undo = document.createElement("button");
    undo.type = "button";
    undo.className = "read-notice-undo";
    undo.setAttribute("aria-label", "Undo");
    undo.title = "Undo";
    undo.appendChild(ynReadNoticeIcon("undo"));
    undo.addEventListener("click", async () => {
      undo.disabled = true;
      const answer = await ynReadNoticeUndoSend(id);
      text.textContent = answer.text;
      if (answer.ok) {
        row.className = "read-notice read-notice--done";
        undo.remove();
      } else {
        undo.disabled = false; // nothing was taken back: the Undo is still offered
      }
      if (typeof options.onChange === "function") options.onChange(id, answer);
    });
    row.appendChild(undo);
  }
  return row;
}

/** Fill each site's slot (an element, by site id) with its notice, or hide it.
 * Answers how many slots now show a notice. */
function ynReadNoticesRender(slots, tracking, notices, options = {}) {
  let shown = 0;
  for (const [site, slot] of Object.entries(slots || {})) {
    if (!slot) continue;
    slot.textContent = "";
    const entry = ynReadNoticeForSite(notices, site, tracking);
    slot.hidden = !entry;
    if (!entry) continue;
    slot.appendChild(ynReadNoticeBuild(entry, options));
    shown += 1;
  }
  return shown;
}

/** The kept notices by id, or {} when the worker cannot be reached. */
async function ynReadNoticesFetch() {
  const answer = await chrome.runtime.sendMessage({ type: "YN_READ_NOTICES" }).catch(() => null);
  return answer && answer.ok && answer.notices && typeof answer.notices === "object" ? answer.notices : {};
}

/** The notices were shown: the toolbar badge goes back to idle. */
async function ynReadNoticesMarkSeen() {
  await chrome.runtime.sendMessage({ type: "YN_READ_NOTICE_SEEN" }).catch(() => null);
}

globalThis.YN_READ_NOTICE_KEY = YN_READ_NOTICE_KEY;
globalThis.ynReadNoticeForSite = ynReadNoticeForSite;
globalThis.ynReadNoticeUndoSend = ynReadNoticeUndoSend;
globalThis.ynReadNoticeBuild = ynReadNoticeBuild;
globalThis.ynReadNoticesRender = ynReadNoticesRender;
globalThis.ynReadNoticesFetch = ynReadNoticesFetch;
globalThis.ynReadNoticesMarkSeen = ynReadNoticesMarkSeen;

export {
  YN_READ_NOTICE_KEY,
  ynReadNoticeForSite,
  ynReadNoticeUndoSend,
  ynReadNoticeBuild,
  ynReadNoticesRender,
  ynReadNoticesFetch,
  ynReadNoticesMarkSeen,
};
