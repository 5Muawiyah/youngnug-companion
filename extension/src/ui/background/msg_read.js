// background.js — the popup's and the options page's messages about the daily
// read's notices (read_notice.js). Three messages, each the only one of its kind:
//
//   YN_READ_NOTICES          answers {ok, notices}: the kept notices by id
//   YN_READ_NOTICE_SEEN      the notices were shown; the badge goes back to idle
//   YN_READ_UNDO {id}        takes back an "updated" notice's changes; answers
//                            {ok, text} with what the notice now says
import { ynReadNotices, ynReadNoticeUndo, ynReadNoticesSeen } from "./read_notice.js";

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
      return undefined;
  }
}

export { ynHandleReadMessages };
