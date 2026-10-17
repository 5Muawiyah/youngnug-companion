// What may leave the browser from an email, and nothing else: the employer, the
// job title, the day of the message (ISO), the sender's bare domain, the class
// of message, and, when the email names the site or links to the advert or
// states a date, the site, the site's job id and the date and kind it states. The
// background worker applies the same allowlist again at the end of the road
// (sync_entries.js); this builder exists so the content script never has a
// subject, a body, an address or a display name in hand when it builds the
// message at all.

const CAPS = Object.freeze({
  employer: 300,
  title: 300,
  message_date: 120,
  sender_domain: 253,
  klass: 32,
  site: 40,
  site_job_id: 120,
  stage_date: 120,
  stage_kind: 24,
});
const CLASSES = Object.freeze([
  "application_received",
  "rejection",
  "interview_invite",
  "assessment_invite",
  "offer",
  "other",
]);
const DOMAIN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;
const SITE = /^[a-z][a-z0-9_-]{0,39}$/;

// What ynInboxExtract answers (inbox/sender_rule.js, the shared inbox code):
//   {employer, title, site, siteJobId, messageDay, statedDate, statedKind, complete}
// `complete` is true only when both an employer and a title were read. These are the
// only keys this entry knows. A result with any other key, or one that is not
// complete, gives no facts: an extractor that has changed shape is not guessed at,
// and the add road stays shut until this file is updated to match it.
const RESULT_KEYS = Object.freeze([
  "employer",
  "title",
  "site",
  "siteJobId",
  "messageDay",
  "statedDate",
  "statedKind",
  "complete",
]);

function line(value, cap) {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/ {2,}/g, " ")
    .trim()
    .slice(0, cap)
    .trim();
}

/** One email entry for the sync message, or null when the employer, title,
 * date, sender domain or class is missing or not one the server takes. Only the
 * keys named in CAPS can appear in the result, whatever `facts` carries. */
export function ynOutlookSyncEntry(facts) {
  const f = facts && typeof facts === "object" ? facts : {};
  const out = {
    employer: line(f.employer, CAPS.employer),
    title: line(f.title, CAPS.title),
    message_date: line(f.messageDate, CAPS.message_date),
    sender_domain: line(f.senderDomain, CAPS.sender_domain).toLowerCase(),
    klass: line(f.klass, CAPS.klass),
  };
  if (!out.employer || !out.title || !out.message_date) return null;
  if (!DOMAIN.test(out.sender_domain) || !CLASSES.includes(out.klass)) return null;
  for (const [from, to] of [
    ["site", "site"],
    ["siteJobId", "site_job_id"],
    ["stageDate", "stage_date"],
    ["stageKind", "stage_kind"],
  ]) {
    const v = line(f[from], CAPS[to]);
    if (v && (to !== "site" || SITE.test(v))) out[to] = v;
  }
  return out;
}

/** The facts in the shared extractor's answer, or null when it is not an answer this
 * entry knows: not an object, a key outside RESULT_KEYS, not complete, no employer or
 * title, or an optional fact that is not text. Optional facts the extractor did not
 * read come back as "". */
export function ynOutlookJobFacts(result) {
  if (!result || typeof result !== "object" || Array.isArray(result)) return null;
  if (Object.keys(result).some((k) => !RESULT_KEYS.includes(k))) return null;
  if (result.complete !== true) return null;
  const facts = {};
  for (const key of RESULT_KEYS) {
    if (key === "complete") continue;
    const v = result[key];
    if (v !== undefined && v !== null && typeof v !== "string") return null;
    facts[key] = v == null ? "" : v;
  }
  if (!facts.employer.trim() || !facts.title.trim()) return null;
  return facts;
}

/** The message the content script sends to the background worker. */
export function ynOutlookSyncMessage(entries, readAt) {
  return { type: "YN_SYNC", origin: "email", site: null, readAt, entries };
}
