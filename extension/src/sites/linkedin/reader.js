// LinkedIn: the readers for one open advert (/jobs/view) and for the advert
// open in the pane of a results page (/jobs/search, /jobs/collections). This
// file belongs to the LinkedIn folder: the capture bundle imports it from here
// and the site module can call it too. The readers use the page they run on
// (document, location) and answer only what the page states; a field they
// cannot read is empty, never guessed.

// Three small text helpers, kept private to this file on purpose: a reader
// that imported them (or leaned on a global another file defines) would only
// work in the bundle that happens to carry them, and a site's page wiring and
// the capture bundle must both be able to call it. They match the shared
// versions line for line.
function ynReaderText(el) {
  return el ? el.textContent.trim().replace(/\s+/g, " ") : "";
}

function ynReaderVisible(el) {
  if (!el) return "";
  const t = el.innerText == null ? el.textContent : el.innerText;
  return (t || "").trim();
}

function ynReaderTidy(text) {
  return (text || "")
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
}

// The advert body on LinkedIn: the visible "About the job" heading climbed
// to the first ancestor with a body's worth of text. Class names are
// obfuscated and rotating, so the visible heading is the only stable anchor.
// Shared by the /jobs/view reader and the /jobs/search open-pane reader —
// SERP cards carry no such heading, so finding one means an advert is open.
function ynAboutTheJobBody() {
  for (const h of document.querySelectorAll("h2")) {
    if (ynReaderText(h) !== "About the job") continue;
    let el = h;
    while (el && el !== document.body && ynReaderVisible(el).length <= 600) {
      el = el.parentElement;
    }
    return el ? ynReaderTidy(ynReaderVisible(el)) : "";
  }
  return "";
}

// The top card's tertiary line, read from the page's RENDERED TEXT — the
// DOM around it is obfuscated-class only, but the line itself renders as
//   "<place> · 1 week ago · 49 applicants"
// (measured on the real signed-in /jobs/view page, pinned in
// yn_fixture_linkedin_jobview.json topText). First matching line wins; no
// match answers "" — never a guess.
function ynLinkedInTertiaryLocation() {
  const text = document.body ? ynReaderVisible(document.body) : "";
  for (const rawLine of text.split("\n")) {
    const m = rawLine
      .trim()
      .match(/^(.{2,80}?)\s+·\s+(?:reposted\s+)?\d+\s+\w+\s+ago(?:\s+·|$)/i);
    if (m) return m[1].trim();
  }
  return "";
}

// Rung 2b: LinkedIn /jobs/view. No h1 exists and every class name is
// obfuscated and rotating, so only stable reads are used: the tab title
// ("Title | Company | LinkedIn"), the first company-page link, the
// About-the-job climb, and the rendered tertiary line for the location.
function ynLinkedInJobView() {
  if (!/(^|\.)linkedin\.com$/.test(location.hostname)) return null;
  if (!location.pathname.startsWith("/jobs/view/")) return null;
  const parts = (document.title || "").split(" | ");
  return {
    title: (parts[0] || "").trim(),
    employer:
      ynReaderText(document.querySelector('a[href*="/company/"]')) ||
      (parts.length >= 3 ? parts[parts.length - 2].trim() : ""),
    description: ynAboutTheJobBody(),
    location: ynLinkedInTertiaryLocation(),
    url: location.origin + location.pathname,
  };
}

// The advert the student is READING on LinkedIn's default browsing surface:
// /jobs/search?currentJobId=NNN (and /jobs/collections) render the open
// advert in a right pane beside the cards. Before this read existed the SERP
// branch captured thin cards (description "") while a full body sat open on
// screen. Fields come from the reads each real fixture already proves:
// title/employer/location from the card whose data-job-id is the open
// advert (aria-label link, lockup subtitle, caption — the SERP card shapes),
// the body from the About-the-job climb (the /jobs/view shape), the URL
// rebuilt canonically from currentJobId. No open readable advert -> null,
// and the SERP fallback captures the cards exactly as before.
function ynLinkedInOpenPaneJob() {
  if (!/(^|\.)linkedin\.com$/.test(location.hostname)) return null;
  if (
    !location.pathname.startsWith("/jobs/search") &&
    !location.pathname.startsWith("/jobs/collections")
  ) {
    return null;
  }
  const id = new URLSearchParams(location.search).get("currentJobId");
  if (!id || !/^\d+$/.test(id)) return null;
  const body = ynAboutTheJobBody();
  if (!body) return null;
  let title = "";
  let employer = "";
  let loc = "";
  const card = document.querySelector('[data-job-id="' + id + '"]');
  if (card) {
    const link = card.querySelector('a[href*="/jobs/view/"]');
    title = link
      ? (link.getAttribute("aria-label") || "")
          .replace(/\s+with verification$/i, "")
          .trim() || ynReaderText(link.querySelector("strong"))
      : "";
    employer = ynReaderText(card.querySelector(".artdeco-entity-lockup__subtitle"));
    loc = ynReaderText(card.querySelector(".artdeco-entity-lockup__caption li"));
  }
  if (!title) {
    // The card may have virtualised away; any mounted link to this advert
    // (the pane's own title link included) still names it.
    for (const a of document.querySelectorAll(
      'a[href*="/jobs/view/' + id + '"]',
    )) {
      const t =
        (a.getAttribute("aria-label") || "")
          .replace(/\s+with verification$/i, "")
          .trim() || ynReaderText(a);
      if (t) {
        title = t;
        break;
      }
    }
  }
  if (!title) return null; // nothing honest to head the row — SERP fallback
  return {
    title,
    employer,
    location: loc || ynLinkedInTertiaryLocation(),
    description: body,
    url: location.origin + "/jobs/view/" + id + "/",
  };
}

export {
  ynAboutTheJobBody,
  ynLinkedInTertiaryLocation,
  ynLinkedInJobView,
  ynLinkedInOpenPaneJob,
};
