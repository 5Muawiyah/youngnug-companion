// content/capture.js — the single-advert readers: the ld+json JobPosting rung
// and the two per-site readers (Indeed's /viewjob and its open-pane variant,
// LinkedIn's /jobs/view plus its own open-pane variant on /jobs/search and
// /jobs/collections). These read in the order ynMergeJob (see
// generic_and_dev.js) tries them: an ld+json hit beats a DOM read beats a
// guess, per field.
//
// The Indeed and LinkedIn readers live in their own site folders
// (src/sites/<site>/reader.js), where that site's maintainers change them; this
// file re-exports them so the capture bundle, and every fixture that calls
// them by name, reads exactly as before.
import { ynHtmlToText, ynLdLocationText, ynLdSalaryText } from "./text.js";
import { ynLdHasType, ynLdFacts } from "./ld_facts.js";
import { ynIndeedViewJob } from "../../sites/indeed/reader.js";
import {
  ynAboutTheJobBody,
  ynLinkedInTertiaryLocation,
  ynLinkedInJobView,
  ynLinkedInOpenPaneJob,
} from "../../sites/linkedin/reader.js";

// Rung 1: a JobPosting in ld+json. Unparseable JSON or a block of some other
// @type is simply not a hit — the next rung answers instead.
//
// Beside the text fields it returns every fact the block states under the
// capture body's own names (see ld_facts.js): closing_at, posted_at,
// contract_type, working_pattern, salary_min, salary_max, salary_period,
// salary_currency, site_reference, remote_mode and apply_url. A fact the
// block does not state is absent from the answer, not empty.
function ynLdJobPosting() {
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
    let data;
    try {
      data = JSON.parse(s.textContent);
    } catch (e) {
      continue;
    }
    const nodes = Array.isArray(data) ? data : [data, ...(data && data["@graph"] ? data["@graph"] : [])];
    for (const n of nodes) {
      if (!n || typeof n !== "object") continue;
      if (!ynLdHasType(n["@type"], "JobPosting")) continue;
      return {
        title: typeof n.title === "string" ? n.title.trim() : "",
        // hiringOrganization is USUALLY an Organization object ({name: "..."})
        // but Prospects.ac.uk ships it as a BARE STRING ("Sinara ") on its own
        // live ld+json, seen 2026-09-03 on a signed-out page. Both forms are
        // real schema.org JobPosting, and a schema-valid page silently losing
        // its employer to a shape this reader never expected is exactly the
        // kind of gap this rung exists to close.
        employer:
          typeof n.hiringOrganization === "string"
            ? n.hiringOrganization.trim()
            : n.hiringOrganization && typeof n.hiringOrganization.name === "string"
              ? n.hiringOrganization.name.trim()
              : "",
        description: ynHtmlToText(n.description),
        location: ynLdLocationText(n.jobLocation),
        salary: ynLdSalaryText(n.baseSalary),
        ...ynLdFacts(n, location.href),
      };
    }
  }
  return null;
}

export {
  ynLdJobPosting,
  ynIndeedViewJob,
  ynAboutTheJobBody,
  ynLinkedInTertiaryLocation,
  ynLinkedInJobView,
  ynLinkedInOpenPaneJob,
};
