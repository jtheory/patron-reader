// Builds the launch splash's markup and writes it into app/index.html, between
// the splash:begin and splash:end comments. The CSS (timings, 3D, zoom) is
// written by hand in index.html; this makes the SVG: the icon split into a
// flat base, a cover in slices for thickness, and the turning pages with
// their flip-book content.
//
//   node scripts/splash.mjs           write app/index.html
//   node scripts/splash.mjs --check   exit 1 if index.html is out of date
//
// Drawing units are the icon's own (512 × 512, see app/icon.svg). Page content
// is in the page's coordinates, where the P runs: stem x 150–226, y 120–400;
// bowl to x ≈ 372, y 120–304; counter x 226–304, y 178–246.

import { readFileSync, writeFileSync } from "node:fs";

const APP = new URL("../app/", import.meta.url);
const INDEX = new URL("index.html", APP);

// ---- The icon's pieces (as in app/icon.svg) ----
const P = "M150 120H276C338 120 372 160 372 212C372 264 338 304 276 304H226V400H150Z M226 178V246H270C292 246 304 232 304 212C304 192 292 178 270 178Z";
const SPINE = readFileSync(new URL("icon.svg", APP), "utf8").match(/<path d="(M147 117[^"]*)"/)[1];
const ICON = '<g transform="translate(254 260) scale(0.94) translate(-276 -276)">';
const PAGE_T = "translate(256 260) scale(.965) translate(-256 -260)";
const COVER_SKEW = '<g transform="translate(150 0) matrix(0.898 -0.087 0 1 0 0) translate(-150 0)">';
const INK = "#1E2522", PAPER = "#FBFCF8";
const page = `<use href="#sp-p" fill="${PAPER}" stroke="${INK}" stroke-width="3.5" stroke-opacity=".8" stroke-linejoin="round" transform="${PAGE_T}"/>`;

const n = (v) => +v.toFixed(2);
const pc = (v) => `${n(v / 5.12)}%`;
// An SVG cropped to `box` (icon units), so the GPU layer is no bigger than its content.
const layer = (cls, vars, [x, y, w, h], inner) =>
  `<svg class="${cls}" style="${vars ? vars + ";" : ""}left:${pc(x)};top:${pc(y)};width:${pc(w)};height:${pc(h)}" viewBox="${x} ${y} ${w} ${h}">${ICON}${inner}</g></svg>`;
// The same in a <div>: Chrome runs a div's transform and opacity animations on
// the GPU, but not those of an <svg> element (they'd wait on the main thread,
// which is busy starting the app).
const divLayer = (cls, vars, [x, y, w, h], inner) =>
  `<div class="${cls}" style="${vars ? vars + ";" : ""}left:${pc(x)};top:${pc(y)};width:${pc(w)};height:${pc(h)}"><svg viewBox="${x} ${y} ${w} ${h}">${ICON}${inner}</g></svg></div>`;
const COVER_BOX = [124, 98, 212, 312]; // the cover after its skew, plus stroke
const PAGE_BOX = [130, 108, 220, 274]; // the top page

// ---- Page content: paragraphs of grey lines around a heart ----
const PAGES = 7; // turning pages; keep --pages in index.html's CSS the same

// Where a row at height y lies inside the P, inset by m: one or two [x0, x1]
// spans (two where the counter splits the row).
function spans(y, m) {
  if (y < 120 + m || y > 400 - m) return [];
  if (y > 304 - m) return [[150 + m, 226 - m]];
  const right = 276 + 96 * Math.sqrt(Math.max(0, 1 - ((y - 212) / 92) ** 2)) - m;
  if (y < 178 - m || y > 246 + m) return [[150 + m, right]];
  const cy = Math.min(Math.max(y, 178), 246);
  const cr = 270 + 34 * Math.sqrt(Math.max(0, 1 - ((cy - 212) / 34) ** 2)) + m;
  return [[150 + m, 226 - m], [cr, right]].filter(([a, b]) => b - a > 8);
}
const rows = (step = 19, m = 12, from = 134) => {
  const out = [];
  for (let y = from; y <= 392; y += step) { const s = spans(y, m); if (s.length) out.push({ y, spans: s }); }
  return out;
};
const rand = (seed) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const bar = (x, y, w, h = 4.6, o = 0.3) =>
  w > 2 ? `<rect x="${n(x)}" y="${n(y - h / 2)}" width="${n(w)}" height="${h}" rx="${h / 2}" fill="${INK}" opacity="${o}"/>` : "";

// One page of "text": paragraphs of 2–4 lines, the first indented, the last
// short, sometimes a blank line between; lines stop short of the right edge.
function layout(k) {
  const r = rand(1013 + k * 7919), lines = [];
  let left = 0, first = true;
  for (const row of rows()) {
    if (left === 0) {
      if (!first && r() < 0.35) { lines.push({ ...row, blank: true }); first = true; continue; }
      left = 2 + Math.floor(r() * 3); first = true;
    }
    const last = left === 1;
    lines.push({ ...row, indent: first ? 14 : 0, frac: last ? 0.2 + r() * 0.35 : 0.62 + r() * 0.28, last });
    left--; first = false;
  }
  return lines;
}
// A line's spans: the stem part of a split row runs full, the row's last span
// stops at frac; `gap` ([x0, x1]) is left clear for the heart.
function drawLine(l, gap) {
  if (l.blank) return "";
  return l.spans.map(([a, b], j) => {
    const lastSpan = j === l.spans.length - 1;
    if (l.last && !lastSpan) return "";
    const x = a + (j === 0 ? l.indent : 0);
    const end = lastSpan || l.last ? x + (b - x) * (b - a < 80 && !l.last ? 1 : l.frac) : b;
    if (gap && gap[0] < end && gap[1] > x) return bar(x, l.y, gap[0] - x) + bar(gap[1], l.y, end - gap[1]);
    return bar(x, l.y, end - x);
  }).join("");
}
const HEART = "M0 3.6C-1.6-.6-8-1.2-8 3.4C-8 7.6-2.8 10.4 0 13.4C2.8 10.4 8 7.6 8 3.4C8-1.2 1.6-.6 0 3.6Z";
// The heart's [x, y, size] on each page (one entry per page, and one for the
// page that stays), growing as it climbs the right side of the bowl: away from
// the spine, where the turning pages would hide it.
const HEART_PATH = [[300, 286, 14], [314, 270, 17], [328, 250, 20], [336, 228, 23], [336, 204, 26], [332, 182, 29], [318, 164, 33], [290, 151, 38]];

// Page k's content (k = PAGES is the page left showing): text flows around the heart.
function frame(k) {
  const [hx, hy, size] = HEART_PATH[Math.round((k / PAGES) * (HEART_PATH.length - 1))];
  const gap = [hx - size / 2 - 7, hx + size / 2 + 7];
  // An outline, like a glyph in the text rather than a blot: its stroke stays
  // about as heavy as a line of text whatever the heart's size.
  const s = size / 16;
  return layout(k).map((l) => drawLine(l, Math.abs(l.y - hy) < size / 2 + 6 ? gap : null)).join("") +
    `<path d="${HEART}" fill="none" stroke="${INK}" stroke-opacity=".6" stroke-width="${n(2.6 / s)}" stroke-linejoin="round" transform="translate(${hx} ${hy}) scale(${n(s)}) translate(0 -6.1)"/>`;
}
const ink = (k) => `<g transform="${PAGE_T}">${frame(k)}</g>`;

// ---- Assemble ----
const stack = ["28.333", "22.667", "17", "11.333", "5.667"].map((d) => `<g transform="translate(${d} ${d})">${page}</g>`).join("");
const SLICES = 6; // cover thickness slices; the CSS spaces them by --thick / (SLICES - 1)
const slice = (k) => {
  const face = k === 0
    ? `<use href="#sp-p" fill="${INK}" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/><path d="M172 128V392" stroke="${PAPER}" stroke-opacity=".28" stroke-width="5"/>`
    : k === SLICES - 1
      ? `<use href="#sp-p" fill="#D6DACF" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>`
      : `<use href="#sp-p" fill="#3B4540" stroke="#3B4540" stroke-width="6" stroke-linejoin="round"/>`;
  return layer("sp-slice", `--k:${k}`, COVER_BOX, `${COVER_SKEW}${face}</g>`);
};

const markup = `<div id="splash" aria-hidden="true">
    <div class="sp-icon">
      <div class="sp-mask"><svg class="sp-base" viewBox="0 0 512 512">
        <defs><path id="sp-p" d="${P}" fill-rule="evenodd"/></defs>
        <rect width="512" height="512" fill="#E8EBE3"/>
        ${ICON}<g transform="translate(34 34)"><use href="#sp-p" fill="${INK}" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/></g>
        <path d="${SPINE}" fill="${INK}"/>${stack}${page}
        <use class="sp-shadow" href="#sp-p" fill="${INK}" opacity=".22" transform="translate(150 0) matrix(0.949 0 0 1 0 0) translate(-150 0)"/></g>
      </svg></div>
      ${divLayer("sp-top", "", PAGE_BOX, ink(PAGES))}
${Array.from({ length: PAGES }, (_, i) => `      ${divLayer("sp-page", `--i:${i}`, PAGE_BOX, page + ink(i))}`).join("\n")}
      <div class="sp-cover">${Array.from({ length: SLICES }, (_, k) => slice(k)).join("")}</div>
    </div>
    <div class="sp-paper"></div>
  </div>`;

const html = readFileSync(INDEX, "utf8");
const re = /(<!-- splash:begin[^>]*-->\n  )[\s\S]*?(\n  <!-- splash:end -->)/;
if (!re.test(html)) throw new Error("index.html has no splash:begin / splash:end comments");
const next = html.replace(re, (_, a, b) => a + markup + b);
if (process.argv.includes("--check")) {
  if (next !== html) { console.error("app/index.html's splash is out of date: run node scripts/splash.mjs"); process.exit(1); }
  console.log("splash up to date");
} else {
  writeFileSync(INDEX, next);
  console.log(next === html ? "splash unchanged" : "app/index.html: splash rewritten");
}
