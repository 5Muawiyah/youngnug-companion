// background.js — the inbox message group: INBOX_GET_APPS (the
// reader's own application list, cached in chrome.storage.session),
// INBOX_VERDICT (post one observed move to the tracker),
// INBOX_UNDO (reverse one), INBOX_ENABLE / INBOX_DISABLE (the popup's
// "Track from my inbox" switch — the optional-permission request itself
// runs in the popup, a user gesture; this only does the runtime
// registration once granted). See dispatch.js for how handle() tries each
// message group in turn.
//
// The Gmail/Outlook readers never call the YoungNug API directly (same
// reasoning msg_assessment.js's own header gives for the coach): running
// them through the worker keeps every network call under the extension's
// OWN host permissions, and — the reason that matters most here — makes
// this the ONE place a verdict becomes a network request, so "one request
// per verdict, no email text in the body" (its own test) is provable by
// reading this file alone.

const YN_INBOX_APPS_KEY = "inbox_apps_cache";
const YN_INBOX_APPS_TTL_MS = 15 * 60 * 1000; // refreshed at most every 15 minutes per tab poll

const YN_INBOX_SCRIPT_ID = "yn-inbox-gmail";
const YN_INBOX_GMAIL_MATCHES = ["https://mail.google.com/*"];
// The full inbox pipeline's own shipped files, in dependency order — every
// one of these must already be listed in extension/src/entries.json so
// scripts/build_extension.py produces them; registerContentScripts injects
// the built files by their SHIPPED path, never the src/ source.
const YN_INBOX_GMAIL_FILES = [
  "common/api.js",
  "inbox/common.js",
  "inbox/sender_rule.js",
  "inbox/classify.js",
  "inbox/gmail_reader.js",
  "common/yn_theme.js",
  "common/overlay_box.js",
  "inbox/overlay.js",
  "inbox/gmail_entry.js",
];

async function ynInboxGetAppsCached() {
  const cached = (await chrome.storage.session.get({ [YN_INBOX_APPS_KEY]: null }))[YN_INBOX_APPS_KEY];
  if (cached && Date.now() - cached.at < YN_INBOX_APPS_TTL_MS) {
    return cached.applications;
  }
  const r = await ynApi("/api/applications");
  const data = await r.json();
  const applications = (data.applications || []).map((a) => ({
    id: a.id,
    employer: a.employer,
    job_url: a.job_url,
  }));
  await chrome.storage.session.set({ [YN_INBOX_APPS_KEY]: { applications, at: Date.now() } });
  return applications;
}

/** Cleared on a fresh SET_TOKEN (msg_auth.js) — the closest thing this
 * extension has to "sign-out": there is no separate disconnect control
 * today, only reconnecting with a (possibly different) token, and a stale
 * application list from a PREVIOUS account must never be read as if it
 * belonged to whoever is connected now. */
async function ynInboxClearAppsCache() {
  await chrome.storage.session.remove(YN_INBOX_APPS_KEY);
}

async function ynInboxRegisterGmail() {
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [YN_INBOX_SCRIPT_ID] });
  if (existing.length) return;
  await chrome.scripting.registerContentScripts([
    {
      id: YN_INBOX_SCRIPT_ID,
      matches: YN_INBOX_GMAIL_MATCHES,
      js: YN_INBOX_GMAIL_FILES,
      runAt: "document_idle",
      persistAcrossSessions: true,
    },
  ]);
}

async function ynInboxUnregisterGmail() {
  try {
    await chrome.scripting.unregisterContentScripts({ ids: [YN_INBOX_SCRIPT_ID] });
  } catch {
    /* nothing registered — fine */
  }
}

// Outlook's own switch (Settings, #track-outlook), same shape as
// Gmail's above. outlook_reader.js's own YN_OUTLOOK_STRUCTURE_UNVERIFIED
// flag stays true (see its own file header) — this only wires the SWITCH
// (permission -> registration), which is all the switch needs; it does not
// itself prove the reader's live structure the way the other observers' live checks did.
const YN_INBOX_OUTLOOK_SCRIPT_ID = "yn-inbox-outlook";
const YN_INBOX_OUTLOOK_MATCHES = [
  "https://outlook.live.com/*",
  "https://outlook.office.com/*",
  "https://outlook.office365.com/*",
];
const YN_INBOX_OUTLOOK_FILES = [
  "common/api.js",
  "inbox/common.js",
  "inbox/sender_rule.js",
  "inbox/classify.js",
  "inbox/outlook_reader.js",
  "common/yn_theme.js",
  "common/overlay_box.js",
  "inbox/overlay.js",
];

async function ynInboxRegisterOutlook() {
  const existing = await chrome.scripting.getRegisteredContentScripts({
    ids: [YN_INBOX_OUTLOOK_SCRIPT_ID],
  });
  if (existing.length) return;
  await chrome.scripting.registerContentScripts([
    {
      id: YN_INBOX_OUTLOOK_SCRIPT_ID,
      matches: YN_INBOX_OUTLOOK_MATCHES,
      js: YN_INBOX_OUTLOOK_FILES,
      runAt: "document_idle",
      persistAcrossSessions: true,
    },
  ]);
}

async function ynInboxUnregisterOutlook() {
  try {
    await chrome.scripting.unregisterContentScripts({ ids: [YN_INBOX_OUTLOOK_SCRIPT_ID] });
  } catch {
    /* nothing registered — fine */
  }
}

// What a verdict's evidence may carry, and nothing else of the message: the
// sender's bare domain, the message's own day (ISO), the class, the rule's
// reason code, and the day (with its London time when one is stated) an
// interview or assessment names, with its kind. A value that is empty or does
// not fit its key's shape is dropped and the rest of the verdict still goes;
// any other key is dropped. The lists are restated here rather than imported,
// because the payload harnesses run this file alone; a test holds each to the
// list it restates (the server's classes and date kinds, the rule's codes).
const YN_INBOX_EVIDENCE_CLASSES = [
  "application_received",
  "rejection",
  "interview_invite",
  "assessment_invite",
  "offer",
  "other",
];
const YN_INBOX_EVIDENCE_REASON_CODES = [
  "employer_own_domain",
  "platform_sender",
  "name_only",
  "domain_only",
  "no_match",
];
const YN_INBOX_EVIDENCE_DATE_KINDS = ["assessment", "interview", "offer_reply"];
const YN_INBOX_EVIDENCE_DOMAIN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;

/** True for a real calendar day written YYYY-MM-DD. */
function ynInboxIsoDay(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const day = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return day.getUTCFullYear() === Number(m[1]) && day.getUTCMonth() === Number(m[2]) - 1 && day.getUTCDate() === Number(m[3]);
}

const YN_INBOX_EVIDENCE_SHAPES = {
  // a bare domain, within the server's 120 characters for an evidence value
  sender_domain: (v) => v.length <= 120 && YN_INBOX_EVIDENCE_DOMAIN.test(v),
  message_date: ynInboxIsoDay,
  class: (v) => YN_INBOX_EVIDENCE_CLASSES.includes(v),
  reason_code: (v) => YN_INBOX_EVIDENCE_REASON_CODES.includes(v),
  // the day, or the day and time with London's offset, as the reader writes it
  date: (v) => ynInboxIsoDay(v.slice(0, 10)) && (v.length === 10 || /^.{10}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/.test(v)),
  date_kind: (v) => YN_INBOX_EVIDENCE_DATE_KINDS.includes(v),
};

/** The evidence as it may leave the browser: the keys above, each only when it fits. */
function ynInboxCleanEvidence(evidence) {
  const out = {};
  if (!evidence || typeof evidence !== "object" || Array.isArray(evidence)) return out;
  for (const [key, fits] of Object.entries(YN_INBOX_EVIDENCE_SHAPES)) {
    const value = evidence[key];
    if (typeof value === "string" && value && fits(value)) out[key] = value;
  }
  return out;
}

async function ynHandleInboxMessages(msg, sender) {
  switch (msg.type) {
    case "INBOX_GET_APPS": {
      try {
        return { ok: true, applications: await ynInboxGetAppsCached() };
      } catch (e) {
        if (String(e && e.message ? e.message : e).includes("HTTP 401")) {
          await ynInboxClearAppsCache();
        }
        return { ok: false, error: String(e && e.message ? e.message : e), applications: [] };
      }
    }
    case "INBOX_VERDICT": {
      const applicationId = Number(msg.applicationId);
      if (!Number.isFinite(applicationId) || applicationId <= 0) {
        return { ok: false, error: "bad applicationId" };
      }
      try {
        const r = await ynApi(`/api/applications/${applicationId}/stage/observed`, {
          method: "POST",
          body: JSON.stringify({
            actor: "inbox",
            to_stage: msg.toStage,
            reason: msg.reason || null,
            evidence: ynInboxCleanEvidence(msg.evidence),
          }),
        });
        const data = await r.json();
        return { ok: true, eventId: data.event_id, changed: data.changed };
      } catch (e) {
        return { ok: false, error: String(e && e.message ? e.message : e) };
      }
    }
    case "INBOX_UNDO": {
      const applicationId = Number(msg.applicationId);
      const eventId = Number(msg.eventId);
      if (!applicationId || !eventId) return { ok: false, error: "bad ids" };
      try {
        await ynApi(`/api/applications/${applicationId}/stage/undo`, {
          method: "POST",
          body: JSON.stringify({ event_id: eventId }),
        });
        return { ok: true };
      } catch (e) {
        return { ok: false, error: String(e && e.message ? e.message : e) };
      }
    }
    case "INBOX_ENABLE": {
      try {
        await ynInboxRegisterGmail();
        return { ok: true };
      } catch (e) {
        return { ok: false, error: String(e && e.message ? e.message : e) };
      }
    }
    case "INBOX_DISABLE": {
      await ynInboxUnregisterGmail();
      await ynInboxClearAppsCache();
      return { ok: true };
    }
    default:
      return undefined;
  }
}

export {
  ynHandleInboxMessages,
  ynInboxClearAppsCache,
  ynInboxRegisterGmail,
  ynInboxUnregisterGmail,
  ynInboxRegisterOutlook,
  ynInboxUnregisterOutlook,
};
