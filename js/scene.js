'use strict';
// The dots behind the first six screens. Each screen has a shape, and scrolling turns one into the next.
(() => {
  const canvas = document.getElementById('dots');
  const story = document.querySelector('.story');
  const chapters = [...document.querySelectorAll('.chapter')];
  const ctx = canvas.getContext('2d');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const N = innerWidth < 760 ? 2200 : 5200;
  const TAU = Math.PI * 2;
  // The same dots every time, so nothing jumps between visits
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const pick = (a, b) => a + (b - a) * rnd();

  /* Surfaces to scatter dots on */
  const ball = (r = 1) => { const y = pick(-1, 1), a = rnd() * TAU, s = Math.sqrt(1 - y * y); return [Math.cos(a) * s * r, y * r, Math.sin(a) * s * r]; };
  const box = (x, y, z, w, h, d) => {
    const areas = [w * h, h * d, w * d], f = rnd() * (areas[0] + areas[1] + areas[2]), u = pick(-.5, .5), v = pick(-.5, .5), s = rnd() < .5 ? -.5 : .5;
    if (f < areas[0]) return [x + u * w, y + v * h, z + s * d];
    if (f < areas[0] + areas[1]) return [x + s * w, y + u * h, z + v * d];
    return [x + u * w, y + s * h, z + v * d];
  };
  const disc = (y, r, rim = .35) => { const a = rnd() * TAU, q = rnd() < rim ? r : r * Math.sqrt(rnd()); return [Math.cos(a) * q, y + (q === r ? pick(-.03, .03) : 0), Math.sin(a) * q]; };
  const tube = (y0, y1, r0, r1 = r0, x = 0, z = 0) => { const k = rnd(), a = rnd() * TAU, r = r0 + (r1 - r0) * k; return [x + Math.cos(a) * r, y0 + (y1 - y0) * k, z + Math.sin(a) * r]; };
  const ring = (R, r) => { const a = rnd() * TAU, b = rnd() * TAU; return [(R + r * Math.cos(b)) * Math.cos(a), (R + r * Math.cos(b)) * Math.sin(a), r * Math.sin(b)]; };

  /* Shapes: parts are [share of the dots, maker, red?, group] */
  function shape(parts, extra = {}) {
    const p = new Float32Array(N * 3), red = new Uint8Array(N), group = new Uint8Array(N);
    const total = parts.reduce((a, x) => a + x[0], 0);
    for (let i = 0; i < N; i++) {
      let at = rnd() * total, k = 0;
      while (at > parts[k][0] && k < parts.length - 1) at -= parts[k++][0];
      p.set(parts[k][1](), i * 3); red[i] = parts[k][2] ? 1 : 0; group[i] = parts[k][3] ?? 0;
    }
    return { p, red, group, yaw: .35, ...extra };
  }
  const turn = (f, a, dx, dz) => () => { const [x, y, z] = f(); return [x * Math.cos(a) - y * Math.sin(a) + dx, x * Math.sin(a) + y * Math.cos(a), z + dz]; };
  const key = (a, dx, dz) => [
    [3, turn(() => { const q = ring(.27, .075); return [q[0], q[1] + .72, q[2]]; }, a, dx, dz)],
    [2.6, turn(() => tube(.4, -1, .07), a, dx, dz)],
    [1.1, turn(() => (rnd() < .5 ? box(.18, -.88, 0, .26, .13, .1) : box(.15, -.62, 0, .2, .13, .1)), a, dx, dz)],
  ];
  // The four agents, two by two: a lighthouse, a sonar, a shield and a ship's wheel
  const set = (cx, cy, parts) => parts.map(([n, f, red]) => [n, () => { const [x, y, z] = f(); return [x * .47 + cx, y * .47 + cy, z * .47]; }, red]);
  const beam = () => { const k = rnd(), a = rnd() * TAU, r = .04 + k * .2; return [(rnd() < .5 ? -1 : 1) * (.32 + k * .72), .56 + Math.cos(a) * r, Math.sin(a) * r]; };
  const edge = (y) => (y > .1 ? .82 : .82 * Math.sqrt(Math.max(0, 1 - ((.1 - y) / 1.1) ** 2)));
  const plate = (rim) => () => { const y = rim && rnd() < .3 ? .95 : pick(-1, .95), e = edge(y), x = rim && y < .95 ? (rnd() < .5 ? -e : e) : pick(-e, e); return [x, y, .1 * (1 - (x / .82) ** 2) + pick(-.03, .03)]; };
  const spoke = () => { const a = Math.floor(rnd() * 8) * TAU / 8, r = pick(.2, 1.02); return [Math.cos(a) * r + pick(-.025, .025), Math.sin(a) * r + pick(-.025, .025), pick(-.04, .04)]; };
  const sweep = () => { const a = .5 + .5 * Math.sqrt(rnd()), r = .95 * Math.sqrt(rnd()); return [Math.cos(a) * r, Math.sin(a) * r, 0]; };
  const up = (f, y, z = 0) => () => { const q = f(); return [q[0], q[1] + y, q[2] + z]; };
  const AGENTS = [
    ...set(-.56, .54, [[5, () => tube(-1, .3, .42, .24)], [1.6, () => disc(.32, .36, .7)], [1.3, () => tube(.8, 1.06, .32, 0)], [1.4, up(() => ball(.17), .56), true], [2.6, beam, true]]),
    ...set(.56, .54, [[4, () => ring(.95, .03)], [2.8, () => ring(.62, .03)], [1.4, () => ring(.3, .03)], [2.8, sweep, true]]),
    ...set(-.56, -.56, [[5, plate(true)], [2.6, plate(false)], [1.6, up(() => ball(.2), .22, .08), true], [1.2, () => box(0, -.18, .08, .15, .5, .1), true]]),
    ...set(.56, -.56, [[5, () => ring(.7, .06)], [4, spoke], [1.8, () => ball(.2), true]]),
  ];
  const SHAPES = [
    // The vault, the gate and what the agents may use: the volumes follow the slider
    shape([[62, () => ball(), false, 1], [11, () => ball(), false, 2], [17, () => box(0, 0, 0, .07, 2.1, .95), true, 3], [3, () => [rnd(), pick(-.06, .06), pick(-.06, .06)], false, 4]], { hero: true, yaw: .28 }),
    // The gate itself, half raised over the water
    shape([
      [13, () => box(-.95, .05, 0, .26, 2, .42)], [13, () => box(.95, .05, 0, .26, 2, .42)], [9, () => box(0, 1.12, 0, 2.3, .16, .5)],
      [17, () => box(0, .42 + Math.floor(pick(-3, 3)) * .19, 0, 1.6, .035, .1), true], [15, () => box(Math.floor(pick(-3, 4)) * .25, .36, 0, .04, 1.16, .1), true],
      [15, () => [pick(-1.35, 1.35), -.62, pick(-.9, .9)], false, 5],
    ], { yaw: .4, size: .8 }),
    shape(AGENTS, { yaw: .25 }),
    shape([...key(.62, -.05, .12), ...key(-.62, .05, -.12).map(([n, f]) => [n, f, true])], { yaw: .45 }),
    // The hanging tiers of a quantum computer
    shape([
      [16, () => disc(1.05, .82)], [13, () => disc(.6, .68)], [11, () => disc(.2, .55)], [9, () => disc(-.15, .42)], [7, () => disc(-.45, .3)],
      ...[0, 1, 2, 3, 4, 5].map((k) => [2.6, () => tube(1.05, -.15, .016, .016, Math.cos(k * TAU / 6) * .4, Math.sin(k * TAU / 6) * .4)]),
      [3, () => tube(1.05, -.45, .05)], [5, () => tube(-.45, -.8, .1)], [8, () => box(0, -.98, 0, .3, .34, .3), true],
    ], { spin: .16, yaw: 0 }),
    // Thirty days
    shape([
      [10, () => disc(1.08, .8)], [10, () => disc(-1.08, .8)], [15, () => tube(1.02, .02, .64, .04)], [15, () => tube(-1.02, -.02, .64, .04)],
      ...[0, 1, 2].map((k) => [3, () => tube(1.08, -1.08, .022, .022, Math.cos(k * TAU / 3 + .5) * .74, Math.sin(k * TAU / 3 + .5) * .74)]),
      [9, () => { const y = pick(.02, .5), r = .63 * y * Math.sqrt(rnd()); return [Math.cos(rnd() * TAU) * r, y, Math.sin(rnd() * TAU) * r]; }, true],
      [12, () => { const k = Math.sqrt(rnd()), a = rnd() * TAU; return [Math.cos(a) * .52 * k, -1.03 + (1 - k) * .5 * rnd(), Math.sin(a) * .52 * k]; }, true], [1.5, () => [0, pick(-.95, 0), 0], true],
    ], { spin: .22, yaw: 0 }),
  ];
  const drift = Float32Array.from({ length: N * 3 }, () => pick(-1, 1));
  const lag = Float32Array.from({ length: N }, rnd);

  let w = 0, h = 0, share = 8, shown = 8, at = 0, raf = 0, visible = true, last = 0, mx = 0, my = 0, ex = 0, ey = 0;
  // On a phone the first shape fits between the words and the slider
  const gap = { mid: 0, tall: 0 };
  const out = [0, 0, 0];
  function place(s, i, t) {
    let x = s.p[i * 3], y = s.p[i * 3 + 1], z = s.p[i * 3 + 2];
    const g = s.group[i];
    if (s.hero) {
      if (g === 1 || g === 2) {
        const r = g === 1 ? 1.02 * Math.cbrt(1 - shown / 100) : 1.02 * Math.cbrt(shown / 100);
        const a = t * (g === 1 ? .1 : -.22), c = Math.cos(a), d = Math.sin(a), q = x * c - z * d;
        z = (x * d + z * c) * r; y *= r; x = q * r + (g === 1 ? -.55 : 1.22);
      } else if (g === 3) x += .62;
      else { x = .5 + ((x + t * .16) % 1) * .5; }
    } else {
      if (g === 5) y += Math.sin(x * 5 + t * 1.3) * .035 + Math.sin(z * 7 - t) * .02;
      if (s.spin) { const a = t * s.spin, c = Math.cos(a), d = Math.sin(a), q = x * c - z * d; z = x * d + z * c; x = q; }
    }
    const a = s.yaw + ex * .25 + (s.spin ? 0 : Math.sin(t * .22) * .1), c = Math.cos(a), d = Math.sin(a);
    out[0] = x * c - z * d; out[2] = x * d + z * c;
    const b = -.16 + ey * .12, e = Math.cos(b), f = Math.sin(b);
    out[1] = y * e - out[2] * f; out[2] = y * f + out[2] * e;
  }
  const smooth = (k) => { k = Math.max(0, Math.min(1, k)); return k * k * (3 - 2 * k); };
  // Four depths in white, four in red
  const buckets = Array.from({ length: 8 }, () => []);
  const INK = [.3, .5, .75, 1].map((a) => `rgb(255 255 255 / ${a})`).concat([.45, .65, .85, 1].map((a) => `rgb(255 92 56 / ${a})`));

  function draw(t) {
    const small = w < 760, i0 = Math.min(SHAPES.length - 1, Math.floor(at)), i1 = Math.min(SHAPES.length - 1, i0 + 1);
    const k = calm.matches ? Math.round(at - i0) : at - i0;
    const A = SHAPES[i0], B = SHAPES[i1];
    // The first shape sits beside the headline, the others in the middle
    const home = (i) => (small ? [w / 2 + (i ? 0 : -w * .03), i ? h * .31 : gap.mid, i ? Math.min(w * .3, h * .185) : Math.min(w * .27, gap.tall * .43)] : [i ? w * .5 : w * .735, h * .5, i ? Math.min(w * .165, h * .29) : Math.min(w * .145, h * .3)]).map((n, j) => (j === 2 ? n * (SHAPES[i].size ?? 1) : n));
    const a = home(i0), b = home(i1), m = smooth((k - .2) / .6);
    const cx = a[0] + (b[0] - a[0]) * m, cy = a[1] + (b[1] - a[1]) * m, s = a[2] + (b[2] - a[2]) * m;
    ctx.clearRect(0, 0, w, h);
    buckets.forEach((q) => { q.length = 0; });
    for (let i = 0; i < N; i++) {
      const u = smooth((k - .12 - lag[i] * .26) / .5);
      let x, y, z;
      if (u < 1) { place(A, i, t); [x, y, z] = out; }
      if (u > 0) {
        place(B, i, t);
        if (u >= 1) [x, y, z] = out;
        else { const o = Math.sin(u * Math.PI) * .42; x += (out[0] - x) * u + drift[i * 3] * o; y += (out[1] - y) * u + drift[i * 3 + 1] * o; z += (out[2] - z) * u + drift[i * 3 + 2] * o; }
      }
      const f = 4.6 / (4.6 - z), depth = Math.max(0, Math.min(3, Math.floor((z + 1.05) * 1.9)));
      buckets[(u < .5 ? A : B).red[i] * 4 + depth].push(cx + x * s * f, cy - y * s * f);
    }
    buckets.forEach((q, n) => {
      const size = [1, 1.25, 1.6, 2][n % 4];
      ctx.fillStyle = INK[n];
      for (let i = 0; i < q.length; i += 2) ctx.fillRect(q[i], q[i + 1], size, size);
    });
  }

  const label = document.getElementById('where'), count = document.getElementById('count');
  function read() {
    const y = scrollY - story.offsetTop;
    at = 0;
    for (let i = 0; i < chapters.length; i++) { const top = chapters[i].offsetTop, tall = chapters[i].offsetHeight; if (y >= top) at = Math.min(chapters.length - 1, i + (y - top) / tall); }
    const n = Math.round(at);
    if (count.textContent !== `${n + 1} / ${chapters.length}`) { count.textContent = `${n + 1} / ${chapters.length}`; label.textContent = chapters[n].dataset.name; }
  }
  function frame(now) {
    const dt = Math.min(.05, (now - last) / 1000); last = now;
    shown += (share - shown) * Math.min(1, dt * 5);
    ex += (mx - ex) * Math.min(1, dt * 3); ey += (my - ey) * Math.min(1, dt * 3);
    draw(now / 1000);
    raf = requestAnimationFrame(frame);
  }
  function run() {
    cancelAnimationFrame(raf);
    read();
    if (calm.matches) { shown = share; draw(0); } else if (visible) { last = performance.now(); raf = requestAnimationFrame(frame); }
  }
  new ResizeObserver(() => {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    w = canvas.clientWidth; h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const top = story.getBoundingClientRect().top, a = document.querySelector('.hero-copy').getBoundingClientRect().bottom - top, b = document.querySelector('.control').getBoundingClientRect().top - top;
    gap.mid = (a + b) / 2; gap.tall = Math.max(60, b - a);
    read(); draw(calm.matches ? 0 : performance.now() / 1000);
  }).observe(canvas);
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; run(); }).observe(story);
  addEventListener('scroll', () => { if (!visible) return; read(); if (calm.matches) draw(0); }, { passive: true });
  if (matchMedia('(pointer: fine)').matches) addEventListener('pointermove', (e) => { mx = e.clientX / innerWidth - .5; my = e.clientY / innerHeight - .5; }, { passive: true });
  calm.addEventListener('change', run);
  window.setGate = (n) => { share = n; if (calm.matches) { shown = n; draw(0); } };
})();
