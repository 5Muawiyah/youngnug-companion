// Wires the Civil Service Jobs site module to the page. common/site_wire.js, loaded
// before this file, does the watching (the student's own Apply click, the
// site's confirmation or Applied badge, the applications page); this file
// only says whose module to hand it. Change what the page does for this site
// here; the six reading functions live in ./index.js.
import * as site from "./index.js";

if (typeof globalThis.ynSiteStart === "function") {
  globalThis.ynSiteStart({ id: "civil_service", module: site });
}
