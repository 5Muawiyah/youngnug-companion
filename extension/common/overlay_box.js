(() => {
  // extension/src/common/overlay_box/index.js
  var YN_OVERLAY_ID = "yn-overlay";
  var YN_OVERLAY_EDGE = 20;
  var YN_OVERLAY_CLOSE_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
  function ynOverlayTheme() {
    const t = typeof YN_THEME !== "undefined" ? YN_THEME : null;
    return {
      primary: t && t.primary || "#0b8160",
      primaryDeep: t && t.primaryDeep || "#0a4c3a",
      primaryContrast: t && t.primaryContrast || "#ffffff",
      surface: t && t.surface || "#ffffff",
      ink: t && t.ink || "#12211b",
      border: t && t.border || "#e4ebe6",
      borderStrong: t && t.borderStrong || "#cbd8d0",
      radiusSm: t && t.radiusSm || "12px",
      shadowPop: t && t.shadowPop || "0 2px 4px rgba(18, 33, 27, 0.05), 0 8px 24px rgba(18, 33, 27, 0.1)",
      fontUi: t && t.fontUi || '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
      // No self-hosted font files ship in this extension (no @font-face
      // anywhere in it) -- this is the product's existing --font-display
      // FALLBACK STACK, the same one ext.css's own .brand lockup already
      // relies on, not a real loaded Bricolage Grotesque.
      fontDisplay: t && t.fontDisplay || '"Bricolage Grotesque", "Inter", system-ui, sans-serif'
    };
  }
  function ynOverlayDismissedSet() {
    if (!globalThis.__ynOverlayDismissed) globalThis.__ynOverlayDismissed = /* @__PURE__ */ new Set();
    return globalThis.__ynOverlayDismissed;
  }
  function ynOverlayIsDismissed() {
    return ynOverlayDismissedSet().has(location.href || "");
  }
  function ynOverlayClearDismissal() {
    ynOverlayDismissedSet().delete(location.href || "");
  }
  function ynOverlayDismiss() {
    ynOverlayDismissedSet().add(location.href || "");
    const host = document.getElementById(YN_OVERLAY_ID);
    if (host) host.remove();
  }
  if (typeof document !== "undefined" && typeof document.addEventListener === "function" && !globalThis.__ynOverlayEscBound) {
    globalThis.__ynOverlayEscBound = true;
    document.addEventListener(
      "keydown",
      (e) => {
        if (e.key === "Escape" && document.getElementById(YN_OVERLAY_ID)) {
          ynOverlayDismiss();
        }
      },
      true
    );
  }
  function ynOverlayBottomOffset() {
    const BASE = YN_OVERLAY_EDGE;
    const MARGIN = 12;
    let tallest = 0;
    try {
      const vh = window.innerHeight || 0;
      const vw = window.innerWidth || 0;
      const nodes = document.querySelectorAll("body *");
      let checked = 0;
      for (const el of nodes) {
        if (checked++ > 2e3) break;
        const rect = el.getBoundingClientRect();
        if (rect.height < 8 || rect.height > vh * 0.6) continue;
        if (rect.width < vw * 0.4) continue;
        if (Math.abs(rect.bottom - vh) > 4) continue;
        const position = getComputedStyle(el).position;
        if (position !== "fixed" && position !== "sticky") continue;
        if (rect.height > tallest) tallest = rect.height;
      }
    } catch {
    }
    return tallest > 0 ? Math.round(tallest + MARGIN) : BASE;
  }
  function ynOverlayBuildHost() {
    const theme = ynOverlayTheme();
    const host = document.createElement("div");
    host.id = YN_OVERLAY_ID;
    const bottom = ynOverlayBottomOffset();
    host.style.cssText = `all:initial;position:fixed;right:${YN_OVERLAY_EDGE}px;z-index:2147483647;bottom:${bottom}px;--yn-room:calc(100vh - ${bottom + 12}px);`;
    document.documentElement.appendChild(host);
    const shadow = host.attachShadow({ mode: "closed" });
    shadow.innerHTML = "<style>:host{all:initial;}*{box-sizing:border-box;}.yn-card{font-family:" + theme.fontUi + ";font-size:13px;line-height:1.5;background:" + theme.surface + ";color:" + theme.ink + ";border:1px solid " + theme.border + ";border-radius:" + theme.radiusSm + ";box-shadow:" + theme.shadowPop + ";width:300px;max-width:calc(100vw - 24px);overflow:hidden;display:flex;flex-direction:column;max-height:var(--yn-room);}.yn-card.yn-two{width:500px;}.yn-head{display:flex;flex:none;align-items:center;gap:8px;padding:8px 8px 8px 14px;background:" + theme.primaryDeep + ";color:" + theme.primaryContrast + ";}.yn-brand{font-family:" + theme.fontDisplay + ";font-weight:700;font-size:14px;flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}.yn-close{appearance:none;border:0;background:transparent;color:inherit;cursor:pointer;padding:4px 6px;border-radius:6px;line-height:1;font-size:15px;flex:none;display:flex;align-items:center;justify-content:center;width:28px;height:28px;}.yn-close:hover,.yn-close:focus-visible{background:rgba(255,255,255,.18);}.yn-close:focus-visible{outline:2px solid " + theme.primaryContrast + ";outline-offset:1px;}.yn-body{padding:10px 14px 12px;overflow-y:auto;min-height:0;}.yn-body:empty{padding:0;}.yn-summary{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;background:transparent;border:0;padding:0;margin:0;font:inherit;color:inherit;cursor:pointer;text-align:left;}.yn-summary:hover,.yn-summary:focus-visible{opacity:.82;}.yn-caret{font-size:11px;opacity:.65;flex:none;}.yn-never{display:flex;align-items:center;gap:6px;margin-top:6px;font-size:12px;opacity:.85;}.yn-detail{margin-top:8px;padding-top:8px;border-top:1px solid " + theme.border + ";display:flex;flex-direction:column;gap:6px;}.yn-detail[hidden]{display:none;}.yn-row{font-size:12px;display:flex;align-items:flex-start;gap:8px;flex-wrap:wrap;}.yn-row-main{display:flex;flex-direction:column;gap:2px;flex:1;min-width:0;}.yn-row-label{font-weight:600;flex:none;}.yn-row-value{opacity:.9;}.yn-never-detail,.yn-percent-detail{font-style:italic;opacity:.85;}.yn-inbox-undo,.yn-inbox-apply{display:inline-flex;align-items:center;gap:4px;height:36px;flex:none;padding:0 14px;border-radius:999px;font-family:" + theme.fontUi + ";font-size:14px;font-weight:600;cursor:pointer;}.yn-inbox-undo{background:" + theme.surface + ";border:1px solid " + theme.borderStrong + ";color:" + theme.ink + ";}.yn-inbox-undo:disabled{opacity:.55;cursor:default;}.yn-inbox-apply{background:" + theme.primary + ";border:1px solid " + theme.primary + ";color:" + theme.primaryContrast + ";}.yn-inbox-undo-ico{width:14px;height:14px;flex:none;}.yn-grid-two{display:grid;grid-template-columns:1fr 1fr;gap:0;}.yn-grid-two>.yn-row{padding:10px 12px;}.yn-grid-two>.yn-row:first-child{border-right:1px solid " + theme.border + ";}.yn-row.yn-undone{opacity:.35;}.yn-row-reason{font-size:11px;opacity:.75;flex:none;width:100%;}@media (max-width: 480px){.yn-card,.yn-card.yn-two{width:calc(100vw - 24px);}.yn-head{padding:4px 4px 4px 14px;}.yn-close{width:44px;height:44px;}.yn-grid-two{grid-template-columns:1fr;}.yn-grid-two>.yn-row:first-child{border-right:0;border-bottom:1px solid " + theme.border + ';}.yn-inbox-undo,.yn-inbox-apply,.yn-summary{min-height:44px;padding:0 14px;}}</style><div class="yn-card" role="status"><div class="yn-head"><span class="yn-brand">YoungNug</span><button type="button" class="yn-close" aria-label="Close">' + YN_OVERLAY_CLOSE_SVG + '</button></div><div class="yn-body"></div></div>';
    shadow.querySelector(".yn-close").addEventListener("click", () => ynOverlayDismiss());
    host.__ynShadow = shadow;
    return host;
  }
  function ynOverlayBox() {
    if (ynOverlayIsDismissed()) return null;
    let host = document.getElementById(YN_OVERLAY_ID);
    if (!host || !host.__ynShadow) {
      if (host) host.remove();
      host = ynOverlayBuildHost();
    }
    return host.__ynShadow.querySelector(".yn-body");
  }
  function ynOverlaySetTwo(on) {
    const host = document.getElementById(YN_OVERLAY_ID);
    const card = host && host.__ynShadow && host.__ynShadow.querySelector(".yn-card");
    if (card) card.classList.toggle("yn-two", !!on);
  }
  var YN_OVERLAY_UNDO_SVG = '<svg class="yn-inbox-undo-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 8 4 12l4 4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M4 12h9a5 5 0 0 1 0 10h-2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function ynOverlayMoveRow(lines, undoHandler) {
    const row = document.createElement("div");
    row.className = "yn-row";
    const main = document.createElement("div");
    main.className = "yn-row-main";
    for (const line of lines) {
      const v = document.createElement("div");
      v.className = "yn-row-value";
      v.textContent = line;
      main.appendChild(v);
    }
    row.appendChild(main);
    if (undoHandler) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "yn-inbox-undo";
      btn.insertAdjacentHTML("afterbegin", YN_OVERLAY_UNDO_SVG);
      btn.append("Undo");
      btn.addEventListener("click", undoHandler);
      row.appendChild(btn);
    }
    return row;
  }
  globalThis.ynOverlayBox = ynOverlayBox;
  globalThis.ynOverlayClearDismissal = ynOverlayClearDismissal;
  globalThis.ynOverlaySetTwo = ynOverlaySetTwo;
  globalThis.ynOverlayMoveRow = ynOverlayMoveRow;
  globalThis.YN_OVERLAY_UNDO_SVG = YN_OVERLAY_UNDO_SVG;
})();
