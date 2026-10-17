// Indeed: the reader for one open advert (/viewjob, and the same advert shown
// in the right-hand pane of a results page). This file belongs to the Indeed
// folder: the capture bundle imports it from here and the site module can
// call it too. It reads the page it runs on (document, location) and answers
// only what the page states; a field it cannot read is empty, never guessed.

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

// Rung 2a: Indeed /viewjob. The canonical URL is rebuilt from the jk key so
// two routes to the same advert dedupe server-side.
function ynIndeedViewJob() {
  if (!/(^|\.)indeed\./.test(location.hostname)) return null;
  // The advert Indeed is SHOWING, wherever it is showing it. Keying on
  // pathname alone meant this reader only fired on /viewjob, and Indeed opens
  // the same advert in a right-hand pane on /jobs and on the signed-in HOME
  // page — where the query carries vjk (or jk) and the path is bare "/".
  //
  // A real capture from the signed-in home page filed the site's greeting as
  // the title (the only <h1> on that page) and two fields run together as the
  // employer, under the bare site address, so the row could never dedupe or
  // be reopened. The body was right: the whole of the correct advert. Only
  // the reader missed.
  //
  // This is the same shape as the LinkedIn open-pane reader below, which keys
  // off currentJobId rather than a path, and works.
  const q = new URLSearchParams(location.search);
  const jk = q.get("jk") || q.get("vjk");
  if (!location.pathname.startsWith("/viewjob") && !jk) return null;
  return {
    title: ynReaderText(
      document.querySelector(
        'h1.jobsearch-JobInfoHeader-title, [data-testid="jobsearch-JobInfoHeader-title"]',
      ),
    ),
    employer: ynReaderText(
      document.querySelector('[data-testid="inlineHeader-companyName"], [data-company-name]'),
    ),
    location: ynReaderText(document.querySelector('[data-testid="inlineHeader-companyLocation"]')),
    description: ynReaderTidy(ynReaderVisible(document.querySelector("#jobDescriptionText"))),
    salary: ynReaderText(document.querySelector("#salaryInfoAndJobType")),
    url: jk ? location.origin + "/viewjob?jk=" + jk : "",
  };
}

export { ynIndeedViewJob };
