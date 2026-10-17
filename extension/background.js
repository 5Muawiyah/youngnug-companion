(() => {
  // extension/src/ui/background/settings_sync.js
  async function ynSyncServerSettings() {
    try {
      const r = await ynApi("/api/extension/settings", {
        // The one call allowed through an ACCOUNT-level stop (never through
        // the local kill switch) — it is the call that lifts one.
        allowWhileServerStopped: true
      });
      const s = await r.json();
      const cached = { fetchedAt: Date.now() };
      if (Number.isFinite(Number(s.daily_cap))) {
        cached.dailyCap = Number(s.daily_cap);
      }
      cached.stop = s.companion_stop === true;
      cached.warning = typeof s.companion_warning === "string" ? s.companion_warning.trim().slice(0, 300) : "";
      await chrome.storage.local.set({ serverSettings: cached });
    } catch {
    }
  }

  // extension/src/ui/background/resolve.js
  var YN_AGGREGATOR_HOSTS = [
    "indeed.",
    "linkedin.",
    "reed.co.uk",
    "adzuna.",
    "totaljobs.",
    "cv-library.",
    "ziprecruiter.",
    "glassdoor.",
    "monster.",
    "jobsite.co.uk",
    "s1jobs.",
    "jobserve.",
    "talent.com",
    "jooble.",
    "studentjob.",
    "milkround.",
    "e4s.co.uk"
  ];
  var YN_PENDING_RESOLVE_TTL_MS = 18e4;
  var YN_PENDING_RESOLVE_GC_MS = 60 * 60 * 1e3;
  var YN_RESOLVED_TTL_MS = 30 * 24 * 60 * 60 * 1e3;
  var YN_RESOLVED_MAX = 500;
  function ynSanitizeResolveUrl(raw) {
    if (typeof raw !== "string" || !raw) return null;
    if (raw.length > 2e3) return null;
    let u;
    try {
      u = new URL(raw);
    } catch {
      return null;
    }
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (!u.hostname) return null;
    u.username = "";
    u.password = "";
    const out = u.toString();
    if (out.length > 2e3) return null;
    return out;
  }
  function ynHostIsAggregator(host) {
    const h = String(host || "").toLowerCase();
    if (!h) return false;
    for (const d of YN_AGGREGATOR_HOSTS) {
      const dl = String(d).toLowerCase();
      if (h.startsWith(dl) || ("." + h).includes("." + dl)) return true;
    }
    return false;
  }
  function ynResolveDecision(pending, seenUrl, nowMs, senderOpenerTabId) {
    if (!pending || typeof pending !== "object") {
      return { action: "ignore" };
    }
    const ts = Number(pending.ts) || 0;
    if (nowMs - ts > YN_PENDING_RESOLVE_TTL_MS) {
      return { action: "drop" };
    }
    const sanitized = ynSanitizeResolveUrl(seenUrl);
    if (!sanitized) {
      return { action: "ignore" };
    }
    let seenHost = "";
    try {
      seenHost = new URL(sanitized).hostname.toLowerCase();
    } catch {
      return { action: "ignore" };
    }
    if (!seenHost) return { action: "ignore" };
    if (ynHostIsAggregator(seenHost)) {
      return { action: "ignore" };
    }
    let pendingHost = "";
    try {
      pendingHost = new URL(String(pending.url || "")).hostname.toLowerCase();
    } catch {
      pendingHost = "";
    }
    if (pendingHost && seenHost === pendingHost) {
      return { action: "ignore" };
    }
    const appTabId = Number(pending.appTabId);
    const openerTabId = Number(senderOpenerTabId);
    if (Number.isFinite(appTabId) && Number.isFinite(openerTabId) && openerTabId !== appTabId) {
      return { action: "ignore" };
    }
    const jobId = Number(pending.jobId);
    if (!Number.isFinite(jobId) || jobId <= 0) {
      return { action: "drop" };
    }
    return { action: "post", jobId, url: sanitized };
  }

  // extension/src/ui/background/profile_fill_shape.js
  var YN_SAVABLE_SECTIONS = {
    answers: ["notice_period", "salary_expectation", "earliest_start"],
    eligibility: [
      "uk_right_to_work",
      "needs_sponsorship",
      "willing_to_relocate",
      "uk_driving_licence"
    ]
  };
  function ynUsableText(value) {
    if (typeof value !== "string") return "";
    const s = value.trim();
    if (!s || /\[CONFIRM/i.test(s)) return "";
    return s;
  }
  function ynRowHasConfirm(row) {
    for (const v of Object.values(row || {})) {
      if (typeof v === "string" && /\[CONFIRM/i.test(v)) return true;
    }
    return false;
  }
  function ynIsoMonth(month, year) {
    const y = Number(year);
    const m = Number(month);
    if (!Number.isInteger(y) || y < 1900 || y > 2200) return "";
    if (!Number.isInteger(m) || m < 1 || m > 12) return "";
    return `${y}-${String(m).padStart(2, "0")}`;
  }
  function ynSection(sections, name) {
    const v = sections && typeof sections === "object" ? sections[name] : null;
    return v && typeof v === "object" ? v : null;
  }
  function ynProfileFillShape(sections) {
    const src = sections && typeof sections === "object" ? sections : {};
    const contactRaw = ynSection(src, "contact") || {};
    const linksRaw = ynSection(src, "links") || {};
    const eligibility = ynSection(src, "eligibility") || {};
    const answersRaw = ynSection(src, "answers") || {};
    const contact = {};
    for (const key of [
      "first_name",
      "last_name",
      "middle_name",
      "email",
      "phone"
    ]) {
      const v = ynUsableText(contactRaw[key]);
      if (v) contact[key] = v;
    }
    const links = {};
    for (const key of ["linkedin", "github", "portfolio"]) {
      const v = ynUsableText(linksRaw[key]) || ynUsableText(contactRaw[key]);
      if (v) links[key] = v;
    }
    const address = {};
    const line1 = ynUsableText(contactRaw.address_line1);
    const city = ynUsableText(contactRaw.city);
    const postcode = ynUsableText(contactRaw.postcode);
    if (line1) address.line1 = line1;
    if (city) address.city = city;
    if (postcode) address.postcode = postcode;
    if (Object.keys(address).length) address.country = "United Kingdom";
    const education = [];
    for (const row of Array.isArray(src.education) ? src.education : []) {
      if (!row || typeof row !== "object" || ynRowHasConfirm(row)) continue;
      const institution = ynUsableText(row.name);
      if (!institution) continue;
      education.push({
        institution,
        qualification: ynUsableText(row.degree) || null,
        subject: ynUsableText(row.field_of_study) || null,
        grade: ynUsableText(row.grade_achieved) || ynUsableText(row.grade_predicted) || null,
        start: ynIsoMonth(row.start_month, row.start_year) || null,
        end: ynIsoMonth(row.end_month, row.end_year) || null,
        current: row.current === true
      });
    }
    const work = [];
    for (const name of ["experience", "volunteering"]) {
      for (const row of Array.isArray(src[name]) ? src[name] : []) {
        if (!row || typeof row !== "object" || ynRowHasConfirm(row)) continue;
        const employer = ynUsableText(row.company);
        const title = ynUsableText(row.role);
        if (!employer && !title) continue;
        const bullets = (Array.isArray(row.bullets) ? row.bullets : []).map((b) => ynUsableText(b)).filter(Boolean);
        work.push({
          employer: employer || null,
          title: title || null,
          start: ynUsableText(row.start) || ynIsoMonth(row.start_month, row.start_year) || null,
          end: ynUsableText(row.end) || ynIsoMonth(row.end_month, row.end_year) || null,
          current: row.current === true,
          description: bullets.join("; ") || null
        });
      }
    }
    const bool = (v) => v === true || v === false ? v : null;
    const right_to_work = {
      uk_rtw: bool(eligibility.uk_right_to_work),
      needs_sponsorship: bool(eligibility.needs_sponsorship)
    };
    const eligibility_extra = {
      willing_to_relocate: bool(eligibility.willing_to_relocate),
      uk_driving_licence: bool(eligibility.uk_driving_licence)
    };
    const answers = {
      notice_period: ynUsableText(answersRaw.notice_period) || null,
      salary_expectation: ynUsableText(answersRaw.salary_expectation) || null,
      earliest_start: ynUsableText(answersRaw.earliest_start) || null
    };
    const unconfirmed_answers = Object.entries({
      ...right_to_work,
      ...answers,
      ...eligibility_extra
    }).filter(([, v]) => v === null).map(([k]) => k);
    return {
      // This is NOT an application: there is no job, no CV version and no
      // letter, so the shape carries none of them and the filler reports a CV
      // upload field as one it could not fill rather than attaching something
      // that does not exist. `auto_submit` is absent here for the same reason
      // it is absent from the server's plan: there is no such code path.
      generic: true,
      contact,
      address,
      links,
      education,
      work,
      right_to_work,
      eligibility_extra,
      answers,
      unconfirmed_answers,
      dry_run: true
    };
  }
  function ynMergeSaveAnswers(items, sections) {
    const bySection = {};
    for (const it of Array.isArray(items) ? items : []) {
      if (!it || typeof it !== "object") continue;
      const section = String(it.section || "");
      const key = String(it.key || "");
      const allowed = YN_SAVABLE_SECTIONS[section];
      if (!allowed || !allowed.includes(key)) continue;
      let value;
      if (section === "eligibility") {
        if (it.value !== true && it.value !== false) continue;
        value = it.value;
      } else {
        if (typeof it.value !== "string" || !it.value.trim()) continue;
        value = it.value.trim().slice(0, 100);
      }
      (bySection[section] = bySection[section] || {})[key] = value;
    }
    const puts = [];
    for (const [section, patch] of Object.entries(bySection)) {
      const current = sections && sections[section] && typeof sections[section] === "object" ? sections[section] : {};
      puts.push({
        section,
        data: { ...current, ...patch },
        savedKeys: Object.keys(patch)
      });
    }
    return puts;
  }

  // extension/src/ui/background/capture_record.js
  async function ynAnnounceToAppTabs(message) {
    let tabs = [];
    try {
      tabs = await chrome.tabs.query({});
    } catch {
      return;
    }
    await Promise.all(
      tabs.map(
        (t) => t.id == null ? Promise.resolve() : chrome.tabs.sendMessage(t.id, message).catch(() => {
        })
      )
    );
  }
  async function ynAnnounceImportStatus(source, phase, detail) {
    await ynAnnounceToAppTabs({
      type: "YN_IMPORT_STATUS",
      source,
      phase,
      ...detail || {}
    });
  }
  function ynCaptureHostOf(job) {
    const src = String(job && job.source || "");
    if (src.startsWith("capture:")) {
      return src.slice("capture:".length).slice(0, 120);
    }
    try {
      return new URL(String(job && job.url || "")).hostname.slice(0, 120);
    } catch {
      return "";
    }
  }
  async function ynRecordLastCapture(entry) {
    const e = entry && typeof entry === "object" ? entry : {};
    const clamped = {
      ts: Date.now(),
      ok: e.ok === true,
      mode: ["jobview", "serp"].includes(e.mode) ? e.mode : "",
      host: String(e.host || "").slice(0, 120),
      error: String(e.error || "").slice(0, 300),
      duplicate: e.duplicate === true,
      enriched: e.enriched === true,
      // null means "not a batch" — and must stay null (Number(null) is 0)
      saved: e.saved == null || !Number.isFinite(Number(e.saved)) ? null : Math.max(0, Number(e.saved)),
      dupes: e.dupes == null || !Number.isFinite(Number(e.dupes)) ? null : Math.max(0, Number(e.dupes)),
      failed: e.failed == null || !Number.isFinite(Number(e.failed)) ? null : Math.max(0, Number(e.failed))
    };
    try {
      await chrome.storage.local.set({ lastCapture: clamped });
    } catch {
    }
    await ynAnnounceToAppTabs({ type: "YN_CAPTURE_STATUS", ...clamped });
    return clamped;
  }

  // extension/src/ui/background/capture_facts.js
  var YN_FACT_CLOSED = {
    site: ["linkedin", "indeed", "reed", "civil_service"],
    salary_period: ["hour", "day", "week", "month", "year"],
    contract_type: [
      "permanent",
      "fixed_term",
      "temporary",
      "contract",
      "apprenticeship",
      "internship",
      "placement",
      "graduate",
      "other"
    ],
    working_pattern: ["full_time", "part_time", "flexible", "job_share", "shift", "term_time", "other"],
    remote_mode: ["remote", "hybrid", "onsite"],
    level: ["apprenticeship", "entry-level", "grad-scheme", "internship", "placement"]
  };
  var YN_FACT_TEXT_WIDTH = {
    site_job_id: 120,
    salary_currency: 8,
    salary_text: 200,
    posted_at: 80,
    closing_at: 80,
    department: 200,
    grade: 100,
    role_type: 100,
    site_reference: 120
  };
  var YN_FACT_URL_WIDTH = 2e3;
  var YN_FACT_MONEY_CEILING = 1e7;
  var YN_FACT_LINES_MAX = 40;
  var YN_FACT_LINE_WIDTH = 300;
  var YN_FACT_DETAILS_MAX = 40;
  var YN_FACT_DETAILS_KEY_WIDTH = 60;
  var YN_FACT_DETAILS_VALUE_WIDTH = 500;
  function ynFactStorable(text) {
    if (text.includes("\0")) return false;
    return !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(text);
  }
  function ynFactText(value, width) {
    if (typeof value !== "string") return "";
    const text = value.trim();
    return text && text.length <= width && ynFactStorable(text) ? text : "";
  }
  function ynFactClosed(name, value) {
    const text = typeof value === "string" ? value.trim() : "";
    return YN_FACT_CLOSED[name].includes(text) ? text : "";
  }
  function ynFactUrl(value) {
    const text = ynFactText(value, YN_FACT_URL_WIDTH);
    if (!/^https?:\/\/[^/?#]/i.test(text)) return "";
    try {
      return new URL(text).hostname ? text : "";
    } catch {
      return "";
    }
  }
  function ynFactMoney(value) {
    return typeof value === "number" && Number.isFinite(value) && value > 0 && value <= YN_FACT_MONEY_CEILING ? value : null;
  }
  function ynFactLines(value) {
    if (!Array.isArray(value)) return null;
    const lines = [];
    for (const item of value) {
      if (typeof item !== "string") return null;
      const text = item.trim();
      if (!text) continue;
      if (text.length > YN_FACT_LINE_WIDTH || !ynFactStorable(text)) return null;
      lines.push(text);
      if (lines.length > YN_FACT_LINES_MAX) return null;
    }
    return lines.length ? lines : null;
  }
  function ynFactDetails(value, site) {
    if (!site || !value || typeof value !== "object" || Array.isArray(value)) return null;
    const keys = Object.keys(value);
    if (!keys.length || keys.length > YN_FACT_DETAILS_MAX) return null;
    const out = {};
    for (const key of keys) {
      if (!key || key.length > YN_FACT_DETAILS_KEY_WIDTH || !ynFactStorable(key)) continue;
      const text = ynFactText(value[key], YN_FACT_DETAILS_VALUE_WIDTH);
      if (text) out[key] = text;
    }
    return Object.keys(out).length ? out : null;
  }
  function ynCaptureFacts(job) {
    const j = job && typeof job === "object" ? job : {};
    const out = {};
    const put = (name, value) => {
      if (value !== "" && value !== null && value !== void 0) out[name] = value;
    };
    const site = ynFactClosed("site", j.site);
    put("site", site);
    put("site_job_id", ynFactText(j.site_job_id, YN_FACT_TEXT_WIDTH.site_job_id));
    put("apply_url", ynFactUrl(j.apply_url));
    let low = ynFactMoney(j.salary_min);
    let high = ynFactMoney(j.salary_max);
    if (low !== null && high !== null && low > high) {
      low = null;
      high = null;
    }
    put("salary_min", low);
    put("salary_max", high);
    put("salary_currency", ynFactText(j.salary_currency, YN_FACT_TEXT_WIDTH.salary_currency));
    put("salary_period", ynFactClosed("salary_period", j.salary_period));
    put("salary_text", ynFactText(j.salary_text, YN_FACT_TEXT_WIDTH.salary_text));
    put("contract_type", ynFactClosed("contract_type", j.contract_type));
    put("working_pattern", ynFactClosed("working_pattern", j.working_pattern));
    const hours = j.hours_per_week;
    if (typeof hours === "number" && Number.isFinite(hours) && hours > 0 && hours <= 100) {
      put("hours_per_week", hours);
    }
    put("remote_mode", ynFactClosed("remote_mode", j.remote_mode));
    put("level", ynFactClosed("level", j.level));
    put("posted_at", ynFactText(j.posted_at, YN_FACT_TEXT_WIDTH.posted_at));
    put("closing_at", ynFactText(j.closing_at, YN_FACT_TEXT_WIDTH.closing_at));
    put("department", ynFactText(j.department, YN_FACT_TEXT_WIDTH.department));
    put("grade", ynFactText(j.grade, YN_FACT_TEXT_WIDTH.grade));
    put("role_type", ynFactText(j.role_type, YN_FACT_TEXT_WIDTH.role_type));
    if (Number.isInteger(j.vacancies) && j.vacancies >= 1 && j.vacancies <= 9999) {
      put("vacancies", j.vacancies);
    }
    put("site_reference", ynFactText(j.site_reference, YN_FACT_TEXT_WIDTH.site_reference));
    put("requirements", ynFactLines(j.requirements));
    put("benefits", ynFactLines(j.benefits));
    put("details", ynFactDetails(j.details, site));
    return out;
  }

  // extension/src/ui/background/msg_capture.js
  async function ynHandleCaptureMessages(msg, sender) {
    switch (msg.type) {
      case "CAPTURE_JOB": {
        const mode = msg.job.mode === "serp" ? "serp" : "jobview";
        const host = ynCaptureHostOf(msg.job);
        let r;
        try {
          r = await ynApi("/api/jobs/capture", {
            method: "POST",
            body: JSON.stringify({
              title: msg.job.title || "",
              employer: msg.job.employer || "",
              url: msg.job.url || "",
              source: msg.job.source || "extension-capture",
              description: msg.job.description || "",
              location: msg.job.location || "",
              mode,
              // Every other fact the page stated (dates, pay, contract, the
              // advert's reference and the rest), each only if the server would
              // take it as written. A fact no reader found is not sent.
              ...ynCaptureFacts(msg.job)
            })
          });
        } catch (e) {
          await ynRecordLastCapture({
            ok: false,
            mode,
            host,
            error: String(e && e.message ? e.message : e)
          });
          throw e;
        }
        const data = await r.json();
        await ynRecordLastCapture({
          ok: true,
          mode,
          host,
          duplicate: data.duplicate === true,
          enriched: data.enriched === true
        });
        return { ok: true, ...data };
      }
      case "CAPTURE_ANNOUNCE": {
        if (sender && sender.tab) {
          return { ok: false, reason: "only the popup can announce a capture" };
        }
        const entry = await ynRecordLastCapture({
          ok: msg.ok === true,
          mode: msg.mode,
          host: msg.host,
          error: msg.error,
          saved: msg.saved,
          dupes: msg.dupes,
          failed: msg.failed
        });
        return { ok: true, entry };
      }
      case "INGEST_SENTIMENT": {
        const rating = parseFloat(msg.sentiment?.rating);
        const r = await ynApi("/api/sentiment/ingest", {
          method: "POST",
          body: JSON.stringify({
            employer: msg.employer,
            sentiment: {
              source: msg.sentiment?.source || "glassdoor-extension",
              rating: Number.isFinite(rating) ? rating : null,
              summary: msg.sentiment?.summary || "",
              quotes: msg.sentiment?.quotes || []
            }
          })
        });
        return { ok: true, ...await r.json() };
      }
      case "LIVENESS_CHECK": {
        const url = typeof msg.url === "string" ? msg.url : "";
        if (!url) return { ok: false, error: "no url" };
        let matchResp;
        try {
          matchResp = await ynApi("/api/jobs/match-url", {
            method: "POST",
            body: JSON.stringify({ url })
          });
        } catch (e) {
          return { ok: false, error: String(e && e.message ? e.message : e) };
        }
        const matched = await matchResp.json();
        const jobId = Number(matched && matched.job_id);
        if (!Number.isFinite(jobId) || jobId <= 0) {
          return { ok: true, matched: false };
        }
        const verdict = ["live", "closed", "could_not_tell"].includes(msg.verdict) ? msg.verdict : "could_not_tell";
        try {
          const r = await ynApi(`/api/jobs/${jobId}/live-report`, {
            method: "POST",
            body: JSON.stringify({
              verdict,
              evidence: String(msg.evidence || "").slice(0, 300)
            })
          });
          return { ok: true, matched: true, jobId, ...await r.json() };
        } catch (e) {
          return {
            ok: false,
            matched: true,
            jobId,
            error: String(e && e.message ? e.message : e)
          };
        }
      }
      default:
        return void 0;
    }
  }

  // extension/src/ui/background/msg_fanout.js
  async function ynHandleFanoutMessages(msg, sender) {
    switch (msg.type) {
      case "FANOUT_OPEN": {
        if (!sender || !sender.tab) {
          return { ok: false, error: "only the app page can open a fan-out" };
        }
        const YN_FANOUT_HOSTS = {
          indeed: "uk.indeed.com",
          linkedin: "www.linkedin.com",
          gradcracker: "www.gradcracker.com",
          // Ninth site. the server's the_trackr search holds
          // the matching base URL (app.the-trackr.com), same one-known-host
          // rule as every other entry here.
          the_trackr: "app.the-trackr.com",
          nhs_jobs: "www.jobs.nhs.uk",
          totaljobs: "www.totaljobs.com",
          cv_library: "www.cv-library.co.uk",
          guardian_jobs: "jobs.theguardian.com",
          civil_service_jobs: "www.civilservicejobs.service.gov.uk",
          // Prospects and Milkround (2026-09-03): both sites' own terms permit
          // a single page open. the server's prospects search and
          // the server's milkround search hold the matching base URLs, same
          // one-known-host rule as every other entry here. TARGETjobs, Bright
          // Network and Higherin (the rebranded RateMyPlacement) carry NO
          // entry: the first two have no searchable URL shape at all, and
          // Higherin's fan-out question is left open,
          // since its own published terms say nothing that would settle it.
          prospects: "www.prospects.ac.uk",
          milkround: "www.milkround.com"
        };
        const asked = Array.isArray(msg.tabs) ? msg.tabs.slice(0, 4) : [];
        let opened = 0;
        const refused = [];
        const steps = [];
        const persist = async () => {
          try {
            await chrome.storage.local.set({
              lastFanout: { ts: Date.now(), asked: asked.length, steps }
            });
          } catch {
          }
        };
        for (const t of asked) {
          const site = String(t?.site || "");
          const url = String(t?.url || "");
          let host = "";
          try {
            host = new URL(url).hostname;
          } catch {
            refused.push({ site, reason: "unreadable URL" });
            steps.push({ site, outcome: "unreadable_url" });
            await persist();
            continue;
          }
          if (!url.startsWith("https://") || YN_FANOUT_HOSTS[site] !== host) {
            refused.push({
              site,
              reason: `not the known ${site || "site"} search host`
            });
            steps.push({ site, outcome: "wrong_host", host });
            await persist();
            continue;
          }
          try {
            const created = await chrome.tabs.create({ url, active: opened === 0 });
            let confirmed = null;
            try {
              confirmed = await chrome.tabs.get(created.id);
            } catch (e) {
              confirmed = null;
            }
            if (!confirmed) {
              refused.push({ site, reason: "the tab did not stay open" });
              steps.push({
                site,
                outcome: "created_then_gone",
                tabId: created.id ?? null
              });
              await persist();
              continue;
            }
            opened += 1;
            steps.push({
              site,
              outcome: "opened",
              tabId: confirmed.id,
              wanted: url.slice(0, 200),
              // The URL the browser holds, beside the one we asked for. Without
              // the broad "tabs" permission this is usually empty, which is the
              // honest state and not a failure - the extension deliberately
              // cannot read the URL of a tab it has no grant for. When it IS
              // present, a tab that opened and immediately redirected reads
              // differently here, which is the third candidate cause made
              // visible rather than argued about.
              seen: String(confirmed.url || confirmed.pendingUrl || "").slice(0, 200),
              status: confirmed.status || ""
            });
            await persist();
          } catch (e) {
            refused.push({
              site,
              reason: String(e && e.message ? e.message : e).slice(0, 120)
            });
            steps.push({
              site,
              outcome: "create_threw",
              error: String(e && e.message ? e.message : e).slice(0, 200)
            });
            await persist();
          }
        }
        let group = { grouped: 0, groupId: null, error: "" };
        const openedTabIds = steps.filter((s) => s.outcome === "opened" && Number.isFinite(s.tabId)).map((s) => s.tabId);
        if (openedTabIds.length && chrome.tabs.group) {
          try {
            const groupId = await chrome.tabs.group({ tabIds: openedTabIds });
            group.groupId = groupId;
            group.grouped = openedTabIds.length;
            if (chrome.tabGroups && chrome.tabGroups.update) {
              await chrome.tabGroups.update(groupId, {
                title: "YoungNug",
                color: "green"
              });
            } else {
              group.error = "tabGroups unavailable; tabs grouped but unnamed";
            }
          } catch (e) {
            group.error = String(e && e.message ? e.message : e).slice(0, 200);
          }
        }
        try {
          await chrome.storage.local.set({
            lastFanout: { ts: Date.now(), asked: asked.length, steps, group }
          });
        } catch {
        }
        return {
          ok: opened > 0 || asked.length === 0,
          opened,
          refused,
          // What was planned against what the browser reported, in the answer
          // itself so a harness never has to reconstruct it from tab counts.
          asked: asked.length,
          steps,
          group
        };
      }
      default:
        return void 0;
    }
  }

  // extension/src/ui/background/msg_apply.js
  async function ynHandleApplyMessages(msg, sender) {
    switch (msg.type) {
      case "GET_FILL_PLAN": {
        const r = await ynApi(`/api/apply/fill-plan/${msg.jobId}`);
        return { ok: true, ...await r.json() };
      }
      case "GET_GENERIC_PROFILE": {
        const prof = await (await ynApi("/api/profile")).json();
        return {
          ok: true,
          profile: ynProfileFillShape(prof && prof.sections || {})
        };
      }
      case "APPLY_RESULT": {
        if (msg.status === "submitted" && sender && sender.tab) {
          return { ok: false, reason: "only the user can report a submission" };
        }
        const r = await ynApi("/api/apply/result", {
          method: "POST",
          body: JSON.stringify({
            jobId: msg.jobId,
            status: msg.status,
            evidence: msg.evidence || "",
            // Coverage metric (engine.js's ynCoverage) — the fill-success
            // number, carried through so it lands on the tracker row.
            // Undefined on any sender that predates this and on the
            // never-computed hard-stop-before-fill paths; the server treats
            // an absent field as "not reported", never as zero.
            causes: msg.causes || null,
            coverage: msg.coverage || null
          })
        });
        if (msg.status === "filled") {
          await chrome.storage.local.set({
            pendingConfirm: { jobId: msg.jobId, ts: Date.now() }
          });
        }
        return { ok: true, ...await r.json() };
      }
      case "CONFIRM_APPLIED": {
        if (sender && sender.tab) {
          return { ok: false, reason: "only the user can report a submission" };
        }
        let out = { ok: true };
        if (msg.applied) {
          const r = await ynApi("/api/apply/result", {
            method: "POST",
            body: JSON.stringify({
              jobId: msg.jobId,
              status: "submitted",
              evidence: "confirmed by the user in the extension popup"
            })
          });
          out = { ok: true, ...await r.json() };
        }
        await chrome.storage.local.remove(["pendingConfirm", "confirmAsked"]);
        return out;
      }
      default:
        return void 0;
    }
  }

  // extension/src/ui/background/fillable_jobs.js
  var YN_FILLABLE_STATUSES = /* @__PURE__ */ new Set([
    "queued_extension",
    "prepared",
    "prepared_email",
    "filled_pending_submit",
    "approved",
    "manual",
    "queued_email",
    "filled"
  ]);
  function ynMergeFillableJobs(pageJobs, applications) {
    const out = Array.isArray(pageJobs) ? pageJobs.slice() : [];
    const seen = new Set(out.map((j) => j && j.id));
    for (const a of applications || []) {
      if (!a || !YN_FILLABLE_STATUSES.has(String(a.status || ""))) continue;
      const url = a.job_url || a.link;
      if (!a.job_id || !url || seen.has(a.job_id)) continue;
      seen.add(a.job_id);
      out.push({
        id: a.job_id,
        title: a.job_title || "",
        employer: a.employer || "",
        url,
        application_status: a.status
      });
    }
    return out;
  }

  // extension/src/ui/background/msg_jobs.js
  async function ynHandleJobsMessages(msg, sender) {
    switch (msg.type) {
      case "MATCH_URL": {
        const url = typeof msg.url === "string" ? msg.url : "";
        if (!url) return { ok: true, jobId: null };
        try {
          const r = await ynApi("/api/jobs/match-url", {
            method: "POST",
            body: JSON.stringify({ url })
          });
          const data = await r.json();
          const jobId = Number(data && data.job_id);
          return { ok: true, jobId: Number.isFinite(jobId) && jobId > 0 ? jobId : null };
        } catch (e) {
          return { ok: false, error: String(e && e.message ? e.message : e), jobId: null };
        }
      }
      case "LIST_JOBS": {
        const r = await ynApi("/api/jobs?limit=200");
        const page = await r.json();
        let apps = [];
        try {
          const a = await ynApi("/api/applications");
          apps = (await a.json() || {}).applications || [];
        } catch (e) {
          console.warn("[YoungNug] tracker rows unavailable for matching:", e);
        }
        return { ok: true, ...page, jobs: ynMergeFillableJobs(page.jobs, apps) };
      }
      case "LIST_LISTINGS": {
        const r = await ynApi("/api/employer/listings");
        return { ok: true, listings: await r.json() };
      }
      case "GET_POSTING_PLAN": {
        const listingId = Number(msg.listingId);
        if (!Number.isFinite(listingId) || listingId <= 0) {
          return { ok: false, error: "bad listingId" };
        }
        const r = await ynApi(`/api/employer/listings/${listingId}/posting-plan`);
        return { ok: true, ...await r.json() };
      }
      case "POSTING_RESULT": {
        if (msg.status === "posted") {
          return { ok: false, reason: "only the employer can report a posting" };
        }
        const allowed = ["prepared", "sponsorship_stop", "aborted"];
        if (!allowed.includes(msg.status)) {
          return { ok: false, error: "bad status" };
        }
        const listingId = Number(msg.listingId);
        if (!Number.isFinite(listingId) || listingId <= 0) {
          return { ok: false, error: "bad listingId" };
        }
        const r = await ynApi(
          `/api/employer/listings/${listingId}/posting-event`,
          {
            method: "POST",
            body: JSON.stringify({
              status: msg.status,
              detail: String(msg.detail || "").slice(0, 2e3)
            })
          }
        );
        if (msg.status === "prepared") {
          await chrome.storage.local.set({
            pendingPostConfirm: { listingId, ts: Date.now() }
          });
        }
        return { ok: true, ...await r.json() };
      }
      case "CONFIRM_POSTED": {
        if (sender && sender.tab) {
          return { ok: false, reason: "only the employer can report a posting" };
        }
        const listingId = Number(msg.listingId);
        if (!Number.isFinite(listingId) || listingId <= 0) {
          return { ok: false, error: "bad listingId" };
        }
        let out = { ok: true };
        if (msg.posted) {
          const r = await ynApi(
            `/api/employer/listings/${listingId}/posting-confirmed`,
            { method: "POST", body: "{}" }
          );
          out = { ok: true, ...await r.json() };
        }
        await chrome.storage.local.remove(["pendingPostConfirm", "postConfirmAsked"]);
        return out;
      }
      default:
        return void 0;
    }
  }

  // extension/src/ui/background/msg_inbox.js
  var YN_INBOX_APPS_KEY = "inbox_apps_cache";
  var YN_INBOX_APPS_TTL_MS = 15 * 60 * 1e3;
  var YN_INBOX_SCRIPT_ID = "yn-inbox-gmail";
  var YN_INBOX_GMAIL_MATCHES = ["https://mail.google.com/*"];
  var YN_INBOX_GMAIL_FILES = [
    "common/api.js",
    "inbox/common.js",
    "inbox/sender_rule.js",
    "inbox/classify.js",
    "inbox/gmail_reader.js",
    "common/yn_theme.js",
    "common/overlay_box.js",
    "inbox/overlay.js",
    "inbox/gmail_entry.js"
  ];
  async function ynInboxGetAppsCached() {
    const cached = (await chrome.storage.session.get({ [YN_INBOX_APPS_KEY]: null }))[YN_INBOX_APPS_KEY];
    if (cached && Date.now() - cached.at < YN_INBOX_APPS_TTL_MS) {
      return cached.applications;
    }
    const r = await ynApi("/api/applications");
    const data = await r.json();
    const applications = (data.applications || []).map((a) => ({
      id: a.id,
      employer: a.employer,
      job_url: a.job_url
    }));
    await chrome.storage.session.set({ [YN_INBOX_APPS_KEY]: { applications, at: Date.now() } });
    return applications;
  }
  async function ynInboxClearAppsCache() {
    await chrome.storage.session.remove(YN_INBOX_APPS_KEY);
  }
  async function ynInboxRegisterGmail() {
    const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [YN_INBOX_SCRIPT_ID] });
    if (existing.length) return;
    await chrome.scripting.registerContentScripts([
      {
        id: YN_INBOX_SCRIPT_ID,
        matches: YN_INBOX_GMAIL_MATCHES,
        js: YN_INBOX_GMAIL_FILES,
        runAt: "document_idle",
        persistAcrossSessions: true
      }
    ]);
  }
  async function ynInboxUnregisterGmail() {
    try {
      await chrome.scripting.unregisterContentScripts({ ids: [YN_INBOX_SCRIPT_ID] });
    } catch {
    }
  }
  var YN_INBOX_OUTLOOK_SCRIPT_ID = "yn-inbox-outlook";
  var YN_INBOX_OUTLOOK_MATCHES = [
    "https://outlook.live.com/*",
    "https://outlook.office.com/*",
    "https://outlook.office365.com/*"
  ];
  var YN_INBOX_OUTLOOK_FILES = [
    "common/api.js",
    "inbox/common.js",
    "inbox/sender_rule.js",
    "inbox/classify.js",
    "inbox/outlook_reader.js",
    "common/yn_theme.js",
    "common/overlay_box.js",
    "inbox/overlay.js"
  ];
  async function ynInboxRegisterOutlook() {
    const existing = await chrome.scripting.getRegisteredContentScripts({
      ids: [YN_INBOX_OUTLOOK_SCRIPT_ID]
    });
    if (existing.length) return;
    await chrome.scripting.registerContentScripts([
      {
        id: YN_INBOX_OUTLOOK_SCRIPT_ID,
        matches: YN_INBOX_OUTLOOK_MATCHES,
        js: YN_INBOX_OUTLOOK_FILES,
        runAt: "document_idle",
        persistAcrossSessions: true
      }
    ]);
  }
  async function ynInboxUnregisterOutlook() {
    try {
      await chrome.scripting.unregisterContentScripts({ ids: [YN_INBOX_OUTLOOK_SCRIPT_ID] });
    } catch {
    }
  }
  var YN_INBOX_EVIDENCE_CLASSES = [
    "application_received",
    "rejection",
    "interview_invite",
    "assessment_invite",
    "offer",
    "other"
  ];
  var YN_INBOX_EVIDENCE_REASON_CODES = [
    "employer_own_domain",
    "platform_sender",
    "name_only",
    "domain_only",
    "no_match"
  ];
  var YN_INBOX_EVIDENCE_DATE_KINDS = ["assessment", "interview", "offer_reply"];
  var YN_INBOX_EVIDENCE_DOMAIN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;
  function ynInboxIsoDay(value) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!m) return false;
    const day = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    return day.getUTCFullYear() === Number(m[1]) && day.getUTCMonth() === Number(m[2]) - 1 && day.getUTCDate() === Number(m[3]);
  }
  var YN_INBOX_EVIDENCE_SHAPES = {
    // a bare domain, within the server's 120 characters for an evidence value
    sender_domain: (v) => v.length <= 120 && YN_INBOX_EVIDENCE_DOMAIN.test(v),
    message_date: ynInboxIsoDay,
    class: (v) => YN_INBOX_EVIDENCE_CLASSES.includes(v),
    reason_code: (v) => YN_INBOX_EVIDENCE_REASON_CODES.includes(v),
    // the day, or the day and time with London's offset, as the reader writes it
    date: (v) => ynInboxIsoDay(v.slice(0, 10)) && (v.length === 10 || /^.{10}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/.test(v)),
    date_kind: (v) => YN_INBOX_EVIDENCE_DATE_KINDS.includes(v)
  };
  function ynInboxCleanEvidence(evidence) {
    const out = {};
    if (!evidence || typeof evidence !== "object" || Array.isArray(evidence)) return out;
    for (const [key, fits] of Object.entries(YN_INBOX_EVIDENCE_SHAPES)) {
      const value = evidence[key];
      if (typeof value === "string" && value && fits(value)) out[key] = value;
    }
    return out;
  }
  async function ynHandleInboxMessages(msg, sender) {
    switch (msg.type) {
      case "INBOX_GET_APPS": {
        try {
          return { ok: true, applications: await ynInboxGetAppsCached() };
        } catch (e) {
          if (String(e && e.message ? e.message : e).includes("HTTP 401")) {
            await ynInboxClearAppsCache();
          }
          return { ok: false, error: String(e && e.message ? e.message : e), applications: [] };
        }
      }
      case "INBOX_VERDICT": {
        const applicationId = Number(msg.applicationId);
        if (!Number.isFinite(applicationId) || applicationId <= 0) {
          return { ok: false, error: "bad applicationId" };
        }
        try {
          const r = await ynApi(`/api/applications/${applicationId}/stage/observed`, {
            method: "POST",
            body: JSON.stringify({
              actor: "inbox",
              to_stage: msg.toStage,
              reason: msg.reason || null,
              evidence: ynInboxCleanEvidence(msg.evidence)
            })
          });
          const data = await r.json();
          return { ok: true, eventId: data.event_id, changed: data.changed };
        } catch (e) {
          return { ok: false, error: String(e && e.message ? e.message : e) };
        }
      }
      case "INBOX_UNDO": {
        const applicationId = Number(msg.applicationId);
        const eventId = Number(msg.eventId);
        if (!applicationId || !eventId) return { ok: false, error: "bad ids" };
        try {
          await ynApi(`/api/applications/${applicationId}/stage/undo`, {
            method: "POST",
            body: JSON.stringify({ event_id: eventId })
          });
          return { ok: true };
        } catch (e) {
          return { ok: false, error: String(e && e.message ? e.message : e) };
        }
      }
      case "INBOX_ENABLE": {
        try {
          await ynInboxRegisterGmail();
          return { ok: true };
        } catch (e) {
          return { ok: false, error: String(e && e.message ? e.message : e) };
        }
      }
      case "INBOX_DISABLE": {
        await ynInboxUnregisterGmail();
        await ynInboxClearAppsCache();
        return { ok: true };
      }
      default:
        return void 0;
    }
  }

  // extension/src/ui/background/msg_auth.js
  async function ynHandleAuthMessages(msg, sender) {
    switch (msg.type) {
      case "SET_TOKEN": {
        const YN_API_BASE_ALLOW = /^(https:\/\/youngnug\.com|http:\/\/(localhost|127\.0\.0\.1):(8000|8010))\/?$/;
        const update = { token: msg.token };
        let apiBaseRejected = false;
        if (msg.apiBase) {
          if (YN_API_BASE_ALLOW.test(String(msg.apiBase))) {
            update.apiBase = String(msg.apiBase).replace(/\/$/, "");
          } else {
            apiBaseRejected = true;
          }
        }
        const previous = await chrome.storage.local.get({
          token: "",
          apiBase: ""
        });
        await chrome.storage.local.set(update);
        try {
          const r = await ynApi("/api/me");
          const me = await r.json();
          void ynSyncServerSettings();
          void ynInboxClearAppsCache();
          return { ok: true, email: me.email, apiBaseRejected };
        } catch (e) {
          const rollback = { token: previous.token };
          if (update.apiBase !== void 0) rollback.apiBase = previous.apiBase;
          await chrome.storage.local.set(rollback);
          return { ok: false, error: String(e), apiBaseRejected };
        }
      }
      case "GET_STATUS": {
        const s = await ynSettings();
        if (!s.token) {
          return {
            ok: false,
            error: "no token",
            apiBase: s.apiBase,
            killSwitch: s.killSwitch,
            serverStop: s.serverStop,
            warning: s.serverWarning
          };
        }
        try {
          const r = await ynApi("/api/me");
          const me = await r.json();
          void ynSyncServerSettings();
          return {
            ok: true,
            email: me.email,
            // Greeting name — None/undefined when the account has none yet;
            // the popup falls back to email, same posture as the site.
            first_name: me.first_name,
            // role gates employer-only popup surfaces (the Indeed posting
            // section); students never see them.
            role: me.role,
            apiBase: s.apiBase,
            killSwitch: s.killSwitch,
            serverStop: s.serverStop,
            warning: s.serverWarning
          };
        } catch (e) {
          return {
            ok: false,
            error: String(e),
            apiBase: s.apiBase,
            killSwitch: s.killSwitch,
            serverStop: s.serverStop,
            warning: s.serverWarning
          };
        }
      }
      default:
        return void 0;
    }
  }

  // extension/src/ui/background/msg_imports.js
  async function ynHandleImportMessages(msg, sender) {
    switch (msg.type) {
      case "LINKEDIN_IMPORT": {
        try {
          const r = await ynApi("/api/profile/import/linkedin", {
            method: "POST",
            body: JSON.stringify(msg.data)
          });
          const report = await r.json();
          void ynAnnounceImportStatus("linkedin", "done", {
            imported: report.imported || {},
            total_imported: report.total_imported || 0,
            total_skipped: report.total_skipped || 0
          });
          return { ok: true, ...report };
        } catch (e) {
          void ynAnnounceImportStatus("linkedin", "failed", {
            error: String(e).slice(0, 300)
          });
          throw e;
        }
      }
      case "IMPORT_ANNOUNCE": {
        const phase = ["started", "failed"].includes(msg.phase) ? msg.phase : "";
        if (!phase) return { ok: false, error: "bad phase" };
        await ynAnnounceImportStatus(
          msg.source === "github" ? "github" : "linkedin",
          phase,
          { error: typeof msg.error === "string" ? msg.error.slice(0, 300) : "" }
        );
        return { ok: true };
      }
      case "GITHUB_IMPORT": {
        const ghStop = await ynStopReason();
        if (ghStop) return { ok: false, error: ghStop };
        const u = encodeURIComponent(msg.username);
        const gh = await fetch(
          `https://api.github.com/users/${u}/repos?sort=pushed&per_page=30`,
          { headers: { Accept: "application/vnd.github+json" } }
        );
        if (!gh.ok) return { ok: false, error: `GitHub API ${gh.status}` };
        const repos = (await gh.json()).filter((repo) => !repo.fork).map((repo) => ({
          name: repo.name || "",
          description: repo.description || "",
          language: repo.language || "",
          stars: repo.stargazers_count || 0,
          url: repo.html_url || "",
          pushed_at: repo.pushed_at || ""
        }));
        try {
          const r = await ynApi("/api/profile/import/github", {
            method: "POST",
            body: JSON.stringify({
              username: msg.username,
              repos,
              source_url: `https://github.com/${msg.username}`
            })
          });
          const report = await r.json();
          void ynAnnounceImportStatus("github", "done", {
            imported: report.imported || {},
            total_imported: report.total_imported || 0,
            total_skipped: report.total_skipped || 0
          });
          return { ok: true, ...report };
        } catch (e) {
          void ynAnnounceImportStatus("github", "failed", {
            error: String(e).slice(0, 300)
          });
          throw e;
        }
      }
      default:
        return void 0;
    }
  }

  // extension/src/ui/background/msg_answer.js
  async function ynHandleAnswerMessages(msg, sender) {
    switch (msg.type) {
      case "FETCH_FILE": {
        const r = await ynApi(msg.path);
        const blob = await r.blob();
        const dataUrl = await new Promise((res, rej) => {
          const fr = new FileReader();
          fr.onload = () => res(fr.result);
          fr.onerror = rej;
          fr.readAsDataURL(blob);
        });
        return { ok: true, dataUrl, contentType: blob.type };
      }
      case "GENERATE_ANSWER": {
        const jobId = Number(msg.jobId);
        const question = typeof msg.question === "string" ? msg.question : "";
        if (!Number.isFinite(jobId) || jobId <= 0) {
          return { ok: false, error: "bad jobId" };
        }
        if (!question || question.length > 300) {
          return { ok: false, error: "bad question" };
        }
        const body = { job_id: jobId, question };
        if (msg.maxChars != null && msg.maxChars !== "") {
          const mc = Number(msg.maxChars);
          if (Number.isFinite(mc) && mc > 0) body.max_chars = mc;
        }
        if (Array.isArray(msg.options) && msg.options.length) {
          body.options = msg.options.slice(0, 20).map((o) => String(o).slice(0, 200));
        }
        const s = await ynSettings();
        const stop = await ynStopReason(s);
        if (stop) return { ok: false, error: stop };
        let resp;
        try {
          resp = await fetch(s.apiBase + "/api/apply/answer", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${s.token}`
            },
            body: JSON.stringify(body)
          });
        } catch (e) {
          return { ok: false, error: String(e && e.message ? e.message : e) };
        }
        let data = null;
        try {
          data = await resp.json();
        } catch {
          data = null;
        }
        if (resp.ok && data && typeof data.text === "string" && data.text) {
          return {
            ok: true,
            text: data.text,
            verdict: data.verdict || "clean",
            refs: Array.isArray(data.refs) ? data.refs : []
          };
        }
        const detail = data && data.detail || "";
        return {
          ok: false,
          error: typeof detail === "string" && detail || `HTTP ${resp.status}`,
          verdict: data && data.verdict || ["unknown"],
          refs: data && Array.isArray(data.refs) && data.refs || []
        };
      }
      case "FIELD_MAP_CACHE_GET": {
        const employer = String(msg.employer || "").trim().toLowerCase();
        const ats = String(msg.ats || "unknown").trim().toLowerCase();
        if (!employer || !ats) {
          return { ok: false, error: "employer and ats required" };
        }
        const key = `fieldmap:${ats}:${employer}`;
        const bag = await chrome.storage.local.get({ [key]: null });
        const entry = bag[key];
        if (!entry || !entry.fields) return { ok: true, entry: null };
        return { ok: true, entry };
      }
      case "FIELD_MAP_CACHE_SET": {
        const employer = String(msg.employer || "").trim().toLowerCase();
        const ats = String(msg.ats || "unknown").trim().toLowerCase();
        if (!employer || !ats) {
          return { ok: false, error: "employer and ats required" };
        }
        const key = `fieldmap:${ats}:${employer}`;
        const fields = msg.fields && typeof msg.fields === "object" ? msg.fields : {};
        const entry = { version: 1, fields, touchedAt: Date.now() };
        await chrome.storage.local.set({ [key]: entry });
        return { ok: true, entry };
      }
      case "OLLAMA_RESOLVE": {
        const s = await ynSettings();
        const ollamaStop = await ynStopReason(s);
        if (ollamaStop) return { ok: false, error: ollamaStop };
        if (s.ollamaEnabled !== true) {
          return { ok: false, error: "ollama disabled" };
        }
        const model = s.ollamaModel || "qwen2.5:7b";
        const prompt = msg.prompt || "Map form field labels to profile keys. Reply with one JSON object only.";
        try {
          const resp = await fetch("http://127.0.0.1:11434/api/generate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              model,
              prompt,
              stream: false,
              options: { temperature: 0 }
            })
          });
          if (!resp.ok) {
            return {
              ok: false,
              error: `ollama HTTP ${resp.status}`
            };
          }
          const body = await resp.json();
          const text = body && body.response || "";
          const m = /\{[\s\S]*\}/.exec(text);
          if (!m) {
            return { ok: false, error: "no JSON object in ollama response" };
          }
          try {
            const parsed = JSON.parse(m[0]);
            return { ok: true, mapping: parsed, raw: text.slice(0, 500) };
          } catch (e) {
            return {
              ok: false,
              error: "ollama JSON parse failed: " + String(e)
            };
          }
        } catch (e) {
          return { ok: false, error: "ollama request failed: " + String(e) };
        }
      }
      default:
        return void 0;
    }
  }

  // extension/src/ui/background/msg_save.js
  async function ynHandleSaveMessages(msg, sender) {
    switch (msg.type) {
      case "SAVE_ANSWERS": {
        const allItems = Array.isArray(msg.items) ? msg.items : [];
        const freeTextItems = allItems.filter((it) => it && it.freeText === true);
        const factItems = allItems.filter((it) => !it || it.freeText !== true);
        let sections = {};
        try {
          const prof = await (await ynApi("/api/profile")).json();
          sections = prof && prof.sections || {};
        } catch (e) {
          return { ok: false, error: String(e && e.message ? e.message : e) };
        }
        const puts = ynMergeSaveAnswers(factItems, sections);
        const saved = [];
        const failed = [];
        for (const p of puts) {
          try {
            await ynApi(`/api/profile/${p.section}`, {
              method: "PUT",
              body: JSON.stringify({ data: p.data })
            });
            saved.push(...p.savedKeys);
          } catch (e) {
            failed.push({
              section: p.section,
              error: String(e && e.message ? e.message : e)
            });
          }
        }
        const pairedJobId = Number(msg.jobId);
        const jobId = Number.isFinite(pairedJobId) && pairedJobId > 0 ? pairedJobId : null;
        const savedBank = [];
        for (const item of freeTextItems) {
          const question = String(item && item.question || "").trim();
          const text = String(item && item.value || "").trim();
          if (!question || !text) continue;
          try {
            await ynApi("/api/answers", {
              method: "POST",
              body: JSON.stringify({
                question,
                control_type: item.controlType || "text",
                text,
                // which site this save happened on. msg.host is the
                // caller's own location.hostname (both the explicit "Save to
                // YoungNug" button and the auto-save-on-Next/leave path send
                // it); absent on an older client, which the server treats as
                // "no host" rather than a guess.
                last_saved_host: typeof msg.host === "string" ? msg.host.slice(0, 120) : void 0,
                // the tracked job this answer was typed against, so the
                // server can record the snapshot against that application —
                // this file only ever sends the id it was given.
                job_id: jobId
              })
            });
            savedBank.push(item.fieldKey || item.fingerprint || question);
          } catch (e) {
            failed.push({
              section: "answers_bank",
              error: String(e && e.message ? e.message : e)
            });
          }
        }
        if (!saved.length && !savedBank.length) {
          return {
            ok: false,
            error: failed.length ? failed[0].error : "nothing to save"
          };
        }
        return { ok: true, saved, savedBank, failed };
      }
      case "APPLY_CLICK": {
        const jobId = Number(msg.jobId);
        const url = typeof msg.url === "string" ? msg.url : "";
        if (!Number.isFinite(jobId) || jobId <= 0) {
          return { ok: false, error: "bad jobId" };
        }
        if (!(url.startsWith("http://") || url.startsWith("https://"))) {
          return { ok: false, error: "bad url" };
        }
        const appTabId = sender && sender.tab && Number.isFinite(sender.tab.id) ? sender.tab.id : null;
        await chrome.storage.local.set({
          pending_resolve: { jobId, url, ts: Date.now(), appTabId }
        });
        return { ok: true };
      }
      case "ATS_PAGE_SEEN": {
        const pairedJobId = Number(msg.jobId);
        if (Number.isFinite(pairedJobId) && pairedJobId > 0) {
          const sanitized = ynSanitizeResolveUrl(msg.url);
          if (!sanitized) return { ok: true, action: "ignore" };
          const resolvedKey2 = "resolved:" + pairedJobId;
          const cached2 = await chrome.storage.local.get({ [resolvedKey2]: null });
          if (cached2[resolvedKey2] && cached2[resolvedKey2].url === sanitized) {
            return { ok: true, action: "dedupe" };
          }
          try {
            await ynApi("/api/jobs/" + pairedJobId + "/direct-link", {
              method: "POST",
              body: JSON.stringify({ url: sanitized })
            });
            await chrome.storage.local.set({
              [resolvedKey2]: { url: sanitized, savedAt: Date.now() }
            });
            return { ok: true, action: "post", jobId: pairedJobId };
          } catch (e) {
            return { ok: false, action: "retry", error: String(e) };
          }
        }
        const openerTabId = sender && sender.tab ? sender.tab.openerTabId : void 0;
        const bag = await chrome.storage.local.get({ pending_resolve: null });
        const pending = bag.pending_resolve;
        const decision = ynResolveDecision(
          pending,
          msg.url,
          Date.now(),
          openerTabId
        );
        if (decision.action === "drop") {
          await chrome.storage.local.remove("pending_resolve");
          return { ok: true, action: "drop" };
        }
        if (decision.action !== "post") {
          return { ok: true, action: "ignore" };
        }
        const resolvedKey = "resolved:" + decision.jobId;
        const cached = await chrome.storage.local.get({ [resolvedKey]: null });
        const prev = cached[resolvedKey];
        if (prev && prev.url === decision.url) {
          await chrome.storage.local.remove("pending_resolve");
          return { ok: true, action: "dedupe" };
        }
        try {
          await ynApi("/api/jobs/" + decision.jobId + "/direct-link", {
            method: "POST",
            body: JSON.stringify({ url: decision.url })
          });
          await chrome.storage.local.set({
            [resolvedKey]: { url: decision.url, savedAt: Date.now() }
          });
          await chrome.storage.local.remove("pending_resolve");
          return { ok: true, action: "post" };
        } catch (e) {
          const errStr = String(e);
          const m = /HTTP (\d+)/.exec(errStr);
          if (m) {
            const status = Number(m[1]);
            if (status >= 400 && status < 500) {
              await chrome.storage.local.remove("pending_resolve");
              return { ok: false, action: "rejected", error: errStr };
            }
          }
          return { ok: false, action: "retry", error: errStr };
        }
      }
      default:
        return void 0;
    }
  }

  // extension/src/ui/background/msg_assessment.js
  async function ynHandleAssessmentMessages(msg, sender) {
    switch (msg.type) {
      case "ASSESSMENT_FAMILIES": {
        try {
          const r = await ynApi("/api/assessments");
          const data = await r.json();
          return {
            ok: true,
            families: Array.isArray(data.families) ? data.families : []
          };
        } catch (e) {
          return { ok: false, error: String(e && e.message ? e.message : e) };
        }
      }
      case "ASSESSMENT_FAMILY": {
        const familyId = String(msg.familyId || "");
        if (!familyId) return { ok: false, error: "familyId required" };
        try {
          const r = await ynApi(`/api/assessments/${encodeURIComponent(familyId)}`);
          return { ok: true, family: await r.json() };
        } catch (e) {
          const text = String(e && e.message ? e.message : e);
          if (text.includes("HTTP 404")) return { ok: false, error: "no such family" };
          return { ok: false, error: text };
        }
      }
      case "ASSESSMENT_FALLBACK": {
        try {
          const r = await ynApi("/api/assessments/fallback", {
            method: "POST",
            body: JSON.stringify({
              text: msg.text,
              family_hint: msg.familyHint || null
            })
          });
          return { ok: true, ...await r.json() };
        } catch (e) {
          return { ok: false, error: String(e && e.message ? e.message : e) };
        }
      }
      default:
        return void 0;
    }
  }

  // extension/src/ui/background/legacy_observer.js
  function ynLegacyObserverWanted(siteId) {
    const sites = Array.isArray(globalThis.YN_SITES) ? globalThis.YN_SITES : [];
    const site = sites.find((s) => s && s.id === siteId);
    return !!(site && site.module && site.module.legacyObserver === true);
  }

  // extension/src/ui/background/msg_linkedin.js
  var YN_LI_TRACKING_KEY = "linkedinTrackingOn";
  var YN_LI_SCRIPT_ID = "yn-linkedin-apply-observer";
  var YN_LI_OBSERVER_FILES = [
    "common/api.js",
    "common/overlay_box.js",
    "content/capture.js",
    "content/adapters/linkedin_easy_apply.js",
    "content/linkedin_apply_observer.js"
  ];
  async function ynLinkedInSetTracking(on) {
    if (typeof chrome === "undefined" || !chrome.scripting) {
      return { ok: false, reason: "unavailable" };
    }
    try {
      const existing = await chrome.scripting.getRegisteredContentScripts({
        ids: [YN_LI_SCRIPT_ID]
      });
      if (existing.length) {
        await chrome.scripting.unregisterContentScripts({ ids: [YN_LI_SCRIPT_ID] });
      }
    } catch {
    }
    await chrome.storage.local.set({ [YN_LI_TRACKING_KEY]: !!on });
    if (!on) return { ok: true, on: false };
    if (!ynLegacyObserverWanted("linkedin")) return { ok: true, on: false };
    try {
      await chrome.scripting.registerContentScripts([
        {
          id: YN_LI_SCRIPT_ID,
          matches: ["https://www.linkedin.com/jobs/*"],
          js: YN_LI_OBSERVER_FILES,
          runAt: "document_idle"
        }
      ]);
      return { ok: true, on: true };
    } catch (e) {
      await chrome.storage.local.set({ [YN_LI_TRACKING_KEY]: false });
      return { ok: false, reason: String(e && e.message || e) };
    }
  }
  async function ynLinkedInReregisterIfOn() {
    if (typeof chrome === "undefined" || !chrome.storage) return;
    try {
      const got = await chrome.storage.local.get({ [YN_LI_TRACKING_KEY]: false });
      if (got[YN_LI_TRACKING_KEY]) await ynLinkedInSetTracking(true);
    } catch {
    }
  }
  async function ynHandleLinkedInMessages(msg, sender) {
    switch (msg.type) {
      case "LINKEDIN_TRACKING_SET": {
        if (sender && sender.tab) {
          return { ok: false, error: "only the popup can change this setting" };
        }
        return ynLinkedInSetTracking(msg.on === true);
      }
      default:
        return void 0;
    }
  }

  // extension/src/ui/background/msg_track.js
  var YN_EVIDENCE_KINDS = ["confirmation", "applied_badge"];
  var YN_EVIDENCE_LABEL_MAX = 120;
  var YN_UNDO_MAX_TOKENS = 200;
  var YN_UNDO_TOKEN_MAX = 128;
  function ynFailure(e) {
    return { ok: false, error: String(e && e.message ? e.message : e) };
  }
  function ynPositiveInt(v) {
    if (typeof v === "number") return Number.isInteger(v) && v > 0 ? v : 0;
    if (typeof v === "string" && /^\d{1,15}$/.test(v)) return Number(v) > 0 ? Number(v) : 0;
    return 0;
  }
  function ynKnownMethods() {
    const sites = Array.isArray(globalThis.YN_SITES) ? globalThis.YN_SITES : [];
    return sites.map((s) => ynSiteMethod(s.id));
  }
  async function ynTrackApplied(msg) {
    const jobId = ynPositiveInt(msg.jobId);
    if (!jobId) return { ok: false, error: "bad jobId" };
    if (msg.applied !== true) return { ok: false, error: "applied must be true" };
    const method = typeof msg.method === "string" ? msg.method : "";
    if (!ynKnownMethods().includes(method)) return { ok: false, error: "bad method" };
    try {
      const r = await ynApi("/api/applications/track", {
        method: "POST",
        body: JSON.stringify({ job_id: jobId, method, applied: true })
      });
      const data = await r.json();
      if (!data || typeof data.undo_token !== "string" || !data.undo_token) {
        return { ok: false, error: "the tracker did not confirm the applied state" };
      }
      return {
        ok: true,
        applicationId: data.application_id,
        stage: data.stage,
        created: data.created === true,
        undoToken: data.undo_token
      };
    } catch (e) {
      return ynFailure(e);
    }
  }
  async function ynUndoTokens(tokens) {
    if (!Array.isArray(tokens) || tokens.length === 0 || tokens.length > YN_UNDO_MAX_TOKENS || tokens.some((t) => typeof t !== "string" || !t || t.length > YN_UNDO_TOKEN_MAX)) {
      return { ok: false, error: "bad tokens" };
    }
    try {
      const r = await ynApi("/api/applications/sync/undo", {
        method: "POST",
        body: JSON.stringify({ tokens })
      });
      const data = await r.json();
      const results = Array.isArray(data && data.results) ? data.results : [];
      return { ok: true, results: results.map((x) => ({ token: x.token, result: x.result })) };
    } catch (e) {
      return ynFailure(e);
    }
  }
  async function ynEvidence(msg) {
    const applicationId = ynPositiveInt(msg.applicationId);
    if (!applicationId) return { ok: false, error: "bad applicationId" };
    const site = typeof msg.site === "string" ? msg.site : "";
    if (!/^[a-z][a-z0-9_-]{0,39}$/.test(site)) return { ok: false, error: "bad site" };
    if (!YN_EVIDENCE_KINDS.includes(msg.kind)) return { ok: false, error: "bad kind" };
    const label = String(msg.label == null ? "" : msg.label).replace(/\s+/g, " ").trim().slice(0, YN_EVIDENCE_LABEL_MAX).trim();
    if (!label) return { ok: false, error: "bad label" };
    const body = { site, kind: msg.kind, label };
    if (msg.observedAt != null) {
      const when = new Date(msg.observedAt);
      if (Number.isNaN(when.getTime())) return { ok: false, error: "bad observedAt" };
      body.observed_at = when.toISOString();
    }
    try {
      const r = await ynApi(`/api/applications/${applicationId}/evidence`, {
        method: "POST",
        body: JSON.stringify(body)
      });
      const data = await r.json();
      return {
        ok: true,
        applicationId: data.application_id,
        stage: data.stage,
        eventId: data.event_id
      };
    } catch (e) {
      return ynFailure(e);
    }
  }
  async function ynHandleTrackMessages(msg, sender) {
    switch (msg.type) {
      case "YN_TRACK":
        return ynTrackApplied(msg);
      case "YN_UNDO":
        return ynUndoTokens(msg.tokens);
      case "YN_EVIDENCE":
        return ynEvidence(msg);
      case "LINKEDIN_TRACK":
        return ynTrackApplied({
          jobId: msg.jobId,
          method: ynSiteMethod("linkedin"),
          applied: true
        });
      case "TRACK_JOB":
        return ynTrackApplied({ jobId: msg.jobId, method: msg.method, applied: true });
      case "LINKEDIN_UNDO_TRACK":
      case "UNDO_TRACK": {
        if (typeof msg.undoToken !== "string" || !msg.undoToken) {
          return { ok: false, error: "no undo token" };
        }
        return ynUndoTokens([msg.undoToken]);
      }
      default:
        return void 0;
    }
  }

  // extension/src/ui/background/sync_entries.js
  var YN_SYNC_PAGE_FIELDS = {
    site_job_id: 120,
    url: 2e3,
    title: 300,
    employer: 300,
    location: 300,
    applied_on: 120,
    status_raw: 120
  };
  var YN_SYNC_EMAIL_FIELDS = {
    employer: 300,
    title: 300,
    message_date: 120,
    sender_domain: 253,
    klass: 32,
    site: 40,
    site_job_id: 120,
    stage_date: 120,
    stage_kind: 24
  };
  var YN_SYNC_EMAIL_REQUIRED = ["employer", "title", "message_date", "sender_domain", "klass"];
  var YN_SYNC_EMAIL_CLASSES = [
    "application_received",
    "rejection",
    "interview_invite",
    "assessment_invite",
    "offer",
    "other"
  ];
  var YN_SYNC_DOMAIN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;
  function ynSyncLine(value) {
    if (typeof value === "number" && Number.isFinite(value)) value = String(value);
    if (typeof value !== "string") return "";
    return value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/ {2,}/g, " ").trim();
  }
  function ynSyncUrl(value) {
    if (typeof value !== "string") return "";
    const v = value.trim();
    if (!/^https?:\/\/[^\s/]/i.test(v) || /\s/.test(v)) return "";
    return v;
  }
  function ynSyncCleanEntry(origin, entry) {
    const email = origin === "email";
    const fields = email ? YN_SYNC_EMAIL_FIELDS : YN_SYNC_PAGE_FIELDS;
    const out = {};
    if (entry && typeof entry === "object" && !Array.isArray(entry)) {
      for (const [key, cap] of Object.entries(fields)) {
        const text = key === "url" ? ynSyncUrl(entry[key]) : ynSyncLine(entry[key]);
        if (!text || key === "url" && text.length > cap) continue;
        out[key] = key === "url" ? text : text.slice(0, cap).trim();
      }
    }
    if (!email) return out;
    if (entry && entry.confirmed === true) out.confirmed = true;
    if (out.sender_domain) out.sender_domain = out.sender_domain.toLowerCase();
    for (const key of YN_SYNC_EMAIL_REQUIRED) if (!out[key]) return null;
    if (!YN_SYNC_DOMAIN.test(out.sender_domain)) return null;
    if (!YN_SYNC_EMAIL_CLASSES.includes(out.klass)) return null;
    return out;
  }

  // extension/src/ui/background/msg_sync.js
  var YN_SYNC_BATCH = 200;
  var YN_SYNC_SITE = /^[a-z][a-z0-9_-]{0,39}$/;
  function ynSyncFailure(e, results) {
    const out = { ok: false, error: String(e && e.message ? e.message : e) };
    if (results && results.length) out.results = results;
    return out;
  }
  function ynSyncResult(r, index) {
    return {
      index,
      result: r.result,
      applicationId: r.application_id == null ? null : r.application_id,
      stage: r.stage == null ? null : r.stage,
      undoToken: r.undo_token == null ? null : r.undo_token,
      label: r.label == null ? null : r.label,
      reason: r.reason == null ? null : r.reason
    };
  }
  function ynSyncRefused(index) {
    return ynSyncResult({ result: "refused", reason: "invalid" }, index);
  }
  async function ynSync(msg) {
    const origin = msg.origin;
    if (origin !== "site_page" && origin !== "email") return { ok: false, error: "bad origin" };
    const site = msg.site == null ? null : msg.site;
    if (site !== null && (typeof site !== "string" || !YN_SYNC_SITE.test(site))) {
      return { ok: false, error: "bad site" };
    }
    if (origin === "site_page" && !(site && ynSiteById(site))) {
      return { ok: false, error: "bad site" };
    }
    const readAt = new Date(msg.readAt);
    if (typeof msg.readAt !== "string" || Number.isNaN(readAt.getTime())) {
      return { ok: false, error: "bad readAt" };
    }
    if (!Array.isArray(msg.entries)) return { ok: false, error: "bad entries" };
    const slots = [];
    const clean = [];
    const results = [];
    msg.entries.forEach((entry, index) => {
      const c = ynSyncCleanEntry(origin, entry);
      if (c) {
        slots.push(index);
        clean.push(c);
      } else {
        results.push(ynSyncRefused(index));
      }
    });
    for (let at = 0; at < clean.length; at += YN_SYNC_BATCH) {
      try {
        const r = await ynApi("/api/applications/sync", {
          method: "POST",
          body: JSON.stringify({
            origin,
            site,
            read_at: readAt.toISOString(),
            entries: clean.slice(at, at + YN_SYNC_BATCH)
          })
        });
        const data = await r.json();
        const answered = Array.isArray(data && data.results) ? data.results : [];
        for (const item of answered) {
          const slot = slots[at + Number(item.index)];
          if (slot !== void 0) results.push(ynSyncResult(item, slot));
        }
      } catch (e) {
        return ynSyncFailure(e, results.sort((a, b) => a.index - b.index));
      }
    }
    return { ok: true, results: results.sort((a, b) => a.index - b.index) };
  }
  async function ynHandleSyncMessages(msg, sender) {
    switch (msg.type) {
      case "YN_SYNC":
        return ynSync(msg);
      default:
        return void 0;
    }
  }

  // extension/src/ui/background/sender_kind.js
  function ynSenderIsExtensionPage(sender) {
    if (!sender || typeof sender !== "object") return false;
    if (typeof chrome === "undefined" || !chrome.runtime) return false;
    const id = chrome.runtime.id;
    if (typeof id !== "string" || !id || sender.id !== id) return false;
    let base = "";
    try {
      base = chrome.runtime.getURL("");
    } catch {
      return false;
    }
    if (typeof base !== "string" || !base.endsWith("/")) return false;
    return typeof sender.url === "string" && sender.url.startsWith(base);
  }
  var YN_BRIDGE_SCRIPT = "content/app_bridge.js";
  function ynUrlMatchesPattern(u, pattern) {
    const m = /^(https?):\/\/(\*\.)?([a-z0-9.-]+)(?::(\d+))?(\/.*)$/.exec(String(pattern));
    if (!m) return false;
    const [, scheme, wild, host, port, path] = m;
    if (u.protocol !== scheme + ":") return false;
    const okHost = wild ? u.hostname === host || u.hostname.endsWith("." + host) : u.hostname === host;
    if (!okHost) return false;
    if ((port || "") !== u.port) return false;
    const glob = path.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
    return new RegExp("^" + glob + "$").test(u.pathname + u.search);
  }
  function ynSenderIsAppBridge(sender) {
    if (!sender || typeof sender !== "object") return false;
    if (typeof chrome === "undefined" || !chrome.runtime) return false;
    const id = chrome.runtime.id;
    if (typeof id !== "string" || !id || sender.id !== id) return false;
    if (!sender.tab) return false;
    let u;
    try {
      u = new URL(String(sender.url));
    } catch {
      return false;
    }
    let entries = [];
    try {
      entries = chrome.runtime.getManifest().content_scripts || [];
    } catch {
      return false;
    }
    const patterns = entries.filter((e) => e && Array.isArray(e.js) && e.js.includes(YN_BRIDGE_SCRIPT)).flatMap((e) => Array.isArray(e.matches) ? e.matches : []);
    return patterns.some((p) => ynUrlMatchesPattern(u, p));
  }

  // extension/src/ui/background/msg_tracking.js
  var YN_IN_SCRIPT_ID = "yn-indeed-apply-observer";
  var YN_IN_MATCHES = ["https://*.indeed.com/*", "https://uk.indeed.com/*"];
  var YN_IN_OBSERVER_FILES = [
    "common/api.js",
    "common/overlay_box.js",
    "content/capture.js",
    "content/indeed_apply_observer.js"
  ];
  var YN_RE_SCRIPT_ID = "yn-reed-apply-observer";
  var YN_RE_MATCHES = ["https://www.reed.co.uk/*"];
  var YN_RE_OBSERVER_FILES = [
    "common/api.js",
    "common/overlay_box.js",
    "content/capture.js",
    "content/adapters/reed.js",
    "content/reed_apply_observer.js"
  ];
  var YN_SITE_SCRIPT_PREFIX = "yn-site-";
  var YN_SITE_SHARED_FILES = [
    "common/tracking_settings.js",
    "common/overlay_box.js",
    "common/challenge_detect.js",
    "common/site_wire.js"
  ];
  function ynRegistrySites() {
    return Array.isArray(globalThis.YN_SITES) ? globalThis.YN_SITES : [];
  }
  function ynSiteScriptId(site) {
    return YN_SITE_SCRIPT_PREFIX + site.id;
  }
  function ynSiteScriptFiles(site) {
    return [...YN_SITE_SHARED_FILES, `content/sites/${site.id}.js`];
  }
  async function ynTrackingSetScript(id, matches, files, on) {
    if (typeof chrome === "undefined" || !chrome.scripting) {
      return { ok: false, on: false };
    }
    try {
      const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [id] });
      if (existing.length) await chrome.scripting.unregisterContentScripts({ ids: [id] });
    } catch {
    }
    if (!on) return { ok: true, on: false };
    try {
      await chrome.scripting.registerContentScripts([
        { id, matches, js: files, runAt: "document_idle", persistAcrossSessions: true }
      ]);
      return { ok: true, on: true };
    } catch (e) {
      return { ok: false, on: false, reason: String(e && e.message || e) };
    }
  }
  var YN_LEGACY_OBSERVER_SETTERS = {
    linkedin: (on) => ynLinkedInSetTracking(on),
    indeed: (on) => ynTrackingSetScript(YN_IN_SCRIPT_ID, YN_IN_MATCHES, YN_IN_OBSERVER_FILES, on),
    reed: (on) => ynTrackingSetScript(YN_RE_SCRIPT_ID, YN_RE_MATCHES, YN_RE_OBSERVER_FILES, on)
  };
  async function ynTrackingSetSite(site, want) {
    const own = await ynTrackingSetScript(
      ynSiteScriptId(site),
      site.hosts,
      ynSiteScriptFiles(site),
      want
    );
    let on = !!(own && own.on);
    const wanted = ynLegacyObserverWanted(site.id);
    const setLegacy = YN_LEGACY_OBSERVER_SETTERS[site.id];
    const old = setLegacy ? await setLegacy(wanted && want && on) : null;
    if (wanted && on && !(old && old.on)) {
      await ynTrackingSetScript(ynSiteScriptId(site), site.hosts, ynSiteScriptFiles(site), false);
      on = false;
    }
    return on;
  }
  async function ynTrackingApplySites(sites) {
    const wanted = sites || {};
    const achieved = {};
    for (const site of ynRegistrySites()) {
      achieved[site.id] = await ynTrackingSetSite(site, !!wanted[site.id]);
    }
    let gmailOn = false;
    try {
      if (wanted.gmail) {
        await ynInboxRegisterGmail();
        gmailOn = true;
      } else {
        await ynInboxUnregisterGmail();
      }
    } catch {
      gmailOn = false;
    }
    let outlookOn = false;
    try {
      if (wanted.outlook) {
        await ynInboxRegisterOutlook();
        outlookOn = true;
      } else {
        await ynInboxUnregisterOutlook();
      }
    } catch {
      outlookOn = false;
    }
    return { ...achieved, gmail: gmailOn, outlook: outlookOn };
  }
  async function ynTrackingReregisterSites() {
    if (typeof chrome === "undefined" || !chrome.storage) return;
    try {
      const tracking = await ynTrackingRead(chrome.storage.local);
      for (const site of ynRegistrySites()) {
        await ynTrackingSetSite(site, ynTrackingSiteOn(tracking, site.id));
      }
    } catch {
    }
  }
  function ynTrackingSyncAchieved(requested, achieved) {
    const asked = requested.sync && typeof requested.sync === "object" ? requested.sync : {};
    const out = {};
    for (const site of YN_TRACKING_SYNC_SITES) {
      out[site] = !!requested.on && achieved[site] === true && asked[site] === true;
    }
    return out;
  }
  async function ynHandleTrackingSettingsMessages(msg, sender) {
    switch (msg.type) {
      case "TRACKING_GET": {
        const tracking = await ynTrackingRead(chrome.storage.local);
        return { ok: true, tracking };
      }
      case "TRACKING_SET": {
        if (!ynSenderIsExtensionPage(sender)) {
          return { ok: false, error: "only the Companion's own pages can change this setting" };
        }
        const requested = msg.tracking && typeof msg.tracking === "object" ? msg.tracking : {};
        const achieved = requested.on ? await ynTrackingApplySites(requested.sites) : await ynTrackingApplySites({});
        const tracking = await ynTrackingWrite(chrome.storage.local, {
          on: !!requested.on,
          sites: achieved,
          sync: ynTrackingSyncAchieved(requested, achieved),
          autosave: requested.autosave !== false
        });
        return { ok: true, tracking };
      }
      case "OPEN_OPTIONS_PAGE": {
        if (!ynSenderIsAppBridge(sender)) {
          return { ok: false, error: "only the YoungNug site can open the Companion's settings" };
        }
        try {
          await chrome.runtime.openOptionsPage();
        } catch {
          return { ok: false, error: "the Companion's settings could not be opened" };
        }
        return { ok: true };
      }
      default:
        return void 0;
    }
  }

  // extension/src/ui/background/read_notice.js
  var YN_READ_UNDO_KEY = "ynReadUndo";
  var YN_READ_NOTICE_KEY = "ynReadNotice";
  var YN_READ_DONE_PREFIX = "yn-read-done-";
  var YN_READ_STOPPED_PREFIX = "yn-read-stopped-";
  var YN_READ_UNDO_KEEP_MS = 7 * 24 * 60 * 60 * 1e3;
  var YN_READ_UNDO_KEEP_MAX = 20;
  var YN_READ_NOTICE_KEEP_MAX = 20;
  var YN_READ_BADGE_IDLE = "YN";
  function ynReadStoppedText(site, stop) {
    return stop === "unrecognised" ? site.label + " showed a page the Companion does not recognise, so the daily read is off until you switch it on again." : site.label + " asked for a sign-in or a check, so the daily read is off until you switch it on again.";
  }
  function ynReadSummary(added, updated) {
    const parts = [];
    if (added) parts.push("Added " + added);
    if (updated) parts.push((parts.length ? "updated " : "Updated ") + updated);
    return parts.join(", ") + ".";
  }
  function ynReadBadge(text) {
    try {
      chrome.action?.setBadgeText?.({ text: String(text) });
    } catch {
    }
  }
  async function ynReadNotices() {
    const got = await chrome.storage.local.get({ [YN_READ_NOTICE_KEY]: {} });
    const kept = got[YN_READ_NOTICE_KEY];
    return kept && typeof kept === "object" && !Array.isArray(kept) ? kept : {};
  }
  async function ynReadNoticeKeep(id, notice) {
    const kept = await ynReadNotices();
    kept[id] = { ...notice, at: Date.now() };
    const live = Object.entries(kept).filter(([, v]) => v && Number.isFinite(v.at)).sort((a, b) => b[1].at - a[1].at).slice(0, YN_READ_NOTICE_KEEP_MAX);
    await chrome.storage.local.set({ [YN_READ_NOTICE_KEY]: Object.fromEntries(live) });
  }
  async function ynReadNoticeStopped(site, stop) {
    await ynReadNoticeKeep(YN_READ_STOPPED_PREFIX + site.id, {
      kind: "stopped",
      site: site.id,
      title: "Daily read off: " + site.label,
      text: ynReadStoppedText(site, stop),
      undo: false
    });
    ynReadBadge("!");
    return true;
  }
  async function ynReadUndoKept() {
    const got = await chrome.storage.local.get({ [YN_READ_UNDO_KEY]: {} });
    const kept = got[YN_READ_UNDO_KEY];
    return kept && typeof kept === "object" && !Array.isArray(kept) ? kept : {};
  }
  async function ynReadUndoKeep(id, tokens) {
    const kept = await ynReadUndoKept();
    const now = Date.now();
    kept[id] = { tokens, at: now };
    const live = Object.entries(kept).filter(([, v]) => v && Number.isFinite(v.at) && now - v.at < YN_READ_UNDO_KEEP_MS).sort((a, b) => b[1].at - a[1].at).slice(0, YN_READ_UNDO_KEEP_MAX);
    await chrome.storage.local.set({ [YN_READ_UNDO_KEY]: Object.fromEntries(live) });
  }
  async function ynReadNoticeResults(site, results) {
    const list = Array.isArray(results) ? results : [];
    const added = list.filter((r) => r && r.result === "added" && r.undoToken);
    const updated = list.filter((r) => r && r.result === "moved" && r.undoToken);
    const tokens = [...new Set([...added, ...updated].map((r) => r.undoToken))];
    if (!tokens.length) return false;
    const id = YN_READ_DONE_PREFIX + site.id + "-" + Date.now();
    await ynReadUndoKeep(id, tokens);
    await ynReadNoticeKeep(id, {
      kind: "updated",
      site: site.id,
      title: site.label + ": tracker updated",
      text: ynReadSummary(added.length, updated.length),
      undo: true
    });
    ynReadBadge(String(added.length + updated.length));
    return true;
  }
  async function ynReadNoticeUndo(id) {
    if (!String(id).startsWith(YN_READ_DONE_PREFIX)) return { ok: false, error: "not an undo notice" };
    const kept = await ynReadUndoKept();
    const entry = kept[id];
    const hasTokens = !!(entry && Array.isArray(entry.tokens) && entry.tokens.length);
    const notices = await ynReadNotices();
    const notice = notices[id];
    let text = "Could not undo.";
    let offered = false;
    if (hasTokens) {
      const answer = await ynHandleTrackMessages({ type: "YN_UNDO", tokens: entry.tokens });
      if (answer && answer.ok && Array.isArray(answer.results)) {
        const undone = answer.results.filter((r) => r.result === "restored" || r.result === "removed").length;
        if (undone && undone === entry.tokens.length) text = "Undone.";
        else if (undone) text = "Some could not be undone.";
        delete kept[id];
        await chrome.storage.local.set({ [YN_READ_UNDO_KEY]: kept });
      } else {
        offered = true;
      }
    } else if (notice && notice.undo !== true && typeof notice.text === "string" && notice.text) {
      return { ok: true, text: notice.text };
    }
    if (notice) {
      notices[id] = { ...notice, text, undo: offered };
      await chrome.storage.local.set({ [YN_READ_NOTICE_KEY]: notices });
    }
    return { ok: !offered, text };
  }
  function ynReadNoticesSeen() {
    ynReadBadge(YN_READ_BADGE_IDLE);
  }

  // extension/src/ui/background/msg_read.js
  async function ynHandleReadMessages(msg) {
    switch (msg && msg.type) {
      case "YN_READ_NOTICES":
        return { ok: true, notices: await ynReadNotices() };
      case "YN_READ_NOTICE_SEEN":
        ynReadNoticesSeen();
        return { ok: true };
      case "YN_READ_UNDO":
        return ynReadNoticeUndo(msg.id);
      default:
        return void 0;
    }
  }

  // extension/src/ui/background/dispatch.js
  var YN_MESSAGE_GROUPS = [
    ynHandleCaptureMessages,
    ynHandleFanoutMessages,
    ynHandleApplyMessages,
    ynHandleJobsMessages,
    ynHandleAuthMessages,
    ynHandleImportMessages,
    ynHandleAnswerMessages,
    ynHandleSaveMessages,
    ynHandleAssessmentMessages,
    ynHandleLinkedInMessages,
    ynHandleInboxMessages,
    ynHandleTrackMessages,
    ynHandleSyncMessages,
    ynHandleTrackingSettingsMessages,
    ynHandleReadMessages
  ];
  async function handle(msg, sender) {
    for (const group of YN_MESSAGE_GROUPS) {
      const r = await group(msg, sender);
      if (r !== void 0) return r;
    }
    return { ok: false, error: "unknown message type" };
  }

  // extension/src/ui/background/read_gates.js
  async function ynReadGate(site) {
    const tracking = await ynTrackingRead(chrome.storage.local);
    if (!tracking.on) return { ok: false, at: "master" };
    if (!tracking.sites[site.id]) return { ok: false, at: "site" };
    if (!ynTrackingSyncOn(tracking, site.id)) return { ok: false, at: "sync" };
    let granted = false;
    try {
      granted = !!await chrome.permissions.contains({ origins: site.hosts });
    } catch {
      granted = false;
    }
    if (!granted) return { ok: false, at: "permission" };
    const settings = await ynSettings();
    if (!settings.token) return { ok: false, at: "signedin" };
    if (await ynStopReason(settings)) return { ok: false, at: "stopped" };
    return { ok: true };
  }

  // extension/src/ui/background/read_state.js
  var YN_READ_STATE_KEY = "ynDailyRead";
  var YN_READ_MIN_GAP_MS = 20 * 60 * 60 * 1e3;
  function ynReadSites() {
    const all = Array.isArray(globalThis.YN_SITES) ? globalThis.YN_SITES : [];
    const withRead = Array.isArray(globalThis.YN_TRACKING_SYNC_SITES) ? globalThis.YN_TRACKING_SYNC_SITES : [];
    return all.filter((site) => withRead.includes(site.id));
  }
  async function ynReadState() {
    const got = await chrome.storage.local.get({ [YN_READ_STATE_KEY]: {} });
    const state = got[YN_READ_STATE_KEY];
    return state && typeof state === "object" && !Array.isArray(state) ? state : {};
  }
  async function ynReadRecord(siteId, patch) {
    const state = await ynReadState();
    state[siteId] = { ...state[siteId] || {}, ...patch };
    await chrome.storage.local.set({ [YN_READ_STATE_KEY]: state });
    return state[siteId];
  }
  async function ynReadReadToday(siteId) {
    const last = (await ynReadState())[siteId];
    return !!(last && Number.isFinite(last.at) && Date.now() - last.at < YN_READ_MIN_GAP_MS);
  }

  // extension/src/ui/background/read_alarms.js
  var YN_READ_ALARM_PREFIX = "yn-read-";
  var YN_READ_PERIOD_MINUTES = 1440;
  var YN_READ_FIRST_MIN_MS = 60 * 60 * 1e3;
  var YN_READ_FIRST_MAX_MS = 24 * 60 * 60 * 1e3;
  function ynReadAlarmName(siteId) {
    return YN_READ_ALARM_PREFIX + siteId;
  }
  function ynReadAlarmSite(name) {
    const text = String(name == null ? "" : name);
    return text.startsWith(YN_READ_ALARM_PREFIX) && text.length > YN_READ_ALARM_PREFIX.length ? text.slice(YN_READ_ALARM_PREFIX.length) : null;
  }
  function ynReadFirstWhen() {
    const span = YN_READ_FIRST_MAX_MS - YN_READ_FIRST_MIN_MS;
    return Date.now() + YN_READ_FIRST_MIN_MS + Math.floor(Math.random() * span);
  }
  async function ynReadClearAlarm(siteId) {
    if (typeof chrome === "undefined" || !chrome.alarms) return;
    await chrome.alarms.clear(ynReadAlarmName(siteId));
  }
  async function ynReadReconcileAlarms(tracking) {
    if (typeof chrome === "undefined" || !chrome.alarms || !chrome.storage) return;
    const settings = tracking || await ynTrackingRead(chrome.storage.local);
    for (const site of ynReadSites()) {
      const name = ynReadAlarmName(site.id);
      const wanted = ynTrackingSyncOn(settings, site.id);
      const existing = await chrome.alarms.get(name);
      if (wanted && !existing) {
        await chrome.alarms.create(name, {
          when: ynReadFirstWhen(),
          periodInMinutes: YN_READ_PERIOD_MINUTES
        });
      } else if (!wanted && existing) {
        await chrome.alarms.clear(name);
      }
    }
  }
  function ynReadOnStorageChanged(changes, area) {
    if (area !== "local" || !changes || !changes[YN_TRACKING_KEY]) return void 0;
    const next = ynTrackingSanitize(changes[YN_TRACKING_KEY].newValue);
    return ynReconcileSafely(next);
  }
  async function ynReconcileSafely(tracking) {
    try {
      await ynReadReconcileAlarms(tracking);
    } catch {
    }
  }

  // extension/src/ui/background/read_page.js
  var YN_READ_FETCH_MS = 3e4;
  var YN_READ_MAX_CHARS = 3e6;
  var YN_READ_OFFSCREEN_URL = "offscreen/parse.html";
  function ynReadFailed(detail) {
    return { kind: "failed", detail: String(detail || "").slice(0, 120) };
  }
  function ynReadStopped(stop, detail) {
    return { kind: "read", stop, detail: String(detail || "").slice(0, 120), entries: [] };
  }
  function ynReadOnSiteHosts(site, url) {
    return site.hosts.some((pattern) => ynMatchesPattern(pattern, url));
  }
  function ynReadType(resp) {
    return resp.headers && resp.headers.get ? String(resp.headers.get("content-type") || "") : "";
  }
  function ynReadLength(resp) {
    return resp.headers && resp.headers.get ? Number(resp.headers.get("content-length")) : NaN;
  }
  async function ynReadServerError(site, resp, wanted) {
    const error = ynReadFailed("the site had an error (" + resp.status + ")");
    const type = ynReadType(resp);
    if (type && !/html|xml/i.test(type)) return error;
    const length = ynReadLength(resp);
    if (Number.isFinite(length) && length > YN_READ_MAX_CHARS) return error;
    let html;
    try {
      html = await resp.text();
    } catch {
      return error;
    }
    if (html.length > YN_READ_MAX_CHARS) return error;
    const landed = resp.url || wanted;
    const answer = await ynReadParseOffscreen(site, { url: ynReadOnSiteHosts(site, landed) ? landed : wanted, html });
    if (answer.kind === "read" && answer.stop === "challenge") {
      return ynReadStopped("challenge", answer.detail || "the site showed a check (" + resp.status + ")");
    }
    return error;
  }
  async function ynReadFetchPage(site) {
    const wanted = site.applicationsPage.url;
    if (!ynReadOnSiteHosts(site, wanted)) return ynReadFailed("the page is not on the site");
    if (await ynStopReason()) return ynReadFailed("the stop is on");
    let resp;
    try {
      resp = await fetch(wanted, {
        credentials: "include",
        cache: "no-store",
        redirect: "follow",
        headers: { Accept: "text/html,application/xhtml+xml" },
        signal: AbortSignal.timeout(YN_READ_FETCH_MS)
      });
    } catch {
      return ynReadFailed("the page could not be fetched");
    }
    if (resp.status === 401 || resp.status === 403 || resp.status === 429) {
      return ynReadStopped("challenge", "the site refused the request (" + resp.status + ")");
    }
    if (resp.status >= 500) return ynReadServerError(site, resp, wanted);
    if (!resp.ok) return ynReadStopped("unrecognised", "the page answered " + resp.status);
    const landed = resp.url || wanted;
    if (!ynReadOnSiteHosts(site, landed) || !ynSiteSamePage(landed, wanted)) {
      return ynReadStopped("challenge", "the site sent us to another page");
    }
    const type = ynReadType(resp);
    if (type && !/html|xml/i.test(type)) return ynReadStopped("unrecognised", "the page is not a web page");
    const length = ynReadLength(resp);
    if (Number.isFinite(length) && length > YN_READ_MAX_CHARS) return ynReadFailed("the page is too big");
    let html;
    try {
      html = await resp.text();
    } catch {
      return ynReadFailed("the page could not be read");
    }
    if (html.length > YN_READ_MAX_CHARS) return ynReadFailed("the page is too big");
    return { kind: "page", html, url: landed };
  }
  async function ynReadParseOffscreen(site, page) {
    if (!chrome.offscreen || !chrome.offscreen.createDocument) return ynReadFailed("no offscreen page");
    let created = false;
    try {
      await chrome.offscreen.createDocument({
        url: YN_READ_OFFSCREEN_URL,
        reasons: ["DOM_PARSER"],
        justification: "Reads a page you asked YoungNug to check once a day."
      });
      created = true;
    } catch (e) {
      if (!/single|already/i.test(String(e && e.message || e))) return ynReadFailed("the offscreen page did not open");
    }
    try {
      const answer = await chrome.runtime.sendMessage({
        type: "YN_PARSE_PAGE",
        target: "offscreen",
        site: site.id,
        url: page.url,
        html: page.html
      });
      if (!answer || !answer.ok) return ynReadFailed(answer && answer.error || "the page was not parsed");
      return {
        kind: "read",
        stop: answer.stop === "challenge" || answer.stop === "unrecognised" ? answer.stop : "",
        detail: String(answer.detail || "").slice(0, 120),
        entries: Array.isArray(answer.entries) ? answer.entries : []
      };
    } catch {
      return ynReadFailed("the offscreen page did not answer");
    } finally {
      if (created) {
        try {
          await chrome.offscreen.closeDocument();
        } catch {
        }
      }
    }
  }
  async function ynReadViaFetch(site) {
    const page = await ynReadFetchPage(site);
    if (page.kind !== "page") return page;
    return ynReadParseOffscreen(site, page);
  }

  // extension/src/ui/background/read_tab.js
  var YN_READ_TAB_LOAD_MS = 45e3;
  var YN_READ_TAB_LOOKS_MS = [0, 2e3, 4e3, 8e3];
  function ynReadSleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
  async function ynReadGroupTab(tabId) {
    try {
      if (!chrome.tabs.group || !chrome.tabGroups || !chrome.tabGroups.update) return;
      const groupId = await chrome.tabs.group({ tabIds: [tabId] });
      await chrome.tabGroups.update(groupId, { title: "YoungNug", color: "green", collapsed: true });
    } catch {
    }
  }
  function ynReadWaitForLoad(tabId, ms) {
    return new Promise((resolve) => {
      let settled = false;
      let timer = null;
      const finish = (loaded) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(onUpdated);
        resolve(loaded);
      };
      const onUpdated = (id, info) => {
        if (id === tabId && info && info.status === "complete") finish(true);
      };
      chrome.tabs.onUpdated.addListener(onUpdated);
      timer = setTimeout(() => finish(false), ms);
      Promise.resolve(chrome.tabs.get(tabId)).then((tab) => {
        if (tab && tab.status === "complete") finish(true);
      }).catch(() => {
      });
    });
  }
  function ynReadTabFiles(site) {
    return [.../* @__PURE__ */ new Set(["common/challenge_detect.js", "common/site_read.js", ...ynSiteScriptFiles(site)])];
  }
  function ynReadInTab(siteId) {
    const modules = globalThis.ynSiteModules;
    const mod = modules && modules[siteId];
    if (!mod || typeof globalThis.ynSiteReadPage !== "function") {
      return { ok: false, error: "the reader did not load" };
    }
    const read = globalThis.ynSiteReadPage(mod, document);
    return { ok: true, href: location.href, stop: read.stop, detail: read.detail, entries: read.entries };
  }
  async function ynReadViaTab(site) {
    if (!chrome.tabs || !chrome.tabs.create || !chrome.scripting) return ynReadFailed("no tabs to read in");
    const page = site.applicationsPage;
    if (await ynStopReason()) return ynReadFailed("the stop is on");
    let tabId = null;
    try {
      const tab = await chrome.tabs.create({ url: page.url + YN_READ_TAB_HASH, active: false });
      tabId = tab && tab.id;
      if (tabId == null) return ynReadFailed("the tab did not open");
      await ynReadGroupTab(tabId);
      if (!await ynReadWaitForLoad(tabId, YN_READ_TAB_LOAD_MS)) return ynReadFailed("the page did not finish loading");
      await chrome.scripting.executeScript({ target: { tabId }, files: ynReadTabFiles(site) });
      let seen = null;
      for (const wait of YN_READ_TAB_LOOKS_MS) {
        if (wait) await ynReadSleep(wait);
        const [injected] = await chrome.scripting.executeScript({
          target: { tabId },
          func: ynReadInTab,
          args: [site.id]
        });
        seen = injected && injected.result;
        if (!seen || !seen.ok) return ynReadFailed(seen && seen.error || "the page could not be read");
        if (!ynSiteSamePage(seen.href, page.url)) {
          return ynReadStopped("challenge", "the site sent us to another page");
        }
        if (seen.stop || Array.isArray(seen.entries) && seen.entries.length) break;
      }
      return {
        kind: "read",
        stop: seen.stop === "challenge" || seen.stop === "unrecognised" ? seen.stop : "",
        detail: String(seen.detail || "").slice(0, 120),
        entries: Array.isArray(seen.entries) ? seen.entries : []
      };
    } catch (e) {
      return ynReadFailed(String(e && e.message || e));
    } finally {
      if (tabId != null) {
        try {
          await chrome.tabs.remove(tabId);
        } catch {
        }
      }
    }
  }

  // extension/src/ui/background/read_runner.js
  var ynReadChain = Promise.resolve();
  function ynReadRunSite(siteId) {
    const run = ynReadChain.then(() => ynReadRunSiteNow(siteId));
    ynReadChain = run.catch(() => {
    });
    return run;
  }
  function ynReadOnAlarm(alarm) {
    const siteId = ynReadAlarmSite(alarm && alarm.name);
    if (!siteId) return void 0;
    return ynReadRunSite(siteId).catch(() => void 0);
  }
  async function ynReadSwitchOff(site) {
    const tracking = await ynTrackingRead(chrome.storage.local);
    tracking.sync[site.id] = false;
    await ynTrackingWrite(chrome.storage.local, tracking);
    await ynReadClearAlarm(site.id);
  }
  async function ynReadStop(site, result) {
    await ynReadSwitchOff(site);
    const noticed = await ynReadNoticeStopped(site, result.stop);
    await ynReadRecord(site.id, { outcome: "stopped", stop: result.stop, detail: result.detail, noticed });
    return { ran: true, outcome: "stopped", stop: result.stop, detail: result.detail, noticed };
  }
  function ynReadCount(results, kind) {
    return results.filter((r) => r && r.result === kind).length;
  }
  async function ynReadSend(site, entries) {
    if (!entries.length) {
      await ynReadRecord(site.id, { outcome: "empty", entries: 0 });
      return { ran: true, outcome: "empty" };
    }
    const answer = await ynHandleSyncMessages(
      {
        type: "YN_SYNC",
        origin: "site_page",
        site: site.id,
        readAt: (/* @__PURE__ */ new Date()).toISOString(),
        entries
      },
      {}
    );
    const results = Array.isArray(answer && answer.results) ? answer.results : [];
    const added = ynReadCount(results, "added");
    const updated = ynReadCount(results, "moved");
    const noticed = await ynReadNoticeResults(site, results);
    if (!answer || !answer.ok) {
      const detail = String(answer && answer.error || "the tracker did not answer").slice(0, 120);
      await ynReadRecord(site.id, { outcome: "failed", detail, entries: entries.length, added, updated });
      return { ran: true, outcome: "failed", detail, added, updated, noticed };
    }
    await ynReadRecord(site.id, { outcome: "read", entries: entries.length, added, updated });
    return { ran: true, outcome: "read", entries: entries.length, added, updated, noticed };
  }
  async function ynReadRunSiteNow(siteId) {
    const site = ynReadSites().find((s) => s.id === siteId);
    if (!site) return { ran: false, stoppedAt: "unknown" };
    const gate = await ynReadGate(site);
    if (!gate.ok) return { ran: false, stoppedAt: gate.at };
    if (await ynReadReadToday(site.id)) return { ran: false, stoppedAt: "today" };
    await ynReadRecord(site.id, { at: Date.now(), outcome: "reading" });
    let result;
    try {
      result = site.applicationsPage.mode === "tab" ? await ynReadViaTab(site) : await ynReadViaFetch(site);
    } catch (e) {
      result = { kind: "failed", detail: String(e && e.message || e).slice(0, 120) };
    }
    if (result.kind === "failed") {
      await ynReadRecord(site.id, { outcome: "failed", detail: result.detail });
      return { ran: true, outcome: "failed", detail: result.detail };
    }
    const again = await ynReadGate(site);
    if (!again.ok) return { ran: true, outcome: "dropped", stoppedAt: again.at };
    if (result.stop) return ynReadStop(site, result);
    return ynReadSend(site, result.entries);
  }

  // extension/src/ui/background/worker_entry.js
  async function ynReregisterTracking() {
    await ynLinkedInReregisterIfOn();
    await ynTrackingReregisterSites();
    try {
      await ynReadReconcileAlarms();
    } catch {
    }
  }
  function ynListen(event, listener) {
    if (event && typeof event.addListener === "function") event.addListener(listener);
  }
  ynListen(chrome.alarms && chrome.alarms.onAlarm, ynReadOnAlarm);
  ynListen(chrome.storage && chrome.storage.onChanged, ynReadOnStorageChanged);
  chrome.runtime.onInstalled.addListener(() => {
    console.log(
      "[YoungNug] companion installed. Set API base + account token in options"
    );
    chrome.action?.setBadgeText?.({ text: "YN" });
    void ynRegisterAllUserScripts();
    void ynReregisterTracking();
  });
  chrome.runtime.onStartup?.addListener(() => {
    void ynRegisterAllUserScripts();
    void ynReregisterTracking();
  });
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    handle(msg, sender).then(sendResponse).catch((e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  });
  async function ynCaptureActiveTab() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || tab.id == null) {
      return { ok: false, error: "no active tab" };
    }
    const host = (() => {
      try {
        return new URL(tab.url || "").hostname;
      } catch {
        return "";
      }
    })();
    void ynPingLiveness(tab.id, tab.url || "");
    let read;
    try {
      await ynInjectOnce(tab.id, YN_CAPTURE_FILES, "ynCaptureCurrent");
      const devGot = await chrome.storage.local.get("ynCaptureOverlaySelectors");
      [read] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: (rules) => ynCaptureCurrent(rules),
        args: [devGot["ynCaptureOverlaySelectors"] || []]
      });
    } catch (e) {
      const error = "Chrome will not let extensions read this page";
      await ynRecordLastCapture({ ok: false, host, error });
      return { ok: false, error, detail: String(e).slice(0, 300) };
    }
    const r = read && read.result;
    if (!r || !r.ok) {
      const error = r && r.error || "could not read this page";
      await ynRecordLastCapture({ ok: false, host, error });
      return { ok: false, error };
    }
    if (Array.isArray(r.jobs)) {
      let saved = 0;
      let dupes = 0;
      let failed = 0;
      for (let i = 0; i < r.jobs.length; i++) {
        if (i) await ynJitter();
        try {
          const res = await handle({ type: "CAPTURE_JOB", job: r.jobs[i] }, {});
          if (!res || !res.ok) failed += 1;
          else if (res.duplicate) dupes += 1;
          else saved += 1;
        } catch {
          failed += 1;
        }
      }
      await ynRecordLastCapture({
        ok: true,
        mode: "serp",
        host,
        saved,
        dupes,
        failed
      });
      return { ok: true, mode: "serp", saved, dupes, failed };
    }
    try {
      const res = await handle({ type: "CAPTURE_JOB", job: r.job }, {});
      return res;
    } catch (e) {
      return { ok: false, error: String(e).slice(0, 300) };
    }
  }
  chrome.commands?.onCommand.addListener((command) => {
    if (command !== "capture-current-tab") return;
    void ynCaptureActiveTab().catch(
      (e) => console.warn("[YoungNug] shortcut capture failed:", e)
    );
  });

  // extension/src/ui/background/storage_gc.js
  var YN_FILLSTATE_TTL_MS = 14 * 24 * 60 * 60 * 1e3;
  var YN_FIELDMAP_MAX = 200;
  async function ynStorageGc() {
    try {
      const all = await chrome.storage.local.get(null);
      const toRemove = [];
      const today = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
      const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1e3).toISOString().slice(0, 10);
      const fieldmaps = [];
      const resolveds = [];
      for (const [key, val] of Object.entries(all)) {
        if (key.startsWith("cap:")) {
          const day = key.slice(key.lastIndexOf(":") + 1);
          if (day !== today && day !== yesterday) toRemove.push(key);
        } else if (key.startsWith("fillstate:")) {
          const savedAt = val && typeof val === "object" ? val.savedAt : null;
          if (!savedAt || Date.now() - savedAt > YN_FILLSTATE_TTL_MS) {
            toRemove.push(key);
          }
        } else if (key.startsWith("fieldmap:")) {
          fieldmaps.push([key, val && val.touchedAt || 0]);
        } else if (key.startsWith("resolved:")) {
          const savedAt = val && typeof val === "object" ? val.savedAt : null;
          if (!savedAt || Date.now() - savedAt > YN_RESOLVED_TTL_MS) {
            toRemove.push(key);
          } else {
            resolveds.push([key, savedAt]);
          }
        } else if (key === "pending_resolve") {
          const ts = val && typeof val === "object" ? val.ts : null;
          if (!ts || Date.now() - ts > YN_PENDING_RESOLVE_GC_MS) {
            toRemove.push(key);
          }
        }
      }
      if (fieldmaps.length > YN_FIELDMAP_MAX) {
        fieldmaps.sort((a, b) => b[1] - a[1]);
        for (const [key] of fieldmaps.slice(YN_FIELDMAP_MAX)) toRemove.push(key);
      }
      if (resolveds.length > YN_RESOLVED_MAX) {
        resolveds.sort((a, b) => b[1] - a[1]);
        for (const [key] of resolveds.slice(YN_RESOLVED_MAX)) toRemove.push(key);
      }
      if (toRemove.length) await chrome.storage.local.remove(toRemove);
    } catch {
    }
  }
  ynStorageGc();

  // extension/src/ui/background/index.js
  importScripts(
    "common/api.js",
    "common/inject_once.js",
    "common/user_scripts.js",
    "common/tracking_settings.js",
    "common/site_registry.js"
  );
  globalThis.ynSyncServerSettings = ynSyncServerSettings;
  globalThis.YN_AGGREGATOR_HOSTS = YN_AGGREGATOR_HOSTS;
  globalThis.YN_PENDING_RESOLVE_TTL_MS = YN_PENDING_RESOLVE_TTL_MS;
  globalThis.YN_PENDING_RESOLVE_GC_MS = YN_PENDING_RESOLVE_GC_MS;
  globalThis.YN_RESOLVED_TTL_MS = YN_RESOLVED_TTL_MS;
  globalThis.YN_RESOLVED_MAX = YN_RESOLVED_MAX;
  globalThis.ynSanitizeResolveUrl = ynSanitizeResolveUrl;
  globalThis.ynHostIsAggregator = ynHostIsAggregator;
  globalThis.ynResolveDecision = ynResolveDecision;
  globalThis.YN_SAVABLE_SECTIONS = YN_SAVABLE_SECTIONS;
  globalThis.ynUsableText = ynUsableText;
  globalThis.ynRowHasConfirm = ynRowHasConfirm;
  globalThis.ynIsoMonth = ynIsoMonth;
  globalThis.ynSection = ynSection;
  globalThis.ynProfileFillShape = ynProfileFillShape;
  globalThis.ynMergeSaveAnswers = ynMergeSaveAnswers;
  globalThis.ynAnnounceToAppTabs = ynAnnounceToAppTabs;
  globalThis.ynAnnounceImportStatus = ynAnnounceImportStatus;
  globalThis.ynCaptureHostOf = ynCaptureHostOf;
  globalThis.ynRecordLastCapture = ynRecordLastCapture;
  globalThis.handle = handle;
  globalThis.ynCaptureActiveTab = ynCaptureActiveTab;
  globalThis.YN_FILLSTATE_TTL_MS = YN_FILLSTATE_TTL_MS;
  globalThis.YN_FIELDMAP_MAX = YN_FIELDMAP_MAX;
  globalThis.ynStorageGc = ynStorageGc;
  globalThis.YN_FILLABLE_STATUSES = YN_FILLABLE_STATUSES;
  globalThis.ynMergeFillableJobs = ynMergeFillableJobs;
  globalThis.ynHandleTrackMessages = ynHandleTrackMessages;
  globalThis.YN_IN_SCRIPT_ID = YN_IN_SCRIPT_ID;
  globalThis.YN_IN_MATCHES = YN_IN_MATCHES;
  globalThis.YN_IN_OBSERVER_FILES = YN_IN_OBSERVER_FILES;
  globalThis.YN_RE_SCRIPT_ID = YN_RE_SCRIPT_ID;
  globalThis.YN_RE_MATCHES = YN_RE_MATCHES;
  globalThis.YN_RE_OBSERVER_FILES = YN_RE_OBSERVER_FILES;
  globalThis.YN_SITE_SCRIPT_PREFIX = YN_SITE_SCRIPT_PREFIX;
  globalThis.YN_SITE_SHARED_FILES = YN_SITE_SHARED_FILES;
  globalThis.ynRegistrySites = ynRegistrySites;
  globalThis.ynSiteScriptId = ynSiteScriptId;
  globalThis.ynSiteScriptFiles = ynSiteScriptFiles;
  globalThis.ynTrackingSetScript = ynTrackingSetScript;
  globalThis.ynTrackingApplySites = ynTrackingApplySites;
  globalThis.ynTrackingReregisterSites = ynTrackingReregisterSites;
  globalThis.ynHandleTrackingSettingsMessages = ynHandleTrackingSettingsMessages;
  globalThis.ynHandleSyncMessages = ynHandleSyncMessages;
  globalThis.YN_READ_STATE_KEY = YN_READ_STATE_KEY;
  globalThis.YN_READ_MIN_GAP_MS = YN_READ_MIN_GAP_MS;
  globalThis.ynReadSites = ynReadSites;
  globalThis.ynReadState = ynReadState;
  globalThis.YN_READ_ALARM_PREFIX = YN_READ_ALARM_PREFIX;
  globalThis.YN_READ_PERIOD_MINUTES = YN_READ_PERIOD_MINUTES;
  globalThis.ynReadAlarmName = ynReadAlarmName;
  globalThis.ynReadAlarmSite = ynReadAlarmSite;
  globalThis.ynReadFirstWhen = ynReadFirstWhen;
  globalThis.ynReadReconcileAlarms = ynReadReconcileAlarms;
  globalThis.ynReadGate = ynReadGate;
  globalThis.ynReadRunSite = ynReadRunSite;
  globalThis.ynReadOnAlarm = ynReadOnAlarm;
  globalThis.YN_READ_NOTICE_KEY = YN_READ_NOTICE_KEY;
  globalThis.ynReadNotices = ynReadNotices;
  globalThis.ynReadNoticeUndo = ynReadNoticeUndo;
  globalThis.ynHandleReadMessages = ynHandleReadMessages;
})();
