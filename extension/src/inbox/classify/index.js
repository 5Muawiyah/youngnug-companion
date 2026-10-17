// inbox/classify.js: the deterministic inbox classifier. No model, no
// network: every signal here is a phrase check over text the caller already
// read (a Gmail or Outlook reader's subject and body, or a pasted rendering of
// the same text). One pure function, ynInboxClassify, is exported so a
// measurement run can put real messages through it in the browser. The signal
// table, its weights and the traps it was built against are recorded in
// inbox/SIGNALS.md next to this file; that document, not this comment, is the
// source of truth for why a weight is what it is.
//
// Below YN_INBOX_THRESHOLD this never guesses: "other" means "do nothing",
// not "pick the closest class", and two classes tied at or above the threshold
// are not a verdict either.

/** The six classes this classifier can name. */
const YN_INBOX_CLASSES = Object.freeze([
  "application_received",
  "assessment_invite",
  "interview_invite",
  "offer",
  "rejection",
  "other",
]);

// Read off the gap between the lowest score a genuine fixture reached and the
// highest score a trap fixture reached on the class it must not be read as
// (see inbox/SIGNALS.md). It changes only after a measurement on real mail.
const YN_INBOX_THRESHOLD = 3;

function ynInboxNorm(s) {
  return String(s == null ? "" : s)
    .toLowerCase()
    .replace(/[​-‏⁠﻿͏­]/g, "")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

// Overrides run before the signal table, so a generic strong phrase elsewhere
// in the same message ("successful", "congratulations", "unfortunately") can
// never outvote the one pattern that actually describes what the message is.
// Each is {test, class, reasonName}; the first whose `test` matches wins
// outright, scored at the full threshold so it reads as confidently classified.
const YN_INBOX_OVERRIDES = [
  {
    reasonName: "completion-acknowledgement, not an invite",
    class: "other",
    test: (t) =>
      /(assessment|interview)\s+(is\s+)?complete\b/.test(t) ||
      /thank you for completing/.test(t) ||
      /(feedback|assessment)\s+report/.test(t),
  },
  {
    reasonName: "congratulations on applying, not an offer",
    class: "application_received",
    test: (t) =>
      /congratulations[^.!]{0,60}(successfully applied|application (has been|was) (received|submitted|sent))/.test(t),
  },
  {
    reasonName: "successful to the assessment stage, not an offer",
    class: "assessment_invite",
    test: (t) =>
      /application (has been|was) successful[^.!]{0,80}(receive|complete|sent)[^.!]{0,30}assessment/.test(t),
  },
  {
    reasonName: "reminder to finish an already-open assessment",
    class: "assessment_invite",
    test: (t) =>
      /(reminder|don't forget|haven't (yet )?completed)[^.!]{0,60}assessment/.test(t) ||
      /assessment[^.!]{0,40}(reminder|still (open|pending|outstanding))/.test(t) ||
      /outstanding assessment/.test(t),
  },
  {
    reasonName: "account-maintenance notice, not a rejection",
    class: "other",
    test: (t) => /unfortunately/.test(t) && /profile[^.!]{0,40}(purge|delete|remove)/.test(t),
  },
  {
    reasonName: "screening-answer mismatch, application still forwarded",
    class: "other",
    test: (t) =>
      /screening (answer|question)s?[^.!]{0,40}(did not|didn't) match/.test(t) &&
      /forward(ed)?/.test(t),
  },
  {
    reasonName: "application started, not a decision",
    class: "other",
    test: (t) =>
      /application[^.!]{0,20}(started|in progress)[^.!]{0,40}complete/.test(t) && !/assessment|interview/.test(t),
  },
  {
    reasonName: "withdrawn or cancelled application, not a decision",
    class: "other",
    test: (t) => /\byour application (?:has been |was |is )?(?:withdrawn|cancelled|canceled)\b/.test(t),
  },
];

// A sentence that only says what would happen to someone shortlisted or
// successful is boilerplate in an acknowledgement, never news. A later-stage
// signal inside such a clause does not count.
const YN_INBOX_HYPOTHETICAL = [
  /\b(?:if|should|once|whether|in the event that)\b[^.!?;]*\b(?:shortlisted|successful|unsuccessful|selected|progress|chosen|suitable|meet our|match(?:es)? our)/,
  /\b(?:shortlisted|successful|selected|suitable)(?: candidates| applicants)?[^.!?;]*\b(?:will|shall|may|would|can) be (?:invited|contacted|notified|asked|informed|approached)/,
  /\bonly (?:shortlisted|successful|selected)\b/,
  /\b(?:we|will|shall)\b[^.!?;]*\bonly (?:contact|be in touch|invite|respond)/,
  /\bif you (?:do not|don't|have not|haven't) (?:hear|receive|get)/,
  /\bdue to (?:the )?(?:high )?volume\b/,
];

// A negator shortly before a positive later-stage phrase turns it round
// ("we are unable to invite you to interview").
const YN_INBOX_NEGATED = /\b(?:unable|not able|cannot|can ?not|can't|won't|will not|would not|do not|don't|did not|didn't|are not|aren't|is not|isn't|no longer|never|not be)\b/;

const AR = "application_received";
const AS = "assessment_invite";
const IV = "interview_invite";
const OF = "offer";
const RJ = "rejection";

// The general signal table. Each row is one phrase check, counts toward ONE
// class, and has a weight. A signal is never listed twice for the same class,
// and no two classes may be defined by an identical set of (name, weight)
// pairs, which would make them permanently tied and always refused.
const YN_INBOX_ROWS = [
  // application_received
  { name: "we have received your application", class: AR, weight: 3, re: /we(?:'ve| have)? (?:successfully |now |just )?received your (?:job )?(?:application|cv|resume)/ },
  { name: "thank you for applying", class: AR, weight: 2, re: /thank(?:s| you)(?: so much| very much)? for (?:applying|your (?:job )?application|submitting your (?:job )?application)/ },
  { name: "thank you for your interest in", class: AR, weight: 2, re: /thank(?:s| you) for (?:your )?interest in/ },
  { name: "application successfully submitted", class: AR, weight: 3, re: /application (?:has been |was |is )?(?:successfully )?(?:submitted|received)/ },
  { name: "your application was sent", class: AR, weight: 3, re: /\b(?:your )?application (?:has been|was) sent\b|^application sent\b/ },
  { name: "application confirmation heading", class: AR, weight: 3, re: /\bapplication (?:confirmation|acknowledg(?:e)?ment)\b/ },
  { name: "you have applied", class: AR, weight: 2, re: /\byou(?:'ve| have) (?:successfully )?applied (?:for|to)\b/ },
  { name: "your application is being reviewed", class: AR, weight: 1, re: /application is (?:being |currently )?review|(?:we|our team)(?:'ll| will| are| shall)(?: now| currently)? (?:be )?(?:review|assess|consider)\w* your (?:application|cv)|reviewing your application/ },
  { name: "we will be in touch", class: AR, weight: 1, re: /\b(?:we|someone|a member of (?:our|the) (?:recruitment |hr |hiring )?team)(?:'ll| will| shall) (?:be in touch|get back to you|contact you|let you know|update you)\b/ },

  // assessment_invite
  { name: "invited to complete an assessment", class: AS, weight: 3, re: /invit(?:ed|e|ing|ation)[^.!?]{0,30}\b(?:to|for) (?:complete|take|undertake|begin|start|attempt|sit|do|access)\b[^.!?]{0,45}\b(?:assessment|test|exercise|challenge)s?\b/ },
  { name: "please complete the following assessment", class: AS, weight: 3, re: /\b(?:complete|take|start|begin|attempt|sit|undertake) (?:the |your |an? |this |our |these )?(?:(?:following|next|first|short|online|video|digital|numerical|verbal|logical|cognitive|psychometric|personality|situational judgement|aptitude|game-based|behavioural|pre-employment|coding|technical|skills|strengths|ability|reasoning|work sample) ){0,3}(?:assessment|test|exercise|challenge)s?\b/ },
  { name: "online assessment / test link", class: AS, weight: 2, re: /\b(?:online|numerical|verbal|logical|inductive|deductive|abstract|cognitive|psychometric|aptitude|situational judg(?:e)?ment|personality|behavioural|video|digital|game-based|pre-employment|skills|coding|technical)[^.!?]{0,12}\b(?:assessment|test|exercise|challenge)s?\b/ },
  { name: "next step is an assessment", class: AS, weight: 2, re: /\bnext (?:step|stage|phase|part)\b[^.!?]{0,45}\b(?:is|involves|will be|includes|consists of)\b[^.!?]{0,40}\b(?:assessment|test|exercise|challenge)s?\b/ },
  { name: "assessment link or login", class: AS, weight: 2, re: /\b(?:your|the) (?:assessment|test) (?:link|login|invitation|invite|code)\b|\blink to (?:your|the|begin|start|access) (?:assessment|test)\b|\b(?:access|begin|start|launch) (?:your|the) (?:assessment|test)\b/ },
  { name: "assessment deadline", class: AS, weight: 1, re: /\b(?:complete|finish|submit)[^.!?]{0,45}\b(?:assessment|test|exercise)s?\b[^.!?]{0,45}\b(?:within|by|before|no later than|deadline)\b/ },
  { name: "invited to an assessment centre", class: AS, weight: 3, re: /\binvit\w*[^.!?]{0,40}\bassessment (?:centre|center|day)\b/ },

  // interview_invite
  { name: "invite you to interview", class: IV, weight: 3, re: /invit(?:e|ing) you (?:to|for)[^.!?]{0,40}interview/ },
  { name: "schedule an interview", class: IV, weight: 3, re: /(schedule|arrange|book)[^.!]{0,15}(an |your )?interview/ },
  { name: "interview invitation", class: IV, weight: 3, re: /interview invitation/ },
  { name: "would you be available for interview", class: IV, weight: 2, re: /available for[^.!]{0,10}interview/ },
  // wordings measured missing on a real inbox: a vendor's on-demand or
  // pre-recorded video interview, a telephone or pre-screening interview,
  // being selected for one, and a recruiter's already-scheduled call
  { name: "participate in a digital or video interview", class: IV, weight: 3, re: /(participate in|complete|record)[^.!]{0,20}(digital|video|on-demand|pre-recorded)[^.!]{0,10}interview/ },
  { name: "telephone or pre-screening interview", class: IV, weight: 3, re: /(telephone|phone|pre-screening|screening)[^.!]{0,6}interview/ },
  { name: "selected for an interview", class: IV, weight: 3, re: /selected to (participate|take part) in[^.!]{0,30}interview/ },
  { name: "scheduled a call with you", class: IV, weight: 3, re: /scheduled a[^.!?]{0,20}call[^.!?]{0,80}(?:application|candidacy|role|position|vacancy|opportunity|interview|your cv|your experience|your background)/ },
  { name: "your interview is confirmed", class: IV, weight: 3, re: /\byour (?:[a-z-]+ ){0,3}interview (?:is|has been|will be|is now) (?:confirmed|scheduled|booked|arranged|set up)\b/ },
  { name: "interview confirmation or details", class: IV, weight: 2, re: /\binterview (?:confirmation|details|request|reminder)\b/ },
  { name: "like to speak with you", class: IV, weight: 2, re: /\bwe(?:'d| would) (?:like|love) to (?:speak|talk|chat|meet|catch up)(?: with| to)? you\b/ },
  { name: "first or final round interview", class: IV, weight: 2, re: /\b(?:first|second|third|final|next)[- ](?:round|stage)?[- ]?interview\b/ },
  { name: "start a video interview", class: IV, weight: 3, re: /\b(?:start|begin|take|access)[^.!?]{0,25}\b(?:video|digital|on-demand|pre-recorded|one-way)[^.!?]{0,10}interview\b/ },

  // offer
  { name: "pleased to offer you", class: OF, weight: 4, re: /(pleased|delighted|excited) to offer you/ },
  { name: "offer of employment", class: OF, weight: 4, re: /offer of employment/ },
  { name: "job offer", class: OF, weight: 3, re: /\bjob offer\b/ },
  { name: "accept your offer", class: OF, weight: 2, re: /accept (your |this )?offer/ },
  { name: "offer you the position", class: OF, weight: 4, re: /\boffer you (?:the|a|an) (?:position|role|job|post|contract)\b/ },

  // rejection
  { name: "regret to inform", class: RJ, weight: 4, re: /regret to inform/ },
  { name: "not been successful", class: RJ, weight: 4, re: /not been successful (on this occasion|this time)?/ },
  { name: "will not be progressing", class: RJ, weight: 4, re: /will not be (progressing|moving forward)/ },
  { name: "decided not to proceed", class: RJ, weight: 3, re: /decided not to (proceed|move forward) with your application/ },
  { name: "application was unsuccessful", class: RJ, weight: 4, re: /\b(?:application|candidacy) (?:was|has been|has proved|proved) unsuccessful\b|\bunsuccessful (?:on this occasion|this time)\b|\byou(?:'ve| have) been unsuccessful\b/ },
  { name: "not taking your application further", class: RJ, weight: 4, re: /\b(?:will not|won't|cannot|can't|unable to|not able to) (?:be )?(?:taking|take|progressing|progress|moving|move|proceeding|proceed|carrying|carry|continuing|continue)(?: forward| further| on)? (?:with )?your (?:application|candidacy)/ },
  { name: "unable to offer you", class: RJ, weight: 4, re: /\b(?:unable to|cannot|can ?not|can\'t|not able to|will not be able to|won\'t be able to) (?:offer you|invite you|shortlist you)(?: to| for)?(?: an?| the)? (?:interview|position|role|job|post|place|opportunity|employment|next stage)|\b(?:unable to|cannot|can\'t|not able to) (?:take|progress|proceed with) your application\b/ },
  { name: "not shortlisted or selected", class: RJ, weight: 4, re: /\b(?:you|your application) (?:have|has|was|were) not been (?:shortlisted|selected|chosen|progressed)\b[^.!?]{0,40}\b(?:role|position|vacancy|post|interview|stage|opportunity|programme|scheme|internship|application|process)|\bnot (?:been )?(?:shortlisted|selected) for (?:this|the|an?|our)\b[^.!?]{0,30}\b(?:role|position|vacancy|post|interview|stage|opportunity|programme|scheme|internship)/ },
  { name: "progressing with other candidates", class: RJ, weight: 3, re: /\b(?:progress|proceed|move forward|go forward|continue)(?:ing)? with (?:other|another|a different|some other) (?:candidates?|applicants?|applications?)\b|\bother (?:candidates|applicants)\b[^.!?]{0,60}\b(?:more closely|better match|stronger|more suitable|more relevant)/ },
  { name: "unfortunately about the application", class: RJ, weight: 2, re: /\bunfortunately\b[^.!?]{0,80}\b(?:your application|your candidacy|your cv)\b/ },
  { name: "the vacancy has been filled", class: RJ, weight: 2, re: /\b(?:position|role|vacancy|post) (?:has|have) (?:now |already )?been filled\b/ },
];

// The clause of `t` around a match: the stretch between sentence marks.
function ynInboxClause(t, index, length) {
  let a = index;
  while (a > 0 && !".!?;".includes(t[a - 1])) a--;
  let b = index + length;
  while (b < t.length && !".!?;".includes(t[b])) b++;
  return { before: t.slice(a, index), clause: t.slice(a, b) };
}

// True when some match of the row's phrase is a statement of fact: a
// later-stage phrase in a conditional clause, or right after a negator, does
// not count. application_received is never guarded. `guarded` is true when the
// phrase was present but every match was discounted.
function ynInboxRowHit(row, t) {
  const re = new RegExp(row.re.source, row.re.flags.replace("g", "") + "g");
  let seen = false;
  let m;
  while ((m = re.exec(t))) {
    if (m[0].length === 0) re.lastIndex++;
    seen = true;
    if (row.class === AR) return { hit: true, guarded: false };
    const { before, clause } = ynInboxClause(t, m.index, m[0].length);
    if (YN_INBOX_HYPOTHETICAL.some((h) => h.test(clause))) continue;
    if (row.class !== RJ && YN_INBOX_NEGATED.test(before.slice(-40))) continue;
    return { hit: true, guarded: false };
  }
  return { hit: false, guarded: seen };
}

function ynInboxSignals(text) {
  const t = ynInboxNorm(text);
  return YN_INBOX_ROWS.map((r) => {
    const { hit, guarded } = ynInboxRowHit(r, t);
    return { name: r.name, class: r.class, weight: r.weight, hit, guarded: !hit && guarded };
  });
}

/**
 * Classify one opened message. `text` is the body (or a pasted rendering of
 * the whole message; this function reads nothing from the DOM, so the caller
 * decides what "text" means); `subject` is optional and is folded in the same
 * way the readers fold it. The order matches the callers' own:
 * ynInboxClassify(text, subject).
 *
 * Runs the overrides first (a named trap always wins outright), then sums the
 * general table's weights per class and takes the highest: "other" when
 * nothing clears YN_INBOX_THRESHOLD, or when two classes tie at or above it.
 * `suppressed` names the phrases that were present but not counted because
 * they sat in a conditional clause or after a negator.
 */
function ynInboxClassify(text, subject) {
  const t = ynInboxNorm(`${subject || ""} ${text || ""}`);
  for (const o of YN_INBOX_OVERRIDES) {
    if (o.test(t)) {
      return { class: o.class, score: YN_INBOX_THRESHOLD, reasonCode: "override", signals: [o.reasonName], suppressed: [] };
    }
  }
  const all = ynInboxSignals(t);
  const signals = all.filter((s) => s.hit);
  const suppressed = all.filter((s) => s.guarded).map((s) => s.name);
  const totals = {};
  for (const s of signals) totals[s.class] = (totals[s.class] || 0) + s.weight;
  let best = null;
  let bestScore = -1;
  let tie = false;
  for (const cls of Object.keys(totals)) {
    if (totals[cls] > bestScore) {
      best = cls;
      bestScore = totals[cls];
      tie = false;
    } else if (totals[cls] === bestScore) {
      tie = true;
    }
  }
  if (!best || bestScore < YN_INBOX_THRESHOLD || tie) {
    return { class: "other", score: bestScore < 0 ? 0 : bestScore, reasonCode: "below_threshold", signals: signals.map((s) => s.name), suppressed };
  }
  return { class: best, score: bestScore, reasonCode: "signals", signals: signals.filter((s) => s.class === best).map((s) => s.name), suppressed };
}

globalThis.YN_INBOX_CLASSES = YN_INBOX_CLASSES;
globalThis.YN_INBOX_THRESHOLD = YN_INBOX_THRESHOLD;
globalThis.ynInboxSignals = ynInboxSignals;
globalThis.ynInboxClassify = ynInboxClassify;
