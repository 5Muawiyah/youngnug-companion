// tests/ext_fixtures/run_inbox_gmail_dates.mjs: runs the SHIPPED inbox helpers
// (inbox/common.js) over gmail_dates.json: the day a message header names, and
// the one day and time an interview or assessment message says its event is
// on, in Europe/London, or nothing. Prints one JSON line.
import { readFileSync } from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const EXT = path.join(HERE, "..", "..", "extension");
const ctx = {};
vm.createContext(ctx);
// YN_COMMON_SOURCE points the run at an altered copy, for the test that requires the fixtures to refuse one.
const SOURCE = process.env.YN_COMMON_SOURCE || path.join(EXT, "inbox", "common.js");
vm.runInContext(readFileSync(SOURCE, "utf8"), ctx, { filename: "common.js" });

const fixtures = JSON.parse(readFileSync(path.join(HERE, "gmail_dates.json"), "utf8"));
const out = { messageDays: [], stated: [] };
for (const f of fixtures.message_days) {
  out.messageDays.push({ header: f.header, expect: f.expect, actual: ctx.ynInboxMessageDay(f.header) });
}
for (const f of fixtures.stated) {
  out.stated.push({ name: f.name, expect: f.expect, actual: ctx.ynInboxStatedDate(f.text, f.kind, f.day) });
}
console.log(JSON.stringify(out));
