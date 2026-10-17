(() => {
  // extension/src/inbox/gmail_reader/index.js
  function ynGmailOpenMessageNode(doc) {
    const nodes = Array.from((doc || document).querySelectorAll("div[role=main] .gs")).filter(
      (n) => n.offsetParent !== null
    );
    return nodes.length ? nodes[nodes.length - 1] : null;
  }
  function ynGmailHasWarningBanner(doc) {
    const d = doc || document;
    if (d.querySelector(".hy")) return true;
    const alerts = d.querySelectorAll('[role="alert"]');
    return alerts.length > 1;
  }
  function ynGmailText(el) {
    return el ? el.textContent.replace(/\s+/g, " ").trim() : "";
  }
  function ynGmailReadSender(doc) {
    const d = doc || document;
    if (ynGmailHasWarningBanner(d)) return null;
    const msg = ynGmailOpenMessageNode(d);
    if (!msg) return null;
    const senderNode = msg.querySelector(".gD[email]");
    const dateNode = msg.querySelector(".g3[title]");
    const senderAddress = senderNode ? senderNode.getAttribute("email") || "" : "";
    if (!senderAddress) return null;
    return {
      provider: "gmail",
      node: msg,
      senderAddress,
      senderDomain: ynInboxDomainOf(senderAddress),
      senderName: senderNode ? senderNode.getAttribute("name") || "" : "",
      messageDate: dateNode ? dateNode.getAttribute("title") || "" : ""
    };
  }
  function ynGmailReadSubjectAndBody(doc, senderResult) {
    const d = doc || document;
    if (ynGmailHasWarningBanner(d)) return null;
    const current = ynGmailOpenMessageNode(d);
    if (!current || current !== (senderResult && senderResult.node)) return null;
    const bodyNode = current.querySelector(".a3s");
    const subjectNode = d.querySelector("h2.hP");
    return { subject: ynGmailText(subjectNode), body: ynGmailText(bodyNode) };
  }
  function ynGmailReadLinks(doc, senderResult) {
    const d = doc || document;
    if (ynGmailHasWarningBanner(d)) return [];
    const current = ynGmailOpenMessageNode(d);
    if (!current || current !== (senderResult && senderResult.node)) return [];
    const out = [];
    for (const a of current.querySelectorAll(".a3s a")) {
      const href = a.getAttribute("href") || "";
      if (/^https?:\/\//i.test(href)) out.push(href);
      if (out.length >= 60) break;
    }
    return out;
  }
  globalThis.ynGmailOpenMessageNode = ynGmailOpenMessageNode;
  globalThis.ynGmailReadLinks = ynGmailReadLinks;
  globalThis.ynGmailHasWarningBanner = ynGmailHasWarningBanner;
  globalThis.ynGmailReadSender = ynGmailReadSender;
  globalThis.ynGmailReadSubjectAndBody = ynGmailReadSubjectAndBody;
})();
if (typeof window !== "undefined") {
  window.ynGmailOpenMessageNode = globalThis.ynGmailOpenMessageNode;
  window.ynGmailHasWarningBanner = globalThis.ynGmailHasWarningBanner;
  window.ynGmailReadSender = globalThis.ynGmailReadSender;
  window.ynGmailReadSubjectAndBody = globalThis.ynGmailReadSubjectAndBody;
}
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    ynGmailOpenMessageNode: globalThis.ynGmailOpenMessageNode,
    ynGmailHasWarningBanner: globalThis.ynGmailHasWarningBanner,
    ynGmailReadSender: globalThis.ynGmailReadSender,
    ynGmailReadSubjectAndBody: globalThis.ynGmailReadSubjectAndBody,
  };
}
