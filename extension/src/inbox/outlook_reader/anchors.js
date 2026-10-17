// Where Outlook on the web (outlook.live.com, outlook.office.com and
// outlook.office365.com) keeps each fact of the message open in its reading
// pane, written down once so a change of markup is a change to this file.
//
// Every anchor is a role, an aria label, a data attribute or an id that the
// page's own accessibility wiring depends on. None is one of the short
// build-hashed class names (a letter-and-digit run such as the ones the page
// puts on its message rows), which change from one release to the next and are
// never read. They were taken from the opened-message structure of the
// personal site, with the text replaced, in October 2026:
//
//   div[role=main][aria-label="Reading Pane"]            the pane
//     #ConversationReadingPaneContainer                   its conversation
//       [data-itempart-id][data-rp-focused-item=true]     one message of it
//         > [aria-expanded=true]                          the expanded one
//         #MSG_<id>_SUBJECT   role=heading, labelled by the pane's subject
//         #MSG_<id>_FROM      role=heading: "Name <address>"
//         #MSG_<id>_TO        role=heading: the recipient (the student's own
//                             address, so never the sender)
//         #MSG_<id>_DATETIME  role=heading: "Wed 21/01/2026 05:41"
//         [role=document][aria-label="Message body"]      the body
//
// The message list is a separate region of the page. Nothing in this folder
// names it, and a test refuses a source file that does.

export const PANE_SELECTOR = '[role="main"][aria-label="Reading Pane"]';
export const CONVERSATION_SELECTOR = "#ConversationReadingPaneContainer";
export const MESSAGE_PART_SELECTOR = "[data-itempart-id]";
export const FOCUSED_ATTRIBUTE = "data-rp-focused-item";
export const SUBJECT_SELECTOR = '[id^="MSG_"][id$="_SUBJECT"]';
export const FROM_SELECTOR = '[id^="MSG_"][id$="_FROM"]';
export const DATE_SELECTOR = '[id^="MSG_"][id$="_DATETIME"]';
export const BODY_SELECTOR = '[role="document"][aria-label="Message body"]';

// The page keeps one empty live region for announcements; any other alert with
// words in it, and any message bar of a warning kind, stops the reader. The
// exact markup of the page's own junk and phishing banners was not in the
// mailbox the structure was taken from, so this errs towards stopping.
export const ALERT_SELECTOR = '[role="alert"]';
export const BANNER_SELECTOR = '[class*="MessageBar"]';
export const BANNER_WARNING = /warning|error|blocked|severe/i;

// A message in these folders is never acted on, whatever it says.
export const REFUSED_FOLDERS = Object.freeze(["junkemail", "deleteditems"]);

// An address as it appears in the sender line.
export const ADDRESS_PATTERN = /[A-Z0-9._%+'-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)+/i;
