(() => {
  // extension/src/inbox/gmail_entry/index.js
  var YN_INBOX_POLL_MS = 1500;
  var ynInboxLastSignature = "";
  function ynInboxEmployerNamed(text, employer) {
    const name = String(employer || "").trim().toLowerCase();
    if (name.length < 3) return false;
    return String(text || "").toLowerCase().includes(name);
  }
  function ynInboxHostOf(url) {
    try {
      return new URL(String(url || "")).hostname;
    } catch {
      return "";
    }
  }
  function ynInboxReasonFor(klass) {
    const reasonMap = {
      application_received: "applied",
      assessment_invite: "online_test",
      interview_invite: "interview",
      offer: "offer",
      rejection: "rejected"
    };
    return reasonMap[klass];
  }
  function ynInboxStageFor(klass) {
    const stageMap = {
      application_received: "Applied",
      assessment_invite: "Assessment Centre",
      interview_invite: "Interview",
      offer: "Offer",
      rejection: "Declined"
    };
    return stageMap[klass];
  }
  async function ynInboxHandleOpenMessage() {
    const senderRead = ynGmailReadSender(document);
    if (!senderRead) return;
    const signature = `${senderRead.senderAddress}|${senderRead.messageDate}`;
    if (signature === ynInboxLastSignature) return;
    ynInboxLastSignature = signature;
    let apps = [];
    try {
      const r = await chrome.runtime.sendMessage({ type: "INBOX_GET_APPS" });
      apps = r && r.ok && Array.isArray(r.applications) ? r.applications : [];
    } catch {
      return;
    }
    const employerDomainMatches = apps.filter(
      (a) => ynInboxSameRegistrableDomain(senderRead.senderDomain, ynInboxHostOf(a.job_url))
    );
    const isPlatform = ynInboxIsPlatformSender(senderRead.senderDomain);
    const candidates = employerDomainMatches.length ? employerDomainMatches : isPlatform ? apps : [];
    if (!candidates.length && !isPlatform) return;
    const content = ynGmailReadSubjectAndBody(document, senderRead);
    if (!content) return;
    const verdict = ynInboxClassify(content.body, content.subject);
    if (verdict.class === "other") return;
    const extracted = ynInboxExtract({
      senderDomain: senderRead.senderDomain,
      subject: content.subject,
      body: content.body,
      links: ynGmailReadLinks(document, senderRead),
      messageDate: senderRead.messageDate,
      klass: verdict.class
    });
    const named = candidates.filter((a) => ynInboxEmployerNamed(`${content.subject} ${content.body}`, a.employer));
    const matched = named.length ? named : employerDomainMatches;
    if (matched.length) {
      const results = matched.map((app) => {
        const rule = ynInboxVerifiedSender({
          senderAddressOrHost: senderRead.senderAddress,
          employerHost: ynInboxHostOf(app.job_url),
          employerNamed: named.includes(app)
        });
        return { app, rule, verdict };
      });
      await ynInboxReportAndRender(results, extracted);
      return;
    }
    if (isPlatform && extracted.complete && extracted.messageDay) await ynInboxSyncUnknown(senderRead, verdict, extracted);
  }
  function ynInboxSyncEntry(senderRead, verdict, x, confirmed) {
    const entry = {
      employer: x.employer,
      title: x.title,
      message_date: x.messageDay,
      sender_domain: senderRead.senderDomain,
      klass: verdict.class
    };
    if (x.site) entry.site = x.site;
    if (x.siteJobId) entry.site_job_id = x.siteJobId;
    if (x.statedDate) {
      entry.stage_date = x.statedDate;
      entry.stage_kind = x.statedKind;
    }
    if (confirmed) entry.confirmed = true;
    return entry;
  }
  async function ynInboxPostSync(entry) {
    try {
      const resp = await chrome.runtime.sendMessage({
        type: "YN_SYNC",
        origin: "email",
        site: null,
        readAt: (/* @__PURE__ */ new Date()).toISOString(),
        entries: [entry]
      });
      return resp && resp.ok && Array.isArray(resp.results) ? resp.results[0] || null : null;
    } catch {
      return null;
    }
  }
  function ynInboxAddedRow(x, verdict, r) {
    return {
      employer: x.employer,
      title: x.title,
      stage: r.stage || ynInboxStageFor(verdict.class),
      undoToken: r.undoToken,
      moved: r.result === "moved",
      date: x.statedDate,
      dateKind: x.statedKind
    };
  }
  var YN_INBOX_NOTE_REASONS = ["already_tracked", "two_candidates"];
  async function ynInboxSyncUnknown(senderRead, verdict, x) {
    const r = await ynInboxPostSync(ynInboxSyncEntry(senderRead, verdict, x, false));
    if (!r) return;
    const added = [];
    const addSuggestions = [];
    const notes = [];
    if ((r.result === "added" || r.result === "moved") && r.undoToken) {
      added.push(ynInboxAddedRow(x, verdict, r));
    } else if (r.result === "suggested" && YN_INBOX_NOTE_REASONS.includes(r.reason)) {
      notes.push({ employer: x.employer, title: x.title, reason: r.reason });
    } else if (r.result === "suggested") {
      addSuggestions.push({
        employer: x.employer,
        title: x.title,
        stage: ynInboxStageFor(verdict.class),
        reason: r.reason || "",
        date: x.statedDate,
        dateKind: x.statedKind,
        // The student said yes: the same entry again, confirmed. The answer is
        // the added row, or null when the server did not add it.
        accept: async () => {
          const again = await ynInboxPostSync(ynInboxSyncEntry(senderRead, verdict, x, true));
          return again && again.result === "added" && again.undoToken ? ynInboxAddedRow(x, verdict, again) : null;
        }
      });
    }
    if ((added.length || addSuggestions.length || notes.length) && typeof ynRenderInboxOverlay === "function") {
      ynRenderInboxOverlay({ automatic: [], suggestions: [], added, addSuggestions, notes });
    }
  }
  async function ynInboxReportAndRender(results, extracted) {
    const x = extracted || {};
    const automatic = results.filter((r) => r.rule.verdict === "automatic");
    const posted = [];
    for (const r of automatic) {
      const evidence = {
        sender_domain: r.rule.matchedDomain,
        message_date: x.messageDay || "",
        class: r.verdict.class,
        reason_code: r.rule.reasonCode
      };
      if (x.statedDate) {
        evidence.date = x.statedDate;
        evidence.date_kind = x.statedKind;
      }
      try {
        const resp = await chrome.runtime.sendMessage({
          type: "INBOX_VERDICT",
          applicationId: r.app.id,
          toStage: ynInboxStageFor(r.verdict.class),
          reason: ynInboxReasonFor(r.verdict.class),
          evidence
        });
        posted.push({ ...r, eventId: resp && resp.eventId, date: x.statedDate, dateKind: x.statedKind });
      } catch {
      }
    }
    const suggestions = results.filter((r) => r.rule.verdict === "suggestion").map((r) => ({ ...r, date: x.statedDate, dateKind: x.statedKind }));
    if (typeof ynRenderInboxOverlay === "function") {
      ynRenderInboxOverlay({ automatic: posted, suggestions });
    }
  }
  if (typeof document !== "undefined") {
    setInterval(() => {
      void ynInboxHandleOpenMessage();
    }, YN_INBOX_POLL_MS);
  }
})();
