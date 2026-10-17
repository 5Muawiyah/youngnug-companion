// background.js — YN_SYNC, the one message every reader posts through:
//
//   YN_SYNC {origin, site, readAt, entries}
//       origin "site_page" (a site's applications page, read by the daily
//       read or by the student opening the page) or "email" (an inbox
//       reader); site a registry site id (required for a page, else a site
//       id or null); readAt when the read happened (an ISO date-time);
//       entries what the reader found (sync_entries.js says which fields of
//       an entry leave the browser).
//   Posts POST /api/applications/sync and answers {ok, results: [{index,
//   result, applicationId, stage, undoToken, label, reason}]}, one per
//   entry in the order given. result is matched, added, moved, unmapped,
//   skipped, suggested or refused; undoToken is set for an add or a move and
//   is what YN_UNDO takes back.
//
// The server takes at most 200 entries a call, so a longer list goes in
// calls of 200 and the answers are joined, indexes made the caller's own. An
// email entry that lacks something the server requires is refused here
// (result refused, reason invalid) rather than sent, since the server
// would refuse the whole call for it.
import { ynSyncCleanEntry } from "./sync_entries.js";

const YN_SYNC_BATCH = 200;
const YN_SYNC_SITE = /^[a-z][a-z0-9_-]{0,39}$/;

function ynSyncFailure(e, results) {
  const out = { ok: false, error: String(e && e.message ? e.message : e) };
  if (results && results.length) out.results = results;
  return out;
}

/** The server's snake_case result, as the extension names it. */
function ynSyncResult(r, index) {
  return {
    index,
    result: r.result,
    applicationId: r.application_id == null ? null : r.application_id,
    stage: r.stage == null ? null : r.stage,
    undoToken: r.undo_token == null ? null : r.undo_token,
    label: r.label == null ? null : r.label,
    reason: r.reason == null ? null : r.reason,
  };
}

function ynSyncRefused(index) {
  return ynSyncResult({ result: "refused", reason: "invalid" }, index);
}

async function ynSync(msg) {
  const origin = msg.origin;
  if (origin !== "site_page" && origin !== "email") return { ok: false, error: "bad origin" };
  const site = msg.site == null ? null : msg.site;
  if (site !== null && (typeof site !== "string" || !YN_SYNC_SITE.test(site))) {
    return { ok: false, error: "bad site" };
  }
  if (origin === "site_page" && !(site && ynSiteById(site))) {
    return { ok: false, error: "bad site" };
  }
  const readAt = new Date(msg.readAt);
  if (typeof msg.readAt !== "string" || Number.isNaN(readAt.getTime())) {
    return { ok: false, error: "bad readAt" };
  }
  if (!Array.isArray(msg.entries)) return { ok: false, error: "bad entries" };

  // Only clean entries are sent; `slots` remembers where each one sat.
  const slots = [];
  const clean = [];
  const results = [];
  msg.entries.forEach((entry, index) => {
    const c = ynSyncCleanEntry(origin, entry);
    if (c) {
      slots.push(index);
      clean.push(c);
    } else {
      results.push(ynSyncRefused(index));
    }
  });

  for (let at = 0; at < clean.length; at += YN_SYNC_BATCH) {
    try {
      const r = await ynApi("/api/applications/sync", {
        method: "POST",
        body: JSON.stringify({
          origin,
          site,
          read_at: readAt.toISOString(),
          entries: clean.slice(at, at + YN_SYNC_BATCH),
        }),
      });
      const data = await r.json();
      const answered = Array.isArray(data && data.results) ? data.results : [];
      for (const item of answered) {
        const slot = slots[at + Number(item.index)];
        if (slot !== undefined) results.push(ynSyncResult(item, slot));
      }
    } catch (e) {
      return ynSyncFailure(e, results.sort((a, b) => a.index - b.index));
    }
  }
  return { ok: true, results: results.sort((a, b) => a.index - b.index) };
}

async function ynHandleSyncMessages(msg, sender) {
  switch (msg.type) {
    case "YN_SYNC":
      return ynSync(msg);
    default:
      return undefined;
  }
}

export { ynHandleSyncMessages };
