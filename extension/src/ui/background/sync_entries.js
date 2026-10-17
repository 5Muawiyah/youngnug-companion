// background.js — what may leave the browser in a sync entry, and nothing
// else. The sync message is the one road from every reader (a site's
// applications page, the inbox readers) to the server, so the allowlist
// lives here, at the end of that road: a field not named below is dropped
// whatever the reader handed over, so no page text or email text can ride
// along by accident.
//
// A page entry may carry the site's job id, the advert's url, title,
// employer, location, the applied date as the page words it, and the status
// label as the page words it. An email entry carries the employer, the job
// title, the message date, the sender's bare domain and the class of
// message, and may carry the site, the site's job id and the date and kind a
// stage states, and `confirmed` (the boolean true and nothing else) when the
// student pressed Add on an "Add to tracker?" card. Those are the caps the
// server enforces; a text value over its cap is cut here so one long label
// cannot sink a whole batch.

const YN_SYNC_PAGE_FIELDS = {
  site_job_id: 120,
  url: 2000,
  title: 300,
  employer: 300,
  location: 300,
  applied_on: 120,
  status_raw: 120,
};

const YN_SYNC_EMAIL_FIELDS = {
  employer: 300,
  title: 300,
  message_date: 120,
  sender_domain: 253,
  klass: 32,
  site: 40,
  site_job_id: 120,
  stage_date: 120,
  stage_kind: 24,
};

const YN_SYNC_EMAIL_REQUIRED = ["employer", "title", "message_date", "sender_domain", "klass"];
const YN_SYNC_EMAIL_CLASSES = [
  "application_received",
  "rejection",
  "interview_invite",
  "assessment_invite",
  "offer",
  "other",
];
const YN_SYNC_DOMAIN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;

/** One line of text: control characters and runs of space become one space. */
function ynSyncLine(value) {
  if (typeof value === "number" && Number.isFinite(value)) value = String(value);
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/ {2,}/g, " ")
    .trim();
}

function ynSyncUrl(value) {
  if (typeof value !== "string") return "";
  const v = value.trim();
  if (!/^https?:\/\/[^\s/]/i.test(v) || /\s/.test(v)) return "";
  return v;
}

/** The clean form of one entry, or null when an email entry lacks something
 * the server requires (it would refuse the whole call). A page entry always
 * comes back, possibly with no fields: the server answers it entry by entry. */
function ynSyncCleanEntry(origin, entry) {
  const email = origin === "email";
  const fields = email ? YN_SYNC_EMAIL_FIELDS : YN_SYNC_PAGE_FIELDS;
  const out = {};
  if (entry && typeof entry === "object" && !Array.isArray(entry)) {
    for (const [key, cap] of Object.entries(fields)) {
      const text = key === "url" ? ynSyncUrl(entry[key]) : ynSyncLine(entry[key]);
      if (!text || (key === "url" && text.length > cap)) continue;
      out[key] = key === "url" ? text : text.slice(0, cap).trim();
    }
  }
  if (!email) return out;
  if (entry && entry.confirmed === true) out.confirmed = true;
  if (out.sender_domain) out.sender_domain = out.sender_domain.toLowerCase();
  for (const key of YN_SYNC_EMAIL_REQUIRED) if (!out[key]) return null;
  if (!YN_SYNC_DOMAIN.test(out.sender_domain)) return null;
  if (!YN_SYNC_EMAIL_CLASSES.includes(out.klass)) return null;
  return out;
}

export {
  YN_SYNC_PAGE_FIELDS,
  YN_SYNC_EMAIL_FIELDS,
  YN_SYNC_EMAIL_REQUIRED,
  YN_SYNC_EMAIL_CLASSES,
  ynSyncLine,
  ynSyncCleanEntry,
};
