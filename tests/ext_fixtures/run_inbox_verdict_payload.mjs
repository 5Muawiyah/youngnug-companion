// run_inbox_verdict_payload.mjs: the network guarantee, proved end to end:
// the SHIPPED gmail_entry.js content-script pipeline wired to the SHIPPED
// msg_inbox.js background handler in one Node vm, with a fake chrome,
// fetch and document. A unique marker phrase sits in the fixture's subject
// AND body; the assertion is that the marker never reaches the outgoing
// POST body, chrome.storage.session, or what the fake server logged. Only
// the verdict (stage, reason, sender domain, date, class, reason code)
// leaves the browser.
//
// Then the worker's evidence allowlist, case by case: verdicts handed
// straight to the same handler (a subject or body sentence in each allowed
// key, and extra keys) and the built overlay's own Apply button, each POST
// read back. A value that is empty or does not fit its key's shape is
// dropped, and the rest of the verdict still posts.
//
// Run: node run_inbox_verdict_payload.mjs   (any cwd; exit 0 = pass). The
// last stdout line is the JSON report the pytest wrapper reads.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, "..", "..");
const EXT = path.join(ROOT, "extension");
const { FakeElement, ynFakeDocument } = await import(
  pathToFileURL(path.join(here, "inbox", "fakedom.mjs")).href
);

const UNIQUE = "ZQMARKER_UNIQUE_PHRASE_9f31c7";

const sessionStore = {};
const localStore = {};
const fetchCalls = [];
const serverLog = [];
const sent = [];

function fakeFetch(url, init) {
  const bodyText = init && init.body ? String(init.body) : "";
  fetchCalls.push({ url: String(url), bodyText });
  serverLog.push(`POST ${url} body=${bodyText}`);
  return Promise.resolve({ ok: true, json: async () => ({ event_id: 123, changed: true }) });
}

function makeChromeStorage() {
  return {
    session: {
      get: async (defaults) => {
        const out = {};
        for (const k of Object.keys(defaults)) out[k] = k in sessionStore ? sessionStore[k] : defaults[k];
        return out;
      },
      set: async (obj) => {
        Object.assign(sessionStore, obj);
      },
      remove: async (k) => {
        delete sessionStore[k];
      },
    },
    local: { get: async (defaults) => ({ ...defaults, ...localStore }) },
  };
}

// ── background realm: common/api.js + the inbox message handler ──
const bgCtx = { chrome: { storage: makeChromeStorage() }, fetch: fakeFetch, URL };
vm.createContext(bgCtx);
vm.runInContext(readFileSync(path.join(EXT, "common", "api.js"), "utf8"), bgCtx, { filename: "common/api.js" });
{
  let src = readFileSync(path.join(EXT, "src", "ui", "background", "msg_inbox.js"), "utf8");
  src = src.replace(/^export\s*\{[^}]*\};?\s*$/m, "");
  vm.runInContext(src, bgCtx, { filename: "src/ui/background/msg_inbox.js" });
}
const ynHandleInboxMessages = bgCtx.ynHandleInboxMessages;
if (typeof ynHandleInboxMessages !== "function") {
  console.log(JSON.stringify({ error: "ynHandleInboxMessages not found in msg_inbox.js" }));
  process.exit(2);
}

sessionStore.inbox_apps_cache = {
  applications: [{ id: 42, employer: "Acme Ltd", job_url: "https://careers.acme.example/jobs/42" }],
  at: Date.now(),
};

// ── content-script realm: the shipped inbox bundles ──
const contentCtx = {
  URL,
  chrome: { runtime: { sendMessage: async (msg) => (sent.push(msg), ynHandleInboxMessages(msg, {})) } },
};
vm.createContext(contentCtx);
for (const rel of ["common.js", "sender_rule.js", "classify.js", "gmail_reader.js"]) {
  vm.runInContext(readFileSync(path.join(EXT, "inbox", rel), "utf8"), contentCtx, { filename: `inbox/${rel}` });
}
// The shipped entry is an IIFE that exposes nothing (it runs on its own
// poll). Append one line exposing the pipeline function so it can be
// called directly; the file on disk is untouched.
let entrySrc = readFileSync(path.join(EXT, "inbox", "gmail_entry.js"), "utf8");
const exposed = entrySrc.replace(/\}\)\(\);\s*$/, "globalThis.ynInboxHandleOpenMessage = ynInboxHandleOpenMessage;\n})();");
if (exposed === entrySrc) {
  console.log(JSON.stringify({ error: "gmail_entry.js no longer ends with the IIFE this harness expects" }));
  process.exit(2);
}
vm.runInContext(exposed, contentCtx, { filename: "inbox/gmail_entry.js" });

function buildFixture() {
  const doc = ynFakeDocument(new FakeElement("document-root"));
  const main = new FakeElement("div", { role: "main" });
  doc.append(main);
  main.append(new FakeElement("div", { role: "alert" }, { text: "" }));
  doc.append(new FakeElement("h2", { class: "hP" }, { text: `Acme Ltd application received ${UNIQUE}` }));
  const openMsg = new FakeElement("div", { class: "gs" });
  openMsg.append(
    new FakeElement("span", { class: "gD", email: "careers@acme.example", name: "Acme Recruiting" }),
    new FakeElement("span", { class: "g3", title: "25 Sep 2026, 09:00" }),
    new FakeElement("div", { class: "a3s" }, { text: `We have received your application to Acme Ltd. ${UNIQUE}` }),
  );
  main.append(openMsg);
  return doc;
}

contentCtx.document = buildFixture();
await contentCtx.ynInboxHandleOpenMessage();
await new Promise((r) => setTimeout(r, 10));

const evidenceOf = (bodyText) => {
  try {
    return JSON.parse(bodyText).evidence;
  } catch {
    return null;
  }
};
// The Gmail reader's own verdict messages, and what the worker posted for them.
const gmail = {
  sent: sent.filter((m) => m.type === "INBOX_VERDICT").map((m) => m.evidence),
  posted: fetchCalls.map((c) => evidenceOf(c.bodyText)),
};

// ── the worker's evidence allowlist, case by case: one verdict handed to the handler, its POST read back ──
const SUBJECT_LINE = `Acme Ltd application received ${UNIQUE}`;
const BODY_LINE = `We have received your application to Acme Ltd. ${UNIQUE}`;
const VALID = {
  sender_domain: "acme.example",
  message_date: "2026-09-25",
  class: "interview_invite",
  reason_code: "employer_own_domain",
  date: "2026-10-20T10:00:00+01:00",
  date_kind: "interview",
};
async function postOne(evidence) {
  const before = fetchCalls.length;
  await ynHandleInboxMessages(
    { type: "INBOX_VERDICT", applicationId: 42, toStage: "Interview", reason: "interview", evidence },
    {},
  );
  return fetchCalls.length === before + 1 ? evidenceOf(fetchCalls[before].bodyText) : null;
}
const worker = {
  valid: await postOne({ ...VALID }),
  dayOnly: await postOne({ ...VALID, date: "2026-10-20" }),
  sentences: [],
  offList: [],
  extra: null,
};
for (const key of Object.keys(VALID)) {
  for (const [kind, line] of [["subject", SUBJECT_LINE], ["body", BODY_LINE]]) {
    worker.sentences.push({ key, kind, posted: await postOne({ ...VALID, [key]: line }) });
  }
}
// Values a sentence test cannot tell from a list check: a word in the lists' own shape that is on none of them (a
// pattern lets it through), and a listed value upper-cased, padded, extended and cut short (a folding, prefix or
// substring check lets each through).
for (const key of ["class", "reason_code", "date_kind"]) {
  const listed = VALID[key];
  for (const probe of ["recruiter_phone_screen", listed.toUpperCase(), ` ${listed} `, `${listed}_extra`, listed.slice(1)]) {
    worker.offList.push({ key, probe, posted: await postOne({ ...VALID, [key]: probe }) });
  }
}
worker.extra = await postOne({ ...VALID, subject: SUBJECT_LINE, body: BODY_LINE, sender_address: "careers@acme.example" });

// ── the overlay: the built card's own Apply button, through the same handler ──
const { JSDOM } = createRequire(path.join(ROOT, "frontend", "package.json"))("jsdom");
const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "https://mail.google.com/mail/u/0/",
  runScripts: "outside-only",
  pretendToBeVisual: true,
});
const win = dom.window;
const overlaySent = [];
win.chrome = { runtime: { sendMessage: async (msg) => (overlaySent.push(msg), ynHandleInboxMessages(msg, {})) } };
for (const rel of ["common/overlay_box.js", "inbox/overlay.js"]) {
  vm.runInContext(readFileSync(path.join(EXT, ...rel.split("/")), "utf8"), dom.getInternalVMContext(), { filename: rel });
}
win.ynRenderInboxOverlay({
  automatic: [],
  suggestions: [
    // as a reader hands one over: the rule's own domain and code, and a stated date
    {
      app: { id: 42, employer: "Acme Ltd" },
      verdict: { class: "interview_invite" },
      rule: { verdict: "suggestion", matchedDomain: "acme.example", reasonCode: "name_only" },
      date: "2026-10-20T10:00:00+01:00",
      dateKind: "interview",
    },
    // no rule: the card's own fallbacks, an empty domain and name_only
    { app: { id: 43, employer: "Fenwick Data Partners" }, verdict: { class: "assessment_invite" } },
  ],
});
const firstOverlayPost = fetchCalls.length;
const shadow = (win.document.getElementById("yn-overlay") || {}).__ynShadow;
const applies = shadow ? [...shadow.querySelectorAll(".yn-inbox-apply:not(.yn-inbox-add)")] : [];
for (const btn of applies) {
  btn.dispatchEvent(new win.Event("click", { bubbles: true }));
  await new Promise((r) => setTimeout(r, 10));
}
const overlay = {
  buttons: applies.length,
  sent: overlaySent.filter((m) => m.type === "INBOX_VERDICT").map((m) => m.evidence),
  posted: fetchCalls.slice(firstOverlayPost).map((c) => evidenceOf(c.bodyText)),
};
win.close();

const report = {
  fetchCallCount: fetchCalls.length,
  fetchUrls: fetchCalls.map((c) => c.url),
  fetchBodyContainsPhrase: fetchCalls.map((c) => c.bodyText).join("\n").includes(UNIQUE),
  storageContainsPhrase: JSON.stringify(sessionStore).includes(UNIQUE),
  serverLogContainsPhrase: serverLog.join("\n").includes(UNIQUE),
  fetchBodies: fetchCalls.map((c) => c.bodyText),
  gmail,
  worker,
  overlay,
};
console.log(JSON.stringify(report));
if (report.fetchCallCount < 1) process.exit(3);
if (report.fetchBodyContainsPhrase || report.storageContainsPhrase || report.serverLogContainsPhrase) process.exit(1);
