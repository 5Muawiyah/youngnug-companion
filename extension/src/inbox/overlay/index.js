// inbox/overlay.js — paints the inbox verdict on the ONE overlay
// (common/overlay_box.js's ynOverlayBox()), never a second box. Three
// shapes only, matching the agreed design exactly:
//   - an AUTOMATIC move: the employer + new stage, an Undo control (calls
//     the observed route's own undo endpoint with the event id the
//     background worker's report already returned), and the reason on
//     hover (never the word "verified" — see sender_rule.js's own header).
//   - a SUGGESTION: the move named, with one control to apply it.
//   - two or more matching applications: the choice is shown, never a guess
//     (handled by the caller passing more than one suggestion/automatic
//     result — this file renders each as its own row rather than picking
//     one silently).
// Three more rows serve an application the tracker did not hold:
//   - an ADD (or a move the sync made): the employer and title, "added to
//     tracker" and an Undo that takes the add back by its token (YN_UNDO).
//     An Undo whose call did not answer says "Could not undo." and stays
//     offered.
//   - an "Add to tracker?" SUGGESTION: the one control asks the server to add
//     it, confirmed; the row says "Could not add." when the server did not.
//   - a NOTE, for the two answers an Add can never satisfy (the job is already
//     tracked, or two applications match it): one line saying so and where to
//     look, and no control at all.
// A row for an interview or assessment also names the date and time the
// message stated, which the tracker keeps as an unconfirmed date.
// "other" and an empty result never reach this file at all (gmail_entry.js
// returns before calling it) — so there is no "nothing happened" state to
// design here, matching the density rule.
function ynInboxEscape(s) {
  const d = document.createElement("div");
  d.textContent = String(s == null ? "" : s);
  return d.innerHTML;
}

// The undo glyph is the overlay module's own (YN_OVERLAY_UNDO_SVG), drawn once for every card.

// The tracker's own stage names (the server's pipeline stages), the same
// map gmail_entry posts: the overlay may only claim a move the server can
// make. tests/test_extension_inbox_stage_names.py keeps the two maps equal.
const YN_INBOX_STAGE_WORDS = {
  application_received: "Applied",
  assessment_invite: "Assessment Centre",
  interview_invite: "Interview",
  offer: "Offer",
  rejection: "Declined",
};

const YN_INBOX_DATE_WORDS = { interview: "Interview", assessment: "Assessment", offer_reply: "Reply by" };

// The line for each answer an Add cannot satisfy: what it is, and where to look.
const YN_INBOX_NOTE_WORDS = {
  already_tracked: "Already in your tracker.",
  two_candidates: "Two applications match. Pick one in your tracker.",
};

/** "Interview 20 Oct 2026, 10:00", or "" when the message stated no date. */
function ynInboxDateLine(date, kind) {
  const label = typeof ynInboxDateLabel === "function" ? ynInboxDateLabel(date) : "";
  return label && YN_INBOX_DATE_WORDS[kind]
    ? `<span class="yn-row-date" data-date="${ynInboxEscape(date)}" data-date-kind="${ynInboxEscape(kind)}">${YN_INBOX_DATE_WORDS[kind]} ${ynInboxEscape(label)}</span>`
    : "";
}

function ynInboxReasonLabel(reasonCode) {
  switch (reasonCode) {
    case "employer_own_domain":
      return "Sent from the employer's own domain";
    case "platform_sender":
      return "Sent from the platform this employer uses";
    case "name_only":
      return "Names this employer, but the domain did not match";
    case "domain_only":
      return "Sent from the employer's own domain, but does not name them";
    default:
      return "";
  }
}

/**
 * @param {{automatic: Array<{app, verdict, eventId}>, suggestions: Array<{app, verdict, rule}>}} data
 */
function ynRenderInboxOverlay(data) {
  if (typeof ynOverlayClearDismissal === "function") ynOverlayClearDismissal();
  const body = typeof ynOverlayBox === "function" ? ynOverlayBox() : null;
  if (!body) return; // student closed this page's box already

  const rows = [];
  for (const r of data.automatic || []) {
    const stage = YN_INBOX_STAGE_WORDS[r.verdict.class] || r.verdict.class;
    // the reason line is VISIBLE under the move, not a hover-only
    // title — kept exactly as built (sender_rule.js's own reason codes).
    const reason = ynInboxReasonLabel(r.rule ? r.rule.reasonCode : "employer_own_domain");
    rows.push(
      `<div class="yn-row" data-kind="automatic" data-application-id="${r.app.id}" data-event-id="${r.eventId || ""}">` +
        `<div class="yn-row-main">` +
        `<span class="yn-row-label">${ynInboxEscape(r.app.employer || "Application")}</span>` +
        `<span class="yn-row-value">moved to ${ynInboxEscape(stage)}</span>` +
        `</div>` +
        `<button type="button" class="yn-inbox-undo">${YN_OVERLAY_UNDO_SVG}Undo</button>` +
        (reason ? `<span class="yn-row-reason">${ynInboxEscape(reason)}</span>` : "") +
        ynInboxDateLine(r.date, r.dateKind) +
        `</div>`,
    );
  }
  for (const r of data.suggestions || []) {
    const stage = YN_INBOX_STAGE_WORDS[r.verdict.class] || r.verdict.class;
    const reason = ynInboxReasonLabel(r.rule ? r.rule.reasonCode : "name_only");
    rows.push(
      `<div class="yn-row" data-kind="suggestion" data-application-id="${r.app.id}" data-stage="${ynInboxEscape(stage)}" data-reason-code="${ynInboxEscape(r.rule ? r.rule.reasonCode : "name_only")}" data-sender-domain="${ynInboxEscape(r.rule ? r.rule.matchedDomain : "")}" data-date="${ynInboxEscape(r.date || "")}" data-date-kind="${ynInboxEscape(r.dateKind || "")}">` +
        `<div class="yn-row-main">` +
        `<span class="yn-row-label">${ynInboxEscape(r.app.employer || "Application")}</span>` +
        `<span class="yn-row-value">move to ${ynInboxEscape(stage)}?</span>` +
        `</div>` +
        `<button type="button" class="yn-inbox-apply">Apply</button>` +
        (reason ? `<span class="yn-row-reason">${ynInboxEscape(reason)}</span>` : "") +
        ynInboxDateLine(r.date, r.dateKind) +
        `</div>`,
    );
  }
  const added = data.added || [];
  added.forEach((r, i) => {
    rows.push(
      `<div class="yn-row" data-kind="added" data-index="${i}" data-undo-token="${ynInboxEscape(r.undoToken || "")}">` +
        `<div class="yn-row-main">` +
        `<span class="yn-row-label">${ynInboxEscape(r.employer)}</span>` +
        `<span class="yn-row-value">${r.moved ? `moved to ${ynInboxEscape(r.stage)}` : `added at ${ynInboxEscape(r.stage)}`}</span>` +
        `</div>` +
        `<button type="button" class="yn-inbox-undo yn-inbox-undo-add">${YN_OVERLAY_UNDO_SVG}Undo</button>` +
        `<span class="yn-row-reason">${ynInboxEscape(r.title)}</span>` +
        ynInboxDateLine(r.date, r.dateKind) +
        `</div>`,
    );
  });
  const addSuggestions = data.addSuggestions || [];
  addSuggestions.forEach((r, i) => {
    rows.push(
      `<div class="yn-row" data-kind="add-suggestion" data-index="${i}">` +
        `<div class="yn-row-main">` +
        `<span class="yn-row-label">${ynInboxEscape(r.employer)}</span>` +
        `<span class="yn-row-value">Add to tracker?</span>` +
        `</div>` +
        `<button type="button" class="yn-inbox-apply yn-inbox-add">Add</button>` +
        `<span class="yn-row-reason">${ynInboxEscape(r.title)}</span>` +
        ynInboxDateLine(r.date, r.dateKind) +
        `</div>`,
    );
  });
  for (const r of data.notes || []) {
    const words = YN_INBOX_NOTE_WORDS[r.reason];
    if (!words) continue;
    rows.push(
      `<div class="yn-row" data-kind="note" data-reason="${ynInboxEscape(r.reason)}">` +
        `<div class="yn-row-main">` +
        `<span class="yn-row-label">${ynInboxEscape(r.employer)}</span>` +
        `<span class="yn-row-value">${words}</span>` +
        `</div>` +
        `<span class="yn-row-reason">${ynInboxEscape(r.title)}</span>` +
        `</div>`,
    );
  }
  if (!rows.length) return;
  // Two moves from ONE email (this single render call) lay out as a
  // two-column card above 480px, two rows below (the shell's own media
  // query) — anything else stays the plain single-column list.
  const isTwo = rows.length === 2;
  body.innerHTML =
    `<div class="yn-never${isTwo ? " yn-grid-two" : ""}" role="status" aria-live="polite">${rows.join("")}</div>`;
  if (typeof ynOverlaySetTwo === "function") ynOverlaySetTwo(isTwo);

  body.querySelectorAll(".yn-inbox-undo:not(.yn-inbox-undo-add)").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      if (btn.disabled) return; // already actioned — no second tap
      const row = e.target.closest(".yn-row");
      const applicationId = Number(row.dataset.applicationId);
      const eventId = Number(row.dataset.eventId);
      if (!applicationId || !eventId) return;
      // Acts on the first tap, no confirm, then greys and STAYS in
      // place (never removed), so a sibling move in a two-up grid keeps
      // its own place beside it.
      btn.disabled = true;
      try {
        await chrome.runtime.sendMessage({ type: "INBOX_UNDO", applicationId, eventId });
        row.classList.add("yn-undone");
      } catch {
        /* the undo failed to send — the row stays enabled, the student can retry */
        btn.disabled = false;
      }
    });
  });
  body.querySelectorAll(".yn-inbox-undo-add").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      if (btn.disabled) return;
      const row = e.target.closest(".yn-row");
      const token = row.dataset.undoToken;
      if (!token) return;
      btn.disabled = true;
      let undone = false;
      try {
        const resp = await chrome.runtime.sendMessage({ type: "YN_UNDO", tokens: [token] });
        const got = resp && resp.ok && Array.isArray(resp.results) ? resp.results[0] : null;
        undone = Boolean(got && (got.result === "removed" || got.result === "restored"));
      } catch {
        undone = false;
      }
      if (undone) {
        row.classList.add("yn-undone");
        row.querySelector(".yn-row-value").textContent = "Undone.";
      } else {
        // Its call did not answer or the server knew no such change: the
        // tokens are kept, the row says so and Undo stays offered.
        btn.disabled = false;
        row.querySelector(".yn-row-value").textContent = "Could not undo.";
      }
    });
  });
  body.querySelectorAll(".yn-inbox-add").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      if (btn.disabled) return;
      const row = e.target.closest(".yn-row");
      const suggestion = addSuggestions[Number(row.dataset.index)];
      if (!suggestion || typeof suggestion.accept !== "function") return;
      btn.disabled = true;
      let addedRow = null;
      try {
        addedRow = await suggestion.accept();
      } catch {
        addedRow = null;
      }
      if (addedRow) {
        // Becomes the add it asked for, with its Undo, in the same place.
        data.addSuggestions = addSuggestions.filter((x) => x !== suggestion);
        data.added = [...added, addedRow];
        ynRenderInboxOverlay(data);
      } else {
        btn.disabled = false;
        row.querySelector(".yn-row-value").textContent = "Could not add.";
      }
    });
  });
  body.querySelectorAll(".yn-inbox-apply:not(.yn-inbox-add)").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      const row = e.target.closest(".yn-row");
      const applicationId = Number(row.dataset.applicationId);
      const stageWord = row.dataset.stage;
      const reverseStage = Object.keys(YN_INBOX_STAGE_WORDS).find(
        (k) => YN_INBOX_STAGE_WORDS[k] === stageWord,
      );
      if (!applicationId || !reverseStage) return;
      try {
        const resp = await chrome.runtime.sendMessage({
          type: "INBOX_VERDICT",
          applicationId,
          toStage: stageWord,
          reason: { application_received: "applied", assessment_invite: "online_test", interview_invite: "interview", offer: "offer", rejection: "rejected" }[reverseStage],
          evidence: {
            sender_domain: row.dataset.senderDomain || "",
            message_date: "",
            class: reverseStage,
            reason_code: row.dataset.reasonCode || "name_only",
            ...(row.dataset.date && row.dataset.dateKind ? { date: row.dataset.date, date_kind: row.dataset.dateKind } : {}),
          },
        });
        if (resp && resp.ok) {
          row.querySelector(".yn-row-value").textContent = `moved to ${stageWord}`;
          btn.remove();
        }
      } catch {
        /* the apply failed to send — the row stays as a suggestion, the
         * student can try again */
      }
    });
  });
}

globalThis.ynRenderInboxOverlay = ynRenderInboxOverlay;
