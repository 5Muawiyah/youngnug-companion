// Text and label helpers for the Civil Service Jobs reader. A site's content
// bundle has no shared text helper, so the reader carries its own small copies.
// Everything here reads text and structure; nothing reads a form field's value.
// The text a field carries (a textarea's default text, a select's choices, an
// input's or a button's words) is the field's own, never the page's: every walk
// below goes round a field element wherever it sits, whether the walk meets it
// under a node, is handed it as the node, or finds it beside a section's heading.
// A region the student can type into (contenteditable) is a field too, and a list
// item that sits inside a field is no line of the page.

const BLOCK = new Set([
  "P", "DIV", "LI", "UL", "OL", "BR", "TR", "TD", "TH", "H1", "H2", "H3", "H4", "H5", "H6", "TABLE",
  "SECTION", "ARTICLE", "DT", "DD", "DL", "HEADER", "FOOTER", "MAIN", "ASIDE", "FORM", "FIELDSET",
  "LEGEND", "THEAD", "TBODY",
]);
const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "SVG", "IFRAME"]);
// The elements whose own text is a field's: what a textarea holds by default, the
// choices of a select (an option, a group of options), an output's result, an
// input, and a button's caption.
const FIELD_TAGS = new Set(["TEXTAREA", "SELECT", "OPTION", "OPTGROUP", "INPUT", "OUTPUT", "BUTTON"]);
const BLOCK_SELECTOR = "p, div, li, ul, ol, table, tr, dl, h1, h2, h3, h4, h5, h6, section, article, form";

/** True for a region the student can type into: contenteditable present and not
 * "false" (a role=textbox region is one only when it is contenteditable). */
const isEditable = (n) =>
  n.hasAttribute("contenteditable") && String(n.getAttribute("contenteditable")).trim().toLowerCase() !== "false";
// The same fields as a selector, for an element that sits inside one.
const FIELD_SELECTOR =
  'textarea, select, option, optgroup, input, output, button, [contenteditable]:not([contenteditable="false"])';

/** True for a form field, an element that only carries a field's text, or a region
 * the student can type into: the one test every walk in this file makes before it
 * reads anything. */
const isField = (n) => !!n && n.nodeType === 1 && (FIELD_TAGS.has(n.tagName.toUpperCase()) || isEditable(n));

/** Collapse every run of white space (including non-breaking spaces) to one space. */
export function tidy(value) {
  return String(value == null ? "" : value).replace(/[ ​\s]+/g, " ").trim();
}

/** The words under `node`, a field element left out wherever it sits: below the
 * node, or the node itself. The one exception is the caption of a control, a
 * button in it or the control itself (see captionOf). */
function wordsOf(node, asControl) {
  const out = [];
  (function walk(n) {
    if (n.nodeType === 3) {
      out.push(n.nodeValue);
      return;
    }
    if (n.nodeType !== 1) return;
    const tag = n.tagName.toUpperCase();
    const caption = asControl && tag === "BUTTON";
    if (SKIP.has(tag) || (isField(n) && !caption)) return;
    if (n.hasAttribute("hidden") || n.getAttribute("aria-hidden") === "true") return;
    const block = BLOCK.has(tag);
    if (block) out.push(" ");
    for (const child of n.childNodes) walk(child);
    if (block) out.push(" ");
  })(node);
  return tidy(out.join(""));
}

/** The visible text of a node: scripts, styles, hidden parts and the text of
 * form fields left out, the words of neighbouring blocks kept apart. */
export function textOf(node) {
  return node ? wordsOf(node, false) : "";
}

/** What a control shows: the words of a link or a button, a button inside a link
 * included. A button's caption names the control (it is read to tell which control
 * a click landed on, and goes nowhere); every other field below the control is
 * left out, as textOf leaves it out. */
export function captionOf(control) {
  return control ? wordsOf(control, true) : "";
}

/** A label as a key: lower case, one space, curly quotes straightened, no trailing colon. */
export function labelKey(text) {
  return tidy(text)
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/\s*[:：]\s*$/, "")
    .replace(/\s+/g, " ");
}

/** The lines inside an element: its list items, else its line breaks and
 * paragraphs, else its whole text as one line. A field has no lines of its own. */
export function listLines(el) {
  if (isField(el)) return [];
  const items = Array.from(el.querySelectorAll("li"))
    .filter((li) => !li.querySelector("li") && !(li.parentElement && li.parentElement.closest(FIELD_SELECTOR)))
    .map(textOf)
    .filter(Boolean);
  if (items.length) return items;
  const parts = [[]];
  (function walk(n) {
    for (const c of n.childNodes) {
      if (c.nodeType === 1 && isField(c)) continue;
      if (c.nodeType === 1 && c.tagName.toUpperCase() === "BR") parts.push([]);
      else if (c.nodeType === 1 && /^(P|DIV)$/i.test(c.tagName)) {
        parts.push([]);
        walk(c);
        parts.push([]);
      } else parts[parts.length - 1].push(c.nodeType === 1 ? textOf(c) : c.nodeValue);
    }
  })(el);
  return parts.map((p) => tidy(p.join(" "))).filter(Boolean);
}

const LABEL_TAGS = "th, td, dt, li, p, div, span, strong, b, label, h2, h3, h4, h5, h6, summary, legend";

/** Every wanted label the page states, with its value: {value, lines}, keyed by
 * the label. Three layouts are read: a table row (label cell, value cell), a
 * definition list (dt, dd), and a label element followed by its value element,
 * or "Label: value" in one element. The first statement of a label wins. A
 * label with no value is absent. */
export function collectLabelled(root, wanted) {
  const found = new Map();
  const put = (key, valueEl, valueText) => {
    if (found.has(key)) return;
    const value = valueEl ? textOf(valueEl) : tidy(valueText);
    if (!value) return;
    found.set(key, { value, lines: valueEl ? listLines(valueEl) : [value] });
  };
  for (const tr of root.querySelectorAll("tr")) {
    const cells = Array.from(tr.children).filter((c) => /^(TH|TD)$/i.test(c.tagName));
    if (cells.length < 2) continue;
    const key = labelKey(textOf(cells[0]));
    if (wanted.has(key)) put(key, cells[1]);
  }
  for (const dt of root.querySelectorAll("dt")) {
    const key = labelKey(textOf(dt));
    if (!wanted.has(key)) continue;
    let n = dt.nextElementSibling;
    while (n && !/^(DD|DT)$/i.test(n.tagName)) n = n.nextElementSibling;
    if (n && n.tagName.toUpperCase() === "DD") put(key, n);
  }
  for (const el of root.querySelectorAll(LABEL_TAGS)) {
    const text = textOf(el);
    if (!text || text.length > 600) continue;
    const key = labelKey(text);
    if (wanted.has(key)) {
      const next = el.nextElementSibling;
      if (next && !wanted.has(labelKey(textOf(next)))) put(key, next);
      continue;
    }
    const m = /^([^:]{2,40}):\s*(\S.*)$/.exec(text);
    if (m && wanted.has(labelKey(m[1])) && !el.querySelector(BLOCK_SELECTOR)) put(labelKey(m[1]), null, m[2]);
  }
  return found;
}

/** The section under the first heading (h2 to h6) whose text is one of `keys`:
 * {text, lines}, everything up to the next heading of the same or a higher
 * rank. A field sitting under the heading adds nothing to it. Null when there is
 * no such heading or nothing under it. */
export function sectionOf(root, keys) {
  const head = Array.from(root.querySelectorAll("h2, h3, h4, h5, h6")).find((h) => keys.has(labelKey(captionOf(h))));
  if (!head) return null;
  const rank = Number(head.tagName.slice(1));
  const nodes = [];
  for (let n = head.nextElementSibling; n; n = n.nextElementSibling) {
    if (/^H[1-6]$/i.test(n.tagName) && Number(n.tagName.slice(1)) <= rank) break;
    nodes.push(n);
  }
  const lines = nodes.flatMap((n) => listLines(n));
  if (!lines.length) return null;
  return { heading: captionOf(head), text: lines.join("\n"), lines };
}
