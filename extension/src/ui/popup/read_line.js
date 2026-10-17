// popup.js — the daily read, beside the tracking row. One line says which
// sites read their applications page once a day ("Daily read: LinkedIn,
// Reed"), and under it sits each site's last notice: what its read changed in
// the tracker, with an Undo, or why that site's daily read was switched off.
// Both come from common/tracking_settings.js and common/read_notices.js, the
// bare globals loaded before this file. The block stays hidden until there is
// something true to show, so the popup is no taller for a student who has not
// switched a daily read on.
async function ynReadLinePaint() {
  const block = document.getElementById("read-block");
  if (!block || typeof ynTrackingRead !== "function") return;
  let tracking;
  try {
    tracking = await ynTrackingRead(chrome.storage.local);
  } catch {
    return;
  }
  const line = typeof ynTrackingDailyReadLine === "function" ? ynTrackingDailyReadLine(tracking) : "";
  const lineEl = document.getElementById("read-line");
  const text = document.getElementById("read-line-text");
  if (text) text.textContent = line;
  if (lineEl) lineEl.hidden = !line;

  let shown = 0;
  const box = document.getElementById("read-notices");
  if (box && typeof ynReadNoticesFetch === "function") {
    const notices = await ynReadNoticesFetch();
    const slots = {};
    box.textContent = "";
    for (const site of YN_TRACKING_SYNC_SITES) {
      const slot = document.createElement("div");
      slot.className = "read-slot";
      slot.hidden = true;
      box.appendChild(slot);
      slots[site] = slot;
    }
    shown = ynReadNoticesRender(slots, tracking, notices, { withTitle: true });
  }
  block.hidden = !line && !shown;
}

async function setupReadLine() {
  await ynReadLinePaint();
  // The popup was opened on the notices: the toolbar badge goes back to idle.
  if (typeof ynReadNoticesMarkSeen === "function") void ynReadNoticesMarkSeen();
  // A switch changed on the options page, or a read finished, while this popup
  // happens to be open.
  if (chrome.storage && chrome.storage.onChanged && chrome.storage.onChanged.addListener) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      if (changes[YN_TRACKING_KEY] || (typeof YN_READ_NOTICE_KEY !== "undefined" && changes[YN_READ_NOTICE_KEY])) {
        void ynReadLinePaint();
      }
    });
  }
}

globalThis.ynReadLinePaint = ynReadLinePaint;
globalThis.setupReadLine = setupReadLine;

export { ynReadLinePaint, setupReadLine };
