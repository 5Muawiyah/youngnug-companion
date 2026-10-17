// inbox/gmail_reader.js — reads the ONE opened Gmail message and,
// when its sender's registrable domain matches one of the student's own
// applications, classifies it and reports the verdict. Never reads the
// message list: a thread keeps every `tr.zA` row in the DOM behind an open
// message, and this file must never select them (proved by
// tests/test_extension_inbox_readers.py, which plants list rows in a
// fixture and asserts the reader never touched them).
//
// Selectors below are read from the anchors an opened Gmail message
// carried on 25 September 2026 (a real acknowledgement email, text
// replaced by length before it reached this tree) — never guessed. Gmail's
// own class names are short and machine-generated and are known to change
// between releases; a selector that stops matching means this reader finds
// nothing and reports nothing, which is the fail-closed direction (it
// never falls back to a wider, riskier selector that might catch the list).
// ynInboxDomainOf is an inbox/common.js global — see sender_rule.js's
// header for why this is a bare reference, never an import, across two
// separate shipped files.

// The last visible `.gs` block under the main pane is the opened message —
// Gmail renders one per message in a thread, but only expanded ones carry
// `.a3s` (the body), and a collapsed earlier message's own sender/date
// nodes must never be read as if they were the open one's.
function ynGmailOpenMessageNode(doc) {
  const nodes = Array.from((doc || document).querySelectorAll("div[role=main] .gs")).filter(
    (n) => n.offsetParent !== null,
  );
  return nodes.length ? nodes[nodes.length - 1] : null;
}

/** Hard stop: any visible Gmail warning/danger banner on the page means
 * this reader does nothing at all this pass — the rule, "spam, and
 * any message showing the provider's own warning banner, is never acted
 * on". `.hy` is Gmail's own spam/danger banner class (0 on a clean
 * message, per the captured skeleton); a `role="alert"` count above the
 * one Gmail always renders on a clean message is treated the same way,
 * since the exact class for a REAL warning was not captured in this
 * session's sample (honestly unverified — fail closed rather than guess). */
function ynGmailHasWarningBanner(doc) {
  const d = doc || document;
  if (d.querySelector(".hy")) return true;
  const alerts = d.querySelectorAll('[role="alert"]');
  // The clean-message baseline observed was exactly 1; more than that is
  // treated as "something extra is showing" and stops the reader, never
  // silently read past.
  return alerts.length > 1;
}

function ynGmailText(el) {
  return el ? el.textContent.replace(/\s+/g, " ").trim() : "";
}

/**
 * Phase 1: read ONLY the sender and date — never the subject or body
 * — so the entry script can decide whether this message's sender even
 * matches one of the student's own applications BEFORE any message
 * content is touched. Returns null when there is nothing safe to read (no
 * open message, a warning banner showing, or the anchors do not match —
 * Gmail changed its markup). Never touches `tr.zA`.
 */
function ynGmailReadSender(doc) {
  const d = doc || document;
  if (ynGmailHasWarningBanner(d)) return null;
  const msg = ynGmailOpenMessageNode(d);
  if (!msg) return null;
  const senderNode = msg.querySelector(".gD[email]");
  const dateNode = msg.querySelector(".g3[title]");
  const senderAddress = senderNode ? senderNode.getAttribute("email") || "" : "";
  if (!senderAddress) return null;
  return {
    provider: "gmail",
    node: msg,
    senderAddress,
    senderDomain: ynInboxDomainOf(senderAddress),
    senderName: senderNode ? senderNode.getAttribute("name") || "" : "",
    messageDate: dateNode ? dateNode.getAttribute("title") || "" : "",
  };
}

/** Phase 2: read the subject and body of the SAME opened-message node a
 * prior ynGmailReadSender call returned — only called once the caller has
 * already decided the sender is worth reading further. Re-checks the
 * warning banner (state can change between the two calls) and re-checks
 * the node is still the currently-open message, so a message swap between
 * phase 1 and phase 2 (the student opened a different email) can never mix
 * one message's sender with a different message's body. */
function ynGmailReadSubjectAndBody(doc, senderResult) {
  const d = doc || document;
  if (ynGmailHasWarningBanner(d)) return null;
  const current = ynGmailOpenMessageNode(d);
  if (!current || current !== (senderResult && senderResult.node)) return null;
  const bodyNode = current.querySelector(".a3s");
  const subjectNode = d.querySelector("h2.hP");
  return { subject: ynGmailText(subjectNode), body: ynGmailText(bodyNode) };
}

/** The addresses the OPEN message's own body links to (at most 60), read
 * only from the same node phase 2 read, never from the list. Used for one
 * thing: the site's job id in a link to the advert. The links themselves, and
 * their query strings, never leave the browser (inbox/sender_rule.js's
 * ynInboxJobIdFromLinks keeps the id alone). Returns [] under a warning
 * banner or when the open message changed since the sender read. */
function ynGmailReadLinks(doc, senderResult) {
  const d = doc || document;
  if (ynGmailHasWarningBanner(d)) return [];
  const current = ynGmailOpenMessageNode(d);
  if (!current || current !== (senderResult && senderResult.node)) return [];
  const out = [];
  for (const a of current.querySelectorAll(".a3s a")) {
    const href = a.getAttribute("href") || "";
    if (/^https?:\/\//i.test(href)) out.push(href);
    if (out.length >= 60) break;
  }
  return out;
}

globalThis.ynGmailOpenMessageNode = ynGmailOpenMessageNode;
globalThis.ynGmailReadLinks = ynGmailReadLinks;
globalThis.ynGmailHasWarningBanner = ynGmailHasWarningBanner;
globalThis.ynGmailReadSender = ynGmailReadSender;
globalThis.ynGmailReadSubjectAndBody = ynGmailReadSubjectAndBody;
