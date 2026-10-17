// ui/assessment_coach/worked_example.js — renders ONE worked example (a
// family record's examples[0]) in the fixed order: the stem, a
// table or passage as content, the options, the working steps, then why
// each wrong option is wrong. Every string painted here is the method
// library's own content, never a local copy, so none of it counts
// against the panel's own chrome-word budget.

import { mk } from "./dom.js";
import { YN_COACH_WHY_WRONG_HEADING } from "./strings.js";

function ynCoachBuildTable(table) {
  const el = mk("table");
  if (table.title) el.appendChild(mk("caption", { text: table.title }));
  if (Array.isArray(table.columns) && table.columns.length) {
    const thead = mk("thead");
    const headRow = mk("tr");
    for (const col of table.columns) headRow.appendChild(mk("th", { text: String(col) }));
    thead.appendChild(headRow);
    el.appendChild(thead);
  }
  const tbody = mk("tbody");
  for (const row of Array.isArray(table.rows) ? table.rows : []) {
    const tr = mk("tr");
    for (const cell of row) tr.appendChild(mk("td", { text: String(cell) }));
    tbody.appendChild(tr);
  }
  el.appendChild(tbody);
  return el;
}

export function ynAssessmentAppendWorkedExample(parent, example) {
  if (!example) return;
  if (example.passage) parent.appendChild(mk("p", { text: example.passage }));
  if (example.table) parent.appendChild(ynCoachBuildTable(example.table));

  parent.appendChild(mk("p", { cls: "yn-row-label", text: example.stem || "" }));

  const options = example.options || {};
  const optionList = mk("ul");
  for (const letter of Object.keys(options)) {
    optionList.appendChild(mk("li", { text: `${letter}. ${options[letter]}` }));
  }
  parent.appendChild(optionList);

  const working = Array.isArray(example.working) ? example.working : [];
  const workingList = mk("ol");
  for (const step of working) {
    workingList.appendChild(mk("li", { text: (step && step.text) || "" }));
  }
  parent.appendChild(workingList);

  const whyWrong = example.why_wrong || {};
  const letters = Object.keys(whyWrong);
  if (letters.length) {
    parent.appendChild(mk("p", { text: YN_COACH_WHY_WRONG_HEADING }));
    const whyList = mk("ul");
    for (const letter of letters) {
      const entry = whyWrong[letter];
      whyList.appendChild(mk("li", { text: `${letter}: ${(entry && entry.text) || ""}` }));
    }
    parent.appendChild(whyList);
  }
}
