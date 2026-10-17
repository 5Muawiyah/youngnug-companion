# inbox/classify.js — signal table and threshold

Deterministic, no model: every row below is a phrase check over the opened
message's subject + body (or a pasted rendering, via the same
`ynInboxClassify(text, subject)` the DOM path calls). `other` means "do
nothing" — the classifier never guesses when nothing clears the threshold,
the same posture `common/assessment_classify.js` already uses.

## Classes

`application_received`, `assessment_invite`, `interview_invite`, `offer`,
`rejection`, `other`.

## Overrides (checked first, before the weighted signal table)

A real inbox surfaced several messages where a generic strong phrase
elsewhere in the text would have outvoted the one pattern that actually
describes the message. Each is handled as a named override that wins outright
rather than as a tweak to the general weights, so the reasoning for each is
legible on its own:

| Trap | Would wrongly score as | Actually | Override name |
|---|---|---|---|
| "interview complete" / "assessment complete" / "thank you for completing …" acknowledgements | an invite (re-matches the assessment/interview phrase) | `other` — an acknowledgement, not an instruction | completion-acknowledgement, not an invite |
| a feedback-report email sent after an assessment | `assessment_invite` | `other` | completion-acknowledgement, not an invite (same override — "report" is one of its triggers) |
| "Congratulations, you've successfully applied" (a job board's own auto-ack) | `offer` (via "congratulations") | `application_received` | congratulations on applying, not an offer |
| "your application has been successful, you will receive two assessments" | `offer` (via "successful") | `assessment_invite` | successful to the assessment stage, not an offer |
| a careers-site "your profile is about to be purged" notice, worded with "unfortunately" | `rejection` (via "unfortunately") | `other` — account housekeeping | account-maintenance notice, not a rejection |
| a job board's "your screening answers did not match" notice, where the application is still forwarded | `rejection` | `other` — nothing changed for the student | screening-answer mismatch, application still forwarded |
| a reminder to complete an already-open assessment | `other` (no new-invite phrase) | `assessment_invite` — it is actionable | reminder to finish an already-open assessment |
| "your application started, complete it" | anything invite-shaped | `other` | application started, not a decision |
| "your application has been withdrawn / cancelled" | anything application-shaped | `other` — the student's own action, no decision | withdrawn or cancelled application, not a decision |

## Two clause guards (applied to every signal except `application_received`)

Acknowledgements are full of sentences about what might happen later, and
rejections and invitations are full of sentences about what will not. A
later-stage phrase only counts when it states a fact, so a match is judged in
the clause it sits in (the stretch between `.`, `!`, `?` or `;`):

| Guard | A match does not count when | Why |
|---|---|---|
| conditional clause | the clause says what would happen to someone shortlisted, selected, successful or unsuccessful ("if you are shortlisted we will invite you to interview", "shortlisted candidates will be invited to …", "only successful candidates will be contacted", "if you do not hear from us …", "due to the volume of applications …") | the same boilerplate sits in almost every acknowledgement; with it counted, an acknowledgement reads as an invitation, which would move an application to a stage it has not reached |
| negation | a negator sits within 40 characters before the match, in the same clause ("we are unable to invite you to interview", "we cannot arrange an interview", "will not be …") (not applied to `rejection`, which is the class those clauses describe) | the phrase is the rejection's own wording, not an invitation |

`ynInboxClassify` returns `suppressed`, the names of phrases that were present
and not counted, so a measurement run can see the guards act.

## The weighted signal table (`ynInboxSignals`)

Every signal below counts toward exactly ONE class. `ynInboxSignals("")`
(called with empty text — every `hit` false) lists the full table, which is
what `tests/test_extension_inbox_classify.py`'s duplicate-signal-set check
reads to prove no two classes are defined by an identical `(name, weight)`
set. A signal marked "added" or "widened" has a message that must fire it and
a trap that must not read as its class in `tests/ext_fixtures/inbox_signal_fixtures.json`
(run by `tests/test_inbox_classify_signals.py`, which also plants a signal
that fires on a trap and takes each guard out, and requires the fixtures to
notice).

Weights follow one scale. 3 or 4: a statement that cannot mean anything else
(acts alone). 2: a phrase that is usually the message's subject matter but
also appears in marketing or in other stages (needs a second signal). 1: a
process sentence that only supports another signal.

| Signal | Class | Weight | Reason |
|---|---|---|---|
| "we have received your application" (also "we've", "successfully received", "your CV") | application_received | 3 | widened: contractions and CV/résumé were missing |
| "thank you / thanks for applying", "for your application", "for submitting your application" | application_received | 2 | widened: "thanks" without "thank you" was missing; split from the interest phrase |
| "thank you for your interest in" | application_received | 2 | split from the row above; also opens newsletters and rejections, so it needs a second signal |
| "application (has been / was) (successfully) submitted / received" | application_received | 3 | kept; singular only, so "applications received after the closing date" does not match |
| "your application (has been / was) sent" or an opening "application sent" | application_received | 3 | added: how the job boards word their confirmations |
| "application confirmation / acknowledgement" | application_received | 3 | added: a confirmation heading or subject |
| "you have applied for / to" | application_received | 2 | added: a job board's card ("You've applied for …") |
| "your application is being reviewed", "we will review your application" | application_received | 1 | widened: the process sentence acknowledgements end on |
| "we will be in touch / get back to you / contact you" | application_received | 1 | added: supporting sentence only |
| "invited to complete/take/begin … an assessment, test, exercise or challenge" | assessment_invite | 3 | widened: more verbs and nouns, a longer gap; "survey" and "questionnaire" are left out on purpose (customer surveys) |
| "complete/take/start the (following, online, numerical, …) assessment or test" | assessment_invite | 3 | widened: modifiers a vendor puts before the noun (kept to a list so "take the test drive" style phrases have no way in) |
| "online / numerical / verbal / cognitive / psychometric / video … assessment or test" | assessment_invite | 2 | widened: the kinds of test a vendor runs |
| "next step / stage / phase is an assessment" | assessment_invite | 2 | widened: "stage" and "phase", "will be", "includes" |
| "your assessment link / login / invitation", "access your assessment" | assessment_invite | 2 | added: the instruction sentence of a vendor invitation |
| "complete … the assessment … within / by / before" | assessment_invite | 1 | added: supporting deadline sentence |
| "invite … assessment centre / day" | assessment_invite | 3 | added: an invitation to an assessment centre is actionable |
| "invite you to (a first stage) interview" | interview_invite | 3 | widened: a gap of 40 characters (was 10) for "a first stage" and similar; active voice only, so "will be invited to interview" is not a match |
| "schedule / arrange / book an interview" | interview_invite | 3 | kept; now inside the two guards |
| "interview invitation" | interview_invite | 3 | kept |
| "available for interview" | interview_invite | 2 | kept |
| "participate in / complete / record a digital or video interview" | interview_invite | 3 | kept (a vendor's on-demand interview) |
| "telephone / phone / pre-screening interview" | interview_invite | 3 | kept |
| "selected to participate in … interview" | interview_invite | 3 | kept |
| "scheduled a call … application / role / opportunity / interview …" | interview_invite | 3 | widened: a gap of 80 characters (was 40); a bare "discuss" is no longer enough, so a call about a broadband contract does not match |
| "your (final) interview is confirmed / scheduled / booked" | interview_invite | 3 | added: the message that carries the date |
| "interview confirmation / details / request / reminder" | interview_invite | 2 | added: a subject line; needs a second signal |
| "we'd like to speak / talk / chat with you" | interview_invite | 2 | added: a recruiter's opening; also used for sales, so it needs a second signal |
| "first / second / final round or stage interview" | interview_invite | 2 | added: needs a second signal |
| "start / begin / take your video interview" | interview_invite | 3 | added: the instruction sentence of a vendor invitation |
| "pleased/delighted/excited to offer you" | offer | 4 | kept |
| "offer of employment" | offer | 4 | kept |
| "job offer" | offer | 3 | kept |
| "accept your/this offer" | offer | 2 | kept |
| "offer you the position / role / job / post / contract" | offer | 4 | added: the plain statement; inside the two guards |
| "regret to inform" | rejection | 4 | kept |
| "not been successful (on this occasion)" | rejection | 4 | kept |
| "will not be progressing / moving forward" | rejection | 4 | kept |
| "decided not to proceed / move forward with your application" | rejection | 3 | kept |
| "your application was unsuccessful", "unsuccessful on this occasion" | rejection | 4 | added: a login or payment that was "unsuccessful" does not match |
| "(will not / won't / cannot) be taking / moving / progressing your application (any further)" | rejection | 4 | added: the contraction ("won't") was a measured miss |
| "unable to offer / invite / shortlist you (an interview, the role …)" | rejection | 4 | added: needs the thing refused, so "unable to offer you free delivery" does not match |
| "you have not been shortlisted / selected for this role" | rejection | 4 | added: needs a recruitment noun after, so a prize draw does not match |
| "progress / proceed with other candidates" | rejection | 3 | added: needs "candidates / applicants / applications", so "progressing with other projects" does not match |
| "unfortunately … your application" | rejection | 2 | added: supporting only |
| "the position / role / vacancy has been filled" | rejection | 2 | added: a saved-job notice says the same, so it cannot act alone |

## Threshold

`YN_INBOX_THRESHOLD = 3`. Read off the fixtures the table was first built
against (the eight trap cases above, each proved to land on its correct
class via its override — none of them reach the general table at all — plus
the plain positive fixture per class in `tests/ext_fixtures/inbox/`) and then
off a real inbox: every genuine single-signal-family message reached at least
one 3-weight signal for its own class, and the highest any OFF-class message
scored on a class it must not be read as, once the overrides remove the trap
cases from contention, was 2 (a lone secondary phrase with nothing else
supporting it). 3 sits above that and at the lowest genuine score observed,
matching the assessment classifier's own "sits strictly between" reasoning.
Ties at or above 3 stay `other`: two classes with the same score is not a
verdict. The threshold moves only after a re-measurement on real mail.

## What this table does not attempt

Spam and any message showing the provider's own warning banner never reach
the classifier at all — the reader (`gmail_reader.js`/`outlook_reader.js`)
refuses those before reading subject or body, which is a hard stop, not a
classification question. A message that is mostly a list of jobs (an alert or
a digest) names many employers and states nothing about one application; no
phrase here is built to read it, and the guards above keep "if you are
successful" boilerplate in such mail from counting.
