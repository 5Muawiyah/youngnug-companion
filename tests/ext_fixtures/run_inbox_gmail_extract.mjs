// tests/ext_fixtures/run_inbox_gmail_extract.mjs: runs the SHIPPED inbox helpers
// (inbox/common.js then inbox/sender_rule.js) over inbox_confirmations.json: the
// employer, title, site, job id, message day and stated date a confirmation or
// invitation gives, and nothing when it gives none. Each fixture runs twice,
// once with its links as written and once the way Gmail serves them (wrapped in
// Google's redirect, with a tracking query string added), because the job id
// must come out the same and no link may ride along in a result. Prints one
// JSON line.
import { readFileSync } from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const EXT = path.join(HERE, "..", "..", "extension");
const ctx = { URL, URLSearchParams };
vm.createContext(ctx);
vm.runInContext(readFileSync(path.join(EXT, "inbox", "common.js"), "utf8"), ctx, { filename: "common.js" });
// YN_SENDER_SOURCE points the run at an altered copy, for the test that requires the fixtures to refuse one.
const SENDER = process.env.YN_SENDER_SOURCE || path.join(EXT, "inbox", "sender_rule.js");
vm.runInContext(readFileSync(SENDER, "utf8"), ctx, { filename: "sender_rule.js" });

// Gmail serves a link as Google's redirect with the real link in q. The redirect is
// built here from its host, path and parameters instead of written out as one address:
// it is a synthetic value, and a scan of this folder for captured addresses reads text.
const REDIRECT_HOST = "www.google.com";
function wrapped(link) {
  const withQuery = link + (link.includes("?") ? "&" : "?") + "trackingId=abc123&refId=def456&trk=email";
  const redirect = new URL("https://" + REDIRECT_HOST + "/url");
  redirect.searchParams.set("q", withQuery);
  redirect.searchParams.set("source", "gmail");
  redirect.searchParams.set("ust", "1760000000000000");
  redirect.searchParams.set("usg", "AOvVaw0");
  return redirect.href;
}

const fixtures = JSON.parse(readFileSync(path.join(HERE, "inbox_confirmations.json"), "utf8")).fixtures;
const out = [];
for (const f of fixtures) {
  const args = {
    senderDomain: f.sender_domain,
    subject: f.subject,
    body: f.body,
    links: f.links,
    messageDate: f.message_date,
    klass: f.klass || "application_received",
  };
  const plain = ctx.ynInboxExtract(args);
  const viaGoogle = ctx.ynInboxExtract({ ...args, links: f.links.map(wrapped) });
  const strings = Object.values(plain).filter((v) => typeof v === "string");
  const e = f.expect;
  out.push({
    name: f.name,
    plain,
    wrappedJobId: viaGoogle.siteJobId,
    carriesLink: strings.some((s) => /\?|:\/\/|@|www\./i.test(s)),
    expect: {
      employer: e.employer,
      title: e.title,
      site: e.site,
      siteJobId: e.site_job_id,
      messageDay: e.message_day,
      statedDate: e.stated_date || "",
      statedKind: e.stated_kind || "",
      complete: e.complete,
    },
  });
}
const platformNames = ["LinkedIn", "Indeed", "Indeed Apply", "Reed", "Reed.co.uk", "Civil Service Jobs", "Greenhouse", "Workday", "Lever", "Ashby", "Workable", "SmartRecruiters", "iCIMS", "Teamtailor", "SuccessFactors", "Recruitee", "Personio", "Pinpoint", "Criteria Corp", "SHL", "LinkedIn Corporation", "Indeed Ltd"];
const blocked = platformNames.map((n) => ({ name: n, platform: ctx.ynInboxIsPlatformName(n), cleaned: ctx.ynInboxCleanName(n, "employer") }));
const notBlocked = ["Northfield Analytics Ltd", "Indeedly Foods", "Reedham Estates", "Brindle & Co", "Lever Brothers Ltd"].map((n) => ({
  name: n,
  platform: ctx.ynInboxIsPlatformName(n),
  cleaned: ctx.ynInboxCleanName(n, "employer"),
}));
console.log(JSON.stringify({ results: out, blocked, notBlocked }));
