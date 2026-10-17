(() => {
  // extension/src/inbox/common/index.js
  var YN_INBOX_TWO_LABEL_UK_SUFFIXES = /* @__PURE__ */ new Set([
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
    "mod.uk"
  ]);
  function ynInboxRegistrableDomain(hostname) {
    const host = String(hostname || "").trim().toLowerCase().replace(/^\*\.|\.$/g, "");
    if (!host || !/^[a-z0-9.-]+$/.test(host)) return "";
    const labels = host.split(".").filter(Boolean);
    if (labels.length < 2) return "";
    const lastTwo = labels.slice(-2).join(".");
    if (labels.length >= 3 && YN_INBOX_TWO_LABEL_UK_SUFFIXES.has(lastTwo)) {
      return labels.slice(-3).join(".");
    }
    return lastTwo;
  }
  function ynInboxSameRegistrableDomain(a, b) {
    const da = ynInboxRegistrableDomain(a);
    const db = ynInboxRegistrableDomain(b);
    return !!da && da === db;
  }
  function ynInboxDomainOf(addressOrHost) {
    const v = String(addressOrHost || "").trim();
    const at = v.lastIndexOf("@");
    return at === -1 ? v : v.slice(at + 1);
  }
  var YN_INBOX_MONTHS = {
    january: 1,
    jan: 1,
    february: 2,
    feb: 2,
    march: 3,
    mar: 3,
    april: 4,
    apr: 4,
    may: 5,
    june: 6,
    jun: 6,
    july: 7,
    jul: 7,
    august: 8,
    aug: 8,
    september: 9,
    sept: 9,
    sep: 9,
    october: 10,
    oct: 10,
    november: 11,
    nov: 11,
    december: 12,
    dec: 12
  };
  var YN_INBOX_MONTH = "(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)";
  var YN_INBOX_DAY_FIRST = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+of)?\\s+${YN_INBOX_MONTH}\\b(?:,?\\s+(\\d{4}))?`, "g");
  var YN_INBOX_MONTH_FIRST = new RegExp(`\\b${YN_INBOX_MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4}))?`, "g");
  var YN_INBOX_NUMERIC = /\b(\d{4})-(\d{2})-(\d{2})\b|\b(\d{1,2})[/.](\d{1,2})[/.](\d{4})\b/g;
  var YN_INBOX_FOREIGN_ZONE = /^\s*(?:\(?\s*)?(?:utc|est|edt|cst|cdt|pst|pdt|cet|cest|ist|aest|aedt|gmt ?[+-]|[+-]\d{2}:?\d{2}|eastern|pacific|central european)/;
  function ynInboxTimeIn(text) {
    let h;
    let mi = 0;
    let ap;
    let m = text.match(/(?:^|[^\d.:])(\d{1,2})[:.](\d{2})\s*(am|pm)?(?!\d)/);
    if (m) {
      h = Number(m[1]);
      mi = Number(m[2]);
      ap = m[3];
    } else if (m = text.match(/(?:^|[^\d.:])(\d{1,2})\s*(am|pm)\b/)) {
      h = Number(m[1]);
      ap = m[2];
    } else if (m = text.match(/\b(noon|midday)\b/)) {
      h = 12;
    } else return null;
    if (ap) {
      if (h < 1 || h > 12) return null;
      h = h % 12 + (ap === "pm" ? 12 : 0);
    }
    if (h > 23 || mi > 59) return null;
    return { h, mi, at: m.index + m[0].length };
  }
  function ynInboxTimeNear(t, start, end) {
    const after = t.slice(end, end + 40);
    const hit = ynInboxTimeIn(after);
    if (hit) return { h: hit.h, mi: hit.mi, foreign: YN_INBOX_FOREIGN_ZONE.test(after.slice(hit.at)) };
    const before = ynInboxTimeIn(t.slice(Math.max(0, start - 30), start));
    return before ? { h: before.h, mi: before.mi, foreign: false } : null;
  }
  function ynInboxClauseOf(t, start, end) {
    const lo = Math.max(0, start - 120);
    const head = t.slice(lo, start);
    const cut = Math.max(head.lastIndexOf(". "), head.lastIndexOf("! "), head.lastIndexOf("? "), head.lastIndexOf("; "));
    const tail = t.slice(end, end + 120);
    const stop = tail.match(/[.!?;](?:\s|$)/);
    return t.slice(cut === -1 ? lo : lo + cut + 2, stop ? end + stop.index : end + tail.length);
  }
  function ynInboxDateParts(t) {
    const out = [];
    const taken = (s, e) => out.some((o) => s < o.end && e > o.start);
    const push = (y, m, d, s, e) => {
      if (!taken(s, e)) out.push({ y, m, d, start: s, end: e, time: ynInboxTimeNear(t, s, e) });
    };
    for (const m of t.matchAll(YN_INBOX_DAY_FIRST)) push(m[3] ? Number(m[3]) : null, YN_INBOX_MONTHS[m[2]], Number(m[1]), m.index, m.index + m[0].length);
    for (const m of t.matchAll(YN_INBOX_MONTH_FIRST)) push(m[3] ? Number(m[3]) : null, YN_INBOX_MONTHS[m[1]], Number(m[2]), m.index, m.index + m[0].length);
    for (const m of t.matchAll(YN_INBOX_NUMERIC)) {
      if (m[1]) push(Number(m[1]), Number(m[2]), Number(m[3]), m.index, m.index + m[0].length);
      else if (Number(m[4]) > 12 && Number(m[5]) <= 12) push(Number(m[6]), Number(m[5]), Number(m[4]), m.index, m.index + m[0].length);
    }
    return out.sort((a, b) => a.start - b.start);
  }
  function ynInboxPad(n) {
    return String(n).padStart(2, "0");
  }
  function ynInboxMessageDay(headerText) {
    const t = String(headerText == null ? "" : headerText).toLowerCase().replace(/\s+/g, " ").trim();
    for (const c of ynInboxDateParts(t)) {
      if (c.y == null || c.y < 2e3 || c.y > 2100) continue;
      const probe = new Date(Date.UTC(c.y, c.m - 1, c.d));
      if (probe.getUTCMonth() !== c.m - 1 || probe.getUTCDate() !== c.d) continue;
      return `${c.y}-${ynInboxPad(c.m)}-${ynInboxPad(c.d)}`;
    }
    return null;
  }
  function ynInboxLondonParts(ms) {
    const f = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/London",
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    });
    const o = {};
    for (const p of f.formatToParts(new Date(ms))) o[p.type] = p.value;
    return { y: Number(o.year), m: Number(o.month), d: Number(o.day), h: Number(o.hour), mi: Number(o.minute) };
  }
  function ynInboxLondonOffset(y, m, d, h, mi) {
    const wall = Date.UTC(y, m - 1, d, h, mi);
    const hits = [0, 60].filter((off) => {
      const p = ynInboxLondonParts(wall - off * 6e4);
      return p.y === y && p.m === m && p.d === d && p.h === h && p.mi === mi;
    });
    return hits.length === 1 ? hits[0] : null;
  }
  function ynInboxResolveDate(c, anchorDay) {
    if (c.time && c.time.foreign) return null;
    const [ay, am, ad] = anchorDay ? anchorDay.split("-").map(Number) : [null, null, null];
    let y = c.y;
    if (y == null) {
      if (!anchorDay) return null;
      y = ay;
      if (Date.UTC(y, c.m - 1, c.d) < Date.UTC(ay, am - 1, ad)) y += 1;
      if ((Date.UTC(y, c.m - 1, c.d) - Date.UTC(ay, am - 1, ad)) / 864e5 > 120) return null;
    }
    const day = Date.UTC(y, c.m - 1, c.d);
    const probe = new Date(day);
    if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== c.m - 1 || probe.getUTCDate() !== c.d) return null;
    if (anchorDay) {
      const ahead = (day - Date.UTC(ay, am - 1, ad)) / 864e5;
      if (ahead < 0 || ahead > 400) return null;
    } else if (y < 2e3 || y > 2100) return null;
    const date = `${y}-${ynInboxPad(c.m)}-${ynInboxPad(c.d)}`;
    if (!c.time) return date;
    const off = ynInboxLondonOffset(y, c.m, c.d, c.time.h, c.time.mi);
    if (off == null) return null;
    return `${date}T${ynInboxPad(c.time.h)}:${ynInboxPad(c.time.mi)}:00+${ynInboxPad(Math.floor(off / 60))}:${ynInboxPad(off % 60)}`;
  }
  var YN_INBOX_NOT_THE_EVENT = /(?:closing date|closes on|close on|apply by|applications? (?:close|closes|closing)|start date|starting date|available from|available to start|notice|date of birth|born|posted|published|registered|copyright|©|sent on|valid (?:until|for)|salary review)/;
  var YN_INBOX_EVENT_CUE = {
    interview: /\b(?:interview|call|meeting|chat|conversation|slot|scheduled|confirmed|date|when|details)\b/,
    assessment: /\b(?:assessment|test|exercise|challenge|deadline|due|complete|expires?|closes?|before|by|until)\b/
  };
  function ynInboxStatedDate(text, kind, messageDay) {
    const cue = YN_INBOX_EVENT_CUE[kind];
    if (!cue) return null;
    const t = String(text == null ? "" : text).toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim();
    const anchor = /^\d{4}-\d{2}-\d{2}$/.test(messageDay || "") ? messageDay : null;
    const days = /* @__PURE__ */ new Map();
    for (const c of ynInboxDateParts(t)) {
      if (YN_INBOX_NOT_THE_EVENT.test(ynInboxClauseOf(t, c.start, c.end))) continue;
      if (!cue.test(t.slice(Math.max(0, c.start - 90), c.end + 60))) continue;
      const iso = ynInboxResolveDate(c, anchor);
      if (!iso) continue;
      const day2 = iso.slice(0, 10);
      const times2 = days.get(day2) || /* @__PURE__ */ new Set();
      if (iso.length > 10) times2.add(iso);
      days.set(day2, times2);
    }
    if (days.size !== 1) return null;
    const [[day, times]] = [...days];
    if (times.size > 1) return null;
    return times.size ? [...times][0] : day;
  }
  var YN_INBOX_MONTH_ABBR = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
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
})();
if (typeof window !== "undefined") {
  window.ynInboxRegistrableDomain = globalThis.ynInboxRegistrableDomain;
  window.ynInboxSameRegistrableDomain = globalThis.ynInboxSameRegistrableDomain;
  window.ynInboxDomainOf = globalThis.ynInboxDomainOf;
}
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    ynInboxRegistrableDomain: globalThis.ynInboxRegistrableDomain,
    ynInboxSameRegistrableDomain: globalThis.ynInboxSameRegistrableDomain,
    ynInboxDomainOf: globalThis.ynInboxDomainOf,
  };
}
