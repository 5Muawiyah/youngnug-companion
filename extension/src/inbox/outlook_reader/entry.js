// The Outlook content script's pipeline, in the order the Gmail one runs it and
// with the same rule at every step: read the least that decides.
//   1. read the sender and date of the open message only (no subject, no body).
//   2. ask the background worker for the student's own application list.
//   3. narrow to candidate applications: one whose advert host shares a
//      registrable domain with the sender, or, from a platform sender, every
//      application (only the message's own text can say which). No candidate
//      means the subject and body are never read.
//   4. read the subject and body, classify, and run the verified-sender rule
//      per candidate, naming the employer in the text.
//   5. send ONLY the verdict (application, stage, reason, sender domain, date,
//      class, reason code) to the background worker. No email text crosses.
//   6. paint the one overlay: an automatic move, a suggestion, or nothing.
//
// An application the student does not have yet follows a second road that
// stays shut until the shared inbox code can both pull an employer and a job
// title out of a platform's confirmation (ynInboxExtract) and show the student
// the recorded add with its Undo (ynRenderInboxOverlay, whose `added` rows are
// that card): without both names, no add is ever sent. When both exist, only a
// confirmation from a platform sender goes, as a sync entry carrying the
// employer, title, day, sender domain and class (and the site, its job id and a
// stated date when the extractor read them) and nothing else. The answer is read as
// the Gmail script reads it: an add or a move with an undo token paints the card,
// and anything else (a suggestion, a refusal, no answer) paints nothing, because a
// card whose Add cannot land is not offered.
//
// ynInboxClassify, ynInboxVerifiedSender, ynInboxIsPlatformSender,
// ynInboxSameRegistrableDomain, ynInboxRegistrableDomain, ynInboxExtract and
// ynRenderInboxOverlay are globals of the other inbox files, bare references by
// design.

import { ynOutlookJobFacts, ynOutlookSyncEntry, ynOutlookSyncMessage } from "./sync_entry.js";

const POLL_MS = 1500;

// The posted reason and the tracker's own stage names (the server's
// PIPELINE_STAGES): the server refuses any other word and nothing moves, while
// the overlay would still say it had. A test reads this map and refuses a name
// the server would.
const reasonMap = {
  application_received: "applied",
  assessment_invite: "online_test",
  interview_invite: "interview",
  offer: "offer",
  rejection: "rejected",
};
const stageMap = {
  application_received: "Applied",
  assessment_invite: "Assessment Centre",
  interview_invite: "Interview",
  offer: "Offer",
  rejection: "Declined",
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

/** True when the shared inbox code has both halves of the add road: the extractor and the
 * overlay that paints an `added` row. The extractor is the marker for the pair, because the
 * overlay's `added` rows arrive with it and an add that cannot be shown with its Undo is
 * never sent. Looked up at the time of use, so a script that loads later still counts. */
function addRoadIsThere() {
  return typeof ynInboxExtract === "function" && typeof ynRenderInboxOverlay === "function";
}

/** The pipeline over one document. `readSender` and `readSubjectAndBody` are the
 * reader's gated phases (they answer null while the structure is unverified). */
export function ynOutlookCreatePipeline({ doc, readSender, readSubjectAndBody }) {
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
            reason_code: r.rule.reasonCode,
          },
        });
        posted.push({ ...r, eventId: resp && resp.eventId });
      } catch {
        /* the report failed: paint no move that was never recorded; the message
         * is read again on a later poll */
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
      // The Outlook reader reads no links, so the extractor has none to take a site job id from.
      job = ynOutlookJobFacts(
        ynInboxExtract({
          senderDomain: senderRead.senderDomain,
          subject: content.subject,
          body: content.body,
          links: [],
          messageDate: senderRead.messageDate,
          klass: verdict.class,
        }),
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
      klass: verdict.class,
    });
    if (!entry) return;
    let answer = null;
    try {
      answer = await chrome.runtime.sendMessage(ynOutlookSyncMessage([entry], new Date().toISOString()));
    } catch {
      return; // the worker did not answer: nothing was recorded, nothing is painted
    }
    const r = answer && answer.ok && Array.isArray(answer.results) ? answer.results[0] || null : null;
    if (!r || (r.result !== "added" && r.result !== "moved") || !r.undoToken) return;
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
          dateKind: job.statedKind,
        },
      ],
      addSuggestions: [],
    });
  }

  async function handleOpenMessage() {
    const senderRead = readSender(doc);
    if (!senderRead) return;
    const signature = `${senderRead.senderAddress}|${senderRead.messageDate}`;
    if (signature === lastSignature) return; // this open message was already handled
    lastSignature = signature;

    let apps = [];
    try {
      const r = await chrome.runtime.sendMessage({ type: "INBOX_GET_APPS" });
      apps = r && r.ok && Array.isArray(r.applications) ? r.applications : [];
    } catch {
      return; // worker unreachable: never act without the application list
    }
    const employerDomainMatches = apps.filter((a) =>
      ynInboxSameRegistrableDomain(senderRead.senderDomain, hostOf(a.job_url)),
    );
    const isPlatform = ynInboxIsPlatformSender(senderRead.senderDomain);
    const candidates = employerDomainMatches.length ? employerDomainMatches : isPlatform ? apps : [];
    const mayAdd = isPlatform && addRoadIsThere();
    if (!candidates.length && !mayAdd) return; // the sender matches none of the student's applications

    const content = readSubjectAndBody(doc, senderRead);
    if (!content) return; // the message changed under us, or a banner appeared: stop, do not guess
    const verdict = ynInboxClassify(content.body, content.subject);
    if (verdict.class === "other") return;

    const text = `${content.subject} ${content.body}`;
    const named = candidates.filter((a) => employerNamed(text, a.employer));
    const matched = named.length ? named : employerDomainMatches;
    if (!matched.length) {
      if (mayAdd) await addUnknown(senderRead, content, verdict);
      return; // a platform sender that names no known employer: nothing to show
    }
    const results = matched.map((app) => {
      const rule = ynInboxVerifiedSender({
        senderAddressOrHost: senderRead.senderAddress,
        employerHost: hostOf(app.job_url),
        employerNamed: named.includes(app),
      });
      return { app, rule, verdict };
    });
    await report(results, senderRead);
  }

  return { handleOpenMessage };
}

/** Start the poll. Outlook rewrites large parts of its page on almost every
 * internal change and has no single settle event to wait on, so the open
 * message is checked on a slow timer rather than on every mutation. */
export function ynOutlookStartEntry(deps) {
  const pipeline = ynOutlookCreatePipeline(deps);
  const timer = setInterval(() => {
    void pipeline.handleOpenMessage();
  }, POLL_MS);
  return { pipeline, stop: () => clearInterval(timer) };
}
