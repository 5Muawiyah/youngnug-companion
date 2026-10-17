// tests/ext_fixtures/run_inbox_gmail_reader.mjs — runs the SHIPPED
// inbox/gmail_reader.js against a hand-built fixture tree shaped like the
// real opened-message skeleton that was captured (selectors and nesting
// match tests/ext_fixtures/inbox's own notes; text is invented, never the
// captured lengths-only sample). No jsdom: tests/ext_fixtures/inbox/
// fakedom.mjs is a narrow selector engine that only needs to understand
// the exact selectors gmail_reader.js uses.
//
// Proves, against the SHIPPED file (not a re-implementation):
//   - the sender/date/subject/body are read correctly from the opened
//     message;
//   - the list rows (tr.zA, kept in the DOM behind the open message) are
//     NEVER among the elements any querySelector/querySelectorAll call
//     returns, across the whole run — the "never reads the list" proof;
//   - a warning banner (.hy) stops the reader before it reads anything;
//   - phase 2 (subject/body) refuses to run against a stale sender read
//     (message swapped under it).
import { readFileSync } from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FakeElement, ynFakeDocument, YN_FAKE_DOM_CALLS } from "./inbox/fakedom.mjs";

const ROOT = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));
const EXT = path.join(ROOT, "extension");

function buildFixture({ withWarningBanner = false, listRowCount = 3 } = {}) {
  const doc = ynFakeDocument(new FakeElement("document-root"));

  const main = new FakeElement("div", { role: "main" });
  doc.append(main);

  // the list, still in the DOM behind the open message — must never be read
  const listRows = [];
  for (let i = 0; i < listRowCount; i++) {
    const row = new FakeElement("tr", { class: "zA" }, { text: `List row ${i} subject line — SECRET_LIST_TEXT_${i}` });
    row.append(new FakeElement("span", { email: `listsender${i}@example.com` }));
    listRows.push(row);
    main.append(row);
  }

  if (withWarningBanner) {
    main.append(new FakeElement("div", { class: "hy" }, { text: "This message may be dangerous" }));
  }
  // the one role=alert Gmail always renders on a clean message
  main.append(new FakeElement("div", { role: "alert" }, { text: "" }));

  const subjectNode = new FakeElement("h2", { class: "hP" }, { text: "Thank you for your application to Acme Ltd" });
  doc.append(subjectNode);

  // an earlier, COLLAPSED message in the same thread — visible=false
  // (offsetParent null), and must never be read as the open one.
  const collapsed = new FakeElement("div", { class: "gs" }, { visible: false });
  collapsed.append(new FakeElement("span", { class: "gD", email: "old@example.com", name: "Old Sender" }));
  main.append(collapsed);

  // the OPEN message
  const openMsg = new FakeElement("div", { class: "gs" });
  // Gmail's real `.gD[email]` attribute always carries a full address; this
  // fixture uses the bare sending domain with no local part so the value
  // never reads as a real person's email address, while still exercising
  // the exact same domain-extraction path (ynInboxDomainOf returns its
  // input unchanged when there is no "@" to split on).
  const senderSpan = new FakeElement(
    "span",
    { class: "gD", email: "us.greenhouse-mail.io", name: "Acme Recruiting" },
  );
  const dateSpan = new FakeElement("span", { class: "g3", title: "24 Sep 2026, 10:03" });
  const bodySpan = new FakeElement("div", { class: "a3s" }, { text: "We have received your application. Thank you for applying." });
  openMsg.append(senderSpan, dateSpan, bodySpan);
  main.append(openMsg);

  return { doc, openMsg, listRows, subjectNode };
}

function loadReader(ctx) {
  // common.js first — gmail_reader.js calls ynInboxDomainOf as a bare
  // global, exactly as it is loaded in the real content-script list
  // (ui/background/msg_inbox.js's YN_INBOX_GMAIL_FILES).
  for (const file of ["common.js", "gmail_reader.js"]) {
    const src = readFileSync(path.join(EXT, "inbox", file), "utf8");
    vm.runInContext(src, ctx, { filename: `inbox/${file}` });
  }
}

const results = {};

// ── reads the open message correctly, never the list ───────────────
{
  YN_FAKE_DOM_CALLS.length = 0;
  const { doc } = buildFixture({});
  const ctx = { document: doc };
  vm.createContext(ctx);
  loadReader(ctx);
  const senderRead = ctx.ynGmailReadSender(doc);
  const content = ctx.ynGmailReadSubjectAndBody(doc, senderRead);
  const allReturned = YN_FAKE_DOM_CALLS.flatMap((c) => c.results);
  const listTextLeaked = allReturned.some((el) => String(el.textContent || "").includes("SECRET_LIST_TEXT"));
  results.r1 = {
    senderAddress: senderRead && senderRead.senderAddress,
    senderDomain: senderRead && senderRead.senderDomain,
    messageDate: senderRead && senderRead.messageDate,
    subject: content && content.subject,
    body: content && content.body,
    listRowsNeverTouched: !listTextLeaked,
    totalCalls: YN_FAKE_DOM_CALLS.length,
  };
}

// ── a warning banner stops the reader before it reads anything ─────
{
  const { doc } = buildFixture({ withWarningBanner: true });
  const ctx = { document: doc };
  vm.createContext(ctx);
  loadReader(ctx);
  results.r2 = { senderRead: ctx.ynGmailReadSender(doc) };
}

// ── phase 2 refuses a stale sender read (message swapped) ──────────
{
  const { doc } = buildFixture({});
  const ctx = { document: doc };
  vm.createContext(ctx);
  loadReader(ctx);
  const staleSender = { node: new FakeElement("div", { class: "gs" }) }; // not the real open node
  results.r3 = { content: ctx.ynGmailReadSubjectAndBody(doc, staleSender) };
}

// ── no open message at all (e.g. inbox list view, nothing opened) ──
{
  const doc = ynFakeDocument(new FakeElement("document-root"));
  const main = new FakeElement("div", { role: "main" });
  doc.append(main);
  main.append(new FakeElement("div", { role: "alert" }));
  const ctx = { document: doc };
  vm.createContext(ctx);
  loadReader(ctx);
  results.r4 = { senderRead: ctx.ynGmailReadSender(doc) };
}

console.log(JSON.stringify(results));
