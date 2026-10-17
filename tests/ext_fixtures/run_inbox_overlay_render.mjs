/**
 * The inbox verdict card, rendered against the REAL built
 * common/overlay_box.js + inbox/overlay.js under jsdom (attachShadow is
 * real here, not stubbed) — proves the on-site card's own rendered shapes
 * in a way a text-scan of the source cannot: the reason line is VISIBLE
 * (not a hover-only title), one Undo tap sends exactly one INBOX_UNDO message and
 * greys the row WITHOUT removing it (so a sibling move keeps its place),
 * and two moves from one email get the two-column card (`yn-two` on the
 * card, `yn-grid-two` on the row wrapper) while one move does not.
 *
 * Run: node tests/ext_fixtures/run_inbox_overlay_render.mjs
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..", "..");
const require = createRequire(path.join(root, "frontend", "package.json"));
const { JSDOM } = require("jsdom");
const EXT = path.join(root, "extension");

let failures = 0;
function check(name, fn) {
  try {
    fn();
    console.log("  ok   " + name);
  } catch (e) {
    failures += 1;
    console.error("  FAIL " + name + " — " + e.message);
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
const tick = () => new Promise((r) => setTimeout(r, 0));

function loadPage(opts = {}) {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", {
    url: "https://mail.google.com/mail/u/0/",
    runScripts: "outside-only",
    pretendToBeVisual: true,
  });
  const win = dom.window;
  const sentMessages = [];
  win.chrome = {
    runtime: {
      sendMessage: async (msg) => {
        sentMessages.push(msg);
        if (opts.undoResponder) return opts.undoResponder(msg);
        return { ok: true };
      },
    },
  };
  const ctx = dom.getInternalVMContext();
  for (const rel of ["common/overlay_box.js", "inbox/overlay.js"]) {
    vm.runInContext(readFileSync(path.join(EXT, ...rel.split("/")), "utf8"), ctx, {
      filename: rel,
    });
  }
  return { win, sentMessages };
}

function card(win) {
  const host = win.document.getElementById("yn-overlay");
  return host && host.__ynShadow && host.__ynShadow.querySelector(".yn-card");
}
function body(win) {
  return card(win).querySelector(".yn-body");
}

async function main() {
  // ── 0. The header carries a drawn brand name and a
  //      real close glyph, never bare browser-default chrome ─────────────
  {
    const { win } = loadPage();
    win.ynRenderInboxOverlay({
      automatic: [
        {
          app: { id: 1, employer: "Example Analytics Ltd" },
          verdict: { class: "interview_invite" },
          eventId: 1,
          rule: { reasonCode: "employer_own_domain" },
        },
      ],
      suggestions: [],
    });
    await tick();
    check("header: 'YoungNug' renders (the display face, real font files or not)", () =>
      assert(card(win).querySelector(".yn-brand").textContent === "YoungNug"));
    check("header: the close control is a drawn SVG glyph, never the '✕' character", () => {
      const closeBtn = card(win).querySelector(".yn-close");
      assert(closeBtn.querySelector("svg"), "no drawn close glyph");
      assert(!closeBtn.textContent.includes("✕"), "the close button still carries the bare character");
    });
  }

  // ── 1. One automatic move: a plain single-column card, reason VISIBLE ──
  {
    const { win } = loadPage();
    win.ynRenderInboxOverlay({
      automatic: [
        {
          app: { id: 1, employer: "Example Analytics Ltd" },
          verdict: { class: "interview_invite" },
          eventId: 501,
          rule: { reasonCode: "employer_own_domain" },
        },
      ],
      suggestions: [],
    });
    await tick();
    check("one move: the card is NOT widened to the two-up layout", () =>
      assert(!card(win).classList.contains("yn-two")));
    check("one move: no two-column grid wrapper", () =>
      assert(!body(win).querySelector(".yn-grid-two")));
    check("one move: the reason line is a VISIBLE row, not a hover-only title", () => {
      const reason = body(win).querySelector(".yn-row-reason");
      assert(reason, "no .yn-row-reason element rendered");
      assert(
        reason.textContent === "Sent from the employer's own domain",
        reason.textContent,
      );
      const btn = body(win).querySelector(".yn-inbox-undo");
      assert(!btn.getAttribute("title"), "the reason must not live only in a hover title now");
    });
    check("one move: the employer and stage are named", () =>
      assert(body(win).textContent.includes("Example Analytics Ltd") && body(win).textContent.includes("Interview")));
    check("Undo draws the undo glyph before its own text, not a bare unstyled button", () => {
      const btn = body(win).querySelector(".yn-inbox-undo");
      const svg = btn.querySelector("svg.yn-inbox-undo-ico");
      assert(svg, "no undo glyph rendered inside the Undo button");
      assert(btn.textContent.trim() === "Undo", btn.textContent);
    });
    check("text and the Undo pill share row-main's sibling line, the reason is a separate line", () => {
      const row = body(win).querySelector(".yn-row");
      const children = [...row.children].map((c) => c.className);
      assert(children[0] === "yn-row-main", children.join(","));
      assert(children[1] === "yn-inbox-undo", children.join(","));
      assert(children[2] === "yn-row-reason", children.join(","));
    });
  }

  // ── 2. Undo: one tap, one message, greys and STAYS (never removed) ─────
  {
    const { win, sentMessages } = loadPage();
    win.ynRenderInboxOverlay({
      automatic: [
        {
          app: { id: 1, employer: "Northfield Council" },
          verdict: { class: "interview_invite" },
          eventId: 900,
          rule: { reasonCode: "employer_own_domain" },
        },
      ],
      suggestions: [],
    });
    await tick();
    const btn = body(win).querySelector(".yn-inbox-undo");
    const row = btn.closest(".yn-row");
    btn.dispatchEvent(new win.Event("click", { bubbles: true }));
    await tick();
    check("undo: exactly one INBOX_UNDO message sent", () => {
      const undos = sentMessages.filter((m) => m.type === "INBOX_UNDO");
      assert(undos.length === 1, JSON.stringify(sentMessages));
      assert(undos[0].applicationId === 1 && undos[0].eventId === 900, JSON.stringify(undos[0]));
    });
    check("undo: the row greys (yn-undone) and STAYS in the DOM", () => {
      assert(row.isConnected, "row was removed from the DOM — it must stay in place");
      assert(row.classList.contains("yn-undone"), "row never got .yn-undone");
    });
    btn.dispatchEvent(new win.Event("click", { bubbles: true }));
    await tick();
    check("undo: a second tap on the same row sends nothing more (button disabled)", () => {
      const undos = sentMessages.filter((m) => m.type === "INBOX_UNDO");
      assert(undos.length === 1, "a second tap sent another undo: " + JSON.stringify(sentMessages));
    });
  }

  // ── 3. Two moves from the SAME email: two-column card, each own Undo ───
  {
    const { win, sentMessages } = loadPage();
    win.ynRenderInboxOverlay({
      automatic: [
        {
          app: { id: 1, employer: "Example Analytics Ltd" },
          verdict: { class: "interview_invite" },
          eventId: 501,
          rule: { reasonCode: "employer_own_domain" },
        },
      ],
      suggestions: [
        {
          app: { id: 2, employer: "Fenwick Data Partners" },
          verdict: { class: "assessment_invite" },
          rule: { reasonCode: "platform_sender", matchedDomain: "linkedin.com" },
        },
      ],
    });
    await tick();
    check("two moves: the card widens to the two-up layout", () => assert(card(win).classList.contains("yn-two")));
    check("two moves: the two-column grid wrapper is present", () =>
      assert(body(win).querySelector(".yn-grid-two")));
    check("two moves: each has its own action control", () => {
      assert(body(win).querySelectorAll(".yn-inbox-undo").length === 1);
      assert(body(win).querySelectorAll(".yn-inbox-apply").length === 1);
    });
    const undoBtn = body(win).querySelector(".yn-inbox-undo");
    const applyRow = body(win).querySelector('.yn-row[data-kind="suggestion"]');
    undoBtn.dispatchEvent(new win.Event("click", { bubbles: true }));
    await tick();
    check("two moves: undoing one greys only that one, the other stays untouched", () => {
      assert(undoBtn.closest(".yn-row").classList.contains("yn-undone"));
      assert(!applyRow.classList.contains("yn-undone"), "the untouched suggestion row must not grey");
      assert(applyRow.isConnected, "the untouched row must stay in the DOM");
    });
  }

  if (failures) {
    console.error(failures + " failure(s)");
    process.exit(1);
  }
  console.log("run_inbox_overlay_render: all pass");
}

main();
