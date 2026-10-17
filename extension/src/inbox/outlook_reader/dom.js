// Small DOM helpers for the Outlook reader. No selector here ever starts from
// the document root except through the callers' own anchors, and nothing here
// clicks, types or dispatches anything: the reader only looks.

const SKIPPED_TAGS = new Set(["STYLE", "SCRIPT", "NOSCRIPT", "TEMPLATE", "HEAD", "TITLE"]);
// The inline styles mail senders use to hide pre-header text from the reader's
// eye; text the page does not show is not text the student read.
const HIDDEN_INLINE = /display\s*:\s*none|visibility\s*:\s*hidden|mso-hide\s*:\s*all/i;

// An upper bound on what one read walks, so a very large message cannot stall
// the page. Past either limit the text read so far is what the classifier gets.
const MAX_NODES = 60000;
const MAX_CHARS = 200000;

/** True when the element and every ancestor are displayed. */
export function ynOutlookShown(el) {
  const view = el.ownerDocument && el.ownerDocument.defaultView;
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
    if (n.hidden) return false;
    if (view && typeof view.getComputedStyle === "function") {
      const cs = view.getComputedStyle(n);
      if (cs.display === "none" || cs.visibility === "hidden") return false;
    }
  }
  return true;
}

/** The element's text on one line. */
export function ynOutlookLine(el) {
  return el ? String(el.textContent || "").replace(/\s+/g, " ").trim() : "";
}

/** The single match of `selector` under `root` that is not inside the message
 * body, or null when there is none or more than one. */
export function ynOutlookOnly(root, selector, bodySelector) {
  const found = Array.from(root.querySelectorAll(selector)).filter((el) => !el.closest(bodySelector));
  return found.length === 1 ? found[0] : null;
}

/** The text a student would read in the body: words only, hidden pre-header
 * text and style blocks left out, one space between nodes. Held in memory by
 * the caller and never stored or sent. */
export function ynOutlookBodyText(root) {
  const parts = [];
  let chars = 0;
  let nodes = 0;
  const walk = (node) => {
    if (chars >= MAX_CHARS || nodes++ >= MAX_NODES) return;
    if (node.nodeType === 3) {
      const t = node.nodeValue;
      if (t && t.trim()) {
        parts.push(t);
        chars += t.length;
      }
      return;
    }
    if (node.nodeType !== 1) return;
    if (SKIPPED_TAGS.has(String(node.tagName).toUpperCase())) return;
    if (node.hidden || HIDDEN_INLINE.test(node.getAttribute("style") || "")) return;
    for (let c = node.firstChild; c; c = c.nextSibling) walk(c);
  };
  walk(root);
  return parts.join(" ").replace(/\s+/g, " ").trim();
}
