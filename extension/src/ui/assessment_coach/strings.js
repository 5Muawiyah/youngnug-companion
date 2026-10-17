// ui/assessment_coach/strings.js — every fixed ("chrome") string the coach
// panel renders, in one place: the word-budget guard reads this file
// directly rather than scraping template literals out of the render
// functions, and every render function imports its copy from here rather
// than typing a literal inline, so there is exactly one place a string (and
// its word count) can drift from what the guard measured. Record content —
// a family's name, its measures line, its method steps, a worked example, a
// drill — is never a literal here: it always comes from the method library
// over GET /api/assessments[...], not from a copy of its own.

export const YN_COACH_STOP_LINE = "Live assessment: the coach stops here.";
export const YN_COACH_BLOCKED_REASON = "a captcha or sign-in check is on this page";

export const YN_COACH_FAMILY_NOT_STATED = "Family: not stated on this page.";
export const YN_COACH_FAMILY_LIKELY_PREFIX = "Likely family:";

export const YN_COACH_DESK_PREFIX = "On the desk:";
export const YN_COACH_DESK_ITEMS = {
  paper: "Paper",
  pen: "Pen",
  calculator: "A calculator",
  water: "Water",
  quietRoom: "A quiet room",
  notificationsOff: "Notifications off",
};

export const YN_COACH_TIMING_PAGE_PREFIX = "Timing on this page:";
export const YN_COACH_TIMING_LIBRARY_PREFIX = "Library timing:";
export const YN_COACH_TIMING_NOT_STATED = "Timing: not stated on this page.";

export const YN_COACH_REWARDS_FALLBACK = "This page's own instructions say what it rewards.";

export const YN_COACH_METHOD_HEADING = "Method:";
export const YN_COACH_SHOW_EXAMPLE = "Show a worked example";
export const YN_COACH_HIDE_EXAMPLE = "Hide the worked example";
export const YN_COACH_WHY_WRONG_HEADING = "Why each wrong option is wrong:";
export const YN_COACH_DRILLS_TEXT = "Drills";

export const YN_COACH_PASTE_LABEL = "Paste a question from your own material:";
export const YN_COACH_CLASSIFY_BUTTON = "Classify";

export const YN_COACH_UNCLASSIFIED_MESSAGE = "I do not recognise this format.";
export const YN_COACH_CHOOSE_FAMILY_HINT = "Choose the family it belongs to:";

export const YN_COACH_FALLBACK_BUTTON = "Generate an explanation";
export const YN_COACH_FALLBACK_WORKING = "Working on this.";
export const YN_COACH_FALLBACK_SERVER_ERROR = "Could not reach the server.";

export const YN_COACH_LOAD_ERROR = "Could not load this family right now.";
