// background.js — which sites still have the older Apply-click observer.
//
// LinkedIn, Indeed and Reed were watched for the student's Apply click by an
// observer that predates the site registry. A site's own module
// (sites/<id>/index.js) says whether that observer still does the watching:
// `legacyObserver: true` while it does, false once the module's own
// findApplyControl does. The worker registers the older observer only when the
// module says true, and the page wiring (common/site_wire.js) watches the
// click only when it does not, so a click is watched by one path and never
// captured or tracked twice. Nothing in the worker decides which: the module
// does, and a site that changes over edits only its own file.

/** Does this site's module say its older Apply-click observer is wanted? */
function ynLegacyObserverWanted(siteId) {
  const sites = Array.isArray(globalThis.YN_SITES) ? globalThis.YN_SITES : [];
  const site = sites.find((s) => s && s.id === siteId);
  return !!(site && site.module && site.module.legacyObserver === true);
}

export { ynLegacyObserverWanted };
