# inbox/sender_rule.js — platform sending domains

One row per domain trusted for an AUTOMATIC move (`YN_INBOX_PLATFORM_DOMAINS`
in `sender_rule.js`), each citing the vendor's own documentation or help
page for its sending domain. A domain with no such page stays off this
list (see "Not on the automatic list" below). The list only
carries an application system this Companion already has an adapter for
(`extension/src/adapters/`), plus the job boards' own confirmation
senders (LinkedIn, Indeed, Reed) and an assessment vendor whose own page
names its sending domain. A domain without a page like that is not here. The
script reads mail from such a sender only when the domain is also the advert
host of an application the student holds, and otherwise stops before it reads
the subject or body, so nothing is shown.

| Domain | Vendor | Source |
|---|---|---|
| `us.greenhouse-mail.io`, `eu.greenhouse-mail.io`, `greenhouse-mail.io` | Greenhouse | [Greenhouse Recruiting no-reply email addresses](https://support.greenhouse.io/hc/en-us/articles/17675865619099) — documents `us.greenhouse-mail.io` and `eu.greenhouse-mail.io` as the regional no-reply sending domains |
| `hire.lever.co` | Lever | [Lever Support: Email notifications](https://lever-old.zendesk.com/hc/en-us/articles/10907248724749-Email-notifications) |
| `ashbyhq.com` | Ashby | [Ashby Knowledge Base — Emails & Candidate Texting](https://docs.ashbyhq.com/emails-and-candidate-texting) |
| `workablemail.com` | Workable | [Workable Help — Allowing Workable URLs](https://help.workable.com/hc/en-us/articles/360025389534-Allowing-Workable-URLs) and [Workable Job Seekers Help](https://jobseekers.workable.com/hc/en-us/articles/11376636430359-Can-I-reply-to-an-email-from-inbound-workablemail-com) |
| `smartrecruiters.com` | SmartRecruiters | [SmartRecruiters — Recruitment Fraud Information](https://www.smartrecruiterscareers.com/recruitment-fraud-information) — states plainly that SmartRecruiters only ever contacts a candidate from this domain |
| `icims.com` | iCIMS | [iCIMS Community — IP Addresses and Domains to Allow](https://community.icims.com/s/article/iCIMS-IP-Addresses-and-Domains-to-Allow) |
| `indeed.com` | Indeed | [Indeed Help — Applying for a Job on Indeed](https://www.indeed.com/help/job-seekers/articles/204652920-applying-for-a-job-on-indeed) — the application-confirmation sender is documented as being on this domain |
| `teamtailor-mail.com` | Teamtailor | [Teamtailor Support — Add Teamtailor to an approved senders list](https://support.teamtailor.com/en/articles/8283065-add-teamtailor-to-an-approved-senders-list) |
| `successfactors.com`, `successfactors.eu` | SAP SuccessFactors | [SAP Note 3575450 — candidate emails sent from the system sender on this domain](https://userapps.support.sap.com/sap/support/knowledge/en/3575450) |
| `recruitee.com` | Recruitee (Tellent) | [Recruitee Help — Email settings](https://support.recruitee.com/en/articles/1066289-email-settings) — the account's own subdomain of this apex |
| `m-personio.com` | Personio | [Personio Support — Verify if an email is from Personio](https://support.personio.de/hc/en-us/articles/37800740957085-Verify-if-an-email-is-from-Personio) — the default sending domain, delivered via Mailjet |
| `pinpoint.email` | Pinpoint | Pinpoint's own candidate-communication domain, per Pinpoint's public candidate-communication product page ([pinpointhq.com/features/candidate-communication-management](https://www.pinpointhq.com/features/candidate-communication-management)) |
| `reed.co.uk` | Reed | [Reed — Applying for jobs help](https://www.reed.co.uk/help/applying) — states that a confirmation email arrives from this domain once an application is sent |
| `linkedin.com` | LinkedIn | [LinkedIn Help: Manage email notifications for job postings](https://www.linkedin.com/help/linkedin/answer/a416410/manage-your-job-post-email-notifications) |
| `criteriacorp.com` | Criteria Corp (assessments) | [Criteria Corp — Candidate FAQs](https://www.criteriacorp.com/candidates/candidate-faqs) — names a do-not-reply address on `criteriacorp.com` as the sender of its assessment invitations |
| `shl.com` | SHL (assessments) | [SHL Help Center — I have been invited to complete an assessment, how do I access my test?](https://support-jp.shl.com/pages/shl/japan/viewArticle.html?c=10_169_170_&d=15826cef-8236-46d1-93db-54848c9e2cdd) — states that all test-invitation emails are sent from an address on `shl.com` |

## Not on the automatic list (name match only, not documented here)

These vendor domains have no citation in this file, so none is trusted for an automatic move. Only a vendor's own apex is written down here: a subdomain is listed only in the table above, and only when the vendor documents it as its own sender. A name in front of a vendor's apex belongs to one employer's account and is never listed.

- `aon-assessment.com`, `arcticshores.com` (its help centre was found
  describing a no-reply address on this domain in a search result, but the page
  could not be opened to confirm the sentence, so it is not cited),
  `canditech.io`, `cappassessments.com`, `hirevue.com`,
  `hirevue-app.eu` (no HireVue page naming
  a sending domain was found), `jobtrain.co.uk` (Jobtrain's own support hub says
  its automated candidate emails come from the default system address each
  employer sets up, so the vendor's domain is not the sender),
  `myworkday.com` (no page of Workday's own is cited for it),
  `oraclecloud.com` (Oracle Taleo/Recruiting Cloud —
  no single documented candidate-facing sending domain was found),
  an employer's own SuccessFactors tenant (not the
  documented `successfactors.com`/`.eu` apex), `sovaassessment.com`,
  `talosats.com`, `yello.co`.
- Civil Service Jobs: neither the service's own pages that could be read nor
  the GOV.UK guidance for candidates name the address its emails are sent
  from (searched on 13 October 2026), so it is not on the list until a page
  that does is found. Its mail is read only when the sender's domain is also
  the advert host of an application the student holds.
- Dover (`extension/src/adapters/dover`) and Taleo's own candidate-facing
  domain have not been sourced from vendor documentation, so neither
  adapter contributes an automatic-list entry.

## Seen, not cited (13 October 2026, no vendor page found)

Sending domains seen on job messages that
are not on the automatic list. Each vendor's home or help page was fetched on
13 October 2026 and none of them names the domain as the sender of candidate
emails (the Eploy home page links only a knowledge-base site, Tribepad's page
mentions `tribepad-gro.com` only as a careers link, and the CV-Library help
page refused the request), so none is added. Each is read only when its domain
is also the advert host of an application the student holds.

- `eploy.co.uk` (Eploy): home page, no sending domain named.
- `tribepad-gro.com` (Tribepad): home page, a careers link and not a sender.
- `velorahr.com` (Velora HR): home page, no sending domain named.
- `talosats.com` (Talos ATS): login page only, no sender named.
- `fourth.com` (Fourth): home page, no sending domain named.
- `cv-library.co.uk` (CV-Library): help page refused (403), home page names no sender.
- `aon-assessment.com` (Aon, assessments): Aon page not found (404); also listed above as unsourced.

Teamtailor and iCIMS confirmations from listed senders classify as
application received but give no employer and title in the shapes the
extraction knows, so they make no add (the safe direction).

None of the above is trusted for the automatic list without a source, and the
script reads mail from one only when its domain is also the advert host of an
application the student holds (otherwise it stops before the subject or body,
so nothing is shown). The server's own answer for such a sender, untrusted
sender, is a defensive suggestion that the browser does not reach. Adding one
to the automatic list later needs the same thing every row above has: the
vendor's own page naming that exact sending domain.

## Intermediaries and agencies (name match only, by design — never a domain
match, since these are third parties recruiting ON BEHALF OF an employer,
not the employer's own system)

No recruitment agency or intermediary domain is ever added here:
`sender_rule.js`'s "employer's own site" branch is deliberately the advert's
own host, not an agency's, so an agency sender can only ever produce a
name-matched suggestion.
