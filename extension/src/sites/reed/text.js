// Reed: the small text and date helpers the Reed readers share. They stand in
// this folder because a site's content bundle carries no shared text helper.

/** An element's text with runs of space folded, or "". */
export function text(el) {
  return el ? (el.textContent || "").replace(/\s+/g, " ").trim() : "";
}

/** Text as the student sees it, line breaks kept (innerText where the page
 * has it, textContent in a parsed copy of the page). */
export function visibleText(el) {
  if (!el) return "";
  const raw = el.innerText == null ? el.textContent : el.innerText;
  return String(raw || "")
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
}

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

function iso(year, month, day) {
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return "";
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return "";
  return [year, String(month).padStart(2, "0"), String(day).padStart(2, "0")].join("-");
}

/** An exact date written the way Reed writes it, as an ISO date: "15 January
 * 2026", "15 Jan 2026" or "15/01/2026" (day first). Anything else gives "". */
export function exactDate(raw) {
  const s = String(raw || "").trim();
  let m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (m) return iso(Number(m[3]), Number(m[2]), Number(m[1]));
  m = /(?:^|\s)(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})(?:\s|$)/.exec(s);
  if (m) {
    const name = m[2].toLowerCase();
    const index = MONTHS.findIndex((full) => full === name || (name.length >= 3 && full.startsWith(name)));
    if (index >= 0) return iso(Number(m[3]), index + 1, Number(m[1]));
  }
  return "";
}

/** A date at day precision the server accepts: an exact date as ISO, or
 * "today", "yesterday" or "N days ago". Weeks and months are not a date; they
 * give "" and the page's own words stay where they were shown. */
export function dayDate(raw) {
  const exact = exactDate(raw);
  if (exact) return exact;
  const s = String(raw || "").toLowerCase();
  if (/\btoday\b/.test(s)) return "today";
  if (/\byesterday\b/.test(s)) return "yesterday";
  const m = /\b(\d{1,3})\s+days?\s+ago\b/.exec(s);
  return m ? m[1] + " days ago" : "";
}
