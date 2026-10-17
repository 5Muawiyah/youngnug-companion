// ui/assessment_coach/dom.js — one tiny element-builder every sibling file
// in this folder uses instead of repeating createElement/className/
// textContent/setAttribute four lines at a time. No styling decisions live
// here: colour and layout choices stay in the files that call it, so this
// stays a plain DOM helper, not a second theme.

/**
 * mk(tag, opts) -> a new element. opts.cls sets className, opts.text sets
 * textContent (never innerHTML — pasted student text and API strings are
 * never parsed as markup anywhere in this folder), opts.attrs sets each
 * attribute via setAttribute (so aria-* and boolean-looking values such as
 * "false" for aria-expanded are written correctly).
 */
export function mk(tag, opts) {
  const node = document.createElement(tag);
  if (opts) {
    if (opts.cls) node.className = opts.cls;
    if (opts.text !== undefined) node.textContent = opts.text;
    if (opts.attrs) {
      for (const key of Object.keys(opts.attrs)) {
        node.setAttribute(key, opts.attrs[key]);
      }
    }
  }
  return node;
}
