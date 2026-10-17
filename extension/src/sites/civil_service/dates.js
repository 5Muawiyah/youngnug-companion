// Dates and amounts as the Civil Service Jobs pages write them. A date is
// read only when it is exact: a day, a month and a year (day first), with a
// time when one is stated. Anything looser is left to the page's own words.
import { tidy } from "./text.js";

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const NAMED = /(\d{1,2})(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?,?\s+(\d{4})/;
const NUMERIC = /\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/;
const ISO = /\b(\d{4})-(\d{2})-(\d{2})\b/;

const two = (n) => String(n).padStart(2, "0");

/** The time of day a text states ("11:55pm", "5pm", "17:30"), or null. */
function timeIn(text) {
  const m = /\b(\d{1,2}):(\d{2})\s*(am|pm)?\b/.exec(text) || /\b(\d{1,2})()\s*(am|pm)\b/.exec(text);
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] === "" ? 0 : Number(m[2]);
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (m[3] === "pm" ? 12 : 0);
  }
  if (h > 23 || min > 59) return null;
  return two(h) + ":" + two(min);
}

/** {date: "YYYY-MM-DD", iso: "YYYY-MM-DD" or "YYYY-MM-DDTHH:MM:00"} for an exact
 * day-first date in `text`, else null. A time with no offset is kept as written. */
export function parseDate(text) {
  const t = tidy(text).toLowerCase();
  let y;
  let mo;
  let d;
  let m = NAMED.exec(t);
  if (m) {
    d = Number(m[1]);
    mo = MONTHS.indexOf(m[2].slice(0, 3));
    y = Number(m[3]);
  } else if ((m = NUMERIC.exec(t))) {
    d = Number(m[1]);
    mo = Number(m[2]) - 1;
    y = Number(m[3]);
  } else if ((m = ISO.exec(t))) {
    y = Number(m[1]);
    mo = Number(m[2]) - 1;
    d = Number(m[3]);
  } else return null;
  const probe = new Date(Date.UTC(y, mo, d));
  if (mo < 0 || y < 2000 || y > 2100 || probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo || probe.getUTCDate() !== d) return null;
  const date = `${y}-${two(mo + 1)}-${two(d)}`;
  const time = timeIn(t.replace(m[0], " "));
  return { date, iso: time ? `${date}T${time}:00` : date };
}

/** The pay a text states: {min, max, currency, period} with only what it states.
 * One amount is both ends; two joined as a range are the two ends; more than two,
 * or two not joined as a range, state no figure. A period is read only from its
 * own words, never assumed. */
export function parseSalary(text) {
  const t = tidy(text);
  const out = {};
  const amounts = [];
  const re = /£\s?(\d[\d,]*(?:\.\d{1,2})?)\s*(k\b)?/gi;
  let m;
  while ((m = re.exec(t))) {
    const v = Number(m[1].replace(/,/g, "")) * (m[2] ? 1000 : 1);
    if (Number.isFinite(v) && v > 0 && v <= 10000000) amounts.push({ v, start: m.index, end: re.lastIndex });
  }
  if (amounts.length) out.currency = "GBP";
  if (amounts.length === 1) {
    out.min = amounts[0].v;
    out.max = amounts[0].v;
  } else if (amounts.length === 2) {
    const between = t.slice(amounts[0].end, amounts[1].start);
    if (/^\s*(-|–|—|to)\s*$/i.test(between)) {
      out.min = Math.min(amounts[0].v, amounts[1].v);
      out.max = Math.max(amounts[0].v, amounts[1].v);
    }
  }
  const periods = new Set();
  if (/\b(per hour|an hour|hourly)\b/i.test(t)) periods.add("hour");
  if (/\b(per day|a day|daily)\b/i.test(t)) periods.add("day");
  if (/\b(per week|a week|weekly)\b/i.test(t)) periods.add("week");
  if (/\b(per month|a month|monthly)\b/i.test(t)) periods.add("month");
  if (/\b(per year|a year|annually|per annum|p\.?a\.?)\b/i.test(t)) periods.add("year");
  if (periods.size === 1 && out.min !== undefined) out.period = [...periods][0];
  return out;
}
