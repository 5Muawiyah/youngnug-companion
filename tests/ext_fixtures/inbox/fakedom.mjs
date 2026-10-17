// tests/ext_fixtures/inbox/fakedom.mjs — a minimal, hand-rolled DOM stub for
// testing extension/inbox/gmail_reader.js without jsdom (not installed
// in every environment this suite runs in). It implements exactly the
// selector grammar gmail_reader.js's own selectors use — tag names, one or
// more `.class` segments, `[attr]`/`[attr=value]` segments, and a single
// space as the descendant combinator — nothing more. This is a TEST DOUBLE
// for the DOM, not a general selector engine; it is deliberately narrow so
// a selector this file cannot parse fails loudly (a thrown error) rather
// than silently matching nothing, which would make the reader tests pass
// for the wrong reason.
//
// Every querySelector/querySelectorAll call made anywhere in the tree
// during a test is recorded on `YN_FAKE_DOM_CALLS` (an array the test
// resets before each run), which is what proves the "never touches tr.zA"
// requirement: the test asserts the injected list-row node's id never
// appears among any call's RETURNED nodes, across the whole reader run.

export const YN_FAKE_DOM_CALLS = [];

class FakeElement {
  constructor(tag, attrs = {}, { text = "", visible = true } = {}) {
    this.tagName = tag.toUpperCase();
    this.attrs = { ...attrs };
    this.className = attrs.class || "";
    this.children = [];
    this.parent = null;
    this.textContent = text;
    this.offsetParent = visible ? {} : null; // null offsetParent == display:none
    this.id = attrs.id || "";
  }

  append(...kids) {
    for (const k of kids) {
      k.parent = this;
      this.children.push(k);
    }
    return this;
  }

  getAttribute(name) {
    return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
  }

  hasClass(cls) {
    return this.className.split(/\s+/).filter(Boolean).includes(cls);
  }

  *walk() {
    yield this;
    for (const c of this.children) yield* c.walk();
  }

  querySelectorAll(selector) {
    const matches = ynFakeDomMatch(this, selector);
    YN_FAKE_DOM_CALLS.push({ selector, on: this, results: matches });
    return matches;
  }

  querySelector(selector) {
    const r = this.querySelectorAll(selector);
    return r.length ? r[0] : null;
  }
}

// ─── the narrow selector grammar ────────────────────────────────────────
function ynParseCompound(compound) {
  // e.g. "h2.hP", ".gD[email]", 'tr.zA', '[role="alert"]'
  const m = compound.match(/^([a-zA-Z0-9]*)((?:\.[\w-]+)*)((?:\[[^\]]+\])*)$/);
  if (!m) throw new Error(`fakedom: cannot parse compound selector ${JSON.stringify(compound)}`);
  const [, tag, classesRaw, attrsRaw] = m;
  const classes = (classesRaw.match(/\.[\w-]+/g) || []).map((c) => c.slice(1));
  const attrs = (attrsRaw.match(/\[[^\]]+\]/g) || []).map((a) => {
    const inner = a.slice(1, -1);
    const eq = inner.indexOf("=");
    if (eq === -1) return { name: inner, value: null };
    const name = inner.slice(0, eq);
    const value = inner.slice(eq + 1).replace(/^["']|["']$/g, "");
    return { name, value };
  });
  return { tag: tag || null, classes, attrs };
}

function ynCompoundMatches(el, compound) {
  if (compound.tag && el.tagName !== compound.tag.toUpperCase()) return false;
  for (const c of compound.classes) if (!el.hasClass(c)) return false;
  for (const a of compound.attrs) {
    const v = el.getAttribute(a.name);
    if (v === null) return false;
    if (a.value !== null && v !== a.value) return false;
  }
  return true;
}

function ynFakeDomMatch(root, selector) {
  const compounds = selector.trim().split(/\s+/).map(ynParseCompound);
  // descendant combinator only: walk the whole subtree for the FIRST
  // compound, then for each match, walk ITS subtree for the next compound,
  // and so on.
  let candidates = Array.from(root.walk()).filter((el) => el !== root || compounds.length === 1);
  candidates = candidates.filter((el) => el !== root);
  let frontier = candidates.filter((el) => ynCompoundMatches(el, compounds[0]));
  for (let i = 1; i < compounds.length; i++) {
    const next = [];
    for (const f of frontier) {
      for (const el of f.walk()) {
        if (el !== f && ynCompoundMatches(el, compounds[i])) next.push(el);
      }
    }
    frontier = next;
  }
  return frontier;
}

export function ynFakeDocument(root) {
  root.querySelectorAll = FakeElement.prototype.querySelectorAll.bind(root);
  root.querySelector = FakeElement.prototype.querySelector.bind(root);
  root.walk = FakeElement.prototype.walk.bind(root);
  return root;
}

export { FakeElement };
