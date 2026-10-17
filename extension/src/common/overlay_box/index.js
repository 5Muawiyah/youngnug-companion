// common/overlay_box.js — the ONE definition of the on-page report/status
// box (#yn-overlay). Three call sites used to paint their own copy of this
// box (report_state.js's ynOverlay, the assist wall panel, the employer
// posting overlay) with near-identical, quietly diverging inline style
// strings. This is the single definition all three call instead — a
// separate shipped file, not an ES import, because extension/src's own
// module-graph rule (tests/test_extension_module_graph.py) never lets a
// shipped file's source reach into another shipped file's folder; cross-file
// calls stay bare-global calls at runtime, resolved after esbuild has run,
// exactly like YN_THEME below.
//
// A closed attachShadow means a host page's own CSS — including an
// `!important` rule aggressive enough to repaint any element on the page —
// cannot reach a single node inside the box, cascade OR inheritance (the
// `all: initial` below resets what the shadow tree would otherwise inherit
// from the host page, such as its font or line-height). YN_THEME is a
// common/yn_theme.js global (generated from tokens.css), referenced here as
// a bare name exactly as every other content script does; the fallback
// literals are pinned to the same values by tests/test_extension_theme.py.
//
// The close button only ever hides this box — it cancels no fill, reverts
// no field, sends no message. Dismissal is scoped to the current tab's
// current URL and survives a re-render of the SAME report, but a fresh
// user-initiated fill or posting attempt calls ynOverlayClearDismissal so
// the next report gets its own fresh box — see fa_setup.js,
// fill_any_page.js and posting_filler/index.js for the three call sites.
//
// Dismissal is tracked in memory (a Set on globalThis), deliberately NOT in
// sessionStorage/localStorage: assist.js generates a student's password
// locally and test_assist_pins.py's egress guard refuses ANY storage-API
// call anywhere in that bundle on principle, dismissal included, since a
// storage sink is exactly the shape of surface a leak would use. globalThis
// is also what makes this shared correctly across filler.js and assist.js
// (they run in the same isolated world, both loaded before either needs the
// box — see the Escape-listener guard below for the same reasoning) — a
// plain module-local variable would not be shared, and this file is only
// ever injected once per world regardless (unlike an ES-imported module,
// which each importing bundle would otherwise inline its own copy of). It
// resets on navigation, same as the "for that tab and that URL" scope
// needs: a real reload gets a fresh isolated world and a fresh globalThis.

const YN_OVERLAY_ID = "yn-overlay";
const YN_OVERLAY_EDGE = 20; // bottom right, 20px from the edge (was 16)
// A drawn close glyph, never the "✕" character (the extension draws icons
// from its own glyph module, one export reused everywhere, the same rule
// the product's icon modules follow).
const YN_OVERLAY_CLOSE_SVG =
  '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">' +
  '<path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>' +
  "</svg>";

function ynOverlayTheme() {
  const t = typeof YN_THEME !== "undefined" ? YN_THEME : null;
  return {
    primary: (t && t.primary) || "#0b8160",
    primaryDeep: (t && t.primaryDeep) || "#0a4c3a",
    primaryContrast: (t && t.primaryContrast) || "#ffffff",
    surface: (t && t.surface) || "#ffffff",
    ink: (t && t.ink) || "#12211b",
    border: (t && t.border) || "#e4ebe6",
    borderStrong: (t && t.borderStrong) || "#cbd8d0",
    radiusSm: (t && t.radiusSm) || "12px",
    shadowPop:
      (t && t.shadowPop) ||
      "0 2px 4px rgba(18, 33, 27, 0.05), 0 8px 24px rgba(18, 33, 27, 0.1)",
    fontUi:
      (t && t.fontUi) ||
      '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    // No self-hosted font files ship in this extension (no @font-face
    // anywhere in it) -- this is the product's existing --font-display
    // FALLBACK STACK, the same one ext.css's own .brand lockup already
    // relies on, not a real loaded Bricolage Grotesque.
    fontDisplay:
      (t && t.fontDisplay) ||
      '"Bricolage Grotesque", "Inter", system-ui, sans-serif',
  };
}

function ynOverlayDismissedSet() {
  if (!globalThis.__ynOverlayDismissed) globalThis.__ynOverlayDismissed = new Set();
  return globalThis.__ynOverlayDismissed;
}

function ynOverlayIsDismissed() {
  return ynOverlayDismissedSet().has(location.href || "");
}

/**
 * Reset the per-page dismissal. Call at the START of a fresh, user-initiated
 * fill or posting attempt — a new Approve/Fill click means a new report, not
 * the one the student already closed. The "stays closed" scope is about a
 * re-render of THAT SAME report on the next DOM settle, never about the
 * student's next distinct action.
 */
function ynOverlayClearDismissal() {
  ynOverlayDismissedSet().delete(location.href || "");
}

function ynOverlayDismiss() {
  ynOverlayDismissedSet().add(location.href || "");
  const host = document.getElementById(YN_OVERLAY_ID);
  if (host) host.remove();
}

// One document-level Escape listener — this file is injected once per
// world, so the guard below is belt-and-braces against a double-injection
// re-running this file's top level, not against two separate bundles each
// carrying their own copy (there is only one copy now). Document-level, not
// scoped to the shadow root: focus is normally on the host page's own form
// fields, and a listener attached inside the shadow root would never see
// that keydown. Guarded on `document.addEventListener` existing, not just
// `document`: the node harnesses (e.g. tests/ext_fixtures/run_overlay_lines.mjs,
// run_assist_tests.mjs) evaluate a shipped file's whole bundle under vm with
// no DOM, or with a minimal document stub built for an older file's own
// needs — module load must never throw in either case.
if (
  typeof document !== "undefined" &&
  typeof document.addEventListener === "function" &&
  !globalThis.__ynOverlayEscBound
) {
  globalThis.__ynOverlayEscBound = true;
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape" && document.getElementById(YN_OVERLAY_ID)) {
        ynOverlayDismiss();
      }
    },
    true,
  );
}

/**
 * the box must not cover the form it is reporting on. A fixed
 * bottom-right corner is fine on most pages, but several ATSes (Greenhouse,
 * Workday) anchor their own Submit/Continue bar to that exact same corner
 * with `position: fixed` or `sticky`, so a flat 16px offset sits the box
 * directly on top of the button it must never auto-click. Measured on
 * representative fixtures (tests/ext_fixtures/overlay_box/): a plain 16px
 * offset overlapped the submit button on 2 of 3.
 *
 * A one-time, best-effort layout probe (never a MutationObserver — the box
 * only needs to clear the page's STATIC bottom bar at the moment it
 * appears): the tallest fixed/sticky element anchored to the viewport's
 * bottom edge and spanning a meaningful width is treated as a bottom action
 * bar, and the box sits above it. Capped at 2000 elements checked so this
 * can never be the slow part of a page with a huge DOM.
 */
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
      if (checked++ > 2000) break;
      const rect = el.getBoundingClientRect();
      if (rect.height < 8 || rect.height > vh * 0.6) continue;
      if (rect.width < vw * 0.4) continue;
      if (Math.abs(rect.bottom - vh) > 4) continue; // anchored to the bottom edge
      const position = getComputedStyle(el).position;
      if (position !== "fixed" && position !== "sticky") continue;
      if (rect.height > tallest) tallest = rect.height;
    }
  } catch {
    /* best-effort layout probe — never block the box on a failed scan */
  }
  return tallest > 0 ? Math.round(tallest + MARGIN) : BASE;
}

function ynOverlayBuildHost() {
  const theme = ynOverlayTheme();
  const host = document.createElement("div");
  host.id = YN_OVERLAY_ID;
  // --yn-room caps the card at the room above its bottom offset: a tall body scrolls and the close stays on screen.
  const bottom = ynOverlayBottomOffset();
  host.style.cssText = `all:initial;position:fixed;right:${YN_OVERLAY_EDGE}px;z-index:2147483647;bottom:${bottom}px;--yn-room:calc(100vh - ${bottom + 12}px);`;
  document.documentElement.appendChild(host);
  const shadow = host.attachShadow({ mode: "closed" });
  shadow.innerHTML =
    "<style>" /* style */ +
    ":host{all:initial;}" +
    "*{box-sizing:border-box;}" +
    // 300px at rest, growing to 500px only while it holds TWO moves
    // from the same email (the two-column layout below) — never a fixed
    // 320px that would clip that grid.
    ".yn-card{font-family:" +
    theme.fontUi +
    ";font-size:13px;line-height:1.5;background:" +
    theme.surface +
    ";color:" +
    theme.ink +
    ";border:1px solid " +
    theme.border +
    ";border-radius:" +
    theme.radiusSm +
    ";box-shadow:" +
    theme.shadowPop +
    ";width:300px;max-width:calc(100vw - 24px);overflow:hidden;display:flex;flex-direction:column;max-height:var(--yn-room);}" +
    ".yn-card.yn-two{width:500px;}" +
    // The drawn header height -- 8/8/8/14 desktop with a
    // 28px close, 4/4/4/14 at phone with a 44px close (below, in the
    // media query).
    ".yn-head{display:flex;flex:none;align-items:center;gap:8px;padding:8px 8px 8px 14px;" /* style */ +
    "background:" +
    theme.primaryDeep +
    ";color:" +
    theme.primaryContrast +
    ";}" +
    // "YoungNug" in the display face -- the product's own --font-display
    // fallback stack (see ynOverlayTheme's own note: no font FILES ship in
    // this extension, so this resolves the same way ext.css's .brand does).
    ".yn-brand{font-family:" +
    theme.fontDisplay +
    ";font-weight:700;font-size:14px;flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}" +
    ".yn-close{appearance:none;border:0;background:transparent;color:inherit;" +
    "cursor:pointer;padding:4px 6px;border-radius:6px;line-height:1;font-size:15px;flex:none;" +
    "display:flex;align-items:center;justify-content:center;width:28px;height:28px;}" /* style */ +
    ".yn-close:hover,.yn-close:focus-visible{background:rgba(255,255,255,.18);}" +
    ".yn-close:focus-visible{outline:2px solid " +
    theme.primaryContrast +
    ";outline-offset:1px;}" +
    ".yn-body{padding:10px 14px 12px;overflow-y:auto;min-height:0;}" +
    ".yn-body:empty{padding:0;}" +
    // Content rows shared by the fill-report's collapsed/expanded disclosure
    // (overlay_report.js) — kept here rather than repeated per caller, same
    // reasoning as the chrome above.
    ".yn-summary{display:flex;align-items:center;justify-content:space-between;gap:8px;" /* style */ +
    "width:100%;background:transparent;border:0;padding:0;margin:0;font:inherit;" +
    "color:inherit;cursor:pointer;text-align:left;}" +
    ".yn-summary:hover,.yn-summary:focus-visible{opacity:.82;}" +
    ".yn-caret{font-size:11px;opacity:.65;flex:none;}" +
    ".yn-never{display:flex;align-items:center;gap:6px;margin-top:6px;font-size:12px;opacity:.85;}" /* style */ +
    ".yn-detail{margin-top:8px;padding-top:8px;border-top:1px solid " +
    theme.border +
    ";display:flex;flex-direction:column;gap:6px;}" +
    // A plain class selector ties the UA stylesheet's `[hidden]{display:
    // none}` on specificity, and an author rule wins a tie — so `.yn-detail`
    // above silently defeated `detail.hidden = true` and the box rendered
    // BOTH states at once (measured: 339px tall while "collapsed", covering
    // a submit button the acceptance criterion says it must clear). This
    // rule outranks it.
    ".yn-detail[hidden]{display:none;}" +
    // Text left (flex:1) and the Undo/Apply pill right,
    // on ONE line -- the reason (below) is the only line that wraps.
    ".yn-row{font-size:12px;display:flex;align-items:flex-start;gap:8px;flex-wrap:wrap;}" +
    ".yn-row-main{display:flex;flex-direction:column;gap:2px;flex:1;min-width:0;}" +
    ".yn-row-label{font-weight:600;flex:none;}" +
    ".yn-row-value{opacity:.9;}" +
    ".yn-never-detail,.yn-percent-detail{font-style:italic;opacity:.85;}" +
    // 36px pills, 1px --border-strong for Undo (white),
    // --primary filled for Apply, 14px/600, the undo glyph before "Undo".
    ".yn-inbox-undo,.yn-inbox-apply{display:inline-flex;align-items:center;" /* style */ +
    "gap:4px;height:36px;flex:none;padding:0 14px;border-radius:999px;" +
    "font-family:" +
    theme.fontUi +
    ";font-size:14px;font-weight:600;cursor:pointer;}" +
    ".yn-inbox-undo{background:" +
    theme.surface +
    ";border:1px solid " +
    theme.borderStrong +
    ";color:" +
    theme.ink +
    ";}" +
    ".yn-inbox-undo:disabled{opacity:.55;cursor:default;}" +
    ".yn-inbox-apply{background:" +
    theme.primary +
    ";border:1px solid " +
    theme.primary +
    ";color:" +
    theme.primaryContrast +
    ";}" +
    ".yn-inbox-undo-ico{width:14px;height:14px;flex:none;}" +
    // Two moves from one email as two columns (>480px, split by a
    // hairline) or two rows (<=480px), each with its own Undo. Each cell
    // keeps its own base layout (row-main flex:1, the action beside it), so
    // text and Undo/Apply sit on the SAME line whether or not the card is in
    // its two-up state; forcing flex-direction:column on a cell would stack
    // the action UNDER the text at every width.
    ".yn-grid-two{display:grid;grid-template-columns:1fr 1fr;gap:0;}" +
    ".yn-grid-two>.yn-row{padding:10px 12px;}" +
    ".yn-grid-two>.yn-row:first-child{border-right:1px solid " +
    theme.border +
    ";}" +
    // An undone row greys and STAYS in place — never removed — so the
    // other move in a two-up grid keeps its own place beside it.
    ".yn-row.yn-undone{opacity:.35;}" +
    ".yn-row-reason{font-size:11px;opacity:.75;flex:none;width:100%;}" +
    "@media (max-width: 480px){" +
    ".yn-card,.yn-card.yn-two{width:calc(100vw - 24px);}" +
    ".yn-head{padding:4px 4px 4px 14px;}" +
    ".yn-close{width:44px;height:44px;}" +
    ".yn-grid-two{grid-template-columns:1fr;}" +
    ".yn-grid-two>.yn-row:first-child{border-right:0;border-bottom:1px solid " +
    theme.border +
    ";}" +
    // .yn-summary is also the Undo control on the LinkedIn/Indeed/Reed
    // apply-observer cards and the "Saved automatically" autosave card
    // — the SAME shared class the fill-report's disclosure toggle
    // uses, so this also grows that toggle to 44px on the phone, which is
    // a touch-target improvement there too, not a regression.
    ".yn-inbox-undo,.yn-inbox-apply,.yn-summary{min-height:44px;padding:0 14px;}" +
    "}" +
    "</style>" +
    '<div class="yn-card" role="status">' +
    '<div class="yn-head">' +
    '<span class="yn-brand">YoungNug</span>' +
    '<button type="button" class="yn-close" aria-label="Close">' +
    YN_OVERLAY_CLOSE_SVG +
    "</button>" +
    "</div>" +
    '<div class="yn-body"></div>' +
    "</div>";
  shadow.querySelector(".yn-close").addEventListener("click", () => ynOverlayDismiss());
  host.__ynShadow = shadow;
  return host;
}

/**
 * The box's content container, creating the shared chrome (shadow root,
 * brand header, close button) on first call in this page. Returns null
 * while the student has closed THIS page's box and no fresh fill/posting
 * attempt has cleared that dismissal yet — callers must treat null as
 * "paint nothing" and must not fall back to any other element.
 *
 * `mode: "closed"` means the shadow root is not reachable through the
 * standard `host.shadowRoot` accessor from outside this module, so the live
 * reference is stashed on the host node itself (`host.__ynShadow`) the one
 * time this module creates it — safe because it is still this SAME file's
 * own code reading that property back.
 */
function ynOverlayBox() {
  if (ynOverlayIsDismissed()) return null;
  let host = document.getElementById(YN_OVERLAY_ID);
  if (!host || !host.__ynShadow) {
    if (host) host.remove(); // a same-id node with no shadow ref is not ours
    host = ynOverlayBuildHost();
  }
  return host.__ynShadow.querySelector(".yn-body");
}

/** Widen the card to the two-column/two-row layout while it holds two
 * moves from the SAME email — callers set this after filling the body,
 * since the width choice is content-driven, not part of the shell itself. */
function ynOverlaySetTwo(on) {
  const host = document.getElementById(YN_OVERLAY_ID);
  const card = host && host.__ynShadow && host.__ynShadow.querySelector(".yn-card");
  if (card) card.classList.toggle("yn-two", !!on);
}

// The undo glyph every card with an Undo draws (the popup's own Undo shape):
// one copy, in the module every card is built by.
const YN_OVERLAY_UNDO_SVG =
  '<svg class="yn-inbox-undo-ico" viewBox="0 0 24 24" aria-hidden="true">' +
  '<path d="M8 8 4 12l4 4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>' +
  '<path d="M4 12h9a5 5 0 0 1 0 10h-2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>' +
  "</svg>";

/** One move in the drawn shape: its lines on the left, its Undo on the
 * same line, the 44px pill below 480px that the inbox rows already use. The
 * Apply observers on Indeed, Reed and LinkedIn paint their card through this,
 * so every move a student can reverse offers the same control. */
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

// Exposed as bare globals for every other injected file to call — the same
// pattern common/challenge_detect.js and common/yn_theme.js already use.
globalThis.ynOverlayBox = ynOverlayBox;
globalThis.ynOverlayClearDismissal = ynOverlayClearDismissal;
globalThis.ynOverlaySetTwo = ynOverlaySetTwo;
globalThis.ynOverlayMoveRow = ynOverlayMoveRow;
globalThis.YN_OVERLAY_UNDO_SVG = YN_OVERLAY_UNDO_SVG;
