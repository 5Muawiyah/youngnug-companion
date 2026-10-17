/**
 * Small helpers the page-side and worker-side suites of the daily read share:
 * a tripwire over the four calls a read must never make, and the tracking
 * settings with one site's daily read switched on.
 */

/** Wrap click, dispatchEvent, submit and requestSubmit on a jsdom window's
 * prototypes; every call is recorded in `calls` (a new array unless one is
 * given), which is returned, and goes on to do what it did. */
export function installTripwire(window, calls = []) {
  const wrap = (proto, name) => {
    const original = proto[name];
    proto[name] = function (...args) {
      calls.push(name + " on " + (this.tagName || this.nodeName || "?"));
      return original.apply(this, args);
    };
  };
  wrap(window.HTMLElement.prototype, "click");
  wrap(window.EventTarget.prototype, "dispatchEvent");
  wrap(window.HTMLFormElement.prototype, "submit");
  wrap(window.HTMLFormElement.prototype, "requestSubmit");
  return calls;
}

/** The same four, wrapped on each element of a document (own properties), so a
 * call made through the element itself is seen too. */
export function wrapEveryElement(document, calls) {
  for (const el of document.querySelectorAll("*")) {
    for (const name of ["click", "dispatchEvent", "submit", "requestSubmit"]) {
      el[name] = function () {
        calls.push(name + " on " + el.tagName);
      };
    }
  }
}

/** The settings with a site's daily read on (and everything above it). */
export function trackingWith(site, extra = {}) {
  const sites = { linkedin: false, indeed: false, reed: false, civil_service: false, gmail: false, outlook: false };
  const sync = { linkedin: false, indeed: false, reed: false, civil_service: false };
  sites[site] = true;
  sync[site] = true;
  return { on: true, sites, sync, autosave: true, ...extra };
}
