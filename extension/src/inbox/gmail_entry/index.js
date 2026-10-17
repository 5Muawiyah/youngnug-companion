// inbox/gmail_entry.js: the Gmail content script itself. Registered
// at RUNTIME by extension/src/ui/background/msg_inbox.js via
// chrome.scripting.registerContentScripts once the student turns the
// "Track from my inbox" switch on, and unregistered the moment they turn
// it off — never listed in the manifest's own `content_scripts`.
//
// Pipeline, in order, matching the read-only-what-you-need rule:
//   1. read the sender ONLY (ynGmailReadSender) — no subject, no body yet.
//   2. ask the background worker for the student's own application list
//      (cached in chrome.storage.session, refreshed from GET /api/applications,
//      cleared on sign-out — see msg_inbox.js's INBOX_GET_APPS).
//   3. narrow to candidate applications: an application whose OWN advert
//      host shares a registrable domain with the sender (a direct
//      employer-domain match), or — when the sender is on the platform
//      list (sender_rule.js) — every application, since a platform sender
//      could be writing on behalf of any of them and only the message's
//      OWN text can say which (the "AND the message names the employer"
//      requirement). A sender that is neither (a personal, unrelated, or
//      unrecognised one) means subject and body are NEVER read.
//   4. only then read subject + body (ynGmailReadSubjectAndBody), classify
//      (classify.js) and run the verified-sender rule (sender_rule.js) per
//      candidate application, name-matching the employer in the text.
//   5. a known application: send ONLY the verdict — {application_id, class,
//      sender_domain, message_date, reason_code}, and the one day and time
//      an interview or assessment states — to the background worker
//      (INBOX_VERDICT). No email text crosses that boundary.
//   6. a platform sender whose confirmation names no application the
//      student holds: read the employer, title and the site's job id
//      (ynInboxExtract) and, only when both an employer and a title were read,
//      send ONE sync entry (YN_SYNC, origin "email") carrying exactly the
//      fields the contract lets leave the browser. The server matches it
//      (an Apply-click row is matched and never duplicated) and answers
//      added, moved, matched or suggested; an add and a move come back with a
//      token the card's Undo takes back, a suggestion becomes the card's
//      "Add to tracker?". Two suggestions are the exception, because an Add
//      cannot land for them even when asked again: the job is already
//      tracked, or two tracked applications match it. Those become a line
//      that says so, with no Add.
//   7. paint the ONE overlay (common/overlay_box.js) with the result.
//
// Runs on a light poll (Gmail's own DOM has no single settle event this
// reader can wait on) rather than a MutationObserver on the whole message
// pane: an obvious pattern in a codebase this size, and Gmail's own
// message pane rewrites large swaths of the DOM on almost every internal
// state change, which would fire a MutationObserver constantly for no
// benefit over a slow poll on a page that only opens a handful of
// messages a session.
const YN_INBOX_POLL_MS = 1500;
let ynInboxLastSignature = "";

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

// The tracker's own stage names (the server's pipeline stages): the server
// refuses any other word with 422 and nothing moves, while the overlay would
// still say it had (seen 26 September with "Online Assessment" and
// "Rejected"). tests/test_extension_inbox_stage_names.py reads these two maps
// and refuses a name the server would.
function ynInboxReasonFor(klass) {
  const reasonMap = {
    application_received: "applied",
    assessment_invite: "online_test",
    interview_invite: "interview",
    offer: "offer",
    rejection: "rejected",
  };
  return reasonMap[klass];
}

function ynInboxStageFor(klass) {
  const stageMap = {
    application_received: "Applied",
    assessment_invite: "Assessment Centre",
    interview_invite: "Interview",
    offer: "Offer",
    rejection: "Declined",
  };
  return stageMap[klass];
}

async function ynInboxHandleOpenMessage() {
  const senderRead = ynGmailReadSender(document);
  if (!senderRead) return;
  const signature = `${senderRead.senderAddress}|${senderRead.messageDate}`;
  if (signature === ynInboxLastSignature) return; // already handled this open message
  ynInboxLastSignature = signature;

  let apps = [];
  try {
    const r = await chrome.runtime.sendMessage({ type: "INBOX_GET_APPS" });
    apps = (r && r.ok && Array.isArray(r.applications)) ? r.applications : [];
  } catch {
    return; // worker unreachable — never act without the application list
  }

  const employerDomainMatches = apps.filter((a) =>
    ynInboxSameRegistrableDomain(senderRead.senderDomain, ynInboxHostOf(a.job_url)),
  );
  const isPlatform = ynInboxIsPlatformSender(senderRead.senderDomain);
  const candidates = employerDomainMatches.length ? employerDomainMatches : isPlatform ? apps : [];
  if (!candidates.length && !isPlatform) return; // sender matches none of the student's own applications

  const content = ynGmailReadSubjectAndBody(document, senderRead);
  if (!content) return; // message changed under us, or a banner appeared — stop, do not guess

  const verdict = ynInboxClassify(content.body, content.subject);
  if (verdict.class === "other") return; // nothing to do — the density rule

  const extracted = ynInboxExtract({
    senderDomain: senderRead.senderDomain,
    subject: content.subject,
    body: content.body,
    links: ynGmailReadLinks(document, senderRead),
    messageDate: senderRead.messageDate,
    klass: verdict.class,
  });

  const named = candidates.filter((a) => ynInboxEmployerNamed(`${content.subject} ${content.body}`, a.employer));
  const matched = named.length ? named : employerDomainMatches;
  if (matched.length) {
    const results = matched.map((app) => {
      const rule = ynInboxVerifiedSender({
        senderAddressOrHost: senderRead.senderAddress,
        employerHost: ynInboxHostOf(app.job_url),
        employerNamed: named.includes(app),
      });
      return { app, rule, verdict };
    });
    await ynInboxReportAndRender(results, extracted);
    return;
  }
  // A platform sender that names no application the student holds: the add
  // path. Nothing at all unless an employer, a title and the message's day were
  // read: the date header's own text, with its time of day, never leaves.
  if (isPlatform && extracted.complete && extracted.messageDay) await ynInboxSyncUnknown(senderRead, verdict, extracted);
}

/** The one sync entry: exactly the fields the contract lets leave the
 * browser (employer, title, message date, the sender's bare domain, the class,
 * and where known the site, its job id and the stated date and kind). */
function ynInboxSyncEntry(senderRead, verdict, x, confirmed) {
  const entry = {
    employer: x.employer,
    title: x.title,
    message_date: x.messageDay,
    sender_domain: senderRead.senderDomain,
    klass: verdict.class,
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
      readAt: new Date().toISOString(),
      entries: [entry],
    });
    return resp && resp.ok && Array.isArray(resp.results) ? resp.results[0] || null : null;
  } catch {
    return null; // the worker did not answer: nothing was recorded, nothing is painted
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
    dateKind: x.statedKind,
  };
}

// The route's two suggestions that no Add can turn into a row, confirmed or not:
// with two matching applications it answers before it reaches the add, and with
// the job already held the add finds it taken. They paint a line saying where to
// look, and no Add button.
const YN_INBOX_NOTE_REASONS = ["already_tracked", "two_candidates"];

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
      },
    });
  }
  if ((added.length || addSuggestions.length || notes.length) && typeof ynRenderInboxOverlay === "function") {
    ynRenderInboxOverlay({ automatic: [], suggestions: [], added, addSuggestions, notes });
  }
}

/** report to the background worker (automatic moves only — a
 * suggestion or a multi-match choice is never posted until the student
 * acts), then paint the one overlay. The date an interview or assessment
 * states rides the move as evidence.date and date_kind, which the server keeps
 * as an unconfirmed date. The message date is the ISO day the header names, as
 * the sync entry sends it, so Gmail's time of day never leaves the browser. */
async function ynInboxReportAndRender(results, extracted) {
  const x = extracted || {};
  const automatic = results.filter((r) => r.rule.verdict === "automatic");
  const posted = [];
  for (const r of automatic) {
    const evidence = {
      sender_domain: r.rule.matchedDomain,
      message_date: x.messageDay || "",
      class: r.verdict.class,
      reason_code: r.rule.reasonCode,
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
        evidence,
      });
      posted.push({ ...r, eventId: resp && resp.eventId, date: x.statedDate, dateKind: x.statedKind });
    } catch {
      /* the worker report failed — do not paint a move that was never
       * recorded; the message stays unhandled and is retried on the next
       * poll's changed-signature check finding it still open */
    }
  }
  const suggestions = results
    .filter((r) => r.rule.verdict === "suggestion")
    .map((r) => ({ ...r, date: x.statedDate, dateKind: x.statedKind }));
  if (typeof ynRenderInboxOverlay === "function") {
    ynRenderInboxOverlay({ automatic: posted, suggestions });
  }
}

if (typeof document !== "undefined") {
  setInterval(() => {
    void ynInboxHandleOpenMessage();
  }, YN_INBOX_POLL_MS);
}
