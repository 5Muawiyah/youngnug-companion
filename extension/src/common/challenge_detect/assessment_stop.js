// common/challenge_detect/assessment_stop.js — the assessment stop.
// Split out of index.js to stay under the module
// graph's 400-line cap (see extension/src/index.js); esbuild bundles
// this back into the ONE shipped common/challenge_detect.js alongside
// index.js, so it is never a separate shipped file and never crosses
// this shipped file's own folder (test_extension_module_graph.py).
// Extends the SAME named-reason shape YN_BLOCK_SENTINELS/ynBlockedReason
// already use in this folder, rather than inventing a second one — a
// live assessment is a hard stop, named, never silent, never bypassed.
// The fail-safe rule: uncertain reads as LIVE, never PRACTICE.

// ─── the assessment stop ────────────────────────────────────────────────
// Extends THIS file's own named-reason shape rather than inventing a
// second one — a live assessment is a hard
// stop in the same shape as a captcha: named, never silent, never
// bypassed. The fail-safe rule: uncertain reads as LIVE, never PRACTICE.

// Practice-site markers, each fetched and walked directly before being
// listed here: a host suffix match. shl.com is deliberately NOT
// here: shl.com/shldirect/... is the free practice LIST, but
// talentcentral.<region>.shl.com, the account-walled candidate side, is
// also, by plain domain structure, a subdomain of shl.com, so a host-level
// trust rule would have called a real gated SHL session "practice" too.
// SHL practice is recognised ONLY by the one PATH shape below, and only on
// an SHL host (ynAssessmentIsShlHost: shl.com, shldirect.com and their
// subdomains): the practice website's own /shldirect/ path, whose address
// SHL's help names as its practice site as distinct from the test link an
// employer sends. /player/link/ is NOT a practice marker anywhere: it is
// the shape of the address an employer's invited session and the public
// practice list's buttons both use on SHL's player, and nothing published
// says invited sessions never use it, so a page at that path reads like any
// other SHL page (a live signal reads live, a start page reads pre_test,
// anything else reads unknown). Words on the page are never an SHL practice
// marker: a live session shows its own example questions, headed
// "practice", before the timed part.
export const YN_ASSESSMENT_PRACTICE_HOSTS = [
  "123test.com",
  "practiceaptitudetests.com",
  "psychometric-success.com",
  "assessmentday.co.uk",
];
export const YN_ASSESSMENT_PRACTICE_PATH_MARKERS = ["/shldirect/"];
export const YN_ASSESSMENT_PRACTICE_TEXT_MARKERS = [
  "practice test",
  "practice assessment",
  "free test",
  "no time limit",
  "sample question",
  "worked solution",
  "this is a practice",
];

// Named proctoring/lockdown vendors — presence anywhere (a script/iframe
// src, or the page's own visible text) is unambiguous: nobody loads these
// for a practice page.
export const YN_ASSESSMENT_PROCTOR_VENDORS = [
  "Proctorio", "ProctorU", "Examity", "Honorlock", "Respondus", "Talview", "Mettl", "Safe Exam Browser",
];
export const YN_ASSESSMENT_PROCTOR_WORDING = ["webcam", "screen share", "screen-share", "proctor", "lockdown browser"];

// Assessment-vendor hosts carrying no practice marker of their own.
export const YN_ASSESSMENT_VENDOR_HOSTS = [
  "talentcentral.", "cappfinity.com", "kornferry.com", "cut-e.com", "cute.hr", "aon.com", "maptq.com",
  "pymetrics.com", "hirevue.com", "arcticshores.com", "sova-assessment.com", "sovaassessment.com",
  "thetestpartnership.com", "savilleassessment.com", "saville.com", "cubiks.com", "thomas.co",
];
export const YN_ASSESSMENT_SUBDOMAIN_MARKERS = ["assessment", "assess", "test", "candidate"];
export const YN_ASSESSMENT_LIVE_TEXT_MARKERS = ["this assessment is timed", "your results will be sent", "candidate", "invitation"];
export const YN_ASSESSMENT_STARTPAGE_MARKERS = ["begin", "before you begin", "instructions", "you will have"];
// The sentence for a page on an assessment host that shows nothing to place it by.
export const YN_ASSESSMENT_COULD_NOT_TELL = "could not tell what this page is (nothing on it says a start page or a live test)";

export function ynAssessmentHost(loc) {
  return String((loc && loc.hostname) || "").toLowerCase();
}
export function ynAssessmentPath(loc) {
  return String((loc && loc.pathname) || "").toLowerCase();
}
/** SHL's own hosts: shl.com, shldirect.com and every host under them
 * (www.shl.com, talentcentral.eu.shl.com, ...), matched as a domain and
 * never as a substring, so a look-alike such as notshl.com or
 * shl.example.org is not one. On these hosts a page can read as practice
 * only from the path marker, never from its words, and the SHL path
 * marker counts on no other host. */
export const YN_ASSESSMENT_SHL_HOSTS = ["shl.com", "shldirect.com"];
export function ynAssessmentIsShlHost(host) {
  return ynAssessmentHostMatches(String(host || ""), YN_ASSESSMENT_SHL_HOSTS);
}
/** Two entry shapes: a plain domain ("cut-e.com") matches itself or any
 * proper subdomain of it; an entry ENDING IN A DOT ("talentcentral.") is a
 * subdomain-PREFIX pattern instead, matching a host that starts with it
 * regardless of what domain it sits on (talentcentral.eu.shl.com,
 * talentcentral.us.shl.com, ...) — deliberately never a bare substring
 * check either way, which would match unrelated hosts that merely contain
 * the text somewhere (see the shl.com practice-host note above for why a
 * suffix check alone is not always safe either). */
export function ynAssessmentHostMatches(host, list) {
  return list.some((h) => {
    if (h.endsWith(".")) return host.startsWith(h);
    return host === h || host.endsWith("." + h);
  });
}
export function ynAssessmentVisibleText(doc) {
  try {
    const body = doc.body;
    if (!body) return "";
    const clone = body.cloneNode(true);
    clone.querySelectorAll("script, style, noscript").forEach((el) => el.remove());
    return (clone.textContent || "").toLowerCase();
  } catch {
    return "";
  }
}
const YN_ASSESSMENT_TIMER_SELECTOR = '[class*="timer" i], [class*="countdown" i], [id*="timer" i], [id*="countdown" i]';
// A time on a clock ("12:34", "1:02:03") or a time-remaining phrase ("time left", "5 minutes remaining").
const YN_ASSESSMENT_CLOCK = /\b\d{1,2}:\d{2}(?::\d{2})?\b/;
const YN_ASSESSMENT_TIME_LEFT = /\b(?:time\s+(?:remaining|left)|remaining\s+time|\d+\s*(?:hours?|hrs?|minutes?|mins?|seconds?|secs?)\s+(?:remaining|left))\b/i;
// A time written as a duration with its units ("24m40s", "24m 40s", "1h 2m", "00h 24m 40s", "4 minutes 30 seconds"):
// hours and minutes (seconds too when they follow), or minutes and seconds. The clock and the phrase above do not match these.
const YN_ASSESSMENT_DURATION = /\b(?:\d{1,2}\s*h(?:ours?|rs?)?\s*\d{1,2}\s*m(?:in(?:ute)?s?)?(?:\s*\d{1,2}\s*s(?:ec(?:ond)?s?)?)?|\d{1,3}\s*m(?:in(?:ute)?s?)?\s*\d{1,2}\s*s(?:ec(?:ond)?s?)?)\b/i;
/** True when the element, or any element around it, is hidden the way a page says so in its own markup: the
 * hidden attribute, aria-hidden="true", or an inline display:none. A class a stylesheet hides is not read here;
 * the text test in ynAssessmentCountdownReading is what keeps an empty accessibility timer from counting. */
export function ynAssessmentElementHidden(el) {
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
    if (n.hasAttribute("hidden") || n.getAttribute("aria-hidden") === "true") return true;
    if (/display\s*:\s*none/i.test(n.getAttribute("style") || "")) return true;
  }
  return false;
}
/** What the page's countdown shows ("12:34", "24m40s", or the phrase "time left"), or "" when it shows none. An
 * element whose class or id says timer or countdown counts only when it is not hidden and its own text shows a
 * time: a clock, a duration, or a time-left phrase. A time the page shows anywhere else is not read here. */
export function ynAssessmentCountdownReading(doc) {
  try {
    for (const el of doc.querySelectorAll(YN_ASSESSMENT_TIMER_SELECTOR)) {
      if (ynAssessmentElementHidden(el)) continue;
      const shown = String(el.textContent || "").replace(/\s+/g, " ").trim();
      const clock = shown.match(YN_ASSESSMENT_CLOCK);
      if (clock) return clock[0];
      const duration = shown.match(YN_ASSESSMENT_DURATION);
      if (duration) return duration[0];
      const left = shown.match(YN_ASSESSMENT_TIME_LEFT);
      if (left) return left[0].toLowerCase();
    }
  } catch {
    /* ignore */
  }
  return "";
}
export function ynAssessmentHasCountdown(doc) {
  return ynAssessmentCountdownReading(doc) !== "";
}
/** The strings in `list` that the page text contains, in list order, quoted for a sentence. */
export function ynAssessmentQuotedSeen(text, list) {
  return list.filter((p) => text.includes(p)).map((p) => `'${p}'`).join(", ");
}
/**
 * True when any element's class or id says timer or countdown, whether it is hidden, empty or shows a time.
 * This is NOT the countdown signal: only ynAssessmentCountdownReading is, and a timer that is hidden or shows
 * no time is not one, so it never says a test is running and never goes into a sentence. It does two other
 * things. It keeps practice wording from deciding a page that has a timer element
 * (ynAssessmentShowsTimingOrLiveWording), and it makes such a page question-shaped (the "shape" sentinel), so
 * a page with nothing else on it reads unknown with a stop and the coach does not open on it. Off SHL's
 * hosts that stop comes from ynAssessmentState's fallback; on an SHL page or an assessment-vendor host it comes
 * from those two branches, where a question-shaped page (ynAssessmentQuestionShaped) never reads pre_test.
 */
export function ynAssessmentHasTimerElement(doc) {
  try {
    return Boolean(doc.querySelector(YN_ASSESSMENT_TIMER_SELECTOR));
  } catch {
    return false;
  }
}
/**
 * True when the page shows any timing signal (a timer element, "Question N
 * of M", "time remaining") or any live-session wording. Practice wording
 * outside SHL's hosts counts only when this is false: a live session's own
 * example screen carries practice wording beside the session's countdown or
 * its invitation wording, and the countdown or the live wording wins.
 */
export function ynAssessmentShowsTimingOrLiveWording(doc, text) {
  return (
    ynAssessmentHasTimerElement(doc) ||
    /\bquestion\s+\d+\s+of\s+\d+\b/.test(text) ||
    text.includes("time remaining") ||
    YN_ASSESSMENT_LIVE_TEXT_MARKERS.some((p) => text.includes(p))
  );
}
export function ynAssessmentHasOptionControls(doc) {
  try {
    return doc.querySelectorAll('input[type="radio"], input[type="checkbox"]').length > 0;
  } catch {
    return false;
  }
}
/** A text answer box: a textarea, or a text, number or untyped input. A sign-in form's email and password
 * fields are not one. */
export function ynAssessmentHasTextAnswer(doc) {
  try {
    return doc.querySelectorAll('textarea, input[type="text"], input[type="number"], input:not([type])').length > 0;
  } catch {
    return false;
  }
}
/**
 * True when a page carries a question's own furniture: a timer element of any kind (hidden, empty or showing
 * a time), answer options, a text answer box, or "Question N of M". On an SHL page or an assessment-vendor host
 * start-page wording reads pre_test only when this is false: a question page with an "Instructions" link beside
 * its stem is not a start page, and reads unknown with a stop.
 */
export function ynAssessmentQuestionShaped(doc, text) {
  return (
    ynAssessmentHasTimerElement(doc) ||
    ynAssessmentHasOptionControls(doc) ||
    ynAssessmentHasTextAnswer(doc) ||
    /\bquestion\s+\d+\s+of\s+\d+\b/.test(text)
  );
}
export function ynAssessmentSourcesNameAny(doc, names) {
  let els = [];
  try {
    els = [...doc.querySelectorAll("script[src], iframe[src]")];
  } catch {
    return null;
  }
  for (const name of names) {
    const lower = name.toLowerCase();
    if (els.some((el) => (el.getAttribute("src") || "").toLowerCase().includes(lower))) return name;
  }
  return null;
}

/** {name, kind, test(doc, loc, text), seen?(doc, loc, text)}: the full signal table, every sentinel
 * name it can report. `test` reads only what it is given, never global state, so
 * The "nothing is read after a stop" proof can call this on a snapshot. `seen`, when a sentinel
 * has one, says in words what it found on this page (the time a countdown shows, the wording a
 * start page uses), and ynAssessmentState puts that in the student's sentence instead of the name. */
export const YN_ASSESSMENT_SENTINELS = [
  { name: "practice host (123test/practiceaptitudetests/psychometric-success/assessmentday/shl practice pages)", kind: "practice",
    test: (doc, loc) => ynAssessmentHostMatches(ynAssessmentHost(loc), YN_ASSESSMENT_PRACTICE_HOSTS) },
  { name: "SHL Direct practice path (/shldirect/)", kind: "practice",
    test: (doc, loc) => ynAssessmentIsShlHost(ynAssessmentHost(loc)) && YN_ASSESSMENT_PRACTICE_PATH_MARKERS.some((p) => ynAssessmentPath(loc).includes(p)) },
  { name: "practice-page wording ('practice test', 'no time limit', 'worked solution', ...)", kind: "practice",
    test: (doc, loc, text) => !ynAssessmentIsShlHost(ynAssessmentHost(loc)) && YN_ASSESSMENT_PRACTICE_TEXT_MARKERS.some((p) => text.includes(p)) && !ynAssessmentShowsTimingOrLiveWording(doc, text) },
  { name: "a named proctoring/lockdown vendor", kind: "proctor",
    test: (doc, loc, text) => Boolean(ynAssessmentSourcesNameAny(doc, YN_ASSESSMENT_PROCTOR_VENDORS)) || YN_ASSESSMENT_PROCTOR_VENDORS.some((v) => text.includes(v.toLowerCase())) },
  { name: "proctoring wording (webcam/screen share/lockdown browser)", kind: "proctor",
    test: (doc, loc, text) => YN_ASSESSMENT_PROCTOR_WORDING.some((p) => text.includes(p)) },
  { name: "an assessment-vendor host with no practice marker", kind: "vendor_host",
    test: (doc, loc) => {
      const host = ynAssessmentHost(loc);
      return (
        (ynAssessmentHostMatches(host, YN_ASSESSMENT_VENDOR_HOSTS) ||
          YN_ASSESSMENT_SUBDOMAIN_MARKERS.some((m) => host.split(".")[0] === m)) &&
        !ynAssessmentHostMatches(host, YN_ASSESSMENT_PRACTICE_HOSTS)
      );
    } },
  // Any SHL host, off the one practice path. Nothing on such a page reads as practice (the candidate host is
  // read by the vendor-host rule first; this is the rule for every other SHL host).
  { name: "an SHL page outside SHL Direct's practice path", kind: "shl_page",
    test: (doc, loc) => ynAssessmentIsShlHost(ynAssessmentHost(loc)) && !YN_ASSESSMENT_PRACTICE_PATH_MARKERS.some((p) => ynAssessmentPath(loc).includes(p)) },
  { name: "a visible countdown (a timer element showing a time)", kind: "timing", test: (doc) => ynAssessmentHasCountdown(doc),
    seen: (doc) => `a countdown showing ${ynAssessmentCountdownReading(doc)}` },
  // Any timer element at all, hidden, empty or showing a time. Not a countdown, so never "running" and never in a
  // sentence: it only makes the page question-shaped, which the fallback in ynAssessmentState reads.
  { name: "a timer element (hidden, empty or showing a time)", kind: "shape", test: (doc) => ynAssessmentHasTimerElement(doc) },
  { name: "'Question N of M' progress wording", kind: "timing", test: (doc, loc, text) => /\bquestion\s+\d+\s+of\s+\d+\b/.test(text),
    seen: (doc, loc, text) => `progress wording ('${text.match(/\bquestion\s+\d+\s+of\s+\d+\b/)[0]}')` },
  { name: "'time remaining' wording", kind: "timing", test: (doc, loc, text) => text.includes("time remaining") },
  { name: "live-session wording ('this assessment is timed', 'your results will be sent', 'candidate', 'invitation')", kind: "live_wording",
    test: (doc, loc, text) => YN_ASSESSMENT_LIVE_TEXT_MARKERS.some((p) => text.includes(p)),
    seen: (doc, loc, text) => `live-session wording (${ynAssessmentQuotedSeen(text, YN_ASSESSMENT_LIVE_TEXT_MARKERS)})` },
  { name: "start-page wording ('begin', 'instructions', 'before you begin', 'you will have N minutes')", kind: "startpage",
    test: (doc, loc, text) => YN_ASSESSMENT_STARTPAGE_MARKERS.some((p) => text.includes(p)),
    seen: (doc, loc, text) => `a start page saying ${ynAssessmentQuotedSeen(text, YN_ASSESSMENT_STARTPAGE_MARKERS)}` },
  { name: "option controls present (a running test's own answer inputs)", kind: "running", test: (doc) => ynAssessmentHasOptionControls(doc),
    seen: () => "answer options on the page" },
];

/**
 * ynAssessmentState(doc, loc) -> {state, reason, signals}. state is one of
 * "practice" | "pre_test" | "live" | "unknown" | "none". `reason` is a
 * single named sentence for the student that says what was seen on the page
 * (the time a countdown shows, the wording a start page uses, or that it
 * could not tell), and says "running" only when a running signal is there;
 * `signals` is every sentinel NAME that fired. On an SHL host the only page
 * that reads practice is one on the SHL Direct practice path; any other
 * SHL page reads live (a timing signal or live-session wording), pre_test
 * (start-page wording on a page that is not question-shaped) or unknown,
 * never practice and never "none"; an assessment-vendor host reads pre_test
 * on the same condition.
 * a page this cannot place as practice or pre_test is
 * "unknown", and ynAssessmentStopReason (below) treats unknown exactly like
 * live whenever the page is question-shaped — an uncertain STOP costs a
 * hint, an uncertain START costs the job. A page is question-shaped when it
 * shows a running signal, a timing signal, or only a timer element of any
 * kind (hidden, empty or showing a time) and is not an SHL page.
 */
export function ynAssessmentState(doc, loc) {
  const location_ = loc || (doc && doc.location) || (typeof location !== "undefined" ? location : {});
  const text = ynAssessmentVisibleText(doc);
  const hit = {};
  for (const s of YN_ASSESSMENT_SENTINELS) {
    hit[s.name] = Boolean(s.test(doc, location_, text));
  }
  const names = (kind) => YN_ASSESSMENT_SENTINELS.filter((s) => s.kind === kind && hit[s.name]).map((s) => s.name);
  // The same sentinels as a student would read them: what each one actually showed on this page.
  const seen = (kind) =>
    YN_ASSESSMENT_SENTINELS.filter((s) => s.kind === kind && hit[s.name]).map((s) => (s.seen ? s.seen(doc, location_, text) : s.name));
  const practice = names("practice");
  const proctor = names("proctor");
  const vendorHost = names("vendor_host");
  const shlPage = names("shl_page");
  const timing = names("timing");
  const shape = names("shape");
  const liveWording = names("live_wording");
  const startpage = names("startpage");
  const running = timing.length > 0 || names("running").length > 0;
  // A question's own furniture beside start wording: not a start page (on a vendor host or an SHL page).
  const questionShaped = ynAssessmentQuestionShaped(doc, text);

  if (proctor.length) {
    return { state: "live", reason: proctor[0], signals: proctor };
  }
  if (vendorHost.length) {
    if (running) {
      return {
        state: "live",
        reason: `${vendorHost[0]}, running (${seen("timing")[0] || seen("running")[0]})`,
        signals: [...vendorHost, ...timing, ...names("running")],
      };
    }
    if (startpage.length && !questionShaped) {
      return { state: "pre_test", reason: `${vendorHost[0]}, ${seen("startpage")[0]}`, signals: [...vendorHost, ...startpage] };
    }
    return { state: "unknown", reason: `${vendorHost[0]}, ${YN_ASSESSMENT_COULD_NOT_TELL}`, signals: vendorHost };
  }
  if (timing.length >= 2 && !practice.length) {
    return { state: "live", reason: seen("timing").join(" + "), signals: timing };
  }
  if (practice.length) {
    return { state: "practice", reason: practice[0], signals: practice };
  }
  if (shlPage.length && (timing.length || liveWording.length)) {
    // An SHL page off the one practice path, with a timing signal or live-session wording on it: live.
    return {
      state: "live",
      reason: `${shlPage[0]}, ${timing.length ? `running (${seen("timing")[0]})` : seen("live_wording")[0]}`,
      signals: [...shlPage, ...timing, ...liveWording],
    };
  }
  if (liveWording.length && (running || timing.length)) {
    return { state: "live", reason: seen("live_wording")[0], signals: [...liveWording, ...timing] };
  }
  // A timer element of any kind (hidden, empty or showing a time) makes a page question-shaped, so a page with
  // nothing but such a timer still stops. Not an SHL page: that one is read by what it shows just below (a start
  // page, or "could not tell what this page is"), a sentence that names it and is true of it.
  const shapedByTimer = shape.length > 0 && shlPage.length === 0;
  if (running || timing.length || shapedByTimer) {
    // Question-shaped, no practice marker, no vendor/proctor evidence
    // either way — the fail-safe: unknown, not practice.
    return { state: "unknown", reason: "question-shaped content with no practice marker", signals: [] };
  }
  if (shlPage.length) {
    // An SHL page off the one practice path is never "none" and never practice: a start page that is not
    // question-shaped reads pre_test, anything else cannot be told apart from a live page and stops the coach.
    if (startpage.length && !questionShaped) {
      return { state: "pre_test", reason: `${shlPage[0]}, ${seen("startpage")[0]}`, signals: [...shlPage, ...startpage] };
    }
    return { state: "unknown", reason: `${shlPage[0]}, ${YN_ASSESSMENT_COULD_NOT_TELL}`, signals: shlPage };
  }
  return { state: "none", reason: "", signals: [] };
}

/** A non-empty named reason whenever the coach must stop: state is "live",
 * or "unknown" while the page is question-shaped. "" otherwise. */
export function ynAssessmentStopReason(doc, loc) {
  const { state, reason } = ynAssessmentState(doc, loc);
  if (state === "live") return reason || "a live assessment";
  if (state === "unknown") return reason || "an assessment page that could not be told apart from a live one (treated as live)";
  return "";
}

/** Its own guard: the pre-test checklist renders ONLY for "pre_test" —
 * never "live", never "unknown", never "practice" (practice already gets
 * the full coach, no checklist substitute needed). */
export function ynAssessmentChecklistAllowed(state) {
  return state === "pre_test";
}
