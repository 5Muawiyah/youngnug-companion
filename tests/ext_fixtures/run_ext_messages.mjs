/**
 * The extension's application-tracking messages, proved against the REAL built
 * service worker and a fake server: YN_TRACK, YN_UNDO, YN_EVIDENCE and
 * YN_SYNC each reach their one route with the body the server takes and answer
 * in the extension's own names; bad input is refused before anything is sent;
 * and the four older names (LINKEDIN_TRACK, TRACK_JOB, LINKEDIN_UNDO_TRACK,
 * UNDO_TRACK) behave exactly as the new messages they lead to, and never
 * decline a row by the old observed-stage route. The three notice messages
 * the popup and the options page send (YN_READ_NOTICES, YN_READ_NOTICE_SEEN,
 * YN_READ_UNDO) are sent the way Chrome delivers them, through the listener
 * the worker registers and the dispatcher behind it.
 *
 * Run: node tests/ext_fixtures/run_ext_messages.mjs
 * With YN_EXT_DIR set it runs against that built tree instead of this
 * repository's (a copy with a violation put in it).
 */
import { jsonResponse, loadWorker as loadBuiltWorker, recorder } from "./ext_worker_harness.mjs";

const { check, done } = recorder("run_ext_messages");
const loadWorker = (opts = {}) => loadBuiltWorker({ extDir: process.env.YN_EXT_DIR || undefined, ...opts });

/** The fake server: the four routes, answering as the server's tracker routes do. */
function server(extra = {}) {
  return (req) => {
    if (extra.fail && extra.fail(req)) return jsonResponse(extra.status || 500, extra.body || { detail: "boom" });
    if (req.url.endsWith("/api/applications/track")) {
      if (extra.track) return extra.track(req);
      return jsonResponse(201, { application_id: 11, stage: "Applied", created: true, undo_token: "tok-11" });
    }
    if (req.url.endsWith("/api/applications/sync/undo")) {
      return jsonResponse(200, {
        results: req.body.tokens.map((t) => ({ token: t, result: t.startsWith("gone") ? "unknown" : t.startsWith("new") ? "removed" : "restored" })),
      });
    }
    const ev = req.url.match(/\/api\/applications\/(\d+)\/evidence$/);
    if (ev) return jsonResponse(201, { application_id: Number(ev[1]), stage: "Applied", event_id: 99 });
    if (req.url.endsWith("/api/applications/sync")) {
      return jsonResponse(200, {
        results: req.body.entries.map((e, i) => ({
          index: i,
          result: e.title === "Refused" ? "refused" : "added",
          application_id: e.title === "Refused" ? null : 100 + i,
          stage: e.title === "Refused" ? null : "Applied",
          undo_token: e.title === "Refused" ? null : "tok-s" + i,
          label: null,
          reason: e.title === "Refused" ? "missing_details" : "applied",
        })),
      });
    }
    return jsonResponse(404, { detail: "no such route" });
  };
}

const json = (v) => JSON.stringify(v);
const lastRequest = (w) => w.requests[w.requests.length - 1];

// ===================================================================== TRACK
console.log("YN_TRACK");
{
  const w = loadWorker({ respond: server() });
  const r = await w.send({ type: "YN_TRACK", jobId: 7, method: "extension-civilservice", applied: true });
  check(w.requests.length === 1 && lastRequest(w).url === "https://youngnug.com/api/applications/track", "one POST to /api/applications/track");
  check(lastRequest(w).method === "POST", "it is a POST");
  check(json(lastRequest(w).body) === json({ job_id: 7, method: "extension-civilservice", applied: true }), "the body is {job_id, method, applied: true}: " + json(lastRequest(w).body));
  check(json(r) === json({ ok: true, applicationId: 11, stage: "Applied", created: true, undoToken: "tok-11" }), "answers {ok, applicationId, stage, created, undoToken}: " + json(r));

  for (const [site, method] of [["linkedin", "extension-linkedin"], ["indeed", "extension-indeed"], ["reed", "extension-reed"], ["civil_service", "extension-civilservice"]]) {
    w.requests.length = 0;
    const ok = await w.send({ type: "YN_TRACK", jobId: 3, method, applied: true });
    check(ok.ok === true && lastRequest(w).body.method === method, `${site}: ${method} is accepted and sent as given`);
  }

  w.requests.length = 0;
  const asString = await w.send({ type: "YN_TRACK", jobId: "42", method: "extension-reed", applied: true });
  check(asString.ok === true && lastRequest(w).body.job_id === 42, "a job id given as digits is sent as a number");

  w.requests.length = 0;
  for (const bad of [0, -1, 1.5, "abc", "1e3", "", true, null, undefined, {}, [3], NaN]) {
    const x = await w.send({ type: "YN_TRACK", jobId: bad, method: "extension-reed", applied: true });
    check(x.ok === false && x.error === "bad jobId", `jobId ${json(bad) ?? "undefined"} is refused`);
  }
  for (const applied of [false, undefined, "true", 1, null]) {
    const x = await w.send({ type: "YN_TRACK", jobId: 7, method: "extension-reed", applied });
    check(x.ok === false && x.error === "applied must be true", `applied ${json(applied) ?? "undefined"} is refused`);
  }
  for (const method of ["extension-fifth", "extension-civil_service", "linkedin", "", undefined, null, 7]) {
    const x = await w.send({ type: "YN_TRACK", jobId: 7, method, applied: true });
    check(x.ok === false && x.error === "bad method", `method ${json(method) ?? "undefined"} is refused`);
  }
  check(w.requests.length === 0, "none of the refused calls sent anything");
}
{
  // a server that predates `applied` saves the job and answers without a token
  const w = loadWorker({ respond: server({ track: () => jsonResponse(201, { id: 5, job_id: 7, stage: "Saved/Interested", created: true }) }) });
  const r = await w.send({ type: "YN_TRACK", jobId: 7, method: "extension-reed", applied: true });
  check(r.ok === false && /did not confirm/.test(r.error), "an answer with no undo token is not reported as applied: " + json(r));
}
{
  const w = loadWorker({ respond: server({ fail: (q) => q.url.endsWith("/track"), status: 404, body: { detail: "Not found" } }) });
  const r = await w.send({ type: "YN_TRACK", jobId: 7, method: "extension-reed", applied: true });
  check(r.ok === false && /HTTP 404/.test(r.error) && /Not found/.test(r.error), "a server refusal comes back as the server's own words: " + r.error);
}
{
  const w = loadWorker({ storage: { killSwitch: true }, respond: server() });
  const r = await w.send({ type: "YN_TRACK", jobId: 7, method: "extension-reed", applied: true });
  check(r.ok === false && w.requests.length === 0, "the local kill switch stops it before any request");
}

// ===================================================================== UNDO
console.log("YN_UNDO");
{
  const w = loadWorker({ respond: server() });
  const r = await w.send({ type: "YN_UNDO", tokens: ["tok-1", "new-2", "gone-3"] });
  check(lastRequest(w).url === "https://youngnug.com/api/applications/sync/undo" && lastRequest(w).method === "POST", "one POST to /api/applications/sync/undo");
  check(json(lastRequest(w).body) === json({ tokens: ["tok-1", "new-2", "gone-3"] }), "the body is {tokens}");
  check(
    json(r) === json({ ok: true, results: [{ token: "tok-1", result: "restored" }, { token: "new-2", result: "removed" }, { token: "gone-3", result: "unknown" }] }),
    "answers {ok, results: [{token, result}]} in order, an unknown token included: " + json(r),
  );
  w.requests.length = 0;
  const tooMany = await w.send({ type: "YN_UNDO", tokens: Array.from({ length: 201 }, (_, i) => "t" + i) });
  const atCap = await w.send({ type: "YN_UNDO", tokens: Array.from({ length: 200 }, (_, i) => "t" + i) });
  check(tooMany.ok === false && tooMany.error === "bad tokens", "201 tokens are refused");
  check(atCap.ok === true && atCap.results.length === 200, "200 tokens are taken");
  w.requests.length = 0;
  const longToken = await w.send({ type: "YN_UNDO", tokens: ["x".repeat(129)] });
  const edgeToken = await w.send({ type: "YN_UNDO", tokens: ["x".repeat(128)] });
  check(longToken.ok === false && edgeToken.ok === true, "a token of 129 characters is refused, 128 is taken");
  w.requests.length = 0;
  for (const bad of [[], "tok", undefined, null, [1], [""], ["a", null], {}, 5]) {
    const x = await w.send({ type: "YN_UNDO", tokens: bad });
    check(x.ok === false && x.error === "bad tokens", `tokens ${json(bad) ?? "undefined"} are refused`);
  }
  check(w.requests.length === 0, "none of the refused calls sent anything");
}

// ================================================================= EVIDENCE
console.log("YN_EVIDENCE");
{
  const w = loadWorker({ respond: server() });
  const r = await w.send({ type: "YN_EVIDENCE", applicationId: 5, site: "linkedin", kind: "applied_badge", label: "Applied 2 days ago" });
  check(lastRequest(w).url === "https://youngnug.com/api/applications/5/evidence" && lastRequest(w).method === "POST", "one POST to /api/applications/5/evidence");
  check(json(lastRequest(w).body) === json({ site: "linkedin", kind: "applied_badge", label: "Applied 2 days ago" }), "the body is {site, kind, label}: " + json(lastRequest(w).body));
  check(json(r) === json({ ok: true, applicationId: 5, stage: "Applied", eventId: 99 }), "answers {ok, applicationId, stage, eventId}: " + json(r));

  w.requests.length = 0;
  await w.send({ type: "YN_EVIDENCE", applicationId: "6", site: "civil_service", kind: "confirmation", label: "  Application\n  submitted \t today  ", observedAt: "2026-10-01T09:30:00+01:00" });
  check(lastRequest(w).url.endsWith("/api/applications/6/evidence"), "an id given as digits is used");
  check(lastRequest(w).body.label === "Application submitted today", "the label is one trimmed line: " + json(lastRequest(w).body.label));
  check(lastRequest(w).body.observed_at === "2026-10-01T08:30:00.000Z", "observedAt is sent as observed_at, in ISO: " + lastRequest(w).body.observed_at);

  w.requests.length = 0;
  await w.send({ type: "YN_EVIDENCE", applicationId: 5, site: "reed", kind: "confirmation", label: "x".repeat(300) });
  check(lastRequest(w).body.label.length === 120, "a label over 120 characters is cut to 120");
  check(!("observed_at" in lastRequest(w).body), "no observedAt, none sent (the server stamps now)");

  w.requests.length = 0;
  const cases = [
    [{ applicationId: 0 }, "bad applicationId"],
    [{ applicationId: "x" }, "bad applicationId"],
    [{ applicationId: -4 }, "bad applicationId"],
    [{ site: "LinkedIn" }, "bad site"],
    [{ site: "1x" }, "bad site"],
    [{ site: "" }, "bad site"],
    [{ site: undefined }, "bad site"],
    [{ site: "a".repeat(41) }, "bad site"],
    [{ kind: "other" }, "bad kind"],
    [{ kind: undefined }, "bad kind"],
    [{ label: "" }, "bad label"],
    [{ label: " \n\t " }, "bad label"],
    [{ label: undefined }, "bad label"],
    [{ observedAt: "not a date" }, "bad observedAt"],
  ];
  for (const [patch, error] of cases) {
    const x = await w.send({ type: "YN_EVIDENCE", applicationId: 5, site: "linkedin", kind: "confirmation", label: "ok", ...patch });
    check(x.ok === false && x.error === error, `${json(patch) ?? "undefined"} -> ${error}`);
  }
  check(w.requests.length === 0, "none of the refused calls sent anything");
}
{
  const w = loadWorker({ respond: server({ fail: (q) => q.url.includes("/evidence"), status: 404, body: { detail: "Not found" } }) });
  const r = await w.send({ type: "YN_EVIDENCE", applicationId: 5, site: "linkedin", kind: "confirmation", label: "ok" });
  check(r.ok === false && /HTTP 404/.test(r.error), "another student's application (a 404) comes back as an error: " + r.error);
}

// ==================================================================== SYNC
console.log("YN_SYNC");
const READ_AT = "2026-10-12T10:00:00.000Z";
{
  const w = loadWorker({ respond: server() });
  const r = await w.send({
    type: "YN_SYNC",
    origin: "site_page",
    site: "reed",
    readAt: READ_AT,
    entries: [
      {
        site_job_id: 12345678,
        url: "https://www.reed.co.uk/jobs/a/12345678",
        title: "Sales Assistant",
        employer: "Acme",
        location: "Leeds",
        applied_on: "2 days ago",
        status_raw: "Application viewed",
        description: "THE WHOLE ADVERT",
        cv_text: "private",
        password: "secret",
        notes: "x",
      },
    ],
  });
  const req = lastRequest(w);
  check(req.url === "https://youngnug.com/api/applications/sync" && req.method === "POST", "one POST to /api/applications/sync");
  check(
    json(Object.keys(req.body)) === json(["origin", "site", "read_at", "entries"]) && req.body.origin === "site_page" && req.body.site === "reed" && req.body.read_at === READ_AT,
    "the body is {origin, site, read_at, entries}: " + json(Object.keys(req.body)),
  );
  check(
    json(req.body.entries[0]) ===
      json({ site_job_id: "12345678", url: "https://www.reed.co.uk/jobs/a/12345678", title: "Sales Assistant", employer: "Acme", location: "Leeds", applied_on: "2 days ago", status_raw: "Application viewed" }),
    "only the named page fields leave the browser, a numeric job id as text: " + json(req.body.entries[0]),
  );
  check(
    json(r) === json({ ok: true, results: [{ index: 0, result: "added", applicationId: 100, stage: "Applied", undoToken: "tok-s0", label: null, reason: "applied" }] }),
    "answers the results in the extension's own names: " + json(r),
  );
}
{
  const w = loadWorker({ respond: server() });
  const long = "T".repeat(500);
  await w.send({
    type: "YN_SYNC",
    origin: "site_page",
    site: "linkedin",
    readAt: READ_AT,
    entries: [
      { title: long, employer: " Acme\n Ltd ", url: "javascript:alert(1)", location: "a\u0000b", status_raw: "x".repeat(200), applied_on: "" },
      { url: "https://x.example/has space" },
      { url: "ftp://x.example/a" },
      { url: "https://x.example/" + "a".repeat(2000) },
      null,
      "text",
      [],
    ],
  });
  const sent = lastRequest(w).body.entries;
  check(sent[0].title.length === 300, "a title over 300 characters is cut to 300");
  check(sent[0].employer === "Acme Ltd", "text is one trimmed line: " + json(sent[0].employer));
  check(!("url" in sent[0]), "a url that is not http(s) is dropped");
  check(sent[0].location === "a b", "a control character becomes a space");
  check(sent[0].status_raw.length === 120, "a status over 120 characters is cut to 120");
  check(!("applied_on" in sent[0]), "an empty value is not sent");
  check(!("url" in sent[1]) && !("url" in sent[2]) && !("url" in sent[3]), "a url with a space, another scheme or over 2000 characters is dropped, never cut");
  check(sent.length === 7 && json(sent[4]) === "{}" && json(sent[5]) === "{}" && json(sent[6]) === "{}", "entries that are not objects keep their place as empty entries");
}
{
  const w = loadWorker({ respond: server() });
  const bads = [
    [{ origin: "inbox" }, "bad origin"],
    [{ origin: undefined }, "bad origin"],
    [{ site: null }, "bad site"],
    [{ site: undefined }, "bad site"],
    [{ site: "fifth" }, "bad site"],
    [{ site: "LinkedIn" }, "bad site"],
    [{ site: 7 }, "bad site"],
    [{ readAt: "yesterday" }, "bad readAt"],
    [{ readAt: undefined }, "bad readAt"],
    [{ readAt: 1760000000000 }, "bad readAt"],
    [{ entries: "all" }, "bad entries"],
    [{ entries: undefined }, "bad entries"],
  ];
  for (const [patch, error] of bads) {
    const x = await w.send({ type: "YN_SYNC", origin: "site_page", site: "reed", readAt: READ_AT, entries: [{ title: "A" }], ...patch });
    check(x.ok === false && x.error === error, `${json(patch) ?? "undefined"} -> ${error}`);
  }
  check(w.requests.length === 0, "none of the refused calls sent anything");
  const empty = await w.send({ type: "YN_SYNC", origin: "site_page", site: "reed", readAt: READ_AT, entries: [] });
  check(json(empty) === json({ ok: true, results: [] }) && w.requests.length === 0, "no entries: answered, nothing sent");
}
{
  const w = loadWorker({ respond: server() });
  const entries = Array.from({ length: 450 }, (_, i) => ({ title: "Job " + i, site_job_id: String(i) }));
  const r = await w.send({ type: "YN_SYNC", origin: "site_page", site: "indeed", readAt: READ_AT, entries });
  check(w.requests.length === 3, "450 entries go in three calls: " + w.requests.length);
  check(json(w.requests.map((q) => q.body.entries.length)) === "[200,200,50]", "of 200, 200 and 50: " + json(w.requests.map((q) => q.body.entries.length)));
  check(r.ok === true && r.results.length === 450, "one joined answer of 450 results");
  check(r.results.every((x, i) => x.index === i && x.applicationId === 100 + (i % 200)), "indexes are the caller's own, in order");
}
{
  let calls = 0;
  const w = loadWorker({ respond: (req) => (++calls === 2 ? jsonResponse(500, { detail: "boom" }) : server()(req)) });
  const entries = Array.from({ length: 250 }, (_, i) => ({ title: "Job " + i }));
  const r = await w.send({ type: "YN_SYNC", origin: "site_page", site: "indeed", readAt: READ_AT, entries });
  check(r.ok === false && /HTTP 500/.test(r.error), "a failure in a later call is reported: " + r.error);
  check(Array.isArray(r.results) && r.results.length === 200 && r.results[0].undoToken === "tok-s0", "the results already obtained come with it, so their Undo is not lost");
}
{
  // email entries: only the named fields, and a bad one is refused here
  const w = loadWorker({ respond: server() });
  const good = { employer: "Acme", title: "Analyst", message_date: "2026-10-01", sender_domain: "Careers.Acme.com", klass: "application_received", site: "linkedin", subject: "SECRET SUBJECT", body: "SECRET BODY", from: "a@example.com" };
  const r = await w.send({
    type: "YN_SYNC",
    origin: "email",
    site: null,
    readAt: READ_AT,
    entries: [
      good,
      { ...good, sender_domain: "recruiter@example.com" },
      { ...good, klass: "newsletter" },
      { ...good, employer: "" },
      { ...good, title: "Refused" },
    ],
  });
  const req = lastRequest(w);
  check(req.body.site === null && req.body.origin === "email", "an email read may name no site");
  check(req.body.entries.length === 2, "only the two usable entries are sent: " + req.body.entries.length);
  check(
    json(Object.keys(req.body.entries[0]).sort()) === json(["employer", "klass", "message_date", "sender_domain", "site", "title"]),
    "an email entry carries only the named fields: " + json(Object.keys(req.body.entries[0]).sort()),
  );
  check(req.body.entries[0].sender_domain === "careers.acme.com", "the sender domain is lower-cased");
  check(!JSON.stringify(req.body).includes("SECRET"), "no subject or body text is in the request");
  check(r.results.length === 5 && r.results.map((x) => x.index).join() === "0,1,2,3,4", "the answer has an entry for every one given, in order");
  check(
    [1, 2, 3].every((i) => r.results[i].result === "refused" && r.results[i].reason === "invalid" && r.results[i].undoToken === null),
    "the three unusable ones are refused as invalid, without being sent",
  );
  check(r.results[0].result === "added" && r.results[4].result === "refused" && r.results[4].reason === "missing_details", "the sent ones carry the server's own answer, at their own index");
}

// ==================================================================== ALIASES
console.log("the older names behave as the new ones");
{
  const direct = loadWorker({ respond: server() });
  const viaAlias = loadWorker({ respond: server() });
  const pairs = [
    [{ type: "LINKEDIN_TRACK", jobId: 7 }, { type: "YN_TRACK", jobId: 7, method: "extension-linkedin", applied: true }],
    [{ type: "TRACK_JOB", jobId: 7, method: "extension-indeed" }, { type: "YN_TRACK", jobId: 7, method: "extension-indeed", applied: true }],
    [{ type: "TRACK_JOB", jobId: 7, method: "extension-reed" }, { type: "YN_TRACK", jobId: 7, method: "extension-reed", applied: true }],
    [{ type: "TRACK_JOB", jobId: 7, method: "extension-civilservice" }, { type: "YN_TRACK", jobId: 7, method: "extension-civilservice", applied: true }],
    [{ type: "LINKEDIN_UNDO_TRACK", applicationId: 11, undoToken: "tok-11", pageHost: "www.linkedin.com" }, { type: "YN_UNDO", tokens: ["tok-11"] }],
    [{ type: "UNDO_TRACK", applicationId: 11, undoToken: "tok-11" }, { type: "YN_UNDO", tokens: ["tok-11"] }],
    [{ type: "TRACK_JOB", jobId: "x", method: "extension-reed" }, { type: "YN_TRACK", jobId: "x", method: "extension-reed", applied: true }],
    [{ type: "TRACK_JOB", jobId: 7, method: "extension-fifth" }, { type: "YN_TRACK", jobId: 7, method: "extension-fifth", applied: true }],
  ];
  for (const [old, current] of pairs) {
    const a = await viaAlias.send(old);
    const b = await direct.send(current);
    check(json(a) === json(b), `${old.type} answers as ${current.type}: ${json(a)}`);
    const ra = viaAlias.requests[viaAlias.requests.length - 1];
    const rb = direct.requests[direct.requests.length - 1];
    check(json(ra) === json(rb), `${old.type} sends the same request as ${current.type}`);
  }
  const aliasTrack = await viaAlias.send({ type: "LINKEDIN_TRACK", jobId: 7 });
  check(aliasTrack.undoToken === "tok-11" && aliasTrack.stage === "Applied", "an old track now answers the undo token and the applied stage");
}
{
  const w = loadWorker({ respond: server() });
  for (const type of ["LINKEDIN_UNDO_TRACK", "UNDO_TRACK"]) {
    for (const msg of [{ applicationId: 11 }, { applicationId: 11, undoToken: "" }, { applicationId: 11, undoToken: 7 }, { applicationId: 11, pageHost: "www.linkedin.com" }]) {
      const r = await w.send({ type, ...msg });
      check(r.ok === false && r.error === "no undo token", `${type} ${json(msg)}: no token, so an error`);
    }
  }
  check(w.requests.length === 0, "an old undo with no token sends nothing at all (no observed-stage decline)");
}
{
  const w = loadWorker({ respond: server() });
  for (const m of [
    { type: "LINKEDIN_TRACK", jobId: 7 },
    { type: "TRACK_JOB", jobId: 7, method: "extension-reed" },
    { type: "LINKEDIN_UNDO_TRACK", applicationId: 11, undoToken: "tok-11" },
    { type: "UNDO_TRACK", applicationId: 11, undoToken: "tok-11" },
    { type: "YN_UNDO", tokens: ["tok-11"] },
  ]) await w.send(m);
  check(!w.requests.some((q) => q.url.includes("/stage/observed")), "no message ever reaches the observed-stage route");
  check(w.requests.every((q) => /\/api\/applications\/(track|sync\/undo)$/.test(q.url)), "only the track and undo routes were used");
}

// ============================================================== READ NOTICES
console.log("the three notice messages, delivered through the worker's own listener");
{
  const DONE = "yn-read-done-reed-1700000000000";
  const STOPPED = "yn-read-stopped-indeed";
  const notices = {
    [DONE]: { kind: "updated", site: "reed", title: "Reed: tracker updated", text: "Added 1, updated 1.", undo: true, at: 1700000000000 },
    [STOPPED]: { kind: "stopped", site: "indeed", title: "Daily read off: Indeed", text: "Indeed asked for a sign-in or a check, so the daily read is off until you switch it on again.", undo: false, at: 1699999999000 },
  };
  const badges = [];
  const w = loadWorker({
    respond: server(),
    storage: { ynReadNotice: notices, ynReadUndo: { [DONE]: { tokens: ["tok-a", "new-b"], at: Date.now() } } },
    extendChrome: (chrome) => {
      chrome.action.setBadgeText = (o) => badges.push(o.text);
    },
  });
  check(w.listeners.message.length === 1, "the worker registers one message listener");
  const deliver = (msg) =>
    new Promise((resolve) => {
      const keepOpen = w.listeners.message[0](msg, {}, resolve);
      if (keepOpen !== true) resolve({ answered: "synchronously", keepOpen });
    });

  const list = await deliver({ type: "YN_READ_NOTICES" });
  check(list.ok === true && json(list.notices) === json(notices), "YN_READ_NOTICES answers {ok, notices}, the notices as kept: " + json(list).slice(0, 80));
  check(w.requests.length === 0, "YN_READ_NOTICES sends nothing");

  const seen = await deliver({ type: "YN_READ_NOTICE_SEEN" });
  check(seen.ok === true && json(badges) === json(["YN"]), "YN_READ_NOTICE_SEEN answers {ok} and puts the badge back to YN: " + json(badges));
  check(w.requests.length === 0, "YN_READ_NOTICE_SEEN sends nothing");

  for (const id of [STOPPED, undefined, "", "yn-read-stopped-reed", 7]) {
    const x = await deliver({ type: "YN_READ_UNDO", id });
    check(x.ok === false && x.error === "not an undo notice", `YN_READ_UNDO of ${json(id) ?? "no id"} is refused: ${json(x)}`);
  }
  const unknown = await deliver({ type: "YN_READ_UNDO", id: "yn-read-done-reed-1" });
  check(unknown.ok === true && unknown.text === "Could not undo.", "YN_READ_UNDO of a notice with no kept tokens says it could not: " + json(unknown));
  check(w.requests.length === 0, "none of the refused or unknown undos sent anything");

  const undo = await deliver({ type: "YN_READ_UNDO", id: DONE });
  const sent = lastRequest(w);
  check(w.requests.length === 1 && sent?.url === "https://youngnug.com/api/applications/sync/undo" && sent?.method === "POST", "YN_READ_UNDO sends one POST to /api/applications/sync/undo");
  check(json(sent?.body) === json({ tokens: ["tok-a", "new-b"] }), "it sends exactly the kept tokens: " + json(sent?.body));
  check(undo.ok === true && undo.text === "Undone.", "YN_READ_UNDO answers {ok, text: Undone.}: " + json(undo));
  const after = await deliver({ type: "YN_READ_NOTICES" });
  check(after.notices?.[DONE]?.text === "Undone." && after.notices[DONE].undo === false, "the notice now says Undone. and offers no Undo: " + json(after.notices?.[DONE]));
  check(!(DONE in (w.store.get("ynReadUndo") || {})), "the kept tokens are gone once the undo is answered");
  await deliver({ type: "YN_READ_UNDO", id: DONE });
  check(w.requests.length === 1, "a second press sends nothing");
  check(after.notices?.[STOPPED]?.undo === false && w.requests.every((q) => q.url.endsWith("/sync/undo")), "a stopped notice stays as it was and only the undo route was used");
}

{
  // the tracker does not answer the undo: nothing was taken back, so the tokens
  // stay and the notice still offers the Undo (YN_READ_UNDO through the listener)
  let down = true;
  const ID = "yn-read-done-reed-1700000000001";
  const notice = { kind: "updated", site: "reed", title: "Reed: tracker updated", text: "Added 1, updated 1.", undo: true, at: 1700000000001 };
  const w = loadWorker({
    respond: server({ fail: (q) => down && q.url.endsWith("/sync/undo"), status: 503 }),
    storage: { ynReadNotice: { [ID]: notice }, ynReadUndo: { [ID]: { tokens: ["tok-a", "new-b"], at: Date.now() } } },
  });
  const deliver = (msg) => new Promise((resolve) => w.listeners.message[0](msg, {}, resolve));
  const failed = await deliver({ type: "YN_READ_UNDO", id: ID });
  check(failed.ok === false && failed.text === "Could not undo.", "YN_READ_UNDO answers {ok: false, text: Could not undo.} when the tracker does not answer: " + json(failed));
  const kept = (await deliver({ type: "YN_READ_NOTICES" })).notices?.[ID];
  check(kept?.undo === true && kept?.text === "Could not undo.", "the notice then says so and still offers the Undo: " + json(kept));
  check(json(w.store.get("ynReadUndo")?.[ID]?.tokens) === json(["tok-a", "new-b"]), "the kept tokens stay: " + json(w.store.get("ynReadUndo")));
  down = false;
  const again = await deliver({ type: "YN_READ_UNDO", id: ID });
  check(again.ok === true && again.text === "Undone." && !(ID in (w.store.get("ynReadUndo") || {})), "pressed again once the tracker answers, it takes exactly those tokens back and they are spent: " + json(again));
  check(w.requests.length === 2 && json(w.requests[0].body) === json(w.requests[1].body), "both presses sent the same two tokens: " + json(w.requests.map((q) => q.body)));
}

// ================================================================== UNKNOWN
console.log("a message of none of these kinds is not taken");
{
  const w = loadWorker({ respond: server() });
  const r = await w.send({ type: "YN_TRACKK", jobId: 7 });
  check(r.ok === false && r.error === "unknown message type" && w.requests.length === 0, "an unknown type falls through to the refusal");
}

done();
