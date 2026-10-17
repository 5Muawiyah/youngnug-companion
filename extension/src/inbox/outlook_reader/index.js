// inbox/outlook_reader.js: reads the ONE message open in Outlook on the web
// (outlook.live.com, outlook.office.com, outlook.office365.com) and runs the
// same pipeline the Gmail script runs over it. The readers are read.js, the
// places they look are anchors.js, and entry.js is the pipeline; this file is
// the single gate in front of all three.
//
// YN_OUTLOOK_STRUCTURE_UNVERIFIED is that gate. While it is true every read
// answers a refusal (or null) and the pipeline never starts, so a page this
// reader has not been proved against is never read. It becomes false only when
// both of these hold, and not before:
//   - the reader returns the subject, sender, date and body from every
//     fixture taken from the real page, including the one with unopened
//     previews beside the open message (tests/ext_fixtures/sites/outlook);
//   - the classifier has been measured on read mail from a real Outlook inbox
//     with no confidently wrong automatic move, over at least ten job emails
//     in the classes that move an application (the measurement is committed
//     beside the other Outlook fixtures, and a test refuses a false flag
//     without it).
//
// The gate lives here, not in read.js, so the readers stay pure and the flag
// is one line to read and one line to change.

import { ynOutlookCreatePipeline, ynOutlookStartEntry } from "./entry.js";
import {
  ynOutlookReadOpenMessageNow,
  ynOutlookReadSenderNow,
  ynOutlookReadSubjectAndBodyNow,
} from "./read.js";
import { ynOutlookSyncEntry } from "./sync_entry.js";

const YN_OUTLOOK_STRUCTURE_UNVERIFIED = true;

/** Everything about the open message in one read, or null when there is
 * nothing safe to read. While the structure is unverified: a refusal. */
function ynOutlookReadOpenMessage(doc) {
  if (YN_OUTLOOK_STRUCTURE_UNVERIFIED) {
    return { unread: true, reasonCode: "outlook_structure_unverified" };
  }
  return ynOutlookReadOpenMessageNow(doc);
}

/** Phase one: the sender and date only. */
function ynOutlookReadSender(doc) {
  return YN_OUTLOOK_STRUCTURE_UNVERIFIED ? null : ynOutlookReadSenderNow(doc);
}

/** Phase two: the subject and body of the node phase one returned. */
function ynOutlookReadSubjectAndBody(doc, senderResult) {
  return YN_OUTLOOK_STRUCTURE_UNVERIFIED ? null : ynOutlookReadSubjectAndBodyNow(doc, senderResult);
}

globalThis.YN_OUTLOOK_STRUCTURE_UNVERIFIED = YN_OUTLOOK_STRUCTURE_UNVERIFIED;
globalThis.ynOutlookReadOpenMessage = ynOutlookReadOpenMessage;
globalThis.ynOutlookReadSender = ynOutlookReadSender;
globalThis.ynOutlookReadSubjectAndBody = ynOutlookReadSubjectAndBody;
globalThis.ynOutlookCreatePipeline = ynOutlookCreatePipeline;
globalThis.ynOutlookSyncEntry = ynOutlookSyncEntry;

if (!YN_OUTLOOK_STRUCTURE_UNVERIFIED && typeof document !== "undefined") {
  globalThis.ynOutlookEntry = ynOutlookStartEntry({
    doc: document,
    readSender: ynOutlookReadSender,
    readSubjectAndBody: ynOutlookReadSubjectAndBody,
  });
}
