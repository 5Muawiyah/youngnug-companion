// background.js — the gates a daily read passes before it touches a site, in
// order. The first one that fails stops the read silently (no request, no
// notice, nothing written):
//
//   master      the master tracking switch is off
//   site        the site's own tracking switch is off
//   sync        the site's daily-read switch is off
//   permission  the site's hosts have not been granted to the extension
//   signedin    no YoungNug sign-in on this device
//   stopped     the local kill switch, or the stop raised from the account
//
// The settings gates read what is stored now, not what was stored when the
// alarm was made, so a switch turned off a moment ago is already obeyed.

/** Answers {ok: true}, or {ok: false, at: <gate>} for the first gate that
 * failed. `site` is a registry entry. */
async function ynReadGate(site) {
  const tracking = await ynTrackingRead(chrome.storage.local);
  if (!tracking.on) return { ok: false, at: "master" };
  if (!tracking.sites[site.id]) return { ok: false, at: "site" };
  if (!ynTrackingSyncOn(tracking, site.id)) return { ok: false, at: "sync" };

  let granted = false;
  try {
    granted = !!(await chrome.permissions.contains({ origins: site.hosts }));
  } catch {
    granted = false;
  }
  if (!granted) return { ok: false, at: "permission" };

  const settings = await ynSettings();
  if (!settings.token) return { ok: false, at: "signedin" };
  if (await ynStopReason(settings)) return { ok: false, at: "stopped" };
  return { ok: true };
}

export { ynReadGate };
