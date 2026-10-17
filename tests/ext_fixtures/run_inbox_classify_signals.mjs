// tests/ext_fixtures/run_inbox_classify_signals.mjs: runs the SHIPPED inbox
// classifier (or the file named by YN_CLASSIFY_SOURCE, which an altered-signal
// test points at a scratch copy) over inbox_signal_fixtures.json and prints
// one JSON line. For every signal that was added or widened: a fixture that
// must fire it and a trap that must not read as the signal's class. Then whole
// messages (the shapes real confirmations, invitations and rejections take,
// and the near misses around them) with the class each must land on.
import { readFileSync } from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");
const EXT = path.join(ROOT, "extension");

const ctx = {};
vm.createContext(ctx);
for (const rel of ["inbox/common.js", "inbox/sender_rule.js"]) {
  vm.runInContext(readFileSync(path.join(EXT, rel), "utf8"), ctx, { filename: rel });
}
const classifySource = process.env.YN_CLASSIFY_SOURCE || path.join(EXT, "inbox", "classify.js");
vm.runInContext(readFileSync(classifySource, "utf8"), ctx, { filename: "classify.js" });

const fixtures = JSON.parse(readFileSync(path.join(HERE, "inbox_signal_fixtures.json"), "utf8"));
const classify = (m) => ctx.ynInboxClassify(m.body, m.subject);

const out = { threshold: ctx.YN_INBOX_THRESHOLD, signals: [], scenarios: [], table: [] };

const table = ctx.ynInboxSignals("");
out.table = table.map((s) => ({ name: s.name, class: s.class, weight: s.weight }));
const classOf = Object.fromEntries(table.map((s) => [s.name, s.class]));

for (const f of fixtures.signals) {
  const fired = classify(f.fires);
  const trapped = classify(f.trap);
  const cls = classOf[f.signal];
  out.signals.push({
    signal: f.signal,
    known: cls !== undefined,
    firesHit: fired.signals.includes(f.signal),
    firesClass: fired.class,
    firesExpected: f.expect,
    firesOk: fired.signals.includes(f.signal) && (f.expect === null || fired.class === f.expect),
    trapClass: trapped.class,
    trapExpected: f.trapExpect,
    trapOk: trapped.class === f.trapExpect && trapped.class !== cls,
  });
}

for (const s of fixtures.scenarios) {
  const v = classify(s);
  out.scenarios.push({ name: s.name, expect: s.expect, actual: v.class, score: v.score, signals: v.signals, suppressed: v.suppressed });
}

console.log(JSON.stringify(out));
