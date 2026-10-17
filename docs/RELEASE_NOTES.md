# Release notes

## 0.21.0

Applications tracked from the sites themselves, on the sites you switch on, and read once a day if you ask.

- **An Apply click saves the advert and marks the application Applied.** On LinkedIn, Indeed, Reed and Civil Service
  Jobs, once you switch that site on (every site is off until you do). The advert is saved with the facts its site's
  reader takes from the page (`extension/src/sites/<site>/`): on all four, pay, contract and working pattern; on
  Indeed, also the closing date and benefits; on Reed, also the closing date and the employer's reference; on Civil
  Service Jobs, also the closing date, the reference number, requirements and benefits. A fact the page does not
  state is left empty, never guessed. The notice has an Undo. Civil Service Jobs is tested on pages
  built to its layout only: the site answers an automated visit with a quick check, so no real page of it has been
  read in testing yet.
- **Your applications pages, read once a day.** A second switch under each job site, off by default, reads the
  applications page you already use and updates the tracker. It never clicks anything, stops on a captcha or a
  sign-in wall, and says so. A change it made has an Undo for seven days. The address of Civil Service Jobs'
  applications page is not known yet, so its read meets the sign-in page and switches itself off.
- **Fixed: the options page's switches turn tracking on.** Chrome opens the options page in a tab, and the worker
  refused a tracking change from anything in a tab, so Track my applications and the site switches stayed off with
  "Could not change this setting." The worker now accepts the change from the Companion's own pages, checked by
  their address, and still refuses it from a script on a web page.
- **Fixed: the website's open-settings buttons open the options page.** On youngnug.com, the Settings page's button
  and the sign-up card's Track button opened nothing. They now open the Companion's options page, and the card's
  button switches Track my applications on there with every site still off.
- **Gmail, with its switch on.** Only the message you open is read, as before. Assessment invitations from Criteria
  Corp and SHL are now recognised by their sending domains, a date the message states is carried with the move, and
  a confirmation for an application the tracker does not have asks whether to add it.
- **Outlook's reader is rebuilt in its own files, and stays closed.** It refuses to read a message until its page
  structure has been checked against real mail, so in this build it reads nothing whatever its switch says.
- **A saved job carries the page's own facts.** Save job (or Alt+Shift+U) now brings the closing date, salary,
  contract type and the like when the job page states them in its structured data.
- **The assessment coach, and a stop for live assessments.** On your click (the popup's Coach button), on a
  recognised practice test the coach shows the method for that kind of question. On a live or uncertain assessment
  the Companion stops and says why, and reads nothing after the stop.
- **Notices live in the popup and on the options page.** The store build asks for no notification permission; it
  adds `alarms` and `offscreen` for the daily read, and Civil Service Jobs joins the optional sites, asked for only
  when you switch it on.
- **A one-sentence store description** that says what the extension now does.

## 0.20.0

Tracking on more sites, from one switch.

- **Track my applications** is one switch in Options, with a switch under it for each site: LinkedIn, Indeed,
  Reed, Gmail and Outlook. Nothing is watched until you turn it on. The popup shows the state in one line
  ("Tracking: on" or "Tracking: off") with a link to the switches.
- **Indeed and Reed**: an Apply click on a job page adds the job to your tracker as Saved/Interested, with an Undo
  in the pop-up. The two sites are optional permissions, asked for only when you switch them on.
- **Inbox moves name the tracker's own stages.** An assessment invitation moves an application to Assessment
  Centre and a rejection to Declined. Earlier builds sent two names the site does not use, so those moves showed as
  made and never landed; a test now reads the names out of the source and refuses any the site would.
- **Save my answers automatically** has its own switch under the same card.
- A note under the switches says which pages have no reader yet (an application system's own confirmation page).

## 0.19.0

The first public build: capture, fill, the inbox reader with a verified-sender rule, the LinkedIn Apply observer,
and answers saved to the site.
