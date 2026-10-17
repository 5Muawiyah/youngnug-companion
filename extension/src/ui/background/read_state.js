// background.js — what the daily read remembers: which sites have one, when
// each last ran and how it ended. One object in chrome.storage.local, keyed
// by site id:
//
//   ynDailyRead = { <site>: { at, outcome, stop?, detail?, entries?, added?,
//                             updated? } }
//
//   at       when the last read began (epoch milliseconds)
//   outcome  "read" (the page was read and sent), "empty" (it listed nothing),
//            "stopped" (a check, a sign-in wall or an unknown page: the daily
//            read was switched off), "failed" (the page could not be fetched
//            or sent; tried again at the next alarm)
//   stop     for "stopped": "challenge" or "unrecognised"
//
// The `at` stamp is also how a site is read at most once a day: a second
// alarm inside YN_READ_MIN_GAP_MS of the last one reads nothing.

const YN_READ_STATE_KEY = "ynDailyRead";
const YN_READ_MIN_GAP_MS = 20 * 60 * 60 * 1000;

/** The registry sites that have a daily read (the four job sites). */
function ynReadSites() {
  const all = Array.isArray(globalThis.YN_SITES) ? globalThis.YN_SITES : [];
  const withRead = Array.isArray(globalThis.YN_TRACKING_SYNC_SITES) ? globalThis.YN_TRACKING_SYNC_SITES : [];
  return all.filter((site) => withRead.includes(site.id));
}

async function ynReadState() {
  const got = await chrome.storage.local.get({ [YN_READ_STATE_KEY]: {} });
  const state = got[YN_READ_STATE_KEY];
  return state && typeof state === "object" && !Array.isArray(state) ? state : {};
}

/** Merge `patch` into one site's record and store it. */
async function ynReadRecord(siteId, patch) {
  const state = await ynReadState();
  state[siteId] = { ...(state[siteId] || {}), ...patch };
  await chrome.storage.local.set({ [YN_READ_STATE_KEY]: state });
  return state[siteId];
}

/** Has this site been read within the last day? */
async function ynReadReadToday(siteId) {
  const last = (await ynReadState())[siteId];
  return !!(last && Number.isFinite(last.at) && Date.now() - last.at < YN_READ_MIN_GAP_MS);
}

export { YN_READ_STATE_KEY, YN_READ_MIN_GAP_MS, ynReadSites, ynReadState, ynReadRecord, ynReadReadToday };
