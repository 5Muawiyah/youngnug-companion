(() => {
  // extension/src/inbox/outlook_reader/sync_entry.js
  var CAPS = Object.freeze({
    employer: 300,
    title: 300,
    message_date: 120,
    sender_domain: 253,
    klass: 32,
    site: 40,
    site_job_id: 120,
    stage_date: 120,
    stage_kind: 24
  });
  var CLASSES = Object.freeze([
    "application_received",
    "rejection",
    "interview_invite",
    "assessment_invite",
    "offer",
    "other"
  ]);
  var DOMAIN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;
  var SITE = /^[a-z][a-z0-9_-]{0,39}$/;
  var RESULT_KEYS = Object.freeze([
    "employer",
    "title",
    "site",
    "siteJobId",
    "messageDay",
    "statedDate",
    "statedKind",
    "complete"
  ]);
  function line(value, cap) {
    if (typeof value !== "string") return "";
    return value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/ {2,}/g, " ").trim().slice(0, cap).trim();
  }
  function ynOutlookSyncEntry(facts) {
    const f = facts && typeof facts === "object" ? facts : {};
    const out = {
      employer: line(f.employer, CAPS.employer),
      title: line(f.title, CAPS.title),
      message_date: line(f.messageDate, CAPS.message_date),
      sender_domain: line(f.senderDomain, CAPS.sender_domain).toLowerCase(),
      klass: line(f.klass, CAPS.klass)
    };
    if (!out.employer || !out.title || !out.message_date) return null;
    if (!DOMAIN.test(out.sender_domain) || !CLASSES.includes(out.klass)) return null;
    for (const [from, to] of [
      ["site", "site"],
      ["siteJobId", "site_job_id"],
      ["stageDate", "stage_date"],
      ["stageKind", "stage_kind"]
    ]) {
      const v = line(f[from], CAPS[to]);
      if (v && (to !== "site" || SITE.test(v))) out[to] = v;
    }
    return out;
  }
  function ynOutlookJobFacts(result) {
    if (!result || typeof result !== "object" || Array.isArray(result)) return null;
    if (Object.keys(result).some((k) => !RESULT_KEYS.includes(k))) return null;
    if (result.complete !== true) return null;
    const facts = {};
    for (const key of RESULT_KEYS) {
      if (key === "complete") continue;
      const v = result[key];
      if (v !== void 0 && v !== null && typeof v !== "string") return null;
      facts[key] = v == null ? "" : v;
    }
    if (!facts.employer.trim() || !facts.title.trim()) return null;
    return facts;
  }
  function ynOutlookSyncMessage(entries, readAt) {
    return { type: "YN_SYNC", origin: "email", site: null, readAt, entries };
  }

  // extension/src/inbox/outlook_reader/entry.js
  var POLL_MS = 1500;
  var reasonMap = {
    application_received: "applied",
    assessment_invite: "online_test",
    interview_invite: "interview",
    offer: "offer",
    rejection: "rejected"
  };
  var stageMap = {
    application_received: "Applied",
    assessment_invite: "Assessment Centre",
    interview_invite: "Interview",
    offer: "Offer",
    rejection: "Declined"
  };
  function employerNamed(text, employer) {
    const name = String(employer || "").trim().toLowerCase();
    if (name.length < 3) return false;
    return String(text || "").toLowerCase().includes(name);
  }
  function hostOf(url) {
    try {
      return new URL(String(url || "")).hostname;
    } catch {
      return "";
    }
  }
  function addRoadIsThere() {
    return typeof ynInboxExtract === "function" && typeof ynRenderInboxOverlay === "function";
  }
  function ynOutlookCreatePipeline({ doc, readSender, readSubjectAndBody }) {
    let lastSignature = "";
    async function report(results, senderRead) {
      const automatic = results.filter((r) => r.rule.verdict === "automatic");
      const posted = [];
      for (const r of automatic) {
        try {
          const resp = await chrome.runtime.sendMessage({
            type: "INBOX_VERDICT",
            applicationId: r.app.id,
            toStage: stageMap[r.verdict.class],
            reason: reasonMap[r.verdict.class],
            evidence: {
              sender_domain: r.rule.matchedDomain,
              message_date: senderRead.messageDate.slice(0, 40),
              class: r.verdict.class,
              reason_code: r.rule.reasonCode
            }
          });
          posted.push({ ...r, eventId: resp && resp.eventId });
        } catch {
        }
      }
      const suggestions = results.filter((r) => r.rule.verdict === "suggestion");
      if (typeof ynRenderInboxOverlay === "function") {
        ynRenderInboxOverlay({ automatic: posted, suggestions });
      }
    }
    async function addUnknown(senderRead, content, verdict) {
      if (verdict.class !== "application_received") return;
      if (!addRoadIsThere()) return;
      let job = null;
      try {
        job = ynOutlookJobFacts(
          ynInboxExtract({
            senderDomain: senderRead.senderDomain,
            subject: content.subject,
            body: content.body,
            links: [],
            messageDate: senderRead.messageDate,
            klass: verdict.class
          })
        );
      } catch {
        return;
      }
      if (!job) return;
      const entry = ynOutlookSyncEntry({
        employer: job.employer,
        title: job.title,
        site: job.site,
        siteJobId: job.siteJobId,
        stageDate: job.statedDate,
        stageKind: job.statedKind,
        messageDate: job.messageDay || senderRead.messageDate,
        senderDomain: ynInboxRegistrableDomain(senderRead.senderDomain) || senderRead.senderDomain,
        klass: verdict.class
      });
      if (!entry) return;
      let answer = null;
      try {
        answer = await chrome.runtime.sendMessage(ynOutlookSyncMessage([entry], (/* @__PURE__ */ new Date()).toISOString()));
      } catch {
        return;
      }
      const r = answer && answer.ok && Array.isArray(answer.results) ? answer.results[0] || null : null;
      if (!r || r.result !== "added" && r.result !== "moved" || !r.undoToken) return;
      ynRenderInboxOverlay({
        automatic: [],
        suggestions: [],
        added: [
          {
            employer: job.employer,
            title: job.title,
            stage: r.stage || stageMap[verdict.class],
            undoToken: r.undoToken,
            moved: r.result === "moved",
            date: job.statedDate,
            dateKind: job.statedKind
          }
        ],
        addSuggestions: []
      });
    }
    async function handleOpenMessage() {
      const senderRead = readSender(doc);
      if (!senderRead) return;
      const signature = `${senderRead.senderAddress}|${senderRead.messageDate}`;
      if (signature === lastSignature) return;
      lastSignature = signature;
      let apps = [];
      try {
        const r = await chrome.runtime.sendMessage({ type: "INBOX_GET_APPS" });
        apps = r && r.ok && Array.isArray(r.applications) ? r.applications : [];
      } catch {
        return;
      }
      const employerDomainMatches = apps.filter(
        (a) => ynInboxSameRegistrableDomain(senderRead.senderDomain, hostOf(a.job_url))
      );
      const isPlatform = ynInboxIsPlatformSender(senderRead.senderDomain);
      const candidates = employerDomainMatches.length ? employerDomainMatches : isPlatform ? apps : [];
      const mayAdd = isPlatform && addRoadIsThere();
      if (!candidates.length && !mayAdd) return;
      const content = readSubjectAndBody(doc, senderRead);
      if (!content) return;
      const verdict = ynInboxClassify(content.body, content.subject);
      if (verdict.class === "other") return;
      const text = `${content.subject} ${content.body}`;
      const named = candidates.filter((a) => employerNamed(text, a.employer));
      const matched = named.length ? named : employerDomainMatches;
      if (!matched.length) {
        if (mayAdd) await addUnknown(senderRead, content, verdict);
        return;
      }
      const results = matched.map((app) => {
        const rule = ynInboxVerifiedSender({
          senderAddressOrHost: senderRead.senderAddress,
          employerHost: hostOf(app.job_url),
          employerNamed: named.includes(app)
        });
        return { app, rule, verdict };
      });
      await report(results, senderRead);
    }
    return { handleOpenMessage };
  }
  function ynOutlookStartEntry(deps) {
    const pipeline = ynOutlookCreatePipeline(deps);
    const timer = setInterval(() => {
      void pipeline.handleOpenMessage();
    }, POLL_MS);
    return { pipeline, stop: () => clearInterval(timer) };
  }

  // extension/src/inbox/outlook_reader/anchors.js
  var PANE_SELECTOR = '[role="main"][aria-label="Reading Pane"]';
  var CONVERSATION_SELECTOR = "#ConversationReadingPaneContainer";
  var MESSAGE_PART_SELECTOR = "[data-itempart-id]";
  var FOCUSED_ATTRIBUTE = "data-rp-focused-item";
  var SUBJECT_SELECTOR = '[id^="MSG_"][id$="_SUBJECT"]';
  var FROM_SELECTOR = '[id^="MSG_"][id$="_FROM"]';
  var DATE_SELECTOR = '[id^="MSG_"][id$="_DATETIME"]';
  var BODY_SELECTOR = '[role="document"][aria-label="Message body"]';
  var ALERT_SELECTOR = '[role="alert"]';
  var BANNER_SELECTOR = '[class*="MessageBar"]';
  var BANNER_WARNING = /warning|error|blocked|severe/i;
  var REFUSED_FOLDERS = Object.freeze(["junkemail", "deleteditems"]);
  var ADDRESS_PATTERN = /[A-Z0-9._%+'-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)+/i;

  // extension/src/inbox/outlook_reader/dom.js
  var SKIPPED_TAGS = /* @__PURE__ */ new Set(["STYLE", "SCRIPT", "NOSCRIPT", "TEMPLATE", "HEAD", "TITLE"]);
  var HIDDEN_INLINE = /display\s*:\s*none|visibility\s*:\s*hidden|mso-hide\s*:\s*all/i;
  var MAX_NODES = 6e4;
  var MAX_CHARS = 2e5;
  function ynOutlookShown(el) {
    const view = el.ownerDocument && el.ownerDocument.defaultView;
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      if (n.hidden) return false;
      if (view && typeof view.getComputedStyle === "function") {
        const cs = view.getComputedStyle(n);
        if (cs.display === "none" || cs.visibility === "hidden") return false;
      }
    }
    return true;
  }
  function ynOutlookLine(el) {
    return el ? String(el.textContent || "").replace(/\s+/g, " ").trim() : "";
  }
  function ynOutlookOnly(root, selector, bodySelector) {
    const found = Array.from(root.querySelectorAll(selector)).filter((el) => !el.closest(bodySelector));
    return found.length === 1 ? found[0] : null;
  }
  function ynOutlookBodyText(root) {
    const parts = [];
    let chars = 0;
    let nodes = 0;
    const walk = (node) => {
      if (chars >= MAX_CHARS || nodes++ >= MAX_NODES) return;
      if (node.nodeType === 3) {
        const t = node.nodeValue;
        if (t && t.trim()) {
          parts.push(t);
          chars += t.length;
        }
        return;
      }
      if (node.nodeType !== 1) return;
      if (SKIPPED_TAGS.has(String(node.tagName).toUpperCase())) return;
      if (node.hidden || HIDDEN_INLINE.test(node.getAttribute("style") || "")) return;
      for (let c = node.firstChild; c; c = c.nextSibling) walk(c);
    };
    walk(root);
    return parts.join(" ").replace(/\s+/g, " ").trim();
  }

  // extension/src/inbox/outlook_reader/read.js
  function folderOf(doc) {
    const loc = doc && doc.location;
    const path = loc && typeof loc.pathname === "string" ? loc.pathname : "";
    const m = path.match(/^\/mail\/(?:\d+\/)?([^/]+)/i);
    return m ? m[1].toLowerCase() : "";
  }
  function ynOutlookPaneRoot(doc) {
    const d = doc || document;
    const panes = Array.from(d.querySelectorAll(PANE_SELECTOR)).filter(ynOutlookShown);
    if (panes.length) return panes.length === 1 ? panes[0] : null;
    const bare = Array.from(d.querySelectorAll(CONVERSATION_SELECTOR)).filter(ynOutlookShown);
    return bare.length === 1 ? bare[0] : null;
  }
  function ynOutlookHasWarning(root) {
    for (const el of root.querySelectorAll(ALERT_SELECTOR)) {
      if (ynOutlookShown(el) && ynOutlookLine(el)) return true;
    }
    for (const el of root.querySelectorAll(BANNER_SELECTOR)) {
      const kind = `${el.getAttribute("class") || ""} ${el.getAttribute("intent") || ""}`;
      if (BANNER_WARNING.test(kind) && ynOutlookShown(el)) return true;
    }
    return false;
  }
  function ynOutlookOpenMessageNode(root) {
    const parts = Array.from(root.querySelectorAll(MESSAGE_PART_SELECTOR)).filter(ynOutlookShown);
    const expanded = (el) => Array.from(el.children).some((c) => c.getAttribute("aria-expanded") === "true");
    const open = parts.filter(expanded);
    const focused = open.filter((p) => p.getAttribute(FOCUSED_ATTRIBUTE) === "true");
    if (focused.length) return focused.length === 1 ? focused[0] : null;
    return open.length === 1 ? open[0] : null;
  }
  var WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  function weekdayOf(word) {
    const w = String(word || "").toLowerCase();
    return w.length >= 3 ? WEEKDAYS.findIndex((name) => name.startsWith(w)) : -1;
  }
  function calendarDay(year, month, day) {
    const at = new Date(Date.UTC(year, month - 1, day));
    if (at.getUTCFullYear() !== year || at.getUTCMonth() !== month - 1 || at.getUTCDate() !== day) return null;
    const iso = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    return { iso, weekday: at.getUTCDay() };
  }
  function ynOutlookIsoDate(text) {
    const m = String(text || "").match(/^(?:([A-Za-z]{3,9}),?\s+)?(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s|$)/);
    if (!m) return "";
    const first = Number(m[2]);
    const second = Number(m[3]);
    const year = Number(m[4]);
    const named = m[1] !== void 0;
    const weekday = weekdayOf(m[1]);
    if (first > 12 || second > 12) {
      const only = calendarDay(year, second, first);
      return only && (!named || only.weekday === weekday) ? only.iso : "";
    }
    if (weekday < 0) return "";
    const fits = /* @__PURE__ */ new Set();
    for (const day of [calendarDay(year, second, first), calendarDay(year, first, second)]) {
      if (day && day.weekday === weekday) fits.add(day.iso);
    }
    return fits.size === 1 ? Array.from(fits)[0] : "";
  }
  function ynOutlookReadSenderNow(doc) {
    const d = doc || document;
    if (REFUSED_FOLDERS.includes(folderOf(d))) return null;
    const root = ynOutlookPaneRoot(d);
    if (!root || ynOutlookHasWarning(root)) return null;
    const node = ynOutlookOpenMessageNode(root);
    if (!node) return null;
    const from = ynOutlookOnly(node, FROM_SELECTOR, BODY_SELECTOR);
    const when = ynOutlookOnly(node, DATE_SELECTOR, BODY_SELECTOR);
    if (!from || !when) return null;
    const line2 = ynOutlookLine(from);
    const found = line2.match(ADDRESS_PATTERN);
    const messageDateText = ynOutlookLine(when);
    const messageDate = ynOutlookIsoDate(messageDateText);
    if (!found || !messageDate) return null;
    const senderAddress = found[0];
    return {
      provider: "outlook",
      node,
      senderAddress,
      senderDomain: ynInboxDomainOf(senderAddress),
      senderName: line2.slice(0, found.index).replace(/[<\s]+$/, "").trim(),
      messageDate,
      messageDateText
    };
  }
  function ynOutlookReadSubjectAndBodyNow(doc, senderResult) {
    const d = doc || document;
    if (!senderResult || !senderResult.node) return null;
    if (REFUSED_FOLDERS.includes(folderOf(d))) return null;
    const root = ynOutlookPaneRoot(d);
    if (!root || ynOutlookHasWarning(root)) return null;
    const current = ynOutlookOpenMessageNode(root);
    if (!current || current !== senderResult.node) return null;
    const bodies = current.querySelectorAll(BODY_SELECTOR);
    if (bodies.length !== 1) return null;
    return { subject: subjectOf(d, root, current), body: ynOutlookBodyText(bodies[0]) };
  }
  function subjectOf(doc, root, node) {
    const marker = node.querySelector(SUBJECT_SELECTOR);
    const id = marker && marker.getAttribute("aria-labelledby");
    const heading = id ? doc.getElementById(id.split(/\s+/)[0]) : null;
    if (!heading || !root.contains(heading)) return "";
    return ynOutlookLine(heading) || String(heading.getAttribute("title") || "").replace(/\s+/g, " ").trim();
  }
  function ynOutlookReadOpenMessageNow(doc) {
    const sender = ynOutlookReadSenderNow(doc);
    if (!sender) return null;
    const content = ynOutlookReadSubjectAndBodyNow(doc, sender);
    if (!content) return null;
    return {
      provider: "outlook",
      senderAddress: sender.senderAddress,
      senderDomain: sender.senderDomain,
      senderName: sender.senderName,
      messageDate: sender.messageDate,
      subject: content.subject,
      body: content.body
    };
  }

  // extension/src/inbox/outlook_reader/index.js
  var YN_OUTLOOK_STRUCTURE_UNVERIFIED = true;
  function ynOutlookReadOpenMessage(doc) {
    if (YN_OUTLOOK_STRUCTURE_UNVERIFIED) {
      return { unread: true, reasonCode: "outlook_structure_unverified" };
    }
    return ynOutlookReadOpenMessageNow(doc);
  }
  function ynOutlookReadSender(doc) {
    return YN_OUTLOOK_STRUCTURE_UNVERIFIED ? null : ynOutlookReadSenderNow(doc);
  }
  function ynOutlookReadSubjectAndBody(doc, senderResult) {
    return YN_OUTLOOK_STRUCTURE_UNVERIFIED ? null : ynOutlookReadSubjectAndBodyNow(doc, senderResult);
  }
  globalThis.YN_OUTLOOK_STRUCTURE_UNVERIFIED = YN_OUTLOOK_STRUCTURE_UNVERIFIED;
  globalThis.ynOutlookReadOpenMessage = ynOutlookReadOpenMessage;
  globalThis.ynOutlookReadSender = ynOutlookReadSender;
  globalThis.ynOutlookReadSubjectAndBody = ynOutlookReadSubjectAndBody;
  globalThis.ynOutlookCreatePipeline = ynOutlookCreatePipeline;
  globalThis.ynOutlookSyncEntry = ynOutlookSyncEntry;
  if (!YN_OUTLOOK_STRUCTURE_UNVERIFIED && typeof document !== "undefined") {
    globalThis.ynOutlookEntry = ynOutlookStartEntry({
      doc: document,
      readSender: ynOutlookReadSender,
      readSubjectAndBody: ynOutlookReadSubjectAndBody
    });
  }
})();
if (typeof window !== "undefined") {
  window.YN_OUTLOOK_STRUCTURE_UNVERIFIED = globalThis.YN_OUTLOOK_STRUCTURE_UNVERIFIED;
  window.ynOutlookReadOpenMessage = globalThis.ynOutlookReadOpenMessage;
}
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    YN_OUTLOOK_STRUCTURE_UNVERIFIED: globalThis.YN_OUTLOOK_STRUCTURE_UNVERIFIED,
    ynOutlookReadOpenMessage: globalThis.ynOutlookReadOpenMessage,
  };
}
