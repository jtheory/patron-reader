// Proofreading: hold a word to select it, choose Fix, and edit the sentence
// where it sits. Changes show as crossed-out and coloured text, and go into
// the chapter's comment draft as "original → corrected" lines.
//
// Selection is our own (on touch screens): Chrome's menu can't be extended,
// and it brings its own search panel. All places are offsets into the
// chapter's original text, by paragraph, so marks never shift them.
//
// A fix is { b, s, e, old, now }: paragraph, start, end, and that sentence
// before and after.

// ---------------------------------------------------------------- comparing text

const TOKENS = /\s+|[\p{L}\p{N}]+(?:[’'-][\p{L}\p{N}]+)*|[^\s\p{L}\p{N}]/gu;
const plain = (t) => t.replace(/\s/g, " "); // non-breaking spaces and line breaks count as spaces

// Word by word: runs of { same } or { d: removed, i: added }.
export function diff(old, now) {
  const a = old.match(TOKENS) || [];
  const b = now.match(TOKENS) || [];
  const eq = (i, j) => plain(a[i]) === plain(b[j]);
  const len = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--) len[i][j] = eq(i, j) ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1]);
  const runs = [];
  const add = (k, t) => {
    let r = runs.at(-1);
    if (k === "same") {
      if (r?.same !== undefined) r.same += t;
      else runs.push({ same: t });
    } else {
      if (!r || r.same !== undefined) runs.push((r = { d: "", i: "" }));
      r[k] += t;
    }
  };
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && eq(i, j)) {
      add("same", a[i]);
      i++;
      j++;
    } else if (j >= b.length || (i < a.length && len[i + 1][j] >= len[i][j + 1])) add("d", a[i++]);
    else add("i", b[j++]);
  }
  // Two replacements with only a space between them read better as one.
  for (let k = 1; k < runs.length - 1; k++) {
    const [p, r, q] = [runs[k - 1], runs[k], runs[k + 1]];
    if (r.same === undefined || r.same.trim() || !(p.d && p.i && q.d && q.i)) continue;
    runs.splice(k - 1, 3, { d: p.d + r.same + q.d, i: p.i + r.same + q.i });
    k--;
  }
  return runs;
}

// A fix's separate changes: { b, s, e, i }, text s–e replaced by i.
function changesOf(f) {
  const out = [];
  let at = f.s;
  for (const r of diff(f.old, f.now)) {
    if (r.same === undefined) out.push({ b: f.b, s: at, e: at + r.d.length, i: r.i });
    at += (r.same ?? r.d).length;
  }
  return out;
}
function applied(text, s, e, changes) {
  let out = "";
  let at = s;
  for (const c of changes) {
    out += text.slice(at, c.s) + c.i;
    at = c.e;
  }
  return out + text.slice(at, e);
}
const touches = (p, q) => p.b === q.b && p.s <= q.e && p.e >= q.s;

// ---------------------------------------------------------------- sentences

const LANG = "en";
const segments = (t, granularity) => new Intl.Segmenter(LANG, { granularity }).segment(t);

// “How many?” he asked is one sentence, and "Mr." doesn't end one.
export function sentencesOf(t) {
  const out = [];
  for (const x of segments(t, "sentence")) {
    const p = out.at(-1);
    const e = x.index + x.segment.length;
    if (p && (/^\p{Ll}/u.test(x.segment) || /(^|[\s“"(])(Mr|Mrs|Ms|Dr|St|Prof|Capt|Lt|Sgt)\.\s*$/.test(t.slice(p.s, p.e)))) p.e = e;
    else out.push({ s: x.index, e });
  }
  return out
    .map(({ s, e }) => {
      const raw = t.slice(s, e);
      return { s: s + raw.length - raw.trimStart().length, e: s + raw.trimEnd().length };
    })
    .filter((x) => x.e > x.s);
}

// ---------------------------------------------------------------- the comment's lines

const HEADING = "TYFTC! Proofreading notes:";
const NEAR = /^(\s*\S+){0,3}\s*$/; // changes this close share a line

// One line per change (or few, close together), in chapter order. The left
// side is exactly what the chapter says, with enough words around the change
// for the author to find it by searching. texts: the chapter's paragraphs.
export function notesFor(fixes, texts) {
  const all = texts.join("\n");
  const unique = (t) => all.indexOf(t) === all.lastIndexOf(t);
  const groups = [];
  for (const c of fixes.flatMap(changesOf).sort((p, q) => p.b - q.b || p.s - q.s)) {
    const g = groups.at(-1);
    if (g?.b === c.b && NEAR.test(texts[c.b].slice(g.e, c.s))) {
      g.e = c.e;
      g.changes.push(c);
    } else groups.push({ b: c.b, s: c.s, e: c.e, changes: [c] });
  }
  return groups.map((g) => {
    const t = texts[g.b];
    const around = sentencesOf(t);
    const from = Math.min(g.s, (around.findLast((x) => x.s <= g.s) || around[0]).s);
    const last = Math.max(0, around.findIndex((x) => x.e >= g.e));
    // Its closing punctuation changed: show what follows, too.
    const joins = g.e >= around[last].e && g.changes.at(-1).e > g.changes.at(-1).s && !/[\p{L}\p{N}]/u.test(t[g.e - 1]);
    const to = Math.max(g.e, (joins && around[last + 1] ? around[last + 1] : around[last]).e);
    let s;
    let e;
    for (let n = 2; n <= 12; n++) {
      const before = t.slice(from, g.s);
      const after = t.slice(g.e, to);
      // A word the change is attached to counts as one of them.
      const l = n - /[\p{L}\p{N}]\S*$/u.test(before);
      const r = n - /^\S*[\p{L}\p{N}]/u.test(after);
      s = g.s - before.match(new RegExp(`(?:\\S+\\s+){0,${l}}\\S*$`))[0].length;
      const tail = after.match(new RegExp(`^\\S*(?:\\s+\\S+){0,${r}}`))[0];
      e = g.e + tail.replace(/[^\p{L}\p{N}]+$/u, "").length;
      if (unique(t.slice(s, e)) || (s === from && tail === after)) break;
    }
    const tidy = (x) => x.replace(/\s+/g, " ").trim();
    const left = tidy(t.slice(s, e));
    return { b: g.b, s: g.s, e: g.e, left, text: `${left} → ${tidy(applied(t, s, e, g.changes))}` };
  });
}

// A note's line in the draft, even if its wording was changed there.
function lineOf(lines, note) {
  const i = lines.findIndex((l) => l.includes(note.text));
  return i >= 0 ? i : lines.findIndex((l) => l.includes(note.left + " →"));
}
export const notesIn = (draft, notes) => notes.filter((n) => lineOf(draft.split("\n"), n) >= 0);

// Bring the draft up to date with the fixes, touching only the lines whose
// fix changed: everything else in it (comments, reworded notes, a deleted
// line) is the reader's.
export function updateDraft(draft, was, now) {
  const added = now.filter((n) => !was.some((w) => w.text === n.text));
  let removed = was.filter((w) => !now.some((n) => n.text === w.text));
  if (!added.length && !removed.length) return draft;
  const lines = draft.split("\n");
  for (const n of added) {
    const olds = removed.filter((w) => touches(w, n));
    removed = removed.filter((w) => !olds.includes(w));
    let done = false;
    for (const w of olds) {
      const i = lineOf(lines, w);
      if (i < 0) continue;
      if (done) lines.splice(i, 1);
      else lines[i] = lines[i].includes(w.text) ? lines[i].replace(w.text, () => n.text) : "• " + n.text;
      done = true;
    }
    if (done) continue;
    // In chapter order: before the next note, else after the last one (and
    // anything written under it).
    const k = now.indexOf(n);
    const next = now.slice(k + 1).map((x) => lineOf(lines, x)).find((i) => i >= 0);
    let at = next ?? now.slice(0, k).map((x) => lineOf(lines, x)).findLast((i) => i >= 0) ?? lines.findIndex((l) => l.includes(HEADING));
    if (at < 0) {
      while (lines.length && !lines.at(-1).trim()) lines.pop();
      if (lines.length) lines.push("");
      at = lines.push(HEADING) - 1;
    }
    if (next === undefined) do at++; while (lines[at]?.trim());
    lines.splice(at, 0, "• " + n.text);
  }
  for (const w of removed) {
    const i = lineOf(lines, w);
    if (i >= 0) lines.splice(i, 1);
  }
  // The last note gone: so is its heading.
  if (removed.length) {
    const i = lines.findIndex((l) => l.trim() === HEADING);
    if (i >= 0 && !lines.slice(i + 1).join("").trim()) lines.splice(i);
  }
  return lines.join("\n").replace(/^\s+$|\n+$/, "");
}

// After posting: the fixes that weren't in the comment.
export function unposted(fixes, posted) {
  return fixes
    .map((f) => {
      const left = changesOf(f).filter((c) => !posted.some((n) => touches(n, c)));
      return { ...f, now: applied(f.old, 0, f.old.length, left.map((c) => ({ ...c, s: c.s - f.s, e: c.e - f.s }))) };
    })
    .filter((f) => f.now !== f.old);
}

// ---------------------------------------------------------------- in the chapter

const PARTS = "p, h2, h3, h4, li, td, th, blockquote, pre, figcaption, div";
const icon = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const byPlace = (p, q) => p.b - q.b || p.s - q.s;
const cmp = (p, q) => p.b - q.b || p.o - q.o;
const idOf = (f) => f.b + ":" + f.s;
const clean = (fixes) => fixes.filter((f) => f.now !== f.old);
const touch = matchMedia_("(pointer: coarse)");
function matchMedia_(q) {
  return typeof matchMedia === "function" ? matchMedia(q) : { matches: false }; // Node, in tests
}

// top(): height of the top bar. onMenu(): our menu is coming up. onEdit(): a
// sentence is about to be edited. onError(text).
export function proofreader({ top, onMenu, onEdit, onError }) {
  const el = (tag, props, ...kids) => {
    const x = Object.assign(document.createElement(tag), props);
    x.append(...kids);
    return x;
  };
  const btn = (label, onclick, svg) => {
    const b = el("button", { type: "button", onclick });
    if (svg) {
      b.innerHTML = svg;
      b.setAttribute("aria-label", label);
    } else b.textContent = label;
    return b;
  };
  const look = el("a", { target: "_blank", rel: "noopener noreferrer" });
  const items = {
    fix: btn("Fix", () => open(sel.a.b, sel.a.o, sel.z.o)),
    copy: btn("Copy", copy),
    look,
    done: btn("Done", done, icon("M5 12.5l4.5 4.5L19 7.5")),
    cancel: btn("Cancel", cancel, icon("M6 6l12 12M18 6L6 18")),
    edit: btn("Edit", editPicked),
    undo: btn("Undo", undoPicked),
  };
  const menu = el("div", { className: "pf-menu", hidden: true }, ...Object.values(items));
  menu.setAttribute("role", "toolbar");
  const grips = [0, 1].map((i) => el("div", { className: "pf-grip pf-grip-" + i, hidden: true }));
  document.body.append(...grips, menu);

  let body = null; // the chapter's .body, while one is open
  let blocks = [];
  let texts = []; // each paragraph's original text
  let info = new Map(); // paragraph -> its original HTML, places to stop, sentences
  let laid = new Map(); // paragraph -> its lines on the page
  let fixes = [];
  let lost = []; // fixes whose sentence is no longer in the chapter: kept, not shown
  let onChange = null;
  let sel = null; // { a, z }: two places, each { b, o }
  let editing = null; // { f, el, before }
  let picked = null; // { f, k }: the change that was tapped
  let quiet = 0; // ignore the click that ends a hold or a drag

  // ---- original text <-> page. Crossed-out words count, new ones don't.
  function detail(b) {
    if (!info.has(b)) {
      const units = [];
      for (const w of segments(texts[b], "word")) {
        let at = w.index;
        // Words are whole; everything between goes character by character.
        if (w.isWordLike) units.push({ s: at, e: at + w.segment.length, word: true });
        else for (const c of w.segment) units.push({ s: at, e: (at += c.length) });
      }
      info.set(b, { html: blocks[b].innerHTML, units, sentences: sentencesOf(texts[b]) });
    }
    return info.get(b);
  }
  function nodes(b) {
    const w = document.createTreeWalker(blocks[b], NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, (n) =>
      n.nodeType === 3 ? NodeFilter.FILTER_ACCEPT : n.matches("ins, .pf-edit") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP);
    const out = [];
    while (w.nextNode()) out.push(w.currentNode);
    return out;
  }
  function pointIn(ns, off, end) {
    for (const n of ns) {
      if (off < n.length || (end && off === n.length)) return [n, off];
      off -= n.length;
    }
    const last = ns.at(-1);
    return [last, last.length];
  }
  function range(b, s, b2, e) {
    const r = document.createRange();
    r.setStart(...pointIn(nodes(b), s));
    r.setEnd(...pointIn(nodes(b2), e, true));
    return r;
  }
  const selRange = () => range(sel.a.b, sel.a.o, sel.z.b, sel.z.o);
  const rectsOf = (r) => [...r.getClientRects()].filter((q) => q.width);
  function paint(name, ranges) {
    if (typeof Highlight === "undefined" || !CSS.highlights) return;
    if (ranges.length) CSS.highlights.set(name, new Highlight(...ranges));
    else CSS.highlights.delete(name);
  }

  // ---- the place under a finger
  function lines(b) {
    if (laid.has(b)) return laid.get(b);
    const out = [];
    for (const u of detail(b).units)
      for (const r of range(b, u.s, b, u.e).getClientRects()) {
        if (!r.width) continue;
        const mid = (r.top + r.bottom) / 2 + scrollY;
        let l = out.find((x) => Math.abs(x.mid - mid) < r.height / 2);
        if (!l) out.push((l = { mid, boxes: [], edges: [] }));
        l.boxes.push({ u, l: r.left, r: r.right });
      }
    for (const l of out) {
      l.boxes.sort((p, q) => p.l - q.l);
      // Edges with no word between them (around a comma, a space) are only
      // a few pixels apart: spread them, so a finger can choose.
      let group = [];
      const put = (o, x) => group.at(-1)?.o === o || group.push({ o, x });
      const close = () => {
        if (!group.length) return;
        const xs = [group[0].x];
        for (let i = 1; i < group.length; i++) xs.push(xs[i - 1] + Math.max(14, group[i].x - group[i - 1].x));
        const shift = (group[0].x + group.at(-1).x - xs[0] - xs.at(-1)) / 2;
        group.forEach((g, i) => l.edges.push({ o: g.o, x: xs[i] + shift }));
        group = [];
      };
      for (const q of l.boxes) {
        put(q.u.s, q.l);
        if (q.u.word) close();
        put(q.u.e, q.r);
      }
      close();
    }
    laid.set(b, out);
    return out;
  }
  const nearest = (xs, far) => xs.reduce((p, q) => (far(q) < far(p) ? q : p));
  function lineAt(y) {
    let b = 0;
    let best = Infinity;
    blocks.forEach((x, i) => {
      const r = x.getBoundingClientRect();
      const d = Math.max(r.top - y, y - r.bottom, 0);
      if (d < best) [best, b] = [d, i];
    });
    const ls = lines(b);
    return ls.length ? { b, l: nearest(ls, (l) => Math.abs(l.mid - y - scrollY)) } : null;
  }
  function edgeAt(x, y) {
    const at = lineAt(y);
    return at && { b: at.b, o: nearest(at.l.edges, (e) => Math.abs(e.x - x)).o };
  }
  function wordAt(x, y) {
    const at = lineAt(y);
    const words = at?.l.boxes.filter((q) => q.u.word);
    if (!words?.length) return null;
    const { u } = nearest(words, (q) => Math.max(q.l - x, x - q.r, 0));
    return { a: { b: at.b, o: u.s }, z: { b: at.b, o: u.e } };
  }

  // ---- drawing fixes into the text
  function strike(b, s, e) {
    const out = [];
    let at = 0;
    for (const n of nodes(b)) {
      const len = n.length;
      const from = Math.max(s - at, 0);
      const to = Math.min(e - at, len);
      at += len;
      if (from >= to) continue;
      const t = from ? n.splitText(from) : n;
      if (to - from < t.length) t.splitText(to - from);
      const d = document.createElement("del");
      t.replaceWith(d);
      d.append(t);
      out.push(d);
    }
    return out;
  }
  function draw(b) {
    const { html } = detail(b);
    blocks[b].innerHTML = html;
    laid.clear();
    fixes.forEach((f) => {
      if (f.b !== b || editing?.f === f) return;
      let at = f.s;
      diff(f.old, f.now).forEach((r, k) => {
        if (r.same !== undefined) return void (at += r.same.length);
        const made = strike(b, at, at + r.d.length);
        at += r.d.length;
        if (r.i) {
          const n = el("ins", { textContent: r.i });
          if (made.length) made.at(-1).after(n);
          else if (at === 0) blocks[b].prepend(n);
          else {
            const [t, o] = pointIn(nodes(b), at, true);
            if (o < t.length) t.splitText(o);
            t.after(n);
          }
          made.push(n);
        }
        for (const x of made) Object.assign(x.dataset, { fix: idOf(f), k });
      });
    });
    const f = editing?.f;
    if (f?.b !== b) return null;
    const span = el("span", { className: "pf-edit" });
    const r = range(b, f.s, b, f.e);
    const was = r.extractContents();
    if (f.now === f.old) span.append(was); // keeps its italics while editing
    else span.textContent = f.now;
    r.insertNode(span);
    return span;
  }

  // ---- the menu, and the selection's handles
  const viewH = () => visualViewport?.height || innerHeight;
  function showMenu(names, first, last) {
    menu.hidden = !names;
    if (!names) return;
    for (const [k, x] of Object.entries(items)) x.hidden = !names.includes(k);
    const mh = menu.offsetHeight;
    const wide = document.documentElement.clientWidth;
    let y = first.top - mh - 10;
    if (y < top() + 8) y = last.bottom + (sel ? 34 : 12);
    if (y + mh > viewH() - 8) y = viewH() / 2;
    const mid = (first.left + (first.top === last.top ? last.right : first.right)) / 2;
    menu.style.top = y + scrollY + "px";
    menu.style.left = Math.max(8, Math.min(wide - menu.offsetWidth - 8, mid - menu.offsetWidth / 2)) + "px";
  }
  function selected() {
    const out = [];
    for (let b = sel.a.b; b <= sel.z.b; b++) out.push(texts[b].slice(b === sel.a.b ? sel.a.o : 0, b === sel.z.b ? sel.z.o : undefined));
    return out.join("\n");
  }
  function show(withMenu = true) {
    const rs = rectsOf(selRange());
    if (!rs.length) return;
    const [first, last] = [rs[0], rs.at(-1)];
    paint("pf-sel", [selRange()]);
    [[first.left, first.bottom], [last.right, last.bottom]].forEach(([x, y], i) => {
      grips[i].hidden = false;
      grips[i].style.left = x + scrollX + "px";
      grips[i].style.top = y + scrollY + "px";
    });
    if (!withMenu) return showMenu(null);
    const { a, z } = sel;
    const oneWord = a.b === z.b && detail(a.b).units.some((u) => u.word && u.s === a.o && u.e === z.o);
    look.textContent = oneWord ? "Define" : "Search";
    look.href = "https://www.google.com/search?q=" + encodeURIComponent((oneWord ? "define " : "") + selected());
    onMenu?.();
    showMenu([a.b === z.b && around(a.b, a.o, z.o) && "fix", "copy", "look"], first, last);
  }
  function clear() {
    sel = picked = null;
    paint("pf-sel", []);
    menu.hidden = grips[0].hidden = grips[1].hidden = true;
    getSelection().removeAllRanges();
  }
  async function copy() {
    const t = selected();
    clear();
    try {
      await navigator.clipboard.writeText(t);
    } catch {
      onError("Couldn't copy.");
    }
  }

  // ---- editing
  // What Fix opens: the sentence around the selection. If the selection takes
  // in its closing punctuation, or runs past it, the next one comes too, so a
  // stray full stop or quote between them can be put right. Longer: null.
  function around(b, s, e) {
    const xs = detail(b).sentences;
    const i = Math.max(0, xs.findLastIndex((x) => x.s <= s));
    let j = xs.findIndex((x) => x.e >= e);
    if (j < 0) j = xs.length - 1;
    if (i === j && e >= xs[j].e && j + 1 < xs.length && !/[\p{L}\p{N}]/u.test(texts[b][e - 1])) j++;
    return j - i > 1 ? null : { s: xs[i].s, e: xs[j].e };
  }
  // Two sentences opened together are kept as two fixes again, unless a
  // change joins them.
  function split(f) {
    const xs = detail(f.b).sentences.filter((x) => x.s >= f.s && x.e <= f.e);
    const out = [];
    let rest = f;
    for (let k = 0; k < xs.length - 1; k++) {
      const p = xs[k].e - rest.s;
      const q = xs[k + 1].s - rest.s;
      let o = 0;
      let n = 0;
      for (const r of diff(rest.old, rest.now)) {
        const d = (r.same ?? r.d).length;
        if (r.same !== undefined && q > p && o <= p && o + d >= q) {
          const m = n + p - o;
          out.push({ ...rest, e: rest.s + p, old: rest.old.slice(0, p), now: rest.now.slice(0, m) });
          rest = { ...rest, s: rest.s + q, old: rest.old.slice(q), now: rest.now.slice(m + q - p) };
          break;
        }
        o += d;
        n += (r.same ?? r.i).length;
      }
    }
    return [...out, rest];
  }
  // A place in the original sentence -> the same place in its corrected text.
  function moved(f, o, end) {
    let p = 0;
    let q = 0;
    for (const r of diff(f.old, f.now)) {
      const d = (r.same ?? r.d).length;
      const i = (r.same ?? r.i).length;
      if (r.same !== undefined && (o < p + d || (end && o === p + d))) return q + o - p;
      if (r.same === undefined && o < p + d) return end ? q + i : q;
      p += d;
      q += i;
    }
    return q;
  }
  function open(b, s, e) {
    const before = JSON.stringify(fixes);
    const x = around(b, s, e);
    // Carry on from fixes already made there.
    let hit = [];
    for (let n = -1; n !== hit.length; ) {
      n = hit.length;
      hit = fixes.filter((f) => f.b === b && f.s < x.e && f.e > x.s);
      for (const f of hit) {
        x.s = Math.min(x.s, f.s);
        x.e = Math.max(x.e, f.e);
      }
    }
    const f = { b, ...x, old: texts[b].slice(x.s, x.e), now: applied(texts[b], x.s, x.e, hit.map((g) => ({ s: g.s, e: g.e, i: g.now }))) };
    fixes = [...fixes.filter((g) => !hit.includes(g)), f].sort(byPlace);
    const from = moved(f, Math.max(s, x.s) - x.s);
    const to = moved(f, Math.min(e, x.e) - x.s, true);
    clear();
    onEdit?.();
    edit(f, from, to, before);
  }
  function edit(f, from, to, before) {
    editing = { f, before, tall: viewH() };
    body.closest(".reader").classList.add("pf-editing");
    const box = (editing.el = draw(f.b));
    box.contentEditable = "plaintext-only";
    if (box.contentEditable !== "plaintext-only") box.contentEditable = "true";
    for (const [k, v] of Object.entries({ role: "textbox", "aria-label": "Sentence", enterkeyhint: "done", autocapitalize: "off", spellcheck: "true" })) box.setAttribute(k, v);
    box.focus({ preventScroll: true });
    const ns = tint();
    const r = document.createRange();
    r.setStart(...pointIn(ns, from, from === to));
    r.setEnd(...pointIn(ns, to, true));
    getSelection().removeAllRanges();
    getSelection().addRange(r);
    box.addEventListener("input", () => {
      const t = box.textContent.replace(/\n/g, " ");
      f.now = plain(t) === plain(f.old) ? f.old : t;
      onChange(result(), false); // saved as you type: the app may be closed any time
      tint();
      reveal();
    });
    box.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      if (e.key === "Enter") {
        e.preventDefault();
        done();
      } else if (e.key === "Escape") {
        e.stopPropagation();
        cancel();
      }
    });
    box.addEventListener("beforeinput", (e) => {
      if (e.inputType !== "insertParagraph" && e.inputType !== "insertLineBreak") return;
      e.preventDefault();
      setTimeout(done);
    });
    reveal();
  }
  // Colour the new words as they're typed. Only a highlight: changing the page
  // here would interrupt the keyboard's autocorrect, so removed words show,
  // crossed out, once you're done.
  function tint() {
    const w = document.createTreeWalker(editing.el, NodeFilter.SHOW_TEXT);
    const ns = [];
    while (w.nextNode()) ns.push(w.currentNode);
    if (!ns.length) {
      paint("pf-new", []);
      ns.push(editing.el.appendChild(document.createTextNode("")));
      return ns;
    }
    const out = [];
    let o = 0;
    for (const r of diff(editing.f.old, editing.el.textContent)) {
      const len = (r.same ?? r.i).length;
      if (r.i) {
        const q = document.createRange();
        q.setStart(...pointIn(ns, o));
        q.setEnd(...pointIn(ns, o + len, true));
        out.push(q);
      }
      o += len;
    }
    paint("pf-new", out);
    return ns;
  }
  // Keep the sentence above the keyboard: at first by guessing that it takes
  // the lower half or so of the screen, then by its real height.
  function reveal() {
    if (!editing) return;
    const all = editing.el.getBoundingClientRect();
    const g = getSelection();
    const r = (g.rangeCount && [...g.getRangeAt(0).getClientRects()].at(-1)) || all;
    showMenu(["done", "cancel"], all, all);
    const up = viewH() < editing.tall * 0.8;
    const limit = (up || !touch.matches ? viewH() : editing.tall * 0.45) - 16;
    const high = top() + menu.offsetHeight + 26;
    if (all.top < high || all.bottom > limit) {
      let by = all.top - high - 40;
      if (r.bottom - by > limit) by = r.bottom - limit; // a long one: at least the line being typed
      if (r.bottom > limit || r.top < high || all.height < limit - high) scrollBy(0, by);
    }
    const rs = editing.el.getClientRects();
    showMenu(["done", "cancel"], rs[0] || editing.el.getBoundingClientRect(), rs[rs.length - 1] || editing.el.getBoundingClientRect());
  }
  const result = () => [...clean(fixes), ...lost];
  function finish(b) {
    editing.el.blur();
    editing = null;
    body.closest(".reader")?.classList.remove("pf-editing");
    paint("pf-new", []);
    clear();
    draw(b);
    onChange(result(), true);
  }
  function done() {
    if (!editing) return;
    const { f } = editing;
    f.now = f.now.trim();
    fixes = clean(fixes.flatMap((x) => (x === f ? split(x) : [x])));
    finish(f.b);
  }
  function cancel() {
    const { b } = editing.f;
    fixes = JSON.parse(editing.before);
    finish(b);
  }
  function editPicked() {
    const { f, k } = picked;
    const rs = diff(f.old, f.now);
    const s = f.s + rs.slice(0, k).reduce((n, r) => n + (r.same ?? r.d).length, 0);
    open(f.b, s, s + rs[k].d.length);
  }
  function undoPicked() {
    const { f, k } = picked;
    f.now = diff(f.old, f.now).map((r, i) => r.same ?? (i === k ? r.d : r.i)).join("");
    fixes = clean(fixes);
    clear();
    draw(f.b);
    onChange(result(), true);
  }

  // ---- touch: hold a word to select it, keep holding to drag further
  let timer = null;
  let start = null;
  let held = null;
  const stretch = (w, p) => (!p ? sel : cmp(p, w.a) < 0 ? { a: p, z: w.z } : cmp(p, w.z) > 0 ? { a: w.a, z: p } : { ...w });
  function listen() {
    body.addEventListener("touchstart", (e) => {
      clearTimeout(timer);
      // Links and pictures keep the browser's own menu.
      if (e.touches.length > 1 || !e.target.closest?.(".pf-text") || e.target.closest("a, img, .pf-edit")) return;
      start = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      timer = setTimeout(() => {
        if (editing) done();
        clear();
        held = wordAt(start.x, start.y);
        if (!held) return;
        sel = { ...held };
        navigator.vibrate?.(8);
        show(false);
      }, 400);
    }, { passive: true });
    body.addEventListener("touchmove", (e) => {
      const t = e.touches[0];
      const far = start && Math.hypot(t.clientX - start.x, t.clientY - start.y) > 10;
      if (!held) return void (far && clearTimeout(timer));
      e.preventDefault();
      if (!far) return;
      sel = stretch(held, edgeAt(t.clientX, t.clientY));
      show(false);
    }, { passive: false });
    for (const ev of ["touchend", "touchcancel"]) body.addEventListener(ev, () => {
      clearTimeout(timer);
      if (!held) return;
      held = null;
      quiet = Date.now() + 400;
      show();
    });
    body.addEventListener("contextmenu", (e) => {
      if (touch.matches && e.target.closest(".pf-text") && !e.target.closest("a, img, .pf-edit")) e.preventDefault();
    });
    // Mouse: the browser's selection, then our menu.
    let from = null;
    body.addEventListener("pointerdown", (e) => {
      from = e.pointerType === "mouse" && !e.button && !editing && e.target.closest(".pf-text") ? { x: e.clientX, y: e.clientY } : null;
    });
    body.addEventListener("pointerup", (e) => {
      if (!from || editing) return;
      const p = from;
      from = null;
      setTimeout(() => {
        const s = getSelection();
        if (s.isCollapsed || !body) return;
        s.removeAllRanges();
        const still = Math.hypot(e.clientX - p.x, e.clientY - p.y) < 4; // a double-click
        const [u, v] = [edgeAt(p.x, p.y), edgeAt(e.clientX, e.clientY)];
        sel = still ? wordAt(p.x, p.y) : cmp(u, v) < 0 ? { a: u, z: v } : { a: v, z: u };
        if (!sel || !cmp(sel.a, sel.z)) return void (sel = null);
        quiet = Date.now() + 300;
        show();
      });
    });
  }
  grips.forEach((g, i) => {
    let off = null;
    g.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      g.setPointerCapture(e.pointerId);
      const rs = rectsOf(selRange());
      const r = i ? rs.at(-1) : rs[0];
      off = { x: (i ? r.right : r.left) - e.clientX, y: (r.top + r.bottom) / 2 - e.clientY };
      menu.hidden = true;
    });
    g.addEventListener("pointermove", (e) => {
      const p = off && edgeAt(e.clientX + off.x, e.clientY + off.y);
      if (!p) return;
      const next = i ? { a: sel.a, z: p } : { a: p, z: sel.z };
      if (cmp(next.a, next.z) >= 0) return; // stop at the other end
      sel = next;
      show(false);
    });
    for (const ev of ["pointerup", "pointercancel"]) g.addEventListener(ev, () => {
      if (!off) return;
      off = null;
      quiet = Date.now() + 400;
      show();
    });
  });
  menu.addEventListener("pointerdown", (e) => editing && e.preventDefault()); // keeps the keyboard up

  // Before the chapter's own taps (controls, links).
  addEventListener("click", (e) => {
    if (!body || menu.contains(e.target) || grips.includes(e.target)) return;
    const inside = body.closest(".reader")?.contains(e.target);
    const mine = () => {
      if (!inside) return;
      e.preventDefault();
      e.stopPropagation();
    };
    if (Date.now() < quiet) return mine();
    if (editing) {
      if (editing.el.contains(e.target)) return e.stopPropagation();
      done(); // tapping away keeps the fix
      return mine();
    }
    if (sel || picked) {
      clear();
      return mine();
    }
    const m = body.contains(e.target) && e.target.closest("[data-fix]");
    if (!m) return;
    mine();
    const { fix, k } = m.dataset;
    const rs = [...body.querySelectorAll(`[data-fix="${fix}"][data-k="${k}"]`)].flatMap((x) => [...x.getClientRects()]);
    picked = { f: fixes.find((f) => idOf(f) === fix), k: +k };
    onMenu?.();
    showMenu(["edit", "undo"], rs[0], rs.at(-1));
  }, true);
  addEventListener("keydown", (e) => e.key === "Escape" && !editing && (sel || picked) && clear());
  const refit = () => {
    laid.clear();
    if (editing) reveal();
    else if (sel && !held) show();
    else if (picked) clear();
  };
  addEventListener("resize", refit);
  visualViewport?.addEventListener("resize", refit);

  // ---- the chapter
  // Marks and places depend on this exact text; if the author has since edited
  // the chapter, look for the sentence again.
  function settle(f) {
    if (texts[f.b]?.slice(f.s, f.e) === f.old) return f;
    const b = texts.findIndex((t) => t.includes(f.old));
    if (b < 0) return null;
    const s = texts[b].indexOf(f.old);
    return { ...f, b, s, e: s + f.old.length };
  }
  function detach() {
    if (!body) return;
    clearTimeout(timer);
    held = null;
    done();
    clear();
    body = null;
  }
  return {
    // change(fixes, finished): save them; when finished, update the draft too.
    attach(el_, saved, change) {
      detach();
      if (!("Segmenter" in Intl)) return; // very old browsers: just reading
      body = el_;
      onChange = change;
      info = new Map();
      laid = new Map();
      for (const br of body.querySelectorAll("br")) if (!/^\n/.test(br.nextSibling?.data || "")) br.after("\n"); // a line break separates words
      blocks = [...body.querySelectorAll(PARTS)].filter((x) => !x.querySelector(PARTS) && !x.matches(".locked-note") && x.textContent.trim());
      texts = blocks.map((x) => x.textContent);
      for (const x of blocks) x.classList.add("pf-text");
      fixes = [];
      lost = [];
      for (const f of saved) {
        const at = settle(f);
        if (at) fixes.push(at);
        else lost.push(f);
      }
      fixes.sort(byPlace);
      for (const b of new Set(fixes.map((f) => f.b))) draw(b);
      listen();
    },
    detach,
    // The notes for the fixes as they stand. was: the last ones; those about
    // text no longer in the chapter stay.
    notes(was) {
      const now = notesFor(clean(fixes), texts);
      const all = texts.join("\n").replace(/\s+/g, " ");
      return [...now, ...(lost.length ? was.filter((n) => !all.includes(n.left)) : [])];
    },
    replace(next) {
      const old = new Set(fixes.map((f) => f.b));
      fixes = next.map(settle).filter(Boolean).sort(byPlace);
      lost = next.filter((f) => !settle(f));
      for (const b of old) draw(b);
    },
    // The app is being put away, maybe for good: count what's typed so far.
    flush() {
      if (body && editing) onChange(result(), true);
    },
  };
}
