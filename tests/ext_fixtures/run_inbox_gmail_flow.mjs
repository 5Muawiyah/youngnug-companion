/**
 * The Gmail script, end to end, through the REAL built worker.
 *
 * The page is a jsdom document shaped like an opened Gmail message (div[role=main]
 * .gs with span.gD[email], span.g3[title], div.a3s, h2.hP, as the structure
 * captures show), the scripts are the built inbox files in the order the worker
 * registers them, and chrome.runtime.sendMessage goes straight into the built
 * background.js. Only the server is a stub: it answers in the shapes the real
 * route does (a server test replays every payload recorded
 * here against the real routes). Prints one JSON line: for each scenario the
 * requests the worker made, the card as the student sees it, and what a click on
 * its Undo or Add did.
 *
 * YN_EXT_DIR points at a built tree to use instead of this repository's (a copy
 * with one guard taken out, for the tests that watch a guard refuse a plant).
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { loadWorker, jsonResponse, REPO_EXT } from "./ext_worker_harness.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const EXT = process.env.YN_EXT_DIR ? path.resolve(process.env.YN_EXT_DIR) : REPO_EXT;
const { JSDOM } = createRequire(path.join(REPO_EXT, "..", "frontend", "package.json"))("jsdom");

// The order msg_inbox.js registers them in (YN_INBOX_GMAIL_FILES).
const FILES = [
  "inbox/common.js",
  "inbox/sender_rule.js",
  "inbox/classify.js",
  "inbox/gmail_reader.js",
  "common/yn_theme.js",
  "common/overlay_box.js",
  "inbox/overlay.js",
  "inbox/gmail_entry.js",
];
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

/** One scenario: a page with an opened message, a worker, a server stub. A sender is a bare domain, as in
 * the reader suite: the reader takes the domain of whatever the From attribute holds, and no address is written down. */
async function scenario(spec) {
  const apps = spec.apps || [];
  const sessionStore = new Map();
  const calls = [];
  const server = (req) => {
    const p = new URL(req.url).pathname;
    calls.push({ method: req.method, path: p, body: req.body });
    if (p === "/api/applications" && req.method === "GET") return jsonResponse(200, { applications: apps });
    if (p === "/api/applications/sync" && req.method === "POST") {
      return spec.sync ? spec.sync(req) : jsonResponse(200, { results: [] });
    }
    if (p === "/api/applications/sync/undo") return spec.undo ? spec.undo(req) : jsonResponse(200, { results: [] });
    if (/\/stage\/observed$/.test(p)) return jsonResponse(200, { event_id: 77, changed: true });
    return jsonResponse(404, { detail: "Not found" });
  };
  const w = loadWorker({
    extDir: EXT,
    respond: server,
    extendChrome(chrome) {
      chrome.storage.session = {
        async get(keys) {
          const out = {};
          for (const [k, def] of Object.entries(keys || {})) out[k] = sessionStore.has(k) ? sessionStore.get(k) : def;
          return out;
        },
        async set(obj) {
          for (const [k, v] of Object.entries(obj)) sessionStore.set(k, v);
        },
        async remove(k) {
          sessionStore.delete(k);
        },
      };
    },
  });

  const dom = new JSDOM("<!doctype html><html><body></body></html>", {
    url: "https://mail.google.com/mail/u/0/",
    runScripts: "outside-only",
    pretendToBeVisual: true,
  });
  const win = dom.window;
  Object.defineProperty(win.HTMLElement.prototype, "offsetParent", { get() { return this.parentNode; } });
  const touched = []; // every selector any script asked the page for
  const origAll = win.Element.prototype.querySelectorAll;
  win.Element.prototype.querySelectorAll = function (sel) {
    touched.push(sel);
    return origAll.call(this, sel);
  };
  const origDocAll = win.Document.prototype.querySelectorAll;
  win.Document.prototype.querySelectorAll = function (sel) {
    touched.push(sel);
    return origDocAll.call(this, sel);
  };
  const origDocOne = win.Document.prototype.querySelector;
  win.Document.prototype.querySelector = function (sel) {
    touched.push(sel);
    return origDocOne.call(this, sel);
  };
  let poll = null;
  win.setInterval = (fn) => {
    poll = fn; // the test drives the handler itself, once per call
    return 0;
  };
  const sent = [];
  win.chrome = {
    runtime: {
      sendMessage: async (msg) => {
        sent.push(msg);
        return w.send(msg, {});
      },
    },
  };
  const m = spec.message;
  const links = (m.links || []).map((h) => `<a href="${h}" target="_blank">link</a>`).join(" ");
  win.document.body.innerHTML =
    `<div role="main"><div role="alert"></div><div class="gs">` +
    `<span class="gD" email="${m.sender}" name="${m.senderName || ""}"></span>` +
    `<span class="g3" title="${m.date}"></span>` +
    `<div class="a3s">${m.body} ${links}</div></div></div>` +
    `<h2 class="hP">${m.subject}</h2>` +
    `<table><tr class="zA yO"><td>LIST_ROW_SECRET_TEXT</td></tr></table>`;
  const ctx = dom.getInternalVMContext();
  for (const rel of FILES) {
    vm.runInContext(readFileSync(path.join(EXT, ...rel.split("/")), "utf8"), ctx, { filename: rel });
  }

  poll();
  await tick(80);
  if (spec.again) {
    poll(); // the same message read again on the next poll
    await tick(80);
  }

  const host = win.document.getElementById("yn-overlay");
  const shadow = host && host.__ynShadow;
  const rowsOf = () =>
    shadow
      ? [...shadow.querySelectorAll(".yn-row")].map((r) => ({
          kind: r.dataset.kind,
          label: (r.querySelector(".yn-row-label") || {}).textContent || "",
          value: (r.querySelector(".yn-row-value") || {}).textContent || "",
          reason: (r.querySelector(".yn-row-reason") || {}).textContent || "",
          date: (r.querySelector(".yn-row-date") || {}).textContent || "",
          buttons: [...r.querySelectorAll("button")].map((b) => ({ text: b.textContent.trim(), disabled: b.disabled })),
          undone: r.classList.contains("yn-undone"),
        }))
      : [];
  const out = {
    name: spec.name,
    cardBefore: rowsOf(),
    sentTypes: sent.map((s) => s.type),
    syncMessages: sent.filter((s) => s.type === "YN_SYNC"),
    verdictMessages: sent.filter((s) => s.type === "INBOX_VERDICT"),
    serverCalls: calls,
    listRowSelected: touched.some((s) => /zA/.test(s)),
    subjectOrBodyAsked: touched.some((s) => /hP|a3s/.test(s)),
  };
  if (spec.click) {
    const sel = spec.click === "undo" ? ".yn-inbox-undo" : ".yn-inbox-add";
    const btn = shadow ? shadow.querySelector(sel) : null;
    if (!btn) {
      // No card, or a card without that button. Say so by the scenario's name and go on: the tests that read this
      // scenario then fail on their own assertions, and one test lists every such problem. A throw here took the
      // whole run down, and every test with it, whenever a guard was taken out and a card never painted.
      out.problem = shadow ? `the card has no ${spec.click} button to click` : `no card was painted, so there is no ${spec.click} button to click`;
      process.stderr.write(`scenario failed: ${spec.name}: ${out.problem}\n`);
    } else {
      const before = calls.length;
      btn.click();
      await tick(20);
      out.afterClick = { cardAfter: rowsOf(), serverCalls: calls.slice(before) };
    }
  }
  win.close();
  return out;
}

// Links are built the way Gmail serves them, at run time: a tracking query string on the advert's own link,
// and Google's redirect wrapped round the lot. Nothing here is a real link or a real parameter.
const withTracking = (u) => u + (u.includes("?") ? "&" : "?") + ["trackingId=abc123", "refId=def456"].join("&");
const viaGoogle = (u) => "https://www.google.com/url?" + ["q=" + encodeURIComponent(withTracking(u)), "source=gmail"].join("&");

const NORTHFIELD = {
  sender: "linkedin.com",
  senderName: "LinkedIn",
  date: "Mon, 12 Oct 2026, 09:14",
  subject: "Your application was sent to Northfield Analytics Ltd",
  body:
    "Your application was sent to Northfield Analytics Ltd Junior Data Analyst Northfield Analytics Ltd · Leeds, England (Hybrid) Applied on 12 October View your application",
  links: [withTracking("https://www.linkedin.com/comm/jobs/view/3900000001/")],
};
const added = (extra = {}) => ({ results: [{ index: 0, result: "added", application_id: 41, stage: "Applied", undo_token: "tok-add-1", label: null, reason: null, ...extra }] });
const suggested = (reason, extra = {}) => ({ results: [{ index: 0, result: "suggested", application_id: null, stage: null, undo_token: null, label: null, reason, ...extra }] });

const specs = [
  {
    name: "a LinkedIn confirmation for an application nobody holds is added, with an Undo",
    message: NORTHFIELD,
    sync: () => jsonResponse(200, added()),
    undo: () => jsonResponse(200, { results: [{ token: "tok-add-1", result: "removed" }] }),
    click: "undo",
  },
  {
    name: "an Undo whose call does not answer says Could not undo and stays offered",
    message: NORTHFIELD,
    sync: () => jsonResponse(200, added()),
    undo: () => jsonResponse(500, { detail: "down" }),
    click: "undo",
  },
  {
    name: "an Undo the server does not know says Could not undo",
    message: NORTHFIELD,
    sync: () => jsonResponse(200, added()),
    undo: () => jsonResponse(200, { results: [{ token: "tok-add-1", result: "unknown" }] }),
    click: "undo",
  },
  {
    // The defensive branch, not a path a student takes: the script posts only for a sender on its own list, and a
    // test keeps the route's list equal to it, so the real route does not answer untrusted_sender for this sender.
    // This is what the card would say if the two lists ever drifted apart. The route's own answer is tested at the
    // route, in the server's own tests.
    name: "defensive branch: an untrusted_sender answer for a sender the script trusts still asks Add to tracker",
    message: NORTHFIELD,
    sync: () => jsonResponse(200, suggested("untrusted_sender")),
  },
  {
    // The route answers suggested/already_tracked when the add finds the job held (a server test
    // replays this payload against the real route in that state). A second Add could not land either.
    name: "a job the server finds already tracked gives a line saying so and no Add",
    message: NORTHFIELD,
    sync: () => jsonResponse(200, suggested("already_tracked", { application_id: 9 })),
  },
  {
    // The route answers suggested/two_candidates, with the stage it would have moved to and no application, before it
    // reaches the add. Replayed against the real route in that state by a server test.
    name: "two applications that match give a line saying where to pick and no Add",
    message: NORTHFIELD,
    sync: () => jsonResponse(200, suggested("two_candidates", { stage: "Applied" })),
  },
  {
    name: "a duplicate the server matches paints nothing",
    message: NORTHFIELD,
    apps: [],
    sync: () => jsonResponse(200, { results: [{ index: 0, result: "matched", application_id: 9, stage: "Applied", undo_token: null, label: null, reason: null }] }),
  },
  {
    name: "a suppressed add (undone before) paints nothing",
    message: NORTHFIELD,
    sync: () => jsonResponse(200, { results: [{ index: 0, result: "skipped", application_id: null, stage: null, undo_token: null, label: null, reason: "suppressed" }] }),
  },
  {
    name: "the same message on the next poll is read once",
    message: NORTHFIELD,
    sync: () => jsonResponse(200, added()),
    again: true,
  },
  {
    name: "an Indeed confirmation carries the site and its job id and no link",
    message: {
      sender: "indeed.com",
      senderName: "Indeed Apply",
      date: "Sun, 11 Oct 2026, 20:31",
      subject: "Indeed Application: Graduate Marketing Executive",
      body: "Application submitted Graduate Marketing Executive Harbourlight Foods - Bristol The following items were sent to Harbourlight Foods. Good luck!",
      links: [viaGoogle("https://uk.indeed.com/viewjob?jk=0a1b2c3d4e5f6071")],
    },
    sync: () => jsonResponse(200, added()),
  },
  {
    // A pair the real route gives: a rejection from a listed platform for an application the tracker lacks is
    // suggested/no_application at Declined (a server test replays this payload against it).
    // Add asks again confirmed, and the route adds it at Declined.
    name: "a rejection for an application nobody holds is a suggestion to add, and Add asks again confirmed",
    message: {
      sender: "ashbyhq.com",
      senderName: "Fenwick Logistics",
      date: "Thu, 8 Oct 2026, 10:03",
      subject: "Your application for Operations Analyst at Fenwick Logistics",
      body: "Hello Sam, thank you for your interest in Fenwick Logistics. Unfortunately we will not be taking your application for the Operations Analyst role further. Kind regards, Fenwick Logistics Recruitment Team",
      links: [],
    },
    sync: (req) => {
      const e = req.body.entries[0];
      return e.confirmed === true
        ? jsonResponse(200, added({ application_id: 42, stage: "Declined", undo_token: "tok-add-2" }))
        : jsonResponse(200, suggested("no_application", { stage: "Declined" }));
    },
    undo: () => jsonResponse(200, { results: [{ token: "tok-add-2", result: "removed" }] }),
    click: "add",
  },
  {
    name: "an interview invitation names its date and time",
    message: {
      sender: "us.greenhouse-mail.io",
      senderName: "Wren Engineering",
      date: "Thu, 8 Oct 2026, 10:03",
      subject: "Your application for Graduate Software Engineer at Wren Engineering",
      body: "We would like to invite you to an interview for the Graduate Software Engineer role at Wren Engineering on Tuesday 20 October 2026 at 10:00 by video call. Please confirm you can attend. Kind regards, Wren Engineering Recruitment Team",
      links: [],
    },
    sync: (req) => jsonResponse(200, suggested("no_application")),
  },
  {
    name: "a known application is moved by the verdict route with the stated date, not the sync",
    message: {
      sender: "us.greenhouse-mail.io",
      senderName: "Wren Engineering",
      date: "Thu, 8 Oct 2026, 10:03",
      subject: "Interview invitation from Wren Engineering",
      body: "We would like to invite you to an interview with Wren Engineering on Tuesday 20 October 2026 at 10:00 by video call. Please confirm you can attend.",
      links: [],
    },
    apps: [{ id: 5, employer: "Wren Engineering", job_url: "https://boards.greenhouse.io/wren/jobs/1" }],
  },
  {
    // Gmail's date title in a language the day reader does not read (French): no day is read, so nothing is added,
    // and the header's own text, with its time of day, never leaves the browser.
    name: "a platform confirmation whose date header gives no day is not added",
    message: { ...NORTHFIELD, date: "lun. 12 oct. 2026, 09:14" },
    sync: () => jsonResponse(200, added()),
  },
  {
    name: "a confirmation with no title is not added",
    message: {
      sender: "us.greenhouse-mail.io",
      senderName: "Wren Engineering",
      date: "Thu, 8 Oct 2026, 10:03",
      subject: "Thank you for applying to Wren Engineering",
      body: "Hi Sam, thank you for your interest in Wren Engineering. We have received your details and will be in touch.",
      links: [],
    },
    sync: () => jsonResponse(200, added()),
  },
  {
    name: "a listed platform's your-application-for subject with no second agreement is not added",
    message: {
      sender: "reed.co.uk",
      senderName: "Reed",
      date: "Fri, 9 Oct 2026, 14:45",
      subject: "Your application for Sales Assistant at Northgate Retail Park Store",
      body: "Thank you for applying through reed.co.uk. We have received your application for Sales Assistant at Northgate Retail Park Store. You can track it in your account.",
      links: [],
    },
    sync: () => jsonResponse(200, added()),
  },
  {
    name: "the same subject with a sign-off naming the employer is added",
    message: {
      sender: "reed.co.uk",
      senderName: "Reed",
      date: "Fri, 9 Oct 2026, 14:45",
      subject: "Your application for Retail Assistant at Hollin Stores Ltd",
      body: "Thank you for applying through reed.co.uk. We have received your application for Retail Assistant at Hollin Stores Ltd. Kind regards, Hollin Stores Ltd Recruitment Team",
      links: [],
    },
    sync: () => jsonResponse(200, added()),
  },
  {
    name: "a platform name as the employer is not added",
    message: {
      sender: "linkedin.com",
      senderName: "LinkedIn",
      date: "Mon, 12 Oct 2026, 09:14",
      subject: "Your application was sent to LinkedIn",
      body: "Your application was sent to LinkedIn Account Executive LinkedIn · London, England Applied on 12 October",
      links: [],
    },
    sync: () => jsonResponse(200, added()),
  },
  {
    name: "a sender that is neither a platform nor an employer of his is never read",
    message: {
      sender: "mail.example",
      senderName: "A friend",
      date: "Mon, 12 Oct 2026, 09:14",
      subject: "Your application was sent to Northfield Analytics Ltd",
      body: NORTHFIELD.body,
      links: NORTHFIELD.links,
    },
    sync: () => jsonResponse(200, added()),
  },
  {
    name: "an email that is not a job email adds nothing",
    message: {
      sender: "linkedin.com",
      senderName: "LinkedIn",
      date: "Mon, 12 Oct 2026, 09:14",
      subject: "Jobs picked for you this week",
      body: "Five new roles match your search. See all roles at Northfield Analytics Ltd and others.",
      links: [],
    },
    sync: () => jsonResponse(200, added()),
  },
];

// A scenario that throws is recorded by name and the rest still run, so one broken scenario is one failing test with
// its name on it and not a run that dies with the others unread.
const results = [];
for (const spec of specs) {
  try {
    results.push(await scenario(spec));
  } catch (e) {
    const problem = `the scenario threw: ${e && e.message ? e.message : e}`;
    process.stderr.write(`scenario failed: ${spec.name}: ${problem}\n`);
    results.push({
      name: spec.name, problem, cardBefore: [], sentTypes: [], syncMessages: [], verdictMessages: [], serverCalls: [],
      listRowSelected: false, subjectOrBodyAsked: false,
    });
  }
}
console.log(JSON.stringify({ results }));
process.exit(0);
