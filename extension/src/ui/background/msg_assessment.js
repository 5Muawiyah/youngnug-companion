// background.js — the assessment coach's message group: ASSESSMENT_FAMILIES
// (GET /api/assessments), ASSESSMENT_FAMILY (GET /api/assessments/{family}),
// ASSESSMENT_FALLBACK (POST /api/assessments/fallback).
//
// Added because a content script's own fetch is subject to the HOST PAGE's
// CORS, and the backend's CORS allow-list (the server's configured origins)
// carries no practice site — so the coach's earlier direct
// ynApi("/api/assessments...") calls from extension/src/ui/
// assessment_coach/records.js and fallback_control.js were refused at the
// preflight on every real practice page ("OPTIONS /api/assessments/
// deductive_reasoning 400"), and the panel could never load. Routing the
// same three reads through the worker instead puts them under the
// EXTENSION's own host permissions, exactly like every other read this
// file's sibling msg_*.js modules already make (GET_FILL_PLAN, FETCH_FILE,
// ...). See dispatch.js for how handle() tries each message group in turn.
async function ynHandleAssessmentMessages(msg, sender) {
  switch (msg.type) {
    case "ASSESSMENT_FAMILIES": {
      try {
        const r = await ynApi("/api/assessments");
        const data = await r.json();
        return {
          ok: true,
          families: Array.isArray(data.families) ? data.families : [],
        };
      } catch (e) {
        return { ok: false, error: String(e && e.message ? e.message : e) };
      }
    }
    case "ASSESSMENT_FAMILY": {
      const familyId = String(msg.familyId || "");
      if (!familyId) return { ok: false, error: "familyId required" };
      try {
        const r = await ynApi(`/api/assessments/${encodeURIComponent(familyId)}`);
        return { ok: true, family: await r.json() };
      } catch (e) {
        const text = String(e && e.message ? e.message : e);
        // ynApi throws "...: HTTP 404: unknown family" for an id the
        // library does not carry — reported here as one clean, honest
        // refusal, not the raw HTTP-shaped message a thrown ynApi error
        // otherwise carries.
        if (text.includes("HTTP 404")) return { ok: false, error: "no such family" };
        return { ok: false, error: text };
      }
    }
    case "ASSESSMENT_FALLBACK": {
      try {
        const r = await ynApi("/api/assessments/fallback", {
          method: "POST",
          body: JSON.stringify({
            text: msg.text,
            family_hint: msg.familyHint || null,
          }),
        });
        return { ok: true, ...(await r.json()) };
      } catch (e) {
        return { ok: false, error: String(e && e.message ? e.message : e) };
      }
    }
    default:
      return undefined;
  }
}

export { ynHandleAssessmentMessages };
