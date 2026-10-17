// options.js — the ONE tracking switch and its per-site rows. Reads and
// writes through common/tracking_settings.js (loaded before this file in
// options.html, so ynTrackingRead/ynTrackingWrite/ynTrackingSummaryLine are
// bare globals here, the same convention every other options.js helper
// script already uses). chrome.permissions.request runs HERE, in the
// options page's own click handler (a user gesture) — never in the worker,
// which cannot call it at all.
const YN_TRACKING_ORIGINS = {
  linkedin: ["https://www.linkedin.com/*"],
  indeed: ["https://*.indeed.com/*", "https://uk.indeed.com/*"],
  reed: ["https://www.reed.co.uk/*"],
  civil_service: ["https://www.civilservicejobs.service.gov.uk/*"],
  gmail: ["https://mail.google.com/*"],
  outlook: [
    "https://outlook.live.com/*",
    "https://outlook.office.com/*",
    "https://outlook.office365.com/*",
  ],
};

function ynTrackingOriginsFor(sites) {
  const out = new Set();
  for (const site of Object.keys(sites || {})) {
    if (!sites[site]) continue;
    for (const origin of YN_TRACKING_ORIGINS[site] || []) out.add(origin);
  }
  return [...out];
}

function ynTrackingPaintSwitch(id, on) {
  const btn = document.getElementById(id);
  if (!btn) return;
  btn.setAttribute("aria-checked", on ? "true" : "false");
  const state = document.getElementById(id + "-state");
  if (state) state.textContent = on ? "On" : "Off";
}

/** The per-site rows sit disabled (greyed, unclickable) until the master is
 * on: a switch a student cannot yet use must not look usable. The autosave
 * row is not one of them. Saving answers has its own switch, apart from the
 * master, so it works whether tracking is on or off, and a student who never
 * switched tracking on can still switch it off. */
function ynTrackingPaintDisabled(masterOn) {
  for (const site of YN_TRACKING_SITES) {
    const btn = document.getElementById("track-" + site);
    if (btn) btn.disabled = !masterOn;
  }
}

/** The daily-read rows, one under each job site's own switch. A daily read
 * runs only when the master, the site's switch and this one are all on, so the
 * row shows exactly that, and sits disabled until the site's switch is on. */
function ynTrackingPaintSync(tracking) {
  for (const site of YN_TRACKING_SYNC_SITES) {
    ynTrackingPaintSwitch("sync-" + site, ynTrackingSyncOn(tracking, site));
    const btn = document.getElementById("sync-" + site);
    if (btn) btn.disabled = !(tracking.on && tracking.sites[site]);
  }
}

function ynTrackingRenderAll(tracking) {
  ynTrackingPaintSwitch("track-master", tracking.on);
  for (const site of YN_TRACKING_SITES) {
    ynTrackingPaintSwitch("track-" + site, !!tracking.sites[site]);
  }
  ynTrackingPaintSwitch("track-autosave", tracking.autosave);
  ynTrackingPaintDisabled(tracking.on);
  ynTrackingPaintSync(tracking);
}

/** Each job site's last daily-read notice, under its switch: what the read
 * changed (with an Undo) or why it was switched off. Drawn by
 * common/read_notices.js; a page without that file shows none. */
async function ynTrackingPaintNotices(tracking) {
  if (typeof ynReadNoticesFetch !== "function") return;
  const slots = {};
  for (const site of YN_TRACKING_SYNC_SITES) {
    slots[site] = document.getElementById("sync-" + site + "-notice");
  }
  ynReadNoticesRender(slots, tracking, await ynReadNoticesFetch());
}

async function ynTrackingRequestOrigins(origins) {
  if (!origins.length) return true; // nothing to ask permission for
  try {
    return await chrome.permissions.request({ origins });
  } catch {
    return false;
  }
}

async function ynTrackingSend(tracking) {
  const r = await chrome.runtime
    .sendMessage({ type: "TRACKING_SET", tracking })
    .catch((e) => ({ ok: false, error: String(e) }));
  return r && r.ok ? r.tracking : null;
}

function ynTrackingSetMsg(text) {
  const el = document.getElementById("track-msg");
  if (el) el.textContent = text || "";
}

/** The master switch's own logic, factored out so the sign-up onboarding
 * card's request (a stored intent this page checks for on load, below) can
 * run the EXACT same path a real click does, rather than a second copy of
 * it that could drift. Returns the tracking object to keep (unchanged on a
 * refusal). */
async function ynTrackingHandleMasterToggle(tracking, turningOn) {
  if (turningOn) {
    // Every site the student had already picked (from a migrated old key,
    // or a previous session) is asked for again in ONE prompt — Chrome
    // skips the prompt outright for an origin already granted, so this
    // never re-nags for LinkedIn if it was already on.
    const origins = ynTrackingOriginsFor(tracking.sites);
    const granted = await ynTrackingRequestOrigins(origins);
    if (!granted) {
      ynTrackingSetMsg("Permission was not granted, so tracking stays off.");
      return tracking;
    }
  }
  const desired = { ...tracking, on: turningOn };
  const achieved = await ynTrackingSend(desired);
  if (!achieved) {
    ynTrackingSetMsg("Could not change this setting. Try again.");
    return tracking;
  }
  ynTrackingSetMsg("");
  return achieved;
}

async function setupTrackingSection() {
  const master = document.getElementById("track-master");
  if (!master || typeof ynTrackingRead !== "function") return;
  let tracking = await ynTrackingRead(chrome.storage.local);
  ynTrackingRenderAll(tracking);
  void ynTrackingPaintNotices(tracking).then(() => {
    if (typeof ynReadNoticesMarkSeen === "function") void ynReadNoticesMarkSeen();
  });

  master.addEventListener("click", async () => {
    const turningOn = master.getAttribute("aria-checked") !== "true";
    tracking = await ynTrackingHandleMasterToggle(tracking, turningOn);
    ynTrackingRenderAll(tracking);
  });

  // the sign-up onboarding card's own "Track my applications
  // automatically" switch cannot call chrome.permissions.request itself —
  // that needs a gesture inside THIS page — so it stores an intent
  // (app_bridge.js's YN_TRACKING_ONBOARD_ON) and has the worker open this
  // page instead (OPEN_OPTIONS_PAGE).
  // Consumed once, whether it turns tracking on or the student declines
  // the prompt this triggers.
  try {
    const intent = await chrome.storage.local.get({
      ynTrackingOnboardIntent: false,
    });
    if (intent.ynTrackingOnboardIntent) {
      await chrome.storage.local.remove("ynTrackingOnboardIntent");
      if (!tracking.on) {
        tracking = await ynTrackingHandleMasterToggle(tracking, true);
        ynTrackingRenderAll(tracking);
      }
    }
  } catch {
    /* best-effort — the student can still use the switch by hand */
  }

  for (const site of YN_TRACKING_SITES) {
    const btn = document.getElementById("track-" + site);
    if (!btn) continue;
    btn.addEventListener("click", async () => {
      if (btn.disabled) return; // the master is off; this switch does nothing yet
      const turningOn = btn.getAttribute("aria-checked") !== "true";
      if (turningOn) {
        const granted = await ynTrackingRequestOrigins(YN_TRACKING_ORIGINS[site] || []);
        if (!granted) {
          ynTrackingSetMsg(
            `Permission was not granted, so ${YN_TRACKING_SITE_LABELS[site]} stays off.`,
          );
          return;
        }
      }
      const desired = {
        ...tracking,
        sites: { ...tracking.sites, [site]: turningOn },
        // A site switched off takes its daily read with it, so switching the
        // site on again later never restarts a read the student did not ask for.
        sync:
          turningOn || !YN_TRACKING_SYNC_SITES.includes(site)
            ? tracking.sync
            : { ...tracking.sync, [site]: false },
      };
      const achieved = await ynTrackingSend(desired);
      if (!achieved) {
        ynTrackingSetMsg("Could not change this setting. Try again.");
        return;
      }
      tracking = achieved;
      ynTrackingSetMsg("");
      ynTrackingRenderAll(tracking);
    });
  }

  // The daily read, a second switch per job site. Turning it on asks again
  // for the site's address (Chrome skips the prompt for one already granted),
  // because a read the browser would refuse is a switch that says On and does
  // nothing.
  for (const site of YN_TRACKING_SYNC_SITES) {
    const btn = document.getElementById("sync-" + site);
    if (!btn) continue;
    btn.addEventListener("click", async () => {
      if (btn.disabled) return; // the site's own switch is off; this does nothing yet
      const turningOn = btn.getAttribute("aria-checked") !== "true";
      if (turningOn) {
        const granted = await ynTrackingRequestOrigins(YN_TRACKING_ORIGINS[site] || []);
        if (!granted) {
          ynTrackingSetMsg(
            `Permission was not granted, so the daily read for ${YN_TRACKING_SITE_LABELS[site]} stays off.`,
          );
          return;
        }
      }
      const achieved = await ynTrackingSend({
        ...tracking,
        sync: { ...tracking.sync, [site]: turningOn },
      });
      if (!achieved) {
        ynTrackingSetMsg("Could not change this setting. Try again.");
        return;
      }
      tracking = achieved;
      ynTrackingSetMsg("");
      ynTrackingRenderAll(tracking);
      void ynTrackingPaintNotices(tracking);
    });
  }

  // The popup's mini master switch writes this same storage key:
  // repaint from its change rather than trusting a stale copy read at load.
  if (chrome.storage && chrome.storage.onChanged && chrome.storage.onChanged.addListener) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      if (changes[YN_TRACKING_KEY]) {
        tracking = ynTrackingSanitize(changes[YN_TRACKING_KEY].newValue);
        ynTrackingRenderAll(tracking);
      }
      if (changes[YN_TRACKING_KEY] || (typeof YN_READ_NOTICE_KEY !== "undefined" && changes[YN_READ_NOTICE_KEY])) {
        void ynTrackingPaintNotices(tracking);
      }
    });
  }

  const autosave = document.getElementById("track-autosave");
  if (autosave) {
    autosave.addEventListener("click", async () => {
      const next = autosave.getAttribute("aria-checked") !== "true";
      const desired = { ...tracking, autosave: next };
      const achieved = await ynTrackingSend(desired);
      if (!achieved) {
        ynTrackingSetMsg("Could not change this setting. Try again.");
        return;
      }
      tracking = achieved;
      ynTrackingRenderAll(tracking);
    });
  }
}

globalThis.YN_TRACKING_ORIGINS = YN_TRACKING_ORIGINS;
globalThis.ynTrackingOriginsFor = ynTrackingOriginsFor;
globalThis.ynTrackingRenderAll = ynTrackingRenderAll;
globalThis.ynTrackingPaintSync = ynTrackingPaintSync;
globalThis.ynTrackingPaintNotices = ynTrackingPaintNotices;
globalThis.ynTrackingHandleMasterToggle = ynTrackingHandleMasterToggle;
globalThis.setupTrackingSection = setupTrackingSection;

export {
  YN_TRACKING_ORIGINS,
  ynTrackingOriginsFor,
  ynTrackingPaintSwitch,
  ynTrackingRenderAll,
  ynTrackingPaintSync,
  ynTrackingPaintNotices,
  ynTrackingHandleMasterToggle,
  setupTrackingSection,
};
