// inbox/common.js — shared helpers for the inbox readers and the
// verified-sender rule (sender_rule.js). No dependency: a small,
// UK-and-common-gTLD-aware registrable-domain function, not a full public
// suffix list. It only has to be right for the shapes real recruiting mail
// actually uses (a company's own apex or www/careers/talent subdomain
// under .co.uk/.com/.org.uk/etc, or a platform's own sending domain), which
// is what sender_rule.js and its server-side mirror both
// need it for. It is deliberately conservative: a domain shape it does not
// recognise falls back to "last two labels", the same answer a plain
// non-PSL-aware split would give, so it never invents a shorter registrable
// domain than the truth for an unusual TLD.
//
// The two-label UK suffixes below are the ones GOV.UK's own Domain
// Registration list documents as second-level: gov.uk, ac.uk, org.uk,
// ltd.uk, plc.uk, me.uk, net.uk, sch.uk, nhs.uk, police.uk, mod.uk
// (https://www.gov.uk/guidance/list-of-registered-domain-names).

const YN_INBOX_TWO_LABEL_UK_SUFFIXES = new Set([
  "co.uk",
  "org.uk",
  "gov.uk",
  "ac.uk",
  "ltd.uk",
  "plc.uk",
  "me.uk",
  "net.uk",
  "sch.uk",
  "nhs.uk",
  "police.uk",
  "mod.uk",
]);

/**
 * The registrable domain of a hostname: the apex a company or platform
 * actually registers, stripping subdomains but never merging two different
 * apexes into one. "careers.hsbc.co.uk" -> "hsbc.co.uk";
 * "hsbc-careers.co.uk" -> "hsbc-careers.co.uk" (a DIFFERENT registrable
 * domain — this function must never treat the two as equal, which is the
 * whole point of the lookalike-domain refusal). Returns "" for anything
 * that is not a plausible hostname.
 */
function ynInboxRegistrableDomain(hostname) {
  const host = String(hostname || "")
    .trim()
    .toLowerCase()
    .replace(/^\*\.|\.$/g, "");
  if (!host || !/^[a-z0-9.-]+$/.test(host)) return "";
  const labels = host.split(".").filter(Boolean);
  if (labels.length < 2) return "";
  const lastTwo = labels.slice(-2).join(".");
  if (labels.length >= 3 && YN_INBOX_TWO_LABEL_UK_SUFFIXES.has(lastTwo)) {
    return labels.slice(-3).join(".");
  }
  return lastTwo;
}

/** True when two hostnames (or an address's domain part) share a
 * registrable domain — the ONE equality test sender_rule.js's "employer's
 * own site" branch uses, so a subdomain is accepted but a lookalike apex
 * ("hsbc-careers.co.uk" vs "hsbc.co.uk") never is. */
function ynInboxSameRegistrableDomain(a, b) {
  const da = ynInboxRegistrableDomain(a);
  const db = ynInboxRegistrableDomain(b);
  return !!da && da === db;
}

/** The domain part of an email address, or the hostname itself when given
 * one directly — both readers hand this whichever they have. */
function ynInboxDomainOf(addressOrHost) {
  const v = String(addressOrHost || "").trim();
  const at = v.lastIndexOf("@");
  return at === -1 ? v : v.slice(at + 1);
}

// ─── dates ──────────────────────────────────────────────────────────────
// What a message says about WHEN, read only from an exact day and month in
// the text (never from "tomorrow", "next Tuesday" or "in two weeks") and
// anchored to the day the message itself was sent.

const YN_INBOX_MONTHS = {
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4, may: 5,
  june: 6, jun: 6, july: 7, jul: 7, august: 8, aug: 8, september: 9, sept: 9, sep: 9,
  october: 10, oct: 10, november: 11, nov: 11, december: 12, dec: 12,
};
const YN_INBOX_MONTH = "(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)";
const YN_INBOX_DAY_FIRST = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+of)?\\s+${YN_INBOX_MONTH}\\b(?:,?\\s+(\\d{4}))?`, "g");
const YN_INBOX_MONTH_FIRST = new RegExp(`\\b${YN_INBOX_MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4}))?`, "g");
const YN_INBOX_NUMERIC = /\b(\d{4})-(\d{2})-(\d{2})\b|\b(\d{1,2})[/.](\d{1,2})[/.](\d{4})\b/g;
const YN_INBOX_FOREIGN_ZONE = /^\s*(?:\(?\s*)?(?:utc|est|edt|cst|cdt|pst|pdt|cet|cest|ist|aest|aedt|gmt ?[+-]|[+-]\d{2}:?\d{2}|eastern|pacific|central european)/;

/** The first clock time in `text` (14:30, 2.30pm, 10am, noon): {h, mi, at}, or null. */
function ynInboxTimeIn(text) {
  let h;
  let mi = 0;
  let ap;
  let m = text.match(/(?:^|[^\d.:])(\d{1,2})[:.](\d{2})\s*(am|pm)?(?!\d)/);
  if (m) { h = Number(m[1]); mi = Number(m[2]); ap = m[3]; }
  else if ((m = text.match(/(?:^|[^\d.:])(\d{1,2})\s*(am|pm)\b/))) { h = Number(m[1]); ap = m[2]; }
  else if ((m = text.match(/\b(noon|midday)\b/))) { h = 12; }
  else return null;
  if (ap) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (ap === "pm" ? 12 : 0);
  }
  if (h > 23 || mi > 59) return null;
  return { h, mi, at: m.index + m[0].length };
}

/** The wall-clock time written right after (or just before) a date, or null.
 * `foreign` is true when a zone other than London's is named beside it. */
function ynInboxTimeNear(t, start, end) {
  const after = t.slice(end, end + 40);
  const hit = ynInboxTimeIn(after);
  if (hit) return { h: hit.h, mi: hit.mi, foreign: YN_INBOX_FOREIGN_ZONE.test(after.slice(hit.at)) };
  const before = ynInboxTimeIn(t.slice(Math.max(0, start - 30), start));
  return before ? { h: before.h, mi: before.mi, foreign: false } : null;
}

/** The sentence a day-and-month sits in (a full stop inside "2.30pm" does not end it). */
function ynInboxClauseOf(t, start, end) {
  const lo = Math.max(0, start - 120);
  const head = t.slice(lo, start);
  const cut = Math.max(head.lastIndexOf(". "), head.lastIndexOf("! "), head.lastIndexOf("? "), head.lastIndexOf("; "));
  const tail = t.slice(end, end + 120);
  const stop = tail.match(/[.!?;](?:\s|$)/);
  return t.slice(cut === -1 ? lo : lo + cut + 2, stop ? end + stop.index : end + tail.length);
}

/** Every exact day-and-month in `t` (already normalised): {y|null, m, d, start, end, time}. */
function ynInboxDateParts(t) {
  const out = [];
  const taken = (s, e) => out.some((o) => s < o.end && e > o.start);
  const push = (y, m, d, s, e) => { if (!taken(s, e)) out.push({ y, m, d, start: s, end: e, time: ynInboxTimeNear(t, s, e) }); };
  for (const m of t.matchAll(YN_INBOX_DAY_FIRST)) push(m[3] ? Number(m[3]) : null, YN_INBOX_MONTHS[m[2]], Number(m[1]), m.index, m.index + m[0].length);
  for (const m of t.matchAll(YN_INBOX_MONTH_FIRST)) push(m[3] ? Number(m[3]) : null, YN_INBOX_MONTHS[m[1]], Number(m[2]), m.index, m.index + m[0].length);
  for (const m of t.matchAll(YN_INBOX_NUMERIC)) {
    if (m[1]) push(Number(m[1]), Number(m[2]), Number(m[3]), m.index, m.index + m[0].length);
    else if (Number(m[4]) > 12 && Number(m[5]) <= 12) push(Number(m[6]), Number(m[5]), Number(m[4]), m.index, m.index + m[0].length);
    // 03/04/2026 could be the 3rd of April or the 4th of March: no guess
  }
  return out.sort((a, b) => a.start - b.start);
}

function ynInboxPad(n) {
  return String(n).padStart(2, "0");
}

/** The calendar day (YYYY-MM-DD) a message header's date text names, or null.
 * The header carries a year ("Tue, 13 Oct 2026, 09:15"). */
function ynInboxMessageDay(headerText) {
  const t = String(headerText == null ? "" : headerText).toLowerCase().replace(/\s+/g, " ").trim();
  for (const c of ynInboxDateParts(t)) {
    if (c.y == null || c.y < 2000 || c.y > 2100) continue;
    const probe = new Date(Date.UTC(c.y, c.m - 1, c.d));
    if (probe.getUTCMonth() !== c.m - 1 || probe.getUTCDate() !== c.d) continue;
    return `${c.y}-${ynInboxPad(c.m)}-${ynInboxPad(c.d)}`;
  }
  return null;
}

function ynInboxLondonParts(ms) {
  const f = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  });
  const o = {};
  for (const p of f.formatToParts(new Date(ms))) o[p.type] = p.value;
  return { y: Number(o.year), m: Number(o.month), d: Number(o.day), h: Number(o.hour), mi: Number(o.minute) };
}

/** Minutes ahead of UTC in London at this wall-clock moment, or null when the
 * moment does not exist (clocks going forward) or happens twice (going back). */
function ynInboxLondonOffset(y, m, d, h, mi) {
  const wall = Date.UTC(y, m - 1, d, h, mi);
  const hits = [0, 60].filter((off) => {
    const p = ynInboxLondonParts(wall - off * 60000);
    return p.y === y && p.m === m && p.d === d && p.h === h && p.mi === mi;
  });
  return hits.length === 1 ? hits[0] : null;
}

/** One candidate to an ISO text: a date, or a date and time with London's
 * offset. Null for a year the message cannot fix, a day before the message's
 * own, a day over a year after it, or an impossible day. */
function ynInboxResolveDate(c, anchorDay) {
  if (c.time && c.time.foreign) return null;
  const [ay, am, ad] = anchorDay ? anchorDay.split("-").map(Number) : [null, null, null];
  let y = c.y;
  if (y == null) {
    if (!anchorDay) return null;
    y = ay;
    if (Date.UTC(y, c.m - 1, c.d) < Date.UTC(ay, am - 1, ad)) y += 1;
    // A year-less date that has to roll into next year to stay ahead is far more
    // likely a past date ("3 October" in a message of 13 October) than an event
    // that distant: read nothing rather than guess.
    if ((Date.UTC(y, c.m - 1, c.d) - Date.UTC(ay, am - 1, ad)) / 86400000 > 120) return null;
  }
  const day = Date.UTC(y, c.m - 1, c.d);
  const probe = new Date(day);
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== c.m - 1 || probe.getUTCDate() !== c.d) return null;
  if (anchorDay) {
    const ahead = (day - Date.UTC(ay, am - 1, ad)) / 86400000;
    if (ahead < 0 || ahead > 400) return null;
  } else if (y < 2000 || y > 2100) return null;
  const date = `${y}-${ynInboxPad(c.m)}-${ynInboxPad(c.d)}`;
  if (!c.time) return date;
  const off = ynInboxLondonOffset(y, c.m, c.d, c.time.h, c.time.mi);
  if (off == null) return null;
  return `${date}T${ynInboxPad(c.time.h)}:${ynInboxPad(c.time.mi)}:00+${ynInboxPad(Math.floor(off / 60))}:${ynInboxPad(off % 60)}`;
}

// A day-and-month that is not the day of the event: an application window,
// a start date, when someone is free from, a notice period, when the message
// was posted or the company registered.
const YN_INBOX_NOT_THE_EVENT = /(?:closing date|closes on|close on|apply by|applications? (?:close|closes|closing)|start date|starting date|available from|available to start|notice|date of birth|born|posted|published|registered|copyright|©|sent on|valid (?:until|for)|salary review)/;
// What a day-and-month sits beside when it IS the event.
const YN_INBOX_EVENT_CUE = {
  interview: /\b(?:interview|call|meeting|chat|conversation|slot|scheduled|confirmed|date|when|details)\b/,
  assessment: /\b(?:assessment|test|exercise|challenge|deadline|due|complete|expires?|closes?|before|by|until)\b/,
};

/**
 * The one day (and time, if stated) an interview or assessment message says
 * the event is on: an ISO text in Europe/London, or null. `kind` is
 * "interview" or "assessment"; `messageDay` is ynInboxMessageDay of the
 * message's own header. Null unless exactly one day qualifies, so a choice of
 * slots or a window of dates gives nothing rather than a guess.
 */
function ynInboxStatedDate(text, kind, messageDay) {
  const cue = YN_INBOX_EVENT_CUE[kind];
  if (!cue) return null;
  const t = String(text == null ? "" : text).toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim();
  const anchor = /^\d{4}-\d{2}-\d{2}$/.test(messageDay || "") ? messageDay : null;
  const days = new Map();
  for (const c of ynInboxDateParts(t)) {
    if (YN_INBOX_NOT_THE_EVENT.test(ynInboxClauseOf(t, c.start, c.end))) continue;
    if (!cue.test(t.slice(Math.max(0, c.start - 90), c.end + 60))) continue;
    const iso = ynInboxResolveDate(c, anchor);
    if (!iso) continue;
    const day = iso.slice(0, 10);
    const times = days.get(day) || new Set();
    if (iso.length > 10) times.add(iso);
    days.set(day, times);
  }
  if (days.size !== 1) return null;
  const [[day, times]] = [...days];
  if (times.size > 1) return null;
  return times.size ? [...times][0] : day;
}

// Migrated by the Companion's modular build (see extension/src/index.js):
// every one of this file's names is exposed onto globalThis, and the build
// script's own node_exports footer (extension/src/entries.json) does
// the module.exports/window.X mirroring OUTSIDE this bundle — never written
// here, see scripts/build_extension.py's build_one().
const YN_INBOX_MONTH_ABBR = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** An ISO date, or date and time, as the card words it: "20 Oct 2026, 10:00"
 * or "22 Oct 2026". The clock is read off the text as written (London's), never
 * through the browser's own zone. "" for anything that is not one. */
function ynInboxDateLabel(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(String(iso || ""));
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return "";
  const day = `${Number(m[3])} ${YN_INBOX_MONTH_ABBR[Number(m[2]) - 1]} ${m[1]}`;
  return m[4] ? `${day}, ${m[4]}:${m[5]}` : day;
}

globalThis.ynInboxDateLabel = ynInboxDateLabel;
globalThis.ynInboxRegistrableDomain = ynInboxRegistrableDomain;
globalThis.ynInboxSameRegistrableDomain = ynInboxSameRegistrableDomain;
globalThis.ynInboxDomainOf = ynInboxDomainOf;
globalThis.ynInboxMessageDay = ynInboxMessageDay;
globalThis.ynInboxStatedDate = ynInboxStatedDate;
globalThis.ynInboxLondonOffset = ynInboxLondonOffset;
