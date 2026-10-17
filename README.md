<p align="center"><picture>
<source media="(prefers-color-scheme: dark)" srcset="docs/img/banner-dark.png">
<img src="docs/img/banner-light.png" alt="YoungNug Companion: fills job applications from a student's profile, then stops. A review card asks the student to check three fields before anything is written, and a notice reads Added to YoungNug with an Undo." width="100%">
</picture></p>

<p align="center">
<a href="https://github.com/5Muawiyah/youngnug-companion/actions/workflows/tests.yml"><img src="https://github.com/5Muawiyah/youngnug-companion/actions/workflows/tests.yml/badge.svg" alt="tests: see the latest run"></a>
<img src="https://img.shields.io/badge/Chrome-Manifest%20V3-0a4c3a" alt="Chrome, Manifest V3">
<img src="https://img.shields.io/badge/licence-Apache--2.0-0a4c3a" alt="Licence: Apache-2.0">
<img src="https://img.shields.io/badge/release-v0.21.0-0b8160" alt="Release v0.21.0">
</p>

The Companion is the browser half of [YoungNug](https://youngnug.com), a UK job-application platform. Muawiyah Jahanzaib built it so that a student who has written their profile once never types it into an application form again, and so that the software filling the form can never send it. This repository is the whole extension: source, build, tests and the analysis behind it. The platform it talks to is private.

**New in v0.21.0:** on the sites you switch on, an Apply click on LinkedIn, Indeed, Reed or Civil Service Jobs saves the advert with the facts it states and tracks the application. A daily read of your applications page on LinkedIn, Indeed or Reed, and the Gmail message you open, each behind its own switch, keep its stage current. Civil Service Jobs is tested on pages built to its layout only. [Release notes](docs/RELEASE_NOTES.md)

<p align="center"><picture>
<source media="(prefers-color-scheme: dark)" srcset="docs/img/strip-dark.png">
<img src="docs/img/strip-light.png" alt="18 adapters for application systems and job boards; 13 job sites with a results-page reader; 5 open-source projects adapted, each credited; 496 tests in CI at v0.21.0." width="100%">
</picture></p>

<table>
<tr>
<td width="50%" valign="top"><img src="docs/img/fill.gif" alt="A fixture application form, the review screen listing the guessed fields, then the form filled and outlined with the overlay reading 64% filled, not submitted" width="100%"><br><b>Fill.</b> The review screen comes first; Approve writes, Cancel writes nothing.</td>
<td width="50%" valign="top"><img src="docs/img/track.gif" alt="The Companion's settings with Track my applications and Civil Service Jobs switched on, then a fixture advert, the student clicking Apply, the notice Added to your YoungNug tracker (Applied) with an Undo, and the application on the tracker's board with its facts" width="100%"><br><b>Track.</b> Switch a site on once in the settings; then one Apply click, and the job is in the tracker with every detail the advert gives.</td>
</tr>
</table>

<p align="center"><sub><i>Both demos run on this machine only, as an invented student: the advert and the form are fixture pages on a local server, and the Track demo also shows the Companion's settings and the YoungNug tracker, run locally.</i></sub></p>

## The problem, as a process

A UK student applying for graduate schemes, placements and apprenticeships fills in the same form many times. The Institute of Student Employers' 2024 survey [counted 140 applications per graduate vacancy](https://luminate.prospects.ac.uk/whats-the-state-of-graduate-recruitment-in-2024), the highest in more than thirty years. Every form asks for the same facts and a few free-text questions that are the same question in different words.

Two steps go wrong by hand: the typing, because a transposed phone digit survives a tired read-through, and the recording, because the application nobody tracked is the one whose interview invitation arrives as a surprise. One step must never be automated: the last click.

<p align="center"><picture>
<source media="(prefers-color-scheme: dark)" srcset="docs/img/process-dark.png">
<img src="docs/img/process-light.png" alt="One application, by hand, in six steps: open the advert (you), type the profile in (the Companion), answer the questions (you, with saved answers offered), read it through (you), submit (you, always, never automated), record it and follow it (the Companion)." width="100%">
</picture></p>

**The Companion takes the typing and the recording. It leaves the reading and the sending.**

## What it does

<table>
<tr><td width="56" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/icons/capture-dark.svg"><img src="docs/img/icons/capture-light.svg" alt="Bookmark icon" width="40" height="40"></picture></td><td><b>Capture the advert you are reading.</b><br>On your click only: structured data first, then a per-site reader, then a generic one. Thirteen job sites have a results-page reader.</td></tr>
<tr><td width="56" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/icons/fill-dark.svg"><img src="docs/img/icons/fill-light.svg" alt="Pencil icon" width="40" height="40"></picture></td><td><b>Fill the form from your profile.</b><br>An adapter for each recognised application system, and a label-reading ladder for every other form. Each write is read back to confirm it held.</td></tr>
<tr><td width="56" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/icons/review-dark.svg"><img src="docs/img/icons/review-light.svg" alt="List icon" width="40" height="40"></picture></td><td><b>Show every uncertain write first.</b><br>A guessed field or a drafted answer is a row on the review screen. Approve writes it; Cancel writes nothing.</td></tr>
<tr><td width="56" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/icons/track-dark.svg"><img src="docs/img/icons/track-light.svg" alt="Route icon" width="40" height="40"></picture></td><td><b>Track every application.</b> <sub><b>New in v0.21.0</b></sub><br>Once you switch a site on, an Apply click on LinkedIn, Indeed, Reed or Civil Service Jobs saves the advert with the facts it states and marks it applied. Your applications page on LinkedIn, Indeed or Reed, read once a day, and the Gmail message you open, each behind its own switch, move it on. Every automatic step has an Undo.</td></tr>
<tr><td width="56" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/icons/stop-dark.svg"><img src="docs/img/icons/stop-light.svg" alt="Power icon" width="40" height="40"></picture></td><td><b>Stop everything, locally.</b><br>The kill switch lives in the browser and is checked before any request. No server message can turn it back on.</td></tr>
</table>

## What it will never do

<table>
<tr>
<td width="50%" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/icons/never-submit-dark.svg"><img src="docs/img/icons/never-submit-light.svg" alt="Banned circle icon" width="20" height="20" align="left"></picture>&nbsp;<b>Submit an application.</b><br>A guard refuses any submit, apply, finish, confirm or pay control. Wizards are detected, never advanced.</td>
<td width="50%" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/icons/never-captcha-dark.svg"><img src="docs/img/icons/never-captcha-light.svg" alt="Shield icon" width="20" height="20" align="left"></picture>&nbsp;<b>Solve a captcha or pass a login wall.</b><br>A challenge, bot gate or sign-in page ends the flow with a named reason.</td>
</tr>
<tr>
<td width="50%" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/icons/never-write-dark.svg"><img src="docs/img/icons/never-write-light.svg" alt="Lock icon" width="20" height="20" align="left"></picture>&nbsp;<b>Write what you did not give it.</b><br>No password, payment field, demographic or sensitive answer, hidden trap field, or field already filled.</td>
<td width="50%" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/icons/never-email-dark.svg"><img src="docs/img/icons/never-email-light.svg" alt="Envelope icon" width="20" height="20" align="left"></picture>&nbsp;<b>Read an email you have not opened.</b><br>Only the opened message, and its text never leaves the browser.</td>
</tr>
<tr>
<td width="50%" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/icons/never-watch-dark.svg"><img src="docs/img/icons/never-watch-light.svg" alt="Switch icon" width="20" height="20" align="left"></picture>&nbsp;<b>Watch a site you have not switched on.</b><br>Tracking is off until you turn it on, site by site. <sub><b>New in v0.21.0</b></sub> The daily status read is a second switch.</td>
<td width="50%" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/icons/never-ask-dark.svg"><img src="docs/img/icons/never-ask-light.svg" alt="Speech bubble icon" width="20" height="20" align="left"></picture>&nbsp;<b>Ask for more than it needs.</b><br>A short permission list in the store build, no access to every site, and the build refuses the two risky ones.</td>
</tr>
</table>

## A closer look

<table>
<tr>
<td width="50%" valign="top"><img src="docs/img/review_screen.png" alt="The review screen beside a fixture form: five guessed fields with Approve and Cancel" width="100%"><br><b>Review before write.</b> Nothing reaches the form until Approve.</td>
<td width="50%" valign="top"><img src="docs/img/filled_form_overlay.png" alt="The fixture form after Approve, five fields filled and the overlay reading 63% filled, not submitted" width="100%"><br><b>A filled form.</b> The CV and free-text answers stay empty: the profile holds nothing honest to put there.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/img/popup_idle.png" alt="The popup: Save job, Fill form, Undo, Save answers and the Stop everything switch" width="240"><br><b>The popup.</b> Alt+Shift+Y opens it; Alt+Shift+U saves the job without opening it.</td>
<td width="50%" valign="top"><img src="docs/img/options_page.png" alt="The options page with the stop switch, the shortcuts and two of the student's own site rules" width="100%"><br><b>The options page, at v0.19.0.</b> The stop switch, the shortcuts and your own rules for any site. The tracking switches came later; the Track demo opens on them.</td>
</tr>
</table>

## How it works

<p align="center"><picture>
<source media="(prefers-color-scheme: dark)" srcset="docs/img/architecture-dark.png">
<img src="docs/img/architecture-light.png" alt="How the Companion is wired: the popup and options page and the service worker inside Chrome, the page scripts, review screen and one writer inside the tab you are on, and the YoungNug server outside the browser. A click of yours starts the page scripts, and a second click, Approve, lets the one writer write." width="100%">
</picture></p>

A fill runs as a ladder. Detection names the system, the system's adapter claims the fields it knows, your own site rules go next, and label-reading heuristics take what is left. Every intent then passes through one writer, `ynExecuteIntents`, where the guards live, so a mis-planned intent cannot reach a password or payment field whichever rung produced it.

## How it was built

Every requirement has a test that holds it, and the analysis behind the build is published beside the code.

| Document | What it covers |
|---|---|
| [Analysis](docs/ANALYSIS.md) | The process before and after, requirements with acceptance criteria, the decision log, outside constraints, and what was measured. |
| [Adapters](docs/ADAPTERS.md) | Generated from the adapter headers, so the table cannot drift from the code. |
| [Message contract](extension/MESSAGE_CONTRACT.md) | The messages between the popup, the page scripts, the worker and the backend, and the rules each is held to. |
| [Notices](NOTICES.md) | Each open-source project adapted into the tree, with its licence and the changes made. |

The suite runs the real shipped files under jsdom and headless Chromium. It pins each build's permissions, the never-submit rules, the module graph, the popup's copy length, colour contrast, and that every shipped file equals a fresh build. It needs no network.

## What it does not do yet

- **Some adapters are thin.** Dover and SAP SuccessFactors have no detection rule yet, and Taleo's adapter is empty by design.
- **Signed-in sites change without notice.** A broken adapter leaves a form unfilled, not wrongly filled.
- **The review screen fails open.** If its script fails to load, the fill proceeds as if approved and logs an error, on the view that a missing file is a bug to fix rather than a silent block. A reader may disagree.
- **It needs a YoungNug backend, and it runs in Chrome only.** The tests exercise the engine without one.
- **Civil Service Jobs is not proven on the real site.** Its Apply click is tested on pages built to its layout only, because the site answers an automated visit with a quick check. The address of its applications page is not known yet, so that page cannot be read: the daily read meets the sign-in page and switches itself off.
- **The Outlook reader reads nothing yet.** It refuses every message until its page structure has been checked against real mail, whatever its switch says.
- **The job-board readers are tested less here than privately.** The public tests use five reduced pages captured from real application forms (LinkedIn, Indeed and Reed), with invented personal values, and otherwise constructed fixtures; the private tests also read thirteen results-page fixtures that are not published, each reduced from a site's real page or built on its markup.

<details>
<summary><b>Install, build and test</b></summary>

## Getting started

```
git clone https://github.com/5Muawiyah/youngnug-companion.git
```

1. Open `chrome://extensions`, turn on Developer mode, choose **Load unpacked**, and select the `extension/` folder.
2. The backend address defaults to `http://127.0.0.1:8000`. To use a hosted YoungNug instance, change it on the options page; the extension accepts `https://youngnug.com` or the local development ports.
3. Sign in to the web app in the same browser. The page hands the extension a scoped token, and the popup shows a live connection check. The password is never stored.

### Rebuild from source

```
npm ci
python scripts/build_extension.py
```

This installs a pinned esbuild and jsdom, bundles every entry in `extension/src/entries.json` into its shipped path, and packs two builds under `dist/`. The store build is the checked-in manifest; the full build adds `<all_urls>`, `notifications` and `downloads` for multi-step forms that lose the per-click grant, and is for people who install it themselves.

## Run the tests

```
pip install -r requirements-dev.txt
python -m playwright install chromium
python -m pytest -q
npm run test:node
```

The suite runs the real shipped files under jsdom and, where a fixture needs real layout or shadow DOM, under headless Chromium. It pins each build's permissions, the never-submit rules, the module graph, the length of the popup's copy, the colour contrast, and that every shipped file equals a fresh build. It needs no network: a fixture that reaches for one fails.

</details>

## Licence

Apache License 2.0; see [LICENSE](LICENSE) and [NOTICE](NOTICE). Parts of the fill engine are adapted from open-source autofill projects under Apache-2.0, MIT and BSD-2-Clause; each lifted block is marked in the source, and [NOTICES.md](NOTICES.md) lists every project with its licence and the changes made.

<p align="center"><img src="docs/img/yn-mark.svg" alt="The YoungNug mark" width="40" height="40"><br>
<sub>Built by Muawiyah Jahanzaib · <a href="https://github.com/5Muawiyah/youngnug-case-study">Case study</a> · <a href="https://youngnug.com">YoungNug</a><br>
It fills the form and stops; the student sends it.</sub></p>
