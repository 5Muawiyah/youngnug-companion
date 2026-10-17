// background.js — the daily read itself. When a site's alarm goes off the
// runner:
//
//   1. passes the gates (read_gates.js) in order and stops silently at the
//      first that fails: master, site, sync, permission, signed in, stopped;
//   2. reads nothing if the site was already read within the last day;
//   3. reads the site's applications page once: by fetch, parsed in the
//      offscreen page (read_page.js), or in a background tab for a site whose
//      page draws itself (read_tab.js);
//   4. on a check, a sign-in wall or a page it does not know: switches that
//      site's daily read off, clears its alarm and says so once
//      (read_notice.js);
//   5. otherwise sends what the page listed through YN_SYNC, the same handler
//      every reader uses, and tells the student what changed, with an Undo.
//
// It reads and it sends; it never clicks, submits or dispatches an event on a
// page. The reads of different sites run one after another, so two alarms at
// the same moment never share the one offscreen page.
import { ynHandleSyncMessages } from "./msg_sync.js";
import { ynReadGate } from "./read_gates.js";
import { ynReadSites, ynReadRecord, ynReadReadToday } from "./read_state.js";
import { ynReadClearAlarm, ynReadAlarmSite } from "./read_alarms.js";
import { ynReadViaFetch } from "./read_page.js";
import { ynReadViaTab } from "./read_tab.js";
import { ynReadNoticeStopped, ynReadNoticeResults } from "./read_notice.js";

let ynReadChain = Promise.resolve();

/** Run one site's daily read after any read already under way. Answers what
 * happened: {ran: false, stoppedAt} when a gate or the once-a-day rule held
 * it back, else {ran: true, outcome, ...}. */
function ynReadRunSite(siteId) {
  const run = ynReadChain.then(() => ynReadRunSiteNow(siteId));
  ynReadChain = run.catch(() => {});
  return run;
}

/** The alarm listener: only the daily read's own alarms are ours. */
function ynReadOnAlarm(alarm) {
  const siteId = ynReadAlarmSite(alarm && alarm.name);
  if (!siteId) return undefined;
  return ynReadRunSite(siteId).catch(() => undefined);
}

async function ynReadSwitchOff(site) {
  const tracking = await ynTrackingRead(chrome.storage.local);
  tracking.sync[site.id] = false;
  await ynTrackingWrite(chrome.storage.local, tracking);
  await ynReadClearAlarm(site.id);
}

async function ynReadStop(site, result) {
  await ynReadSwitchOff(site);
  const noticed = await ynReadNoticeStopped(site, result.stop);
  await ynReadRecord(site.id, { outcome: "stopped", stop: result.stop, detail: result.detail, noticed });
  return { ran: true, outcome: "stopped", stop: result.stop, detail: result.detail, noticed };
}

function ynReadCount(results, kind) {
  return results.filter((r) => r && r.result === kind).length;
}

async function ynReadSend(site, entries) {
  if (!entries.length) {
    await ynReadRecord(site.id, { outcome: "empty", entries: 0 });
    return { ran: true, outcome: "empty" };
  }
  const answer = await ynHandleSyncMessages(
    {
      type: "YN_SYNC",
      origin: "site_page",
      site: site.id,
      readAt: new Date().toISOString(),
      entries,
    },
    {},
  );
  // A long list goes in calls of 200: even when a later call fails, what the
  // earlier ones changed is still the student's to undo.
  const results = Array.isArray(answer && answer.results) ? answer.results : [];
  const added = ynReadCount(results, "added");
  const updated = ynReadCount(results, "moved");
  const noticed = await ynReadNoticeResults(site, results);
  if (!answer || !answer.ok) {
    const detail = String((answer && answer.error) || "the tracker did not answer").slice(0, 120);
    await ynReadRecord(site.id, { outcome: "failed", detail, entries: entries.length, added, updated });
    return { ran: true, outcome: "failed", detail, added, updated, noticed };
  }
  await ynReadRecord(site.id, { outcome: "read", entries: entries.length, added, updated });
  return { ran: true, outcome: "read", entries: entries.length, added, updated, noticed };
}

async function ynReadRunSiteNow(siteId) {
  const site = ynReadSites().find((s) => s.id === siteId);
  if (!site) return { ran: false, stoppedAt: "unknown" };
  const gate = await ynReadGate(site);
  if (!gate.ok) return { ran: false, stoppedAt: gate.at };
  if (await ynReadReadToday(site.id)) return { ran: false, stoppedAt: "today" };

  // Stamped before the page is fetched, so a read that dies half way is not
  // started again at once.
  await ynReadRecord(site.id, { at: Date.now(), outcome: "reading" });

  let result;
  try {
    result = site.applicationsPage.mode === "tab" ? await ynReadViaTab(site) : await ynReadViaFetch(site);
  } catch (e) {
    result = { kind: "failed", detail: String((e && e.message) || e).slice(0, 120) };
  }
  if (result.kind === "failed") {
    await ynReadRecord(site.id, { outcome: "failed", detail: result.detail });
    return { ran: true, outcome: "failed", detail: result.detail };
  }

  // The student may have switched it off while the page was loading.
  const again = await ynReadGate(site);
  if (!again.ok) return { ran: true, outcome: "dropped", stoppedAt: again.at };

  if (result.stop) return ynReadStop(site, result);
  return ynReadSend(site, result.entries);
}

export { ynReadRunSite, ynReadOnAlarm, ynReadSwitchOff };
