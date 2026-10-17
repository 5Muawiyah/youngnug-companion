// Reads the ONE message open in Outlook on the web's reading pane, in the same
// two phases the Gmail reader uses: the sender and date first (so the entry
// script can decide whether the message is worth reading at all), the subject
// and body only afterwards, from the very same node.
//
// Fails closed everywhere: a pane that is not there or is not unique, a
// folder that is junk or deleted, a warning banner, a message that is not
// expanded or whose parts cannot be told apart, or an anchor that no longer
// matches, all mean the reader answers null and the page is left alone. It
// never falls back to a wider selector, and it never touches the message list:
// a list row carries another message's sender address and a preview of its
// text, so reading one would put the wrong message's facts on this one.
//
// ynInboxDomainOf is an inbox/common.js global, a bare reference by design
// (see sender_rule.js for why it is never imported across shipped files).

import {
  ADDRESS_PATTERN,
  ALERT_SELECTOR,
  BANNER_SELECTOR,
  BANNER_WARNING,
  BODY_SELECTOR,
  CONVERSATION_SELECTOR,
  DATE_SELECTOR,
  FOCUSED_ATTRIBUTE,
  FROM_SELECTOR,
  MESSAGE_PART_SELECTOR,
  PANE_SELECTOR,
  REFUSED_FOLDERS,
  SUBJECT_SELECTOR,
} from "./anchors.js";
import { ynOutlookBodyText, ynOutlookLine, ynOutlookOnly, ynOutlookShown } from "./dom.js";

/** The folder segment of an Outlook address, "inbox" in
 * /mail/0/inbox/id/...; empty when the page has no address to look at. */
function folderOf(doc) {
  const loc = doc && doc.location;
  const path = loc && typeof loc.pathname === "string" ? loc.pathname : "";
  const m = path.match(/^\/mail\/(?:\d+\/)?([^/]+)/i);
  return m ? m[1].toLowerCase() : "";
}

/** The reading pane, or null when it is absent or there is more than one. The
 * pane's own region is preferred; the conversation container on its own covers
 * a layout with no region around it (a message opened without the list). */
export function ynOutlookPaneRoot(doc) {
  const d = doc || document;
  const panes = Array.from(d.querySelectorAll(PANE_SELECTOR)).filter(ynOutlookShown);
  if (panes.length) return panes.length === 1 ? panes[0] : null;
  const bare = Array.from(d.querySelectorAll(CONVERSATION_SELECTOR)).filter(ynOutlookShown);
  return bare.length === 1 ? bare[0] : null;
}

/** True when anything in the pane says the page itself is warning about the
 * message: an alert with words in it, or a message bar of a warning kind. The
 * page's one empty live region does not count. */
export function ynOutlookHasWarning(root) {
  for (const el of root.querySelectorAll(ALERT_SELECTOR)) {
    if (ynOutlookShown(el) && ynOutlookLine(el)) return true;
  }
  for (const el of root.querySelectorAll(BANNER_SELECTOR)) {
    const kind = `${el.getAttribute("class") || ""} ${el.getAttribute("intent") || ""}`;
    if (BANNER_WARNING.test(kind) && ynOutlookShown(el)) return true;
  }
  return false;
}

/** The message that is open: the expanded message the pane has focused, or the
 * only expanded one. Collapsed earlier messages of a conversation show a
 * preview of their own text and are never the open message. */
export function ynOutlookOpenMessageNode(root) {
  const parts = Array.from(root.querySelectorAll(MESSAGE_PART_SELECTOR)).filter(ynOutlookShown);
  const expanded = (el) => Array.from(el.children).some((c) => c.getAttribute("aria-expanded") === "true");
  const open = parts.filter(expanded);
  const focused = open.filter((p) => p.getAttribute(FOCUSED_ATTRIBUTE) === "true");
  if (focused.length) return focused.length === 1 ? focused[0] : null;
  return open.length === 1 ? open[0] : null;
}

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/** 0 (Sunday) to 6 (Saturday) for a leading word that names a weekday ("Wed",
 * "Tues" and "Wednesday" all do), and -1 for any other word or none. */
function weekdayOf(word) {
  const w = String(word || "").toLowerCase();
  return w.length >= 3 ? WEEKDAYS.findIndex((name) => name.startsWith(w)) : -1;
}

/** The ISO date and weekday of a day the calendar has, or null for one it has
 * not (the 31st of February, a month 13). */
function calendarDay(year, month, day) {
  const at = new Date(Date.UTC(year, month - 1, day));
  if (at.getUTCFullYear() !== year || at.getUTCMonth() !== month - 1 || at.getUTCDate() !== day) return null;
  const iso = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return { iso, weekday: at.getUTCDay() };
}

/** The calendar date of the page's own date line as ISO YYYY-MM-DD, the only
 * shape the server reads, or "" when the line does not settle one day. The shape
 * this page shows is "Wed 21/01/2026 05:41". A date is read only when it can
 * mean one day, and a weekday name in front of it, when there is one, must fit
 * the day that is read, whatever the parts are:
 *   - a first part over 12 can only be a day, so the line reads day-first, and
 *     the weekday name in front of it must still fit that day: "Thu 17/9/2026"
 *     and "17/9/2026" read as 17 September, "Fri 17/9/2026" is refused (17
 *     September 2026 is a Thursday);
 *   - a second part over 12 would be a month-first day, which is not read;
 *   - with both parts 12 or under ("03/09/2026" is 3 September or 9 March) the
 *     line reads two ways and only the weekday name in front of it can choose:
 *     the one reading that falls on that weekday is kept; no weekday name, a
 *     weekday that fits neither reading, or one that fits both, is refused
 *     rather than guessed. Equal parts name one date, which the weekday must
 *     still fit.
 * A word in front of the date that names no weekday is refused on every line.
 * The time is dropped: the page does not say which zone it is in. */
export function ynOutlookIsoDate(text) {
  const m = String(text || "").match(/^(?:([A-Za-z]{3,9}),?\s+)?(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s|$)/);
  if (!m) return "";
  const first = Number(m[2]);
  const second = Number(m[3]);
  const year = Number(m[4]);
  const named = m[1] !== undefined;
  const weekday = weekdayOf(m[1]);
  if (first > 12 || second > 12) {
    const only = calendarDay(year, second, first);
    return only && (!named || only.weekday === weekday) ? only.iso : "";
  }
  if (weekday < 0) return "";
  const fits = new Set();
  for (const day of [calendarDay(year, second, first), calendarDay(year, first, second)]) {
    if (day && day.weekday === weekday) fits.add(day.iso);
  }
  return fits.size === 1 ? Array.from(fits)[0] : "";
}

/** The sender and date of the open message, or null when there is nothing
 * safe to read. Same shape as the Gmail reader's phase one, plus the sender's
 * display name. */
export function ynOutlookReadSenderNow(doc) {
  const d = doc || document;
  if (REFUSED_FOLDERS.includes(folderOf(d))) return null;
  const root = ynOutlookPaneRoot(d);
  if (!root || ynOutlookHasWarning(root)) return null;
  const node = ynOutlookOpenMessageNode(root);
  if (!node) return null;
  const from = ynOutlookOnly(node, FROM_SELECTOR, BODY_SELECTOR);
  const when = ynOutlookOnly(node, DATE_SELECTOR, BODY_SELECTOR);
  if (!from || !when) return null;
  const line = ynOutlookLine(from);
  const found = line.match(ADDRESS_PATTERN);
  const messageDateText = ynOutlookLine(when);
  const messageDate = ynOutlookIsoDate(messageDateText);
  if (!found || !messageDate) return null;
  const senderAddress = found[0];
  return {
    provider: "outlook",
    node,
    senderAddress,
    senderDomain: ynInboxDomainOf(senderAddress),
    senderName: line.slice(0, found.index).replace(/[<\s]+$/, "").trim(),
    messageDate,
    messageDateText,
  };
}

/** The subject and body of the SAME node a prior sender read returned. Checks
 * the folder, the banners and the open message again, so a message swapped in
 * between the two phases can never lend its body to the first one's sender. */
export function ynOutlookReadSubjectAndBodyNow(doc, senderResult) {
  const d = doc || document;
  if (!senderResult || !senderResult.node) return null;
  if (REFUSED_FOLDERS.includes(folderOf(d))) return null;
  const root = ynOutlookPaneRoot(d);
  if (!root || ynOutlookHasWarning(root)) return null;
  const current = ynOutlookOpenMessageNode(root);
  if (!current || current !== senderResult.node) return null;
  const bodies = current.querySelectorAll(BODY_SELECTOR);
  if (bodies.length !== 1) return null;
  return { subject: subjectOf(d, root, current), body: ynOutlookBodyText(bodies[0]) };
}

/** The subject heading the message's own subject marker is labelled by, found
 * inside the pane; empty when the page words it some other way. */
function subjectOf(doc, root, node) {
  const marker = node.querySelector(SUBJECT_SELECTOR);
  const id = marker && marker.getAttribute("aria-labelledby");
  const heading = id ? doc.getElementById(id.split(/\s+/)[0]) : null;
  if (!heading || !root.contains(heading)) return "";
  return ynOutlookLine(heading) || String(heading.getAttribute("title") || "").replace(/\s+/g, " ").trim();
}

/** Both phases at once, for a caller that reads in one go. */
export function ynOutlookReadOpenMessageNow(doc) {
  const sender = ynOutlookReadSenderNow(doc);
  if (!sender) return null;
  const content = ynOutlookReadSubjectAndBodyNow(doc, sender);
  if (!content) return null;
  return {
    provider: "outlook",
    senderAddress: sender.senderAddress,
    senderDomain: sender.senderDomain,
    senderName: sender.senderName,
    messageDate: sender.messageDate,
    subject: content.subject,
    body: content.body,
  };
}
