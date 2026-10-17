(() => {
  // extension/src/common/read_notices/index.js
  var YN_READ_NOTICE_KEY = "ynReadNotice";
  var YN_READ_NOTICE_FRESH_MS = 7 * 24 * 60 * 60 * 1e3;
  var YN_READ_SVG_NS = "http://www.w3.org/2000/svg";
  var YN_READ_ICON_PATHS = {
    updated: ["M5 12.5l4.5 4.5L19 7.5"],
    stopped: ["M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18z", "M12 8v5", "M12 16.2v.2"],
    undo: ["M9 14L4 9l5-5", "M4 9h10.5a5.5 5.5 0 0 1 0 11H11"]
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
  function ynReadNoticeForSite(notices, site, tracking, now = Date.now()) {
    let best = null;
    for (const [id, notice2] of Object.entries(notices || {})) {
      if (!notice2 || typeof notice2 !== "object" || notice2.site !== site) continue;
      if (typeof notice2.text !== "string" || !notice2.text) continue;
      if (!best || (Number(notice2.at) || 0) > (Number(best.notice.at) || 0)) best = { id, notice: notice2 };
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
  async function ynReadNoticeUndoSend(id) {
    const answer = await chrome.runtime.sendMessage({ type: "YN_READ_UNDO", id }).catch(() => null);
    const text = answer && typeof answer.text === "string" && answer.text ? answer.text : "Could not undo.";
    return { ok: !!(answer && answer.ok), text };
  }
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
          undo.disabled = false;
        }
        if (typeof options.onChange === "function") options.onChange(id, answer);
      });
      row.appendChild(undo);
    }
    return row;
  }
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
  async function ynReadNoticesFetch() {
    const answer = await chrome.runtime.sendMessage({ type: "YN_READ_NOTICES" }).catch(() => null);
    return answer && answer.ok && answer.notices && typeof answer.notices === "object" ? answer.notices : {};
  }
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
})();
if (typeof window !== "undefined") {
  window.YN_READ_NOTICE_KEY = globalThis.YN_READ_NOTICE_KEY;
  window.ynReadNoticeForSite = globalThis.ynReadNoticeForSite;
  window.ynReadNoticeUndoSend = globalThis.ynReadNoticeUndoSend;
  window.ynReadNoticeBuild = globalThis.ynReadNoticeBuild;
  window.ynReadNoticesRender = globalThis.ynReadNoticesRender;
  window.ynReadNoticesFetch = globalThis.ynReadNoticesFetch;
  window.ynReadNoticesMarkSeen = globalThis.ynReadNoticesMarkSeen;
}
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    YN_READ_NOTICE_KEY: globalThis.YN_READ_NOTICE_KEY,
    ynReadNoticeForSite: globalThis.ynReadNoticeForSite,
    ynReadNoticeUndoSend: globalThis.ynReadNoticeUndoSend,
    ynReadNoticeBuild: globalThis.ynReadNoticeBuild,
    ynReadNoticesRender: globalThis.ynReadNoticesRender,
    ynReadNoticesFetch: globalThis.ynReadNoticesFetch,
    ynReadNoticesMarkSeen: globalThis.ynReadNoticesMarkSeen,
  };
}
