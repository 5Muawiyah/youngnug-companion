// popup.js: the tracking row is the master switch in miniature. Same
// row/border/dot/track as the options page's own master (li-track-switch),
// writing the SAME storage key options.js reads
// (common/tracking_settings.js's "tracking" key) — flipping the switch
// here flips the options page's master, and flipping the options master
// flips this line, in BOTH directions, through chrome.storage.onChanged
// (never a private copy of the state that could drift from the stored
// one). ynTrackingRead/ynTrackingSanitize/ynTrackingSummaryLine/
// YN_TRACKING_KEY are common/tracking_settings.js bare globals, loaded
// before this file.
function ynTrackingPaintLine(tracking) {
  const btn = document.getElementById("tracking-line");
  if (!btn) return;
  btn.setAttribute("aria-checked", tracking.on ? "true" : "false");
  const text = document.getElementById("tracking-line-text");
  if (text) text.textContent = ynTrackingSummaryLine(tracking);
}

async function ynRenderTrackingLine() {
  if (typeof ynTrackingRead !== "function") return;
  let tracking;
  try {
    tracking = await ynTrackingRead(chrome.storage.local);
  } catch {
    return;
  }
  ynTrackingPaintLine(tracking);
}

function setupTrackingLine() {
  void ynRenderTrackingLine();

  const btn = document.getElementById("tracking-line");
  if (btn) {
    btn.addEventListener("click", async () => {
      const turningOn = btn.getAttribute("aria-checked") !== "true";
      let tracking;
      try {
        tracking = await ynTrackingRead(chrome.storage.local);
      } catch {
        return;
      }
      // Turning the master ON from the popup asks for nothing new:
      // per-site host permissions stay requested where a site is switched
      // on, on the options page, which is the only page that can call
      // chrome.permissions.request from a gesture that has a site to ask
      // for. This just flips the master over whatever sites are already
      // permitted.
      const r = await chrome.runtime
        .sendMessage({ type: "TRACKING_SET", tracking: { ...tracking, on: turningOn } })
        .catch((e) => ({ ok: false, error: String(e) }));
      if (r && r.ok) ynTrackingPaintLine(r.tracking);
    });
  }

  const link = document.getElementById("tracking-settings-link");
  if (link) {
    link.addEventListener("click", (e) => {
      e.preventDefault();
      chrome.runtime.openOptionsPage();
    });
  }

  // The other direction: the options page's master (or a site row) changes
  // the SAME stored object while this popup happens to be open.
  if (chrome.storage && chrome.storage.onChanged && chrome.storage.onChanged.addListener) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !changes[YN_TRACKING_KEY]) return;
      ynTrackingPaintLine(ynTrackingSanitize(changes[YN_TRACKING_KEY].newValue));
    });
  }
}

globalThis.ynTrackingPaintLine = ynTrackingPaintLine;
globalThis.ynRenderTrackingLine = ynRenderTrackingLine;
globalThis.setupTrackingLine = setupTrackingLine;

export { ynTrackingPaintLine, ynRenderTrackingLine, setupTrackingLine };
