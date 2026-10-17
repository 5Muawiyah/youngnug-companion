// Small text helpers for the LinkedIn readers. Every reader here works on the
// document it is handed (a live page, a tab the daily read opened, or a parsed
// copy), never on a global, and answers only what the page states.

/** One line of visible text: whitespace collapsed, trimmed. */
export function oneLine(node) {
  return node ? String(node.textContent || "").replace(/\s+/g, " ").trim() : "";
}

const BLOCKS = new Set(["P", "DIV", "UL", "OL", "LI", "SECTION", "H1", "H2", "H3", "H4", "BR", "TR"]);

/** The text of a node with its paragraph and list breaks kept, which a plain
 * textContent loses. A button inside the node (the "more" control of a
 * collapsed description) and anything hidden from assistive technology as a
 * control is left out. */
export function blockText(root) {
  const out = [];
  const walk = (node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) {
        out.push(child.nodeValue);
      } else if (child.nodeType === 1) {
        const tag = child.tagName;
        if (tag === "SCRIPT" || tag === "STYLE" || tag === "SVG" || tag === "BUTTON") continue;
        if (tag === "BR") {
          out.push("\n");
          continue;
        }
        const block = BLOCKS.has(tag);
        if (tag === "LI") out.push("\n- ");
        else if (block) out.push("\n");
        walk(child);
        if (block) out.push("\n");
      }
    }
  };
  walk(root);
  return out
    .join("")
    .replace(/[ \t ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** The job id in a LinkedIn address: the digits after /jobs/view/ in the path,
 * else the currentJobId of a results page. Never anything else. */
export function jobIdFromUrl(href) {
  let url;
  try {
    url = new URL(String(href));
  } catch {
    return "";
  }
  if (!/(^|\.)linkedin\.com$/.test(url.hostname)) return "";
  const view = /^\/jobs\/view\/(?:[^/]*-)?(\d{5,20})(?:\/|$)/.exec(url.pathname);
  if (view) return view[1];
  const current = url.searchParams.get("currentJobId");
  return current && /^\d{5,20}$/.test(current) ? current : "";
}

/** The canonical address of an advert, with no query and no tracking. */
export function canonicalJobUrl(id) {
  return "https://www.linkedin.com/jobs/view/" + id + "/";
}
