// ui/assessment_coach/checklist.js — the pre-test checklist: the family
// this looks likely to be, the timing the page states (or the library's own
// figure, labelled as such), what to have on the desk, and one line on what
// the format rewards. ynAssessmentChecklistRender is the guard this whole
// feature hangs off: it returns null (renders nothing) for any state but
// "pre_test", checked FIRST, before this file reads anything from the page.
//
// What is read from the page here is deliberately narrow: the title, the
// first heading, and prose blocks that carry no input/select/textarea/table
// descendant — never an option control, never a question stem (its own
// acceptance). ynAssessmentClassifyText runs over that prose exactly as it
// would over anything else pasted to it; an intro paragraph with no option
// lines or table shape reads as unclassified, same as it would from the
// paste control, and the checklist says so honestly rather than guessing.

import { mk } from "./dom.js";
import { ynAssessmentFetchFamily } from "./records.js";
import {
  YN_COACH_FAMILY_NOT_STATED,
  YN_COACH_FAMILY_LIKELY_PREFIX,
  YN_COACH_DESK_PREFIX,
  YN_COACH_DESK_ITEMS,
  YN_COACH_TIMING_PAGE_PREFIX,
  YN_COACH_TIMING_LIBRARY_PREFIX,
  YN_COACH_TIMING_NOT_STATED,
  YN_COACH_REWARDS_FALLBACK,
} from "./strings.js";

// Families where an on-screen calculator is standard practice. Nothing in
// config/assessment_methods/*.yaml carries a calculator flag (the method library's own
// schema has no such field), so this is the coach's own narrow, named
// judgement call rather than a read of the library — numerical reasoning
// and calculation are the two families this method library holds that are
// built around arithmetic on figures already on screen.
const YN_COACH_CALCULATOR_FAMILIES = ["numerical_reasoning", "calculation"];

function ynCoachIntroText(doc) {
  const bits = [];
  try {
    bits.push(doc.title || "");
  } catch {
    /* read-only probe */
  }
  try {
    const heading = doc.querySelector("h1, h2");
    if (heading) bits.push(heading.textContent || "");
  } catch {
    /* read-only probe */
  }
  try {
    const blocks = [...doc.querySelectorAll("p, div")].slice(0, 8);
    for (const block of blocks) {
      if (block.querySelector && block.querySelector("input, select, textarea, table")) {
        continue; // never a question's own controls or a data table
      }
      bits.push((block.textContent || "").trim());
    }
  } catch {
    /* read-only probe */
  }
  return bits.filter(Boolean).join("\n").slice(0, 4000);
}

function ynCoachPageTiming(text) {
  const questionsMatch = /(\d+)\s+questions?/i.exec(text || "");
  const minutesMatch = /(\d+)\s+minutes?/i.exec(text || "");
  if (!questionsMatch && !minutesMatch) return null;
  return {
    questions: questionsMatch ? Number(questionsMatch[1]) : null,
    minutes: minutesMatch ? Number(minutesMatch[1]) : null,
  };
}

export async function ynAssessmentChecklistRender(state, doc, _loc) {
  if (typeof ynAssessmentChecklistAllowed !== "function" || !ynAssessmentChecklistAllowed(state)) {
    return null;
  }
  const document_ = doc || document;
  const body = typeof ynOverlayBox === "function" ? ynOverlayBox() : null;
  if (!body) return null;

  const introText = ynCoachIntroText(document_);
  const guess =
    typeof ynAssessmentClassifyText === "function"
      ? ynAssessmentClassifyText(introText)
      : { unclassified: true, family: null };
  const pageTiming = ynCoachPageTiming(introText);

  let record = null;
  if (!guess.unclassified && guess.family) {
    try {
      record = await ynAssessmentFetchFamily(guess.family);
    } catch {
      record = null;
    }
  }

  const familyLine = record
    ? `${YN_COACH_FAMILY_LIKELY_PREFIX} ${record.name}.`
    : YN_COACH_FAMILY_NOT_STATED;

  let timingLine;
  if (pageTiming && (pageTiming.questions || pageTiming.minutes)) {
    const bits = [];
    if (pageTiming.questions) bits.push(`${pageTiming.questions} questions`);
    if (pageTiming.minutes) bits.push(`${pageTiming.minutes} minutes`);
    timingLine = `${YN_COACH_TIMING_PAGE_PREFIX} ${bits.join(", ")}.`;
  } else if (record && record.timing) {
    const bits = [];
    if (record.timing.questions) bits.push(`${record.timing.questions} questions`);
    if (record.timing.minutes) bits.push(`${record.timing.minutes} minutes`);
    timingLine = bits.length ? `${YN_COACH_TIMING_LIBRARY_PREFIX} ${bits.join(", ")}.` : YN_COACH_TIMING_NOT_STATED;
  } else {
    timingLine = YN_COACH_TIMING_NOT_STATED;
  }

  const desk = [YN_COACH_DESK_ITEMS.paper, YN_COACH_DESK_ITEMS.pen];
  if (record && YN_COACH_CALCULATOR_FAMILIES.includes(record.id)) {
    desk.push(YN_COACH_DESK_ITEMS.calculator);
  }
  desk.push(YN_COACH_DESK_ITEMS.water, YN_COACH_DESK_ITEMS.quietRoom, YN_COACH_DESK_ITEMS.notificationsOff);
  const deskLine = `${YN_COACH_DESK_PREFIX} ${desk.join(", ")}.`;

  const rewardsLine =
    record && record.method && record.method.intro ? record.method.intro : YN_COACH_REWARDS_FALLBACK;

  body.textContent = "";
  const wrap = mk("div", { cls: "yn-coach" });
  for (const line of [familyLine, timingLine, deskLine, rewardsLine]) {
    wrap.appendChild(mk("p", { cls: "yn-row", text: line }));
  }
  body.appendChild(wrap);
  return wrap;
}
