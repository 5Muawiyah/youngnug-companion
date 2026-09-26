# Release notes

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
