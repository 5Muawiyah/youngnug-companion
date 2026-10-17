(() => {
  // extension/src/common/challenge_detect/assessment_stop.js
  var YN_ASSESSMENT_PRACTICE_HOSTS = [
    "123test.com",
    "practiceaptitudetests.com",
    "psychometric-success.com",
    "assessmentday.co.uk"
  ];
  var YN_ASSESSMENT_PRACTICE_PATH_MARKERS = ["/shldirect/"];
  var YN_ASSESSMENT_PRACTICE_TEXT_MARKERS = [
    "practice test",
    "practice assessment",
    "free test",
    "no time limit",
    "sample question",
    "worked solution",
    "this is a practice"
  ];
  var YN_ASSESSMENT_PROCTOR_VENDORS = [
    "Proctorio",
    "ProctorU",
    "Examity",
    "Honorlock",
    "Respondus",
    "Talview",
    "Mettl",
    "Safe Exam Browser"
  ];
  var YN_ASSESSMENT_PROCTOR_WORDING = ["webcam", "screen share", "screen-share", "proctor", "lockdown browser"];
  var YN_ASSESSMENT_VENDOR_HOSTS = [
    "talentcentral.",
    "cappfinity.com",
    "kornferry.com",
    "cut-e.com",
    "cute.hr",
    "aon.com",
    "maptq.com",
    "pymetrics.com",
    "hirevue.com",
    "arcticshores.com",
    "sova-assessment.com",
    "sovaassessment.com",
    "thetestpartnership.com",
    "savilleassessment.com",
    "saville.com",
    "cubiks.com",
    "thomas.co"
  ];
  var YN_ASSESSMENT_SUBDOMAIN_MARKERS = ["assessment", "assess", "test", "candidate"];
  var YN_ASSESSMENT_LIVE_TEXT_MARKERS = ["this assessment is timed", "your results will be sent", "candidate", "invitation"];
  var YN_ASSESSMENT_STARTPAGE_MARKERS = ["begin", "before you begin", "instructions", "you will have"];
  var YN_ASSESSMENT_COULD_NOT_TELL = "could not tell what this page is (nothing on it says a start page or a live test)";
  function ynAssessmentHost(loc) {
    return String(loc && loc.hostname || "").toLowerCase();
  }
  function ynAssessmentPath(loc) {
    return String(loc && loc.pathname || "").toLowerCase();
  }
  var YN_ASSESSMENT_SHL_HOSTS = ["shl.com", "shldirect.com"];
  function ynAssessmentIsShlHost(host) {
    return ynAssessmentHostMatches(String(host || ""), YN_ASSESSMENT_SHL_HOSTS);
  }
  function ynAssessmentHostMatches(host, list) {
    return list.some((h) => {
      if (h.endsWith(".")) return host.startsWith(h);
      return host === h || host.endsWith("." + h);
    });
  }
  function ynAssessmentVisibleText(doc) {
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
  var YN_ASSESSMENT_TIMER_SELECTOR = '[class*="timer" i], [class*="countdown" i], [id*="timer" i], [id*="countdown" i]';
  var YN_ASSESSMENT_CLOCK = /\b\d{1,2}:\d{2}(?::\d{2})?\b/;
  var YN_ASSESSMENT_TIME_LEFT = /\b(?:time\s+(?:remaining|left)|remaining\s+time|\d+\s*(?:hours?|hrs?|minutes?|mins?|seconds?|secs?)\s+(?:remaining|left))\b/i;
  var YN_ASSESSMENT_DURATION = /\b(?:\d{1,2}\s*h(?:ours?|rs?)?\s*\d{1,2}\s*m(?:in(?:ute)?s?)?(?:\s*\d{1,2}\s*s(?:ec(?:ond)?s?)?)?|\d{1,3}\s*m(?:in(?:ute)?s?)?\s*\d{1,2}\s*s(?:ec(?:ond)?s?)?)\b/i;
  function ynAssessmentElementHidden(el) {
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      if (n.hasAttribute("hidden") || n.getAttribute("aria-hidden") === "true") return true;
      if (/display\s*:\s*none/i.test(n.getAttribute("style") || "")) return true;
    }
    return false;
  }
  function ynAssessmentCountdownReading(doc) {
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
    }
    return "";
  }
  function ynAssessmentHasCountdown(doc) {
    return ynAssessmentCountdownReading(doc) !== "";
  }
  function ynAssessmentQuotedSeen(text, list) {
    return list.filter((p) => text.includes(p)).map((p) => `'${p}'`).join(", ");
  }
  function ynAssessmentHasTimerElement(doc) {
    try {
      return Boolean(doc.querySelector(YN_ASSESSMENT_TIMER_SELECTOR));
    } catch {
      return false;
    }
  }
  function ynAssessmentShowsTimingOrLiveWording(doc, text) {
    return ynAssessmentHasTimerElement(doc) || /\bquestion\s+\d+\s+of\s+\d+\b/.test(text) || text.includes("time remaining") || YN_ASSESSMENT_LIVE_TEXT_MARKERS.some((p) => text.includes(p));
  }
  function ynAssessmentHasOptionControls(doc) {
    try {
      return doc.querySelectorAll('input[type="radio"], input[type="checkbox"]').length > 0;
    } catch {
      return false;
    }
  }
  function ynAssessmentHasTextAnswer(doc) {
    try {
      return doc.querySelectorAll('textarea, input[type="text"], input[type="number"], input:not([type])').length > 0;
    } catch {
      return false;
    }
  }
  function ynAssessmentQuestionShaped(doc, text) {
    return ynAssessmentHasTimerElement(doc) || ynAssessmentHasOptionControls(doc) || ynAssessmentHasTextAnswer(doc) || /\bquestion\s+\d+\s+of\s+\d+\b/.test(text);
  }
  function ynAssessmentSourcesNameAny(doc, names) {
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
  var YN_ASSESSMENT_SENTINELS = [
    {
      name: "practice host (123test/practiceaptitudetests/psychometric-success/assessmentday/shl practice pages)",
      kind: "practice",
      test: (doc, loc) => ynAssessmentHostMatches(ynAssessmentHost(loc), YN_ASSESSMENT_PRACTICE_HOSTS)
    },
    {
      name: "SHL Direct practice path (/shldirect/)",
      kind: "practice",
      test: (doc, loc) => ynAssessmentIsShlHost(ynAssessmentHost(loc)) && YN_ASSESSMENT_PRACTICE_PATH_MARKERS.some((p) => ynAssessmentPath(loc).includes(p))
    },
    {
      name: "practice-page wording ('practice test', 'no time limit', 'worked solution', ...)",
      kind: "practice",
      test: (doc, loc, text) => !ynAssessmentIsShlHost(ynAssessmentHost(loc)) && YN_ASSESSMENT_PRACTICE_TEXT_MARKERS.some((p) => text.includes(p)) && !ynAssessmentShowsTimingOrLiveWording(doc, text)
    },
    {
      name: "a named proctoring/lockdown vendor",
      kind: "proctor",
      test: (doc, loc, text) => Boolean(ynAssessmentSourcesNameAny(doc, YN_ASSESSMENT_PROCTOR_VENDORS)) || YN_ASSESSMENT_PROCTOR_VENDORS.some((v) => text.includes(v.toLowerCase()))
    },
    {
      name: "proctoring wording (webcam/screen share/lockdown browser)",
      kind: "proctor",
      test: (doc, loc, text) => YN_ASSESSMENT_PROCTOR_WORDING.some((p) => text.includes(p))
    },
    {
      name: "an assessment-vendor host with no practice marker",
      kind: "vendor_host",
      test: (doc, loc) => {
        const host = ynAssessmentHost(loc);
        return (ynAssessmentHostMatches(host, YN_ASSESSMENT_VENDOR_HOSTS) || YN_ASSESSMENT_SUBDOMAIN_MARKERS.some((m) => host.split(".")[0] === m)) && !ynAssessmentHostMatches(host, YN_ASSESSMENT_PRACTICE_HOSTS);
      }
    },
    // Any SHL host, off the one practice path. Nothing on such a page reads as practice (the candidate host is
    // read by the vendor-host rule first; this is the rule for every other SHL host).
    {
      name: "an SHL page outside SHL Direct's practice path",
      kind: "shl_page",
      test: (doc, loc) => ynAssessmentIsShlHost(ynAssessmentHost(loc)) && !YN_ASSESSMENT_PRACTICE_PATH_MARKERS.some((p) => ynAssessmentPath(loc).includes(p))
    },
    {
      name: "a visible countdown (a timer element showing a time)",
      kind: "timing",
      test: (doc) => ynAssessmentHasCountdown(doc),
      seen: (doc) => `a countdown showing ${ynAssessmentCountdownReading(doc)}`
    },
    // Any timer element at all, hidden, empty or showing a time. Not a countdown, so never "running" and never in a
    // sentence: it only makes the page question-shaped, which the fallback in ynAssessmentState reads.
    { name: "a timer element (hidden, empty or showing a time)", kind: "shape", test: (doc) => ynAssessmentHasTimerElement(doc) },
    {
      name: "'Question N of M' progress wording",
      kind: "timing",
      test: (doc, loc, text) => /\bquestion\s+\d+\s+of\s+\d+\b/.test(text),
      seen: (doc, loc, text) => `progress wording ('${text.match(/\bquestion\s+\d+\s+of\s+\d+\b/)[0]}')`
    },
    { name: "'time remaining' wording", kind: "timing", test: (doc, loc, text) => text.includes("time remaining") },
    {
      name: "live-session wording ('this assessment is timed', 'your results will be sent', 'candidate', 'invitation')",
      kind: "live_wording",
      test: (doc, loc, text) => YN_ASSESSMENT_LIVE_TEXT_MARKERS.some((p) => text.includes(p)),
      seen: (doc, loc, text) => `live-session wording (${ynAssessmentQuotedSeen(text, YN_ASSESSMENT_LIVE_TEXT_MARKERS)})`
    },
    {
      name: "start-page wording ('begin', 'instructions', 'before you begin', 'you will have N minutes')",
      kind: "startpage",
      test: (doc, loc, text) => YN_ASSESSMENT_STARTPAGE_MARKERS.some((p) => text.includes(p)),
      seen: (doc, loc, text) => `a start page saying ${ynAssessmentQuotedSeen(text, YN_ASSESSMENT_STARTPAGE_MARKERS)}`
    },
    {
      name: "option controls present (a running test's own answer inputs)",
      kind: "running",
      test: (doc) => ynAssessmentHasOptionControls(doc),
      seen: () => "answer options on the page"
    }
  ];
  function ynAssessmentState(doc, loc) {
    const location_ = loc || doc && doc.location || (typeof location !== "undefined" ? location : {});
    const text = ynAssessmentVisibleText(doc);
    const hit = {};
    for (const s of YN_ASSESSMENT_SENTINELS) {
      hit[s.name] = Boolean(s.test(doc, location_, text));
    }
    const names = (kind) => YN_ASSESSMENT_SENTINELS.filter((s) => s.kind === kind && hit[s.name]).map((s) => s.name);
    const seen = (kind) => YN_ASSESSMENT_SENTINELS.filter((s) => s.kind === kind && hit[s.name]).map((s) => s.seen ? s.seen(doc, location_, text) : s.name);
    const practice = names("practice");
    const proctor = names("proctor");
    const vendorHost = names("vendor_host");
    const shlPage = names("shl_page");
    const timing = names("timing");
    const shape = names("shape");
    const liveWording = names("live_wording");
    const startpage = names("startpage");
    const running = timing.length > 0 || names("running").length > 0;
    const questionShaped = ynAssessmentQuestionShaped(doc, text);
    if (proctor.length) {
      return { state: "live", reason: proctor[0], signals: proctor };
    }
    if (vendorHost.length) {
      if (running) {
        return {
          state: "live",
          reason: `${vendorHost[0]}, running (${seen("timing")[0] || seen("running")[0]})`,
          signals: [...vendorHost, ...timing, ...names("running")]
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
      return {
        state: "live",
        reason: `${shlPage[0]}, ${timing.length ? `running (${seen("timing")[0]})` : seen("live_wording")[0]}`,
        signals: [...shlPage, ...timing, ...liveWording]
      };
    }
    if (liveWording.length && (running || timing.length)) {
      return { state: "live", reason: seen("live_wording")[0], signals: [...liveWording, ...timing] };
    }
    const shapedByTimer = shape.length > 0 && shlPage.length === 0;
    if (running || timing.length || shapedByTimer) {
      return { state: "unknown", reason: "question-shaped content with no practice marker", signals: [] };
    }
    if (shlPage.length) {
      if (startpage.length && !questionShaped) {
        return { state: "pre_test", reason: `${shlPage[0]}, ${seen("startpage")[0]}`, signals: [...shlPage, ...startpage] };
      }
      return { state: "unknown", reason: `${shlPage[0]}, ${YN_ASSESSMENT_COULD_NOT_TELL}`, signals: shlPage };
    }
    return { state: "none", reason: "", signals: [] };
  }
  function ynAssessmentStopReason(doc, loc) {
    const { state, reason } = ynAssessmentState(doc, loc);
    if (state === "live") return reason || "a live assessment";
    if (state === "unknown") return reason || "an assessment page that could not be told apart from a live one (treated as live)";
    return "";
  }
  function ynAssessmentChecklistAllowed(state) {
    return state === "pre_test";
  }

  // extension/src/common/challenge_detect/index.js
  var YN_BLOCK_SENTINELS = [
    ["recaptcha widget", "iframe[src*='recaptcha']"],
    ["hcaptcha widget", "iframe[src*='hcaptcha']"],
    ["turnstile widget", "iframe[src*='turnstile']"],
    // A challenge frame served from a first-party captcha CDN carries none of
    // the vendor names in its src (Recruitee: captcha-assets.recruiteecdn.com)
    // but names itself in its title ("Widget containing checkbox for hCaptcha
    // security challenge").
    ["captcha widget frame", "iframe[title*=captcha i]"],
    // Deliberately loose, and therefore the most likely false positive of the
    // five: it matches ANY element whose id merely CONTAINS "captcha",
    // including a hidden placeholder a site mounts before any challenge exists.
    ["an element with 'captcha' in its id", "[id*='captcha']"],
    ["a challenge form", "#challenge-form"]
  ];
  function ynIsPassiveRecaptchaFrame(el) {
    try {
      const src = String(el && el.getAttribute && el.getAttribute("src") || "");
      if (/\/bframe/i.test(src)) return false;
      if (/size=invisible/i.test(src)) return true;
      return Boolean(el.closest && el.closest(".grecaptcha-badge"));
    } catch {
      return false;
    }
  }
  function ynIsUnrenderedFrame(el) {
    try {
      let e = el;
      for (let i = 0; i < 12 && e && e.nodeType === 1; i++) {
        const view = e.ownerDocument && e.ownerDocument.defaultView;
        const cs = view && view.getComputedStyle ? view.getComputedStyle(e) : null;
        if (cs && cs.display === "none") return true;
        if (e.hidden) return true;
        e = e.parentElement;
      }
    } catch {
      return false;
    }
    return false;
  }
  function ynIsPassiveCaptchaFrame(el) {
    if (ynIsPassiveRecaptchaFrame(el)) return true;
    return ynIsUnrenderedFrame(el);
  }
  function ynBlockedReason(doc) {
    const document_ = doc || document;
    for (const [name, selector] of YN_BLOCK_SENTINELS) {
      let el = null;
      if (/widget|frame/.test(name)) {
        for (const f of document_.querySelectorAll(selector)) {
          if (!ynIsPassiveCaptchaFrame(f)) {
            el = f;
            break;
          }
        }
      } else if (name === "an element with 'captcha' in its id") {
        for (const c of document_.querySelectorAll(selector)) {
          const id = String(c.id || "");
          const tag = String(c.tagName || "").toUpperCase();
          if (tag === "SCRIPT" || tag === "STYLE" || tag === "LINK" || tag === "NOSCRIPT" || tag === "TEMPLATE") continue;
          if (tag === "TEXTAREA" && /^g-recaptcha-response/.test(id)) continue;
          if (/captcha[-_]?token/i.test(id)) continue;
          el = c;
          break;
        }
      } else {
        el = document_.querySelector(selector);
      }
      if (el) {
        const id = el.id ? ` (#${String(el.id).slice(0, 40)})` : "";
        return `${name}${id}`;
      }
    }
    const title = document_.title || "";
    if (/verif|security check|just a moment|are you a robot/i.test(title))
      return `an interstitial page title ("${title.slice(0, 60)}")`;
    if (/^\s*(sign in|log in|login)\b/i.test(title))
      return `a sign-in page title ("${title.slice(0, 60)}")`;
    if (document_.querySelector("form[action*='login'] input[type='password']"))
      return "a live password form on a login action";
    return "";
  }
  function ynBlocked(doc) {
    return ynBlockedReason(doc) !== "";
  }
  function ynChallengePage() {
    const title = document.title || "";
    if (/verif|security check|just a moment|are you a robot/i.test(title))
      return true;
    if (/^\s*(sign in|log in|login)\b/i.test(title)) return true;
    if (typeof ynPageHasCaptchaField === "function" && ynPageHasCaptchaField(document)) {
      return true;
    }
    return Boolean(
      document.querySelector("form[action*='login'] input[type='password']")
    );
  }
  function ynPassiveCaptchaPresent() {
    const sel = [
      "iframe[src*='recaptcha']",
      "iframe[src*='hcaptcha']",
      "iframe[src*='turnstile']",
      "[id*='captcha']",
      "#challenge-form"
    ];
    return Boolean(document.querySelector(sel.join(",")));
  }
  var YN_CAPTCHA_TEXT_RE = /(?:are you|you are)\s+(?:a\s+)?human\b(?!\s*resources?)|type\s+(?:the\s+)?(?:below\s+)?image\s+text(?:\s+below)?|enter\s+the\s+(?:characters|text|code)\s+(?:you see|shown|above|below)|security check|i'?m not a robot/i;
  function ynIsCaptchaLabelText(text) {
    return YN_CAPTCHA_TEXT_RE.test(String(text || ""));
  }
  function ynChallengeFieldSignalText(el, doc) {
    const document_ = doc || (typeof document !== "undefined" ? document : null);
    const bits = [];
    try {
      if (el.labels && el.labels.length) {
        for (const lab of el.labels) bits.push(lab.textContent || "");
      } else if (el.id && document_ && document_.querySelector) {
        const lab = document_.querySelector(`label[for="${CSS.escape(el.id)}"]`);
        if (lab) bits.push(lab.textContent || "");
      }
      bits.push(el.getAttribute("aria-label") || "");
      bits.push(el.getAttribute("placeholder") || "");
      bits.push(el.name || "");
      bits.push(el.id || "");
      const wrap = el.closest && el.closest("label");
      if (wrap) bits.push(wrap.textContent || "");
      const prev = el.previousElementSibling;
      if (prev) bits.push((prev.textContent || "").slice(0, 200));
    } catch {
    }
    return bits.filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  }
  function ynPageHasCaptchaField(doc) {
    const document_ = doc || (typeof document !== "undefined" ? document : null);
    if (!document_) return false;
    let fields = [];
    try {
      fields = [...document_.querySelectorAll("input, textarea")];
    } catch {
      return false;
    }
    for (const el of fields) {
      const type = (el.type || "").toLowerCase();
      if (["hidden", "submit", "button", "image", "reset", "password"].includes(
        type
      )) {
        continue;
      }
      const signal = ynChallengeFieldSignalText(el, document_);
      if (signal && ynIsCaptchaLabelText(signal)) return true;
    }
    return false;
  }
  globalThis.YN_BLOCK_SENTINELS = YN_BLOCK_SENTINELS;
  globalThis.ynIsPassiveRecaptchaFrame = ynIsPassiveRecaptchaFrame;
  globalThis.ynIsUnrenderedFrame = ynIsUnrenderedFrame;
  globalThis.ynIsPassiveCaptchaFrame = ynIsPassiveCaptchaFrame;
  globalThis.ynBlockedReason = ynBlockedReason;
  globalThis.ynBlocked = ynBlocked;
  globalThis.ynChallengePage = ynChallengePage;
  globalThis.ynPassiveCaptchaPresent = ynPassiveCaptchaPresent;
  globalThis.YN_CAPTCHA_TEXT_RE = YN_CAPTCHA_TEXT_RE;
  globalThis.ynIsCaptchaLabelText = ynIsCaptchaLabelText;
  globalThis.ynChallengeFieldSignalText = ynChallengeFieldSignalText;
  globalThis.ynPageHasCaptchaField = ynPageHasCaptchaField;
  globalThis.YN_ASSESSMENT_SENTINELS = YN_ASSESSMENT_SENTINELS;
  globalThis.ynAssessmentState = ynAssessmentState;
  globalThis.ynAssessmentStopReason = ynAssessmentStopReason;
  globalThis.ynAssessmentChecklistAllowed = ynAssessmentChecklistAllowed;
})();
