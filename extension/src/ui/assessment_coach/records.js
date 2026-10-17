// ui/assessment_coach/records.js — the two reads every render path needs
// from the method library, over the SAME public routes the site page
// reads: GET /api/assessments (every family's light record) and
// GET /api/assessments/{family} (one family's full record — method, traps,
// examples, drills). Neither call is ever cached here: the library is
// small, GET /api/assessments/{family} already carries its own
// Cache-Control header (set by the server), and re-fetching on
// every render keeps this file with nothing to invalidate.
//
// These reach the API through chrome.runtime.sendMessage to the background
// worker (extension/src/ui/background/msg_assessment.js's
// ASSESSMENT_FAMILIES / ASSESSMENT_FAMILY), not through a direct ynApi()
// fetch from this content script: a content script's own fetch is subject
// to the HOST PAGE's CORS, and the backend's CORS allow-list carries no
// practice site, so a direct fetch here was refused at the preflight on
// every real practice page. The worker's fetch runs under the extension's
// own host permissions instead, exactly like every other read the
// Companion makes (GET_FILL_PLAN, FETCH_FILE, ...).

export async function ynAssessmentFetchFamilies() {
  const resp = await chrome.runtime.sendMessage({ type: "ASSESSMENT_FAMILIES" });
  if (!resp || !resp.ok) {
    throw new Error((resp && resp.error) || "could not load the family list");
  }
  return Array.isArray(resp.families) ? resp.families : [];
}

export async function ynAssessmentFetchFamily(familyId) {
  const resp = await chrome.runtime.sendMessage({
    type: "ASSESSMENT_FAMILY",
    familyId,
  });
  if (!resp || !resp.ok) {
    throw new Error((resp && resp.error) || "could not load this family");
  }
  return resp.family;
}
