// tests/ext_fixtures/run_inbox_pure.mjs — runs the SHIPPED, non-DOM inbox
// modules (common.js, sender_rule.js, classify.js) under Node's built-in
// `vm`, the same technique tests/test_extension_assessment_classify.py's
// own duplicate-signal-set check already uses for a shipped file with no
// DOM dependency: vm.runInContext executes the file's own IIFE, which
// assigns every top-level name onto (vm's) globalThis, and this script
// reads them back off the context object. No jsdom, no bundler — exactly
// what these three files need, since none of them touches a DOM API.
import { readFileSync } from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));
const EXT = path.join(ROOT, "extension");

function loadInContext(ctx, ...relPaths) {
  for (const rel of relPaths) {
    const src = readFileSync(path.join(EXT, rel), "utf8");
    vm.runInContext(src, ctx, { filename: rel });
  }
}

const ctx = {};
vm.createContext(ctx);
loadInContext(ctx, "inbox/common.js", "inbox/sender_rule.js", "inbox/classify.js");

const out = { common: {}, senderRule: {}, classify: {} };

// ── common.js: registrable-domain shapes ───────────────────────────────
out.common.registrable = [
  ["careers.hsbc.co.uk", "hsbc.co.uk"],
  ["hsbc.co.uk", "hsbc.co.uk"],
  ["hsbc-careers.co.uk", "hsbc-careers.co.uk"], // must NOT equal hsbc.co.uk
  ["hire.lever.co", "lever.co"],
  ["us.greenhouse-mail.io", "greenhouse-mail.io"],
  ["talent.globaldata.com", "globaldata.com"],
  ["", ""],
  ["not a host!!", ""],
].map(([input, expected]) => ({
  input,
  expected,
  actual: ctx.ynInboxRegistrableDomain(input),
}));
out.common.lookalikeRefused = ctx.ynInboxSameRegistrableDomain("hsbc-careers.co.uk", "hsbc.co.uk") === false;
out.common.subdomainAccepted = ctx.ynInboxSameRegistrableDomain("careers.hsbc.co.uk", "hsbc.co.uk") === true;

// ── sender_rule.js: the four required cases ────────────────────────────
function rule(senderAddressOrHost, employerHost, employerNamed) {
  return ctx.ynInboxVerifiedSender({ senderAddressOrHost, employerHost, employerNamed });
}
// sender_rule.js accepts a bare host exactly as it accepts a full address
// (see sender_rule.js's own JSDoc on senderAddressOrHost) — these pass the
// bare host so no fixture in this file reads as a real person's address.
out.senderRule.lookalikeRefused = rule("hsbc-careers.co.uk", "hsbc.co.uk", true);
out.senderRule.platformNamingAnotherEmployerRefused = rule(
  "us.greenhouse-mail.io",
  "monzo.com",
  false, // the message named a DIFFERENT employer than "monzo.com" — caller's own name match already said false
);
out.senderRule.employerOwnSubdomainAccepted = rule("careers.hsbc.co.uk", "hsbc.co.uk", true);
out.senderRule.nameOnlySuggestion = rule("unrelated-agency.example", "hsbc.co.uk", true);
out.senderRule.platformSenderAutomatic = rule("us.greenhouse-mail.io", "monzo.com", true);
out.senderRule.domainOnlySuggestion = rule("careers.hsbc.co.uk", "hsbc.co.uk", false);

// ── classify.js: the duplicate-signal-set guard + the named traps ──────
out.classify.allSignals = ctx.ynInboxSignals("").map((s) => ({ name: s.name, class: s.class, weight: s.weight }));

const TRAP_FIXTURES = {
  completion_ack_not_invite: {
    subject: "Your assessment is complete",
    body: "Thank you for completing the online assessment. We will be in touch.",
    expect: "other",
  },
  feedback_report_after_assessment: {
    subject: "Your assessment feedback report",
    body: "Attached is your feedback report from the assessment you completed last week.",
    expect: "other",
  },
  congrats_on_applying_not_offer: {
    subject: "Congratulations!",
    body: "Congratulations, you've successfully applied to this role. We'll be in touch.",
    expect: "application_received",
  },
  successful_to_assessment_not_offer: {
    subject: "Application update",
    body: "Your application has been successful and you will receive two assessments shortly.",
    expect: "assessment_invite",
  },
  profile_purge_not_rejection: {
    subject: "Your profile is about to be purged",
    body: "Unfortunately, your profile is about to be purged from our careers site after 12 months of inactivity.",
    expect: "other",
  },
  screening_mismatch_not_rejection: {
    subject: "Update on your application",
    body: "Your screening answers did not match our criteria, but your application has been forwarded to the hiring team.",
    expect: "other",
  },
  reminder_open_assessment: {
    subject: "Reminder: complete your assessment",
    body: "This is a reminder that you have an outstanding assessment to complete.",
    expect: "assessment_invite",
  },
  application_started_is_other: {
    subject: "Your application started",
    body: "Your application started, complete it to be considered.",
    expect: "other",
  },
  genuine_interview_invite: {
    subject: "Interview invitation",
    body: "We would like to invite you to interview for this role. Please let us know your availability.",
    expect: "interview_invite",
  },
  genuine_offer: {
    subject: "Job offer",
    body: "We are delighted to offer you the position. This is a formal offer of employment.",
    expect: "offer",
  },
  genuine_rejection: {
    subject: "Application update",
    body: "We regret to inform you that you have not been successful on this occasion.",
    expect: "rejection",
  },
  genuine_application_received: {
    subject: "Application received",
    body: "We have received your application and it is being reviewed.",
    expect: "application_received",
  },
};

out.classify.fixtures = {};
for (const [name, f] of Object.entries(TRAP_FIXTURES)) {
  const verdict = ctx.ynInboxClassify(f.body, f.subject);
  out.classify.fixtures[name] = { expect: f.expect, actual: verdict.class, score: verdict.score };
}

out.classify.threshold = ctx.YN_INBOX_THRESHOLD;
out.classify.classes = ctx.YN_INBOX_CLASSES;

console.log(JSON.stringify(out));
