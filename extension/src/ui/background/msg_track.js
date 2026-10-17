// background.js — the application-tracking message group. Three messages,
// each the only one of its kind, and the four older names that now lead to
// them:
//
//   YN_TRACK {jobId, method, applied: true}
//       The student's own Apply click, as a tracker row at Applied. Posts
//       POST /api/applications/track and answers {ok, applicationId, stage,
//       created, undoToken}: the token takes exactly that change back.
//   YN_UNDO {tokens}
//       Takes changes back by token (one the track above handed out, or one
//       the daily read's sync did). Posts POST /api/applications/sync/undo
//       and answers {ok, results: [{token, result}]}, result "restored",
//       "removed" or "unknown" (nothing was undone for that token).
//   YN_EVIDENCE {applicationId, site, kind, label, observedAt?}
//       A site's own confirmation or Applied badge, kept as evidence beside
//       the application; it never moves a stage. Posts POST
//       /api/applications/{id}/evidence and answers {ok, applicationId,
//       stage, eventId}.
//
// The sync message (YN_SYNC) is msg_sync.js.
//
// LINKEDIN_TRACK, TRACK_JOB, LINKEDIN_UNDO_TRACK and UNDO_TRACK are aliases
// that build the message above and call the same handler. A track alias is
// the applied track; an undo alias takes the token the track answered with
// (as `undoToken`) and, without one, answers an error rather than declining
// the row by another route.
//
// The method a site files under comes from the site registry (common/
// site_registry.js: extension-<id>, civil_service as extension-civilservice),
// so a site added there needs nothing here.

const YN_EVIDENCE_KINDS = ["confirmation", "applied_badge"];
const YN_EVIDENCE_LABEL_MAX = 120;
const YN_UNDO_MAX_TOKENS = 200;
const YN_UNDO_TOKEN_MAX = 128;

function ynFailure(e) {
  return { ok: false, error: String(e && e.message ? e.message : e) };
}

/** A positive whole number from a number or a string of digits, else 0. */
function ynPositiveInt(v) {
  if (typeof v === "number") return Number.isInteger(v) && v > 0 ? v : 0;
  if (typeof v === "string" && /^\d{1,15}$/.test(v)) return Number(v) > 0 ? Number(v) : 0;
  return 0;
}

/** The registry's track methods, one per site. */
function ynKnownMethods() {
  const sites = Array.isArray(globalThis.YN_SITES) ? globalThis.YN_SITES : [];
  return sites.map((s) => ynSiteMethod(s.id));
}

async function ynTrackApplied(msg) {
  const jobId = ynPositiveInt(msg.jobId);
  if (!jobId) return { ok: false, error: "bad jobId" };
  if (msg.applied !== true) return { ok: false, error: "applied must be true" };
  const method = typeof msg.method === "string" ? msg.method : "";
  if (!ynKnownMethods().includes(method)) return { ok: false, error: "bad method" };
  try {
    const r = await ynApi("/api/applications/track", {
      method: "POST",
      body: JSON.stringify({ job_id: jobId, method, applied: true }),
    });
    const data = await r.json();
    // A tracker that did not know `applied` would have saved the job at its
    // first stage and answered without a token: say so rather than report
    // an applied application that does not exist.
    if (!data || typeof data.undo_token !== "string" || !data.undo_token) {
      return { ok: false, error: "the tracker did not confirm the applied state" };
    }
    return {
      ok: true,
      applicationId: data.application_id,
      stage: data.stage,
      created: data.created === true,
      undoToken: data.undo_token,
    };
  } catch (e) {
    return ynFailure(e);
  }
}

async function ynUndoTokens(tokens) {
  if (
    !Array.isArray(tokens) ||
    tokens.length === 0 ||
    tokens.length > YN_UNDO_MAX_TOKENS ||
    tokens.some((t) => typeof t !== "string" || !t || t.length > YN_UNDO_TOKEN_MAX)
  ) {
    return { ok: false, error: "bad tokens" };
  }
  try {
    const r = await ynApi("/api/applications/sync/undo", {
      method: "POST",
      body: JSON.stringify({ tokens }),
    });
    const data = await r.json();
    const results = Array.isArray(data && data.results) ? data.results : [];
    return { ok: true, results: results.map((x) => ({ token: x.token, result: x.result })) };
  } catch (e) {
    return ynFailure(e);
  }
}

async function ynEvidence(msg) {
  const applicationId = ynPositiveInt(msg.applicationId);
  if (!applicationId) return { ok: false, error: "bad applicationId" };
  const site = typeof msg.site === "string" ? msg.site : "";
  if (!/^[a-z][a-z0-9_-]{0,39}$/.test(site)) return { ok: false, error: "bad site" };
  if (!YN_EVIDENCE_KINDS.includes(msg.kind)) return { ok: false, error: "bad kind" };
  const label = String(msg.label == null ? "" : msg.label)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, YN_EVIDENCE_LABEL_MAX)
    .trim();
  if (!label) return { ok: false, error: "bad label" };
  const body = { site, kind: msg.kind, label };
  if (msg.observedAt != null) {
    const when = new Date(msg.observedAt);
    if (Number.isNaN(when.getTime())) return { ok: false, error: "bad observedAt" };
    body.observed_at = when.toISOString();
  }
  try {
    const r = await ynApi(`/api/applications/${applicationId}/evidence`, {
      method: "POST",
      body: JSON.stringify(body),
    });
    const data = await r.json();
    return {
      ok: true,
      applicationId: data.application_id,
      stage: data.stage,
      eventId: data.event_id,
    };
  } catch (e) {
    return ynFailure(e);
  }
}

async function ynHandleTrackMessages(msg, sender) {
  switch (msg.type) {
    case "YN_TRACK":
      return ynTrackApplied(msg);
    case "YN_UNDO":
      return ynUndoTokens(msg.tokens);
    case "YN_EVIDENCE":
      return ynEvidence(msg);
    case "LINKEDIN_TRACK":
      return ynTrackApplied({
        jobId: msg.jobId,
        method: ynSiteMethod("linkedin"),
        applied: true,
      });
    case "TRACK_JOB":
      return ynTrackApplied({ jobId: msg.jobId, method: msg.method, applied: true });
    case "LINKEDIN_UNDO_TRACK":
    case "UNDO_TRACK": {
      if (typeof msg.undoToken !== "string" || !msg.undoToken) {
        return { ok: false, error: "no undo token" };
      }
      return ynUndoTokens([msg.undoToken]);
    }
    default:
      return undefined;
  }
}

export { ynHandleTrackMessages };
