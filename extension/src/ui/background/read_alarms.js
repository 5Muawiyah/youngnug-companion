// background.js — the daily read's schedule. One chrome.alarms alarm per job
// site, named "yn-read-<site>", exists exactly while the site's daily-read
// switch is on (with the site's own switch and the master above it). It is
// created with a first time chosen at random between one and twenty-four
// hours from now, and repeats every 1440 minutes, so students do not all read
// a site at the same moment and a read never lands at a time the student
// chose. Switching the daily read off, the site off or the master off clears
// the alarm; so does a read that stops on a check.
//
// Alarms are not guaranteed to survive a browser restart or an update, so the
// worker puts them back from the stored settings at start-up, and again
// whenever the stored settings change, from any page.
import { ynReadSites } from "./read_state.js";

const YN_READ_ALARM_PREFIX = "yn-read-";
const YN_READ_PERIOD_MINUTES = 1440;
const YN_READ_FIRST_MIN_MS = 60 * 60 * 1000;
const YN_READ_FIRST_MAX_MS = 24 * 60 * 60 * 1000;

function ynReadAlarmName(siteId) {
  return YN_READ_ALARM_PREFIX + siteId;
}

/** The site id an alarm name stands for, or null for any other alarm. */
function ynReadAlarmSite(name) {
  const text = String(name == null ? "" : name);
  return text.startsWith(YN_READ_ALARM_PREFIX) && text.length > YN_READ_ALARM_PREFIX.length
    ? text.slice(YN_READ_ALARM_PREFIX.length)
    : null;
}

/** When the first read of a newly switched-on site is due: one to twenty-four
 * hours from now, at random. */
function ynReadFirstWhen() {
  const span = YN_READ_FIRST_MAX_MS - YN_READ_FIRST_MIN_MS;
  return Date.now() + YN_READ_FIRST_MIN_MS + Math.floor(Math.random() * span);
}

async function ynReadClearAlarm(siteId) {
  if (typeof chrome === "undefined" || !chrome.alarms) return;
  await chrome.alarms.clear(ynReadAlarmName(siteId));
}

/** Make the alarms match `tracking` (the stored settings when none is given):
 * one for every site whose daily read is on, none for the rest. An alarm that
 * is already there is left alone, so its time of day does not move. */
async function ynReadReconcileAlarms(tracking) {
  if (typeof chrome === "undefined" || !chrome.alarms || !chrome.storage) return;
  const settings = tracking || (await ynTrackingRead(chrome.storage.local));
  for (const site of ynReadSites()) {
    const name = ynReadAlarmName(site.id);
    const wanted = ynTrackingSyncOn(settings, site.id);
    const existing = await chrome.alarms.get(name);
    if (wanted && !existing) {
      await chrome.alarms.create(name, {
        when: ynReadFirstWhen(),
        periodInMinutes: YN_READ_PERIOD_MINUTES,
      });
    } else if (!wanted && existing) {
      await chrome.alarms.clear(name);
    }
  }
}

/** The storage listener: the tracking settings changed, so the alarms follow.
 * Registered by the worker at its top level, so a change wakes a sleeping
 * worker; the settings helpers are read when it runs, not before. */
function ynReadOnStorageChanged(changes, area) {
  if (area !== "local" || !changes || !changes[YN_TRACKING_KEY]) return undefined;
  const next = ynTrackingSanitize(changes[YN_TRACKING_KEY].newValue);
  return ynReconcileSafely(next);
}

async function ynReconcileSafely(tracking) {
  try {
    await ynReadReconcileAlarms(tracking);
  } catch {
    /* the next change or start-up puts the alarms right */
  }
}

export {
  YN_READ_ALARM_PREFIX,
  YN_READ_PERIOD_MINUTES,
  YN_READ_FIRST_MIN_MS,
  YN_READ_FIRST_MAX_MS,
  ynReadAlarmName,
  ynReadAlarmSite,
  ynReadFirstWhen,
  ynReadClearAlarm,
  ynReadReconcileAlarms,
  ynReadOnStorageChanged,
  ynReconcileSafely,
};
