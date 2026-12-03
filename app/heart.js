// The like heart. Tapping like scribbles red ink over the heart (upper left
// to lower right, spilling past the outline) while the like goes to Patreon.
// The scribble blurs into the solid heart, which breathes with a soft glow
// if Patreon is slow; when Patreon accepts, a pulse with a glow and halo.
// If the call fails, or on unlike, an eraser scrubs it out the same way.
// Every scribble is freshly drawn, so no two look the same.
//
// Tuned in the Scribble heart demo page.

const TUNE = {
  scribbleMs: 900,   // first pass, while Patreon hasn't answered yet
  hurry: 3,          // ...and how much faster it finishes once Patreon has
  strokesLarge: 12,  // back-and-forth strokes on large hearts
  strokesSmall: 8,   // ...and small ones (comments, tap controls)
  coverage: 1.1,     // pen thickness, relative to stroke spacing
  spill: 4.5,        // how far strokes reach past the outline (viewBox units)
  clip: 1.35,        // ink is clipped to the heart scaled up by this much
};

export const HEART_D = "M12 20.3s-7.4-4.4-9.4-9.1C1.3 8 3.3 4.6 6.7 4.6c2.1 0 3.6 1.1 5.3 3 1.7-1.9 3.2-3 5.3-3 3.4 0 5.4 3.4 4.1 6.6-2 4.7-9.4 9.1-9.4 9.1z";
const CX = 12, CY = 12.4, STEP = 0.25;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

// ---------------------------------------------------------------- geometry

// For a travel direction: how far the heart reaches either side of the line,
// sampled along the way, so strokes can turn near (or past) the outline.
const extentCache = new Map();
function extents(angle) {
  if (extentCache.has(angle)) return extentCache.get(angle);
  const ctx = document.createElement("canvas").getContext("2d");
  const shape = new Path2D(HEART_D);
  const tx = Math.cos(angle), ty = Math.sin(angle), sx = -ty, sy = tx;
  const rows = [];
  for (let u = -15; u <= 15; u += STEP) {
    let lo = null, hi = null;
    for (let v = -15; v <= 15; v += STEP) {
      if (ctx.isPointInPath(shape, CX + u * tx + v * sx, CY + u * ty + v * sy)) {
        if (lo === null) lo = v;
        hi = v;
      }
    }
    if (lo !== null) rows.push({ u, lo, hi });
  }
  const res = { rows, tx, ty, sx, sy };
  extentCache.set(angle, res);
  return res;
}

const rand = (a, b) => a + Math.random() * (b - a);

// A hand-drawn zigzag: strokes back and forth across the heart, advancing
// along `angle`, with jitter, bowed lines, and tips `spillMin`–`spillMax`
// past the outline.
function zigzag({ angle, n, sw, spillMin, spillMax, inset = sw * 0.35, bow = 0.8 }) {
  const { rows, tx, ty, sx, sy } = extents(angle);
  const u0 = rows[0].u + inset, u1 = rows[rows.length - 1].u - inset;
  const step = (u1 - u0) / (n - 1);
  const at = (u) => rows[Math.max(0, Math.min(rows.length - 1, Math.round((u - rows[0].u) / STEP)))];
  const pts = [];
  for (let i = 0; i < n; i++) {
    const u = u0 + step * i + (i > 0 && i < n - 1 ? rand(-0.25, 0.25) * step : 0);
    const row = at(u);
    const reach = rand(spillMin, spillMax) - sw * 0.5;
    const v = i % 2 === 0 ? row.lo - reach : row.hi + reach;
    pts.push([CX + u * tx + v * sx, CY + u * ty + v * sy]);
  }
  const f = (n) => n.toFixed(2);
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
    const k = rand(-bow, bow);
    d += ` Q${f((ax + bx) / 2 + tx * k)} ${f((ay + by) / 2 + ty * k)} ${f(bx)} ${f(by)}`;
  }
  return d;
}

// ---------------------------------------------------------------- helpers

function tween(ms, fn) {
  return new Promise((res) => {
    const t0 = performance.now();
    const frame = (now) => {
      const k = Math.min(1, (now - t0) / ms);
      fn(k);
      k < 1 ? requestAnimationFrame(frame) : res();
    };
    requestAnimationFrame(frame);
  });
}
function rgba(hex, a) {
  const m = hex.trim().match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  return m ? `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${a})` : `rgba(224,36,94,${a})`;
}
const finished = (a) => a.finished.catch(() => {});

// ---------------------------------------------------------------- the heart

let uid = 0;

// scribbleHeart({ size: "large" | "small", on }) → {
//   el, on, busy,
//   set(on)                      show a state at once (ignored while animating)
//   toggle(promise, onPhase?)    like or unlike, animating while `promise`
//                                runs; resolves to { ok, error } when settled,
//                                or null if the tap wasn't taken (see ready)
// }
// onPhase(name, info) hears: scribbling, waiting, saving, on, failed,
// erasing ({ harsh }), off, restoring.
export function scribbleHeart({ size = "large", on = false } = {}) {
  const id = ++uid;
  const t = document.createElement("template");
  // Outline under the paint: the ink is drawn over it, and the solid heart
  // carries its own edge.
  t.innerHTML = `<svg class="heart sh" viewBox="0 0 24 24" aria-hidden="true">
    <defs>
      <clipPath id="sh-c${id}"><path d="${HEART_D}" transform="translate(${CX} ${CY}) scale(${TUNE.clip}) translate(${-CX} ${-CY})"/></clipPath>
      <mask id="sh-m${id}" maskUnits="userSpaceOnUse" x="-10" y="-10" width="44" height="44">
        <rect x="-10" y="-10" width="44" height="44" fill="#fff"/>
        <path class="eraser"/>
      </mask>
      <filter id="sh-b${id}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="0.01"/></filter>
    </defs>
    <circle class="ring" cx="${CX}" cy="${CY}" r="10"/>
    <path class="outline" d="${HEART_D}"/>
    <g class="paint" mask="url(#sh-m${id})">
      <g class="inkwrap"><g clip-path="url(#sh-c${id})"><path class="ink"/></g></g>
      <path class="solid" d="${HEART_D}"/>
    </g>
  </svg>`;
  const svg = t.content.firstElementChild;
  const q = (s) => svg.querySelector(s);
  const inkA = q(".ink");
  const inkWrap = q(".inkwrap"), solid = q(".solid"), eraser = q(".eraser"), paint = q(".paint"), ring = q(".ring");
  const blur = q("feGaussianBlur");
  const running = new Set(); // kept until clear(), so fill-forwards effects get undone
  let state = false, emit = () => {};
  // `active` counts toggles in progress. `gen` marks the latest: an older
  // one that a newer tap overtook just stops. `open` is set while an unlike
  // has finished erasing and only waits on Patreon: the heart looks empty
  // then, so a tap to like again is taken at once.
  let active = 0, gen = 0, open = false;

  const run = (el, kf, opts) => {
    const a = el.animate(kf, opts);
    running.add(a);
    return a;
  };
  const strokes = () => (size === "small" ? TUNE.strokesSmall : TUNE.strokesLarge);
  const penWidth = () => Math.min(6, (17 / strokes()) * TUNE.coverage);

  function draw(path, d, sw, ms, easing) {
    path.setAttribute("d", d);
    path.setAttribute("pathLength", "1");
    path.style.strokeWidth = sw;
    path.style.strokeDasharray = "1 3";
    path.style.strokeDashoffset = "1.02";
    const a = run(path, [{ strokeDashoffset: 1.02 }, { strokeDashoffset: 0 }], { duration: ms, easing, fill: "forwards" });
    return Object.assign(finished(a), { anim: a });
  }
  function show(on) {
    for (const a of running) a.cancel();
    running.clear();
    for (const p of [inkA, eraser]) p.removeAttribute("d");
    inkWrap.removeAttribute("filter");
    blur.setAttribute("stdDeviation", "0.01");
    state = on;
    solid.style.opacity = on ? "1" : "0";
    svg.classList.toggle("is-on", on);
  }
  show(on);

  const press = () => run(svg, [{ transform: "scale(1)" }, { transform: "scale(.84)", offset: 0.4 }, { transform: "scale(1)" }], { duration: 200, easing: "ease-out" });
  const shake = () => {
    const px = Math.max(1.5, svg.getBoundingClientRect().width * 0.07);
    return finished(run(svg, [0, -px, px, -px * 0.7, px * 0.5, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 340, easing: "ease-out" }));
  };
  const scribble = (ms) => {
    const sw = penWidth();
    const d = zigzag({ angle: Math.PI / 4, n: strokes(), sw, spillMin: TUNE.spill * 0.6, spillMax: TUNE.spill, inset: sw * 0.35 - TUNE.spill * 0.4 });
    return draw(inkA, d, sw, ms, "cubic-bezier(.3,.55,.7,.45)");
  };
  const glow = (r, a) => `drop-shadow(0 0 ${r}px ${rgba(getComputedStyle(svg).getPropertyValue("--heart"), a)})`;
  const px = () => svg.getBoundingClientRect().width || 24;

  // Ink to solid heart: the scribble blurs away as the fill comes in.
  function solidify() {
    inkWrap.setAttribute("filter", `url(#sh-b${id})`);
    svg.classList.add("is-on");
    return Promise.all([
      tween(300, (k) => blur.setAttribute("stdDeviation", (0.01 + k * 1.8).toFixed(3))),
      finished(run(inkWrap, [{ opacity: 1 }, { opacity: 0 }], { duration: 320, delay: 60, easing: "ease-in", fill: "forwards" })),
      finished(run(solid, [{ opacity: 0 }, { opacity: 1 }], { duration: 240, easing: "ease-out", fill: "forwards" })),
    ]);
  }

  // A pop with a glow; with the halo ring when Patreon has accepted a like.
  function pulse({ scale = 1.2, halo = true } = {}) {
    const r = Math.max(4, px() * 0.38);
    const jobs = [
      finished(run(svg, [
        { transform: "scale(1)" },
        { transform: `scale(${scale})`, offset: 0.35 },
        { transform: "scale(.96)", offset: 0.7 },
        { transform: "scale(1)" },
      ], { duration: 540, easing: "ease-out" })),
      finished(run(svg, [
        { filter: glow(0, 0) },
        { filter: glow(r, 0.95), offset: 0.3 },
        { filter: glow(r * 1.5, 0) },
      ], { duration: 680, easing: "ease-out" })),
    ];
    if (halo) {
      jobs.push(finished(run(ring, [
        { transform: "scale(.7)", opacity: 0.7, strokeWidth: 1.6 },
        { transform: "scale(1.5)", opacity: 0, strokeWidth: 0.2 },
      ], { duration: 560, easing: "cubic-bezier(.2,.7,.3,1)" })));
    }
    return Promise.all(jobs);
  }

  // While Patreon is slow: the finished heart breathes with a soft glow.
  function breathe() {
    const r = Math.max(3, px() * 0.25);
    return run(svg, [
      { transform: "scale(1)", filter: glow(0, 0) },
      { transform: "scale(1.07)", filter: glow(r, 0.7) },
      { transform: "scale(1)", filter: glow(0, 0) },
    ], { duration: 1100, iterations: Infinity, easing: "ease-in-out" });
  }

  async function erase(harsh) {
    emit("erasing", { harsh });
    const sw = Math.min(8, penWidth() * 1.9);
    const d = zigzag({
      angle: Math.PI / 4, n: Math.round(strokes() * 1.5), sw, bow: 0.5,
      spillMin: sw * 0.5 + TUNE.spill + 0.8, spillMax: sw * 0.5 + TUNE.spill + 1.6, inset: -sw * 0.2 - TUNE.spill * 0.5,
    });
    const jobs = [draw(eraser, d, sw, harsh ? 240 : 420, harsh ? "cubic-bezier(.4,0,1,1)" : "ease-in-out")];
    if (harsh) jobs.push(shake());
    await Promise.all(jobs);
    svg.classList.remove("is-on");
    await finished(run(paint, [{ opacity: 1 }, { opacity: 0 }], { duration: 90, fill: "forwards" }));
    show(false);
    emit("off");
  }

  // One scribble. If Patreon has answered by its end, straight into the
  // solid heart with a pulse and halo. If not, the solid heart breathes
  // until it does, then the pulse and halo. A refusal is erased.
  async function like(settled) {
    let result = null;
    settled.then((r) => (result = r));
    show(false);
    press();
    emit("scribbling");
    const first = scribble(TUNE.scribbleMs);
    settled.then(() => first.anim.playState === "running" && first.anim.updatePlaybackRate(TUNE.hurry));
    await first;
    let solidified = null;
    if (!result) {
      emit("waiting");
      solidified = solidify();
      await solidified;
      if (!result) {
        const breath = breathe();
        await settled;
        breath.cancel();
      }
    }
    const r = await settled;
    if (r.ok) {
      emit("saving");
      await Promise.all([solidified || solidify(), pulse()]);
      show(true);
      emit("on");
    } else {
      emit("failed");
      await erase(true);
    }
    return r;
  }

  async function unlike(settled, live) {
    press();
    await erase(false);
    open = true;
    const r = await settled;
    if (!live()) return r; // liked again meanwhile: that toggle owns the heart
    open = false;
    if (!r.ok) {
      // Patreon kept the like: shake, then the heart comes back with a pulse.
      emit("restoring");
      await shake();
      svg.classList.add("is-on");
      await Promise.all([
        finished(run(solid, [{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: "ease-out", fill: "forwards" })),
        pulse({ scale: 1.12, halo: false }),
      ]);
      show(true);
      emit("on");
    }
    return r;
  }

  // Reduced motion: no movement. A faint fill while a like is pending.
  async function still(on, settled, live) {
    show(false);
    if (on) solid.style.opacity = "0.45";
    emit(on ? "waiting" : "off");
    open = !on;
    const r = await settled;
    if (!live()) return r;
    open = false;
    const end = r.ok ? on : !on;
    show(end);
    emit(end ? "on" : "off");
    return r;
  }

  return {
    el: svg,
    get on() { return state; },
    get busy() { return active > 0; },
    // Whether a tap now would be taken: idle, or an unlike waiting on Patreon.
    get ready() { return active === 0 || open; },
    set(on) {
      if (!active && on !== state) show(on);
    },
    async toggle(promise, onPhase = () => {}) {
      if (active && !open) return null;
      const me = ++gen;
      const live = () => gen === me;
      active++;
      open = false;
      emit = onPhase;
      const settled = promise.then(() => ({ ok: true }), (error) => ({ ok: false, error }));
      const on = !state;
      try {
        if (reducedMotion.matches) return await still(on, settled, live);
        return await (on ? like(settled) : unlike(settled, live));
      } finally {
        active--;
        if (live()) emit = () => {};
      }
    },
  };
}

// A like count that rolls to its new value: up when it rises, down when it
// falls. Empty (and hidden) at zero, as Patreon shows it.
export function likeCount(n) {
  const el = document.createElement("span");
  el.className = "count";
  const digits = (v) => {
    const s = document.createElement("span");
    s.textContent = v ? String(v) : "";
    return s;
  };
  el.append(digits(n));
  el.hidden = !n;
  let shown = n;
  return {
    el,
    set(to) {
      if (to === shown) return;
      const from = shown;
      shown = to;
      if (reducedMotion.matches) {
        el.replaceChildren(digits(to));
        el.hidden = !to;
        return;
      }
      el.hidden = false;
      const dir = to > from ? 1 : -1;
      const old = el.lastElementChild;
      const next = digits(to);
      el.append(next);
      const opts = { duration: 260, easing: "cubic-bezier(.3,.7,.4,1)" };
      next.animate([{ transform: `translateY(${dir * 100}%)` }, { transform: "translateY(0)" }], opts);
      old?.animate([{ transform: "translateY(0)" }, { transform: `translateY(${-dir * 100}%)` }], { ...opts, fill: "forwards" })
        .finished.then(() => {
          old.remove();
          if (shown === to) el.hidden = !to;
        }, () => {});
    },
  };
}
