(() => {
  // extension/src/inbox/overlay/index.js
  function ynInboxEscape(s) {
    const d = document.createElement("div");
    d.textContent = String(s == null ? "" : s);
    return d.innerHTML;
  }
  var YN_INBOX_STAGE_WORDS = {
    application_received: "Applied",
    assessment_invite: "Assessment Centre",
    interview_invite: "Interview",
    offer: "Offer",
    rejection: "Declined"
  };
  var YN_INBOX_DATE_WORDS = { interview: "Interview", assessment: "Assessment", offer_reply: "Reply by" };
  var YN_INBOX_NOTE_WORDS = {
    already_tracked: "Already in your tracker.",
    two_candidates: "Two applications match. Pick one in your tracker."
  };
  function ynInboxDateLine(date, kind) {
    const label = typeof ynInboxDateLabel === "function" ? ynInboxDateLabel(date) : "";
    return label && YN_INBOX_DATE_WORDS[kind] ? `<span class="yn-row-date" data-date="${ynInboxEscape(date)}" data-date-kind="${ynInboxEscape(kind)}">${YN_INBOX_DATE_WORDS[kind]} ${ynInboxEscape(label)}</span>` : "";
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
  function ynRenderInboxOverlay(data) {
    if (typeof ynOverlayClearDismissal === "function") ynOverlayClearDismissal();
    const body = typeof ynOverlayBox === "function" ? ynOverlayBox() : null;
    if (!body) return;
    const rows = [];
    for (const r of data.automatic || []) {
      const stage = YN_INBOX_STAGE_WORDS[r.verdict.class] || r.verdict.class;
      const reason = ynInboxReasonLabel(r.rule ? r.rule.reasonCode : "employer_own_domain");
      rows.push(
        `<div class="yn-row" data-kind="automatic" data-application-id="${r.app.id}" data-event-id="${r.eventId || ""}"><div class="yn-row-main"><span class="yn-row-label">${ynInboxEscape(r.app.employer || "Application")}</span><span class="yn-row-value">moved to ${ynInboxEscape(stage)}</span></div><button type="button" class="yn-inbox-undo">${YN_OVERLAY_UNDO_SVG}Undo</button>` + (reason ? `<span class="yn-row-reason">${ynInboxEscape(reason)}</span>` : "") + ynInboxDateLine(r.date, r.dateKind) + `</div>`
      );
    }
    for (const r of data.suggestions || []) {
      const stage = YN_INBOX_STAGE_WORDS[r.verdict.class] || r.verdict.class;
      const reason = ynInboxReasonLabel(r.rule ? r.rule.reasonCode : "name_only");
      rows.push(
        `<div class="yn-row" data-kind="suggestion" data-application-id="${r.app.id}" data-stage="${ynInboxEscape(stage)}" data-reason-code="${ynInboxEscape(r.rule ? r.rule.reasonCode : "name_only")}" data-sender-domain="${ynInboxEscape(r.rule ? r.rule.matchedDomain : "")}" data-date="${ynInboxEscape(r.date || "")}" data-date-kind="${ynInboxEscape(r.dateKind || "")}"><div class="yn-row-main"><span class="yn-row-label">${ynInboxEscape(r.app.employer || "Application")}</span><span class="yn-row-value">move to ${ynInboxEscape(stage)}?</span></div><button type="button" class="yn-inbox-apply">Apply</button>` + (reason ? `<span class="yn-row-reason">${ynInboxEscape(reason)}</span>` : "") + ynInboxDateLine(r.date, r.dateKind) + `</div>`
      );
    }
    const added = data.added || [];
    added.forEach((r, i) => {
      rows.push(
        `<div class="yn-row" data-kind="added" data-index="${i}" data-undo-token="${ynInboxEscape(r.undoToken || "")}"><div class="yn-row-main"><span class="yn-row-label">${ynInboxEscape(r.employer)}</span><span class="yn-row-value">${r.moved ? `moved to ${ynInboxEscape(r.stage)}` : `added at ${ynInboxEscape(r.stage)}`}</span></div><button type="button" class="yn-inbox-undo yn-inbox-undo-add">${YN_OVERLAY_UNDO_SVG}Undo</button><span class="yn-row-reason">${ynInboxEscape(r.title)}</span>` + ynInboxDateLine(r.date, r.dateKind) + `</div>`
      );
    });
    const addSuggestions = data.addSuggestions || [];
    addSuggestions.forEach((r, i) => {
      rows.push(
        `<div class="yn-row" data-kind="add-suggestion" data-index="${i}"><div class="yn-row-main"><span class="yn-row-label">${ynInboxEscape(r.employer)}</span><span class="yn-row-value">Add to tracker?</span></div><button type="button" class="yn-inbox-apply yn-inbox-add">Add</button><span class="yn-row-reason">${ynInboxEscape(r.title)}</span>` + ynInboxDateLine(r.date, r.dateKind) + `</div>`
      );
    });
    for (const r of data.notes || []) {
      const words = YN_INBOX_NOTE_WORDS[r.reason];
      if (!words) continue;
      rows.push(
        `<div class="yn-row" data-kind="note" data-reason="${ynInboxEscape(r.reason)}"><div class="yn-row-main"><span class="yn-row-label">${ynInboxEscape(r.employer)}</span><span class="yn-row-value">${words}</span></div><span class="yn-row-reason">${ynInboxEscape(r.title)}</span></div>`
      );
    }
    if (!rows.length) return;
    const isTwo = rows.length === 2;
    body.innerHTML = `<div class="yn-never${isTwo ? " yn-grid-two" : ""}" role="status" aria-live="polite">${rows.join("")}</div>`;
    if (typeof ynOverlaySetTwo === "function") ynOverlaySetTwo(isTwo);
    body.querySelectorAll(".yn-inbox-undo:not(.yn-inbox-undo-add)").forEach((btn) => {
      btn.addEventListener("click", async (e) => {
        if (btn.disabled) return;
        const row = e.target.closest(".yn-row");
        const applicationId = Number(row.dataset.applicationId);
        const eventId = Number(row.dataset.eventId);
        if (!applicationId || !eventId) return;
        btn.disabled = true;
        try {
          await chrome.runtime.sendMessage({ type: "INBOX_UNDO", applicationId, eventId });
          row.classList.add("yn-undone");
        } catch {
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
          (k) => YN_INBOX_STAGE_WORDS[k] === stageWord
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
              ...row.dataset.date && row.dataset.dateKind ? { date: row.dataset.date, date_kind: row.dataset.dateKind } : {}
            }
          });
          if (resp && resp.ok) {
            row.querySelector(".yn-row-value").textContent = `moved to ${stageWord}`;
            btn.remove();
          }
        } catch {
        }
      });
    });
  }
  globalThis.ynRenderInboxOverlay = ynRenderInboxOverlay;
})();
