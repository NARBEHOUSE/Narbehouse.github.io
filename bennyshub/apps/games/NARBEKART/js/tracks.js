/**
 * NARBE Racer — circuit layouts, race features and cups, with mirrored
 * lane/edge layouts.
 *
 * Beyond the road's shape, a circuit can carry set pieces:
 *   ramps[i].gap   a full-width jump over a landscape (creek, canyon, moat…):
 *                  the road stops at the ramp's lip and resumes before the
 *                  landing, and world.js builds the named landscape between;
 *   pieces         { kind:'loop', at, side } a loop-de-loop on a flat straight
 *                  (side = which way the way down steps across, +1 right);
 *                  { kind:'falls', at, air?, style?, gate? } a curtain the
 *                  karts burst through (air: mid-jump, poured from a sky
 *                  island; style: water | bubbles | steam | hologram |
 *                  confetti; gate: a themed archway prop framing it);
 *                  { kind:'arches', at, prop, count?, spacing? } a run of
 *                  archway props over the road (a ribcage, coral rings…);
 *                  { kind, at, len, side } a corkscrew, split path, tunnel
 *                  or halfpipe starting at a lap fraction and spanning len
 *                  metres. The wider branch of a split is on the given side.
 *                  { kind:'ring', at, lanes } a boost ring on road or in flight.
 *   gravity        optional multiplier in 0.65..1. Ramps store the resulting
 *                  flightLength and peakHeight for both race and world.
 *   islands        [[from, to], ...] the floating islands of a sky circuit:
 *                  everywhere else the road is a bridge over the clouds;
 *   opts.banks     berm zones [[from, to, maxBank], ...] (see spline.js).
 */
NK.tracks = (function () {
  'use strict';

  const TAU = Math.PI * 2;
  const wrap = (a) => { a %= TAU; return a < 0 ? a + TAU : a; };

  // A driving line is written in metres and signed degrees. Right is positive.
  // A turn [degrees, entryRadius, exitRadius?] integrates curvature along
  // arc length. A decreasing radius tightens the corner, an increasing one
  // opens it. Opposed turns form an S. Chicanes return to the same heading.
  const sBend = (a, r, b, r2) => [[a, r], [-Math.sign(a) * b, r2]];
  const chicane = (a, r, link) => [[a, r], link, [-2 * a, r], link, [a, r]];
  const hairpin = (side, r, out = r) => [side * 180, r, out];
  const sweep = (degrees, r, out = r) => [degrees, r, out];

  function buildRoute(layout) {
    // Integrate each turn in its own frame. The two unmeasured straights
    // (null) are the exact tangent joins that close the circuit. Solve
    // both lengths together, so changing a radius never leaves a seam.
    let h = 0, x = 0, z = 0, turn = 0;
    const joins = [];
    const parts = layout.route.map((cmd) => {
      const p = { h, len: 0, dx: Math.sin(h), dz: -Math.cos(h) };
      if (cmd === null) joins.push(p);
      else if (Number.isFinite(cmd) && cmd > 0) {
        p.len = cmd;
        x += p.dx * cmd;
        z += p.dz * cmd;
      } else {
        if (!Array.isArray(cmd) || !cmd.every(Number.isFinite)) throw new Error('Invalid route segment: ' + cmd);
        const [deg, r, end = r] = cmd;
        if (!deg || !(r > 0 && end > 0)) throw new Error('Invalid turn: ' + cmd);
        const angle = deg * Math.PI / 180;
        const k0 = Math.sign(deg) / r, k1 = Math.sign(deg) / end;
        p.len = 2 * angle / (k0 + k1);
        p.corner = ++turn; p.r = r; p.end = end; p.deg = deg;
        const n = Math.max(3, Math.ceil(p.len / 7));
        const ds = p.len / n;
        p.path = [];
        let a = 0, b = 0;
        for (let i = 0; i < n; i++) {
          p.path.push([a, b]);
          const t = (i + 0.5) / n;
          const yaw = h + p.len * t * (k0 + (k1 - k0) * t / 2);
          a += Math.sin(yaw) * ds; b -= Math.cos(yaw) * ds;
        }
        x += a; z += b; h += angle;
        p.dx = a / p.len; p.dz = b / p.len;
      }
      return p;
    });
    if (joins.length !== 2 || Math.abs(Math.abs(h) - TAU) > 1e-6) throw new Error('Route needs two joins and one full turn');
    const [a, b] = joins, det = a.dx * b.dz - a.dz * b.dx;
    if (Math.abs(det) < 0.01) throw new Error('Parallel tangent joins');
    a.len = (z * b.dx - x * b.dz) / det;
    b.len = (x * a.dz - z * a.dx) / det;
    if (!(a.len > 5 && b.len > 5)) throw new Error('Reverse tangent join: ' + [a.len,b.len].map(Math.round));
    const length = parts.reduce((s, p) => s + p.len, 0);
    const sections = [], points = [], corners = [];
    let distance = 0;
    x = 0; z = 0;
    for (const p of parts) {
      const start = distance / length;
      const n = p.path ? p.path.length : Math.ceil(p.len / 9);
      for (let i = 0; i < n; i++) {
        const s = p.len * i / n;
        const [dx, dz] = p.path ? p.path[i] : [p.dx * s, p.dz * s];
        points.push([x + dx, z + dz, elevationAt(layout.elev, (distance + s) / length)]);
      }
      distance += p.len;
      const section = { from: start, to: distance / length, len: p.len, kind: p.path ? 'bend' : 'straight' };
      if (p.path) {
        const sign = Math.sign(p.deg);
        corners.push([x + sign * p.r * Math.cos(p.h), z + sign * p.r * Math.sin(p.h), p.r]);
        Object.assign(section, { corner: p.corner, turn: sign > 0 ? 'R' : 'L', r: p.r, endRadius: p.end, deg: Math.abs(p.deg) });
      }
      sections.push(section);
      x += p.dx * p.len; z += p.dz * p.len;
    }
    return { points, corners, sections, length };
  }

  /* ── Layout builder: a belt around corner circles ───────────────────── */
  function buildLayout(layout) {
    if (layout.route) return buildRoute(layout);
    const C = layout.corners.map((c) => ({ x: c[0], z: c[1], r: c[2], s: c[3] === 'R' ? 1 : -1 }));
    const n = C.length;

    const lines = [];
    for (let i = 0; i < n; i++) {
      const A = C[i], B = C[(i + 1) % n];
      const dx = B.x - A.x, dz = B.z - A.z;
      const D = Math.hypot(dx, dz);
      const q = B.s * B.r - A.s * A.r;
      if (Math.abs(q) >= D) throw new Error('corners ' + (i + 1) + ' and ' + ((i + 1) % n + 1) + ' are too close to join');
      const phi = Math.atan2(dz, dx);
      const h = phi + Math.acos(q / D);
      const rx = Math.cos(h), rz = Math.sin(h);
      lines.push({ h: h, ax: A.x - A.s * A.r * rx, az: A.z - A.s * A.r * rz, len: D * Math.sin(h - phi) });
    }

    const pieces = [];
    const last = lines[n - 1];
    const start = layout.start;
    if (!(start > 0 && start < last.len)) throw new Error('start must sit on the final straight (0..' + last.len.toFixed(0) + ' m)');
    const back = last.len - start;
    pieces.push({ kind: 'line', x: last.ax + Math.sin(last.h) * back, z: last.az - Math.cos(last.h) * back, h: last.h, len: start });
    for (let i = 0; i < n; i++) {
      const hIn = lines[(i - 1 + n) % n].h, hOut = lines[i].h;
      const sweep = C[i].s > 0 ? wrap(hOut - hIn) : wrap(hIn - hOut);
      pieces.push({ kind: 'arc', c: C[i], corner: i + 1, hIn: hIn, sweep: sweep, len: C[i].r * sweep });
      pieces.push({ kind: 'line', x: lines[i].ax, z: lines[i].az, h: lines[i].h, len: i < n - 1 ? lines[i].len : back });
    }

    let total = 0;
    pieces.forEach((p) => { total += p.len; });

    const points = [];
    const sections = [];
    let acc = 0;
    pieces.forEach((p) => {
      if (p.len < 3) { acc += p.len; return; }
      const steps = Math.max(p.kind === 'arc' ? 2 : 1, Math.ceil(p.len / (p.kind === 'arc' ? 14 : 25)));
      for (let k = 0; k < steps; k++) {
        const d = p.len * k / steps;
        let x, z;
        if (p.kind === 'line') { x = p.x + Math.sin(p.h) * d; z = p.z - Math.cos(p.h) * d; }
        else {
          const h = p.hIn + p.c.s * d / p.c.r;
          x = p.c.x - p.c.s * p.c.r * Math.cos(h); z = p.c.z - p.c.s * p.c.r * Math.sin(h);
        }
        points.push([round2(x), round2(z), round2(elevationAt(layout.elev, (acc + d) / total))]);
      }
      sections.push(p.kind === 'arc'
        ? { kind: 'bend', corner: p.corner, turn: p.c.s > 0 ? 'R' : 'L', r: p.c.r, deg: Math.round(p.sweep * 180 / Math.PI), from: acc / total, to: (acc + p.len) / total, len: p.len }
        : { kind: 'straight', from: acc / total, to: (acc + p.len) / total, len: p.len });
      acc += p.len;
    });
    return { points: points, sections: sections, length: total };
  }

  function round2(v) { return Math.round(v * 100) / 100; }

  function elevationAt(keys, f) {
    const n = keys ? keys.length : 0;
    if (!n) return 0;
    let i = n - 1;
    for (let k = 0; k < n; k++) if (keys[k][0] <= f) i = k;
    const a = keys[i], b = keys[(i + 1) % n];
    let span = b[0] - a[0]; if (span <= 0) span += 1;
    let t = f - a[0]; if (t < 0) t += 1;
    const u = Math.min(1, t / span);
    return a[1] + (b[1] - a[1]) * u * u * (3 - 2 * u);
  }

  const CUPS = [
    { id: 'sunshine', name: 'Sunshine Cup', emoji: '☀️', tracks: ['meadow', 'shores', 'candy', 'dunes'] },
    { id: 'moonlight', name: 'Moonlight Cup', emoji: '🌙', tracks: ['frost', 'spooky', 'lava', 'starlight'] },
    { id: 'wonder', name: 'Wonder Cup', emoji: '🎢', tracks: ['jungle', 'isles', 'reef', 'dino'] },
    { id: 'dream', name: 'Dream Cup', emoji: '💫', tracks: ['toybox', 'carnival', 'neon', 'factory'] },
    { id: 'champions', name: 'Champions Cup', emoji: '🏆', tracks: ['gridiron', 'homerun', 'skate', 'minigolf'] },
    { id: 'cosmic', name: 'Cosmic Cup', emoji: '🚀', tracks: ['moonbase', 'asteroid', 'saturn', 'supernova'] }
  ];

  // Compact authoring helpers. Positions stay as lap fractions, so features
  // follow the same measured road as the renderer and race simulation.
  const allLanes = [0, 1, 2, 3, 4];
  const rows = (list) => list.map(([at, lanes]) => ({ at, lanes }));
  // A coin line's lane may be a path, [2, 3]: a run of coins in each lane in turn.
  const coins = (list) => list.map(([from, to, lane]) => ({ from, to, lane }));
  const hazards = (list) => list.map(([at, kind, lanes, period, phase]) => ({ at, kind, lanes, period: period || 0, phase: phase || 0 }));
  const edges = (list) => list.map(([from, to, left, right]) => ({ from, to, left, right }));
  const landmarks = (list) => list.map(([at, side, off, prop]) => ({ at, side, off, prop }));
  const features = (boxes, pads, boosts, coinLines, ramps, danger) => ({
    itemRows: boxes.map((at) => ({ at, lanes: allLanes.slice() })), padRows: rows(pads), boostPads: rows(boosts),
    coins: coins(coinLines), ramps: ramps.map(([at, kind, lanes, gap]) => (gap ? { at, kind, lanes, gap } : { at, kind, lanes })),
    hazards: hazards(danger)
  });

  const DEFS = {
    meadow: {
      name: 'Meadow Circuit', cup: 'sunshine', theme: 'meadow', seed: 1101,
      blurb: 'Ride the long farm bend, hop the creek and follow the balloon through a grassy S.',
      opts: { bankGain: 9, bankMax: 0.18, scale: 1, banks: [[0.15, 0.245, 0.28], [0.666, 0.745, 0.35]] },
      layout: { route: [170, sweep(98, 147, 88), 85, [82, 88], 136, ...sBend(26, 145, 26, 146), 90, [95, 83], null, [85, 100], null],
        elev: [[0, 0], [0.1, 1], [0.18, 6], [0.299, 0], [0.405, 4], [0.478, 1], [0.586, 5], [0.73, 0], [0.836, 4], [0.938, 0]] },
      edges: edges([[0.114, 0.246, 'verge', 'wall'], [0.38, 0.465, 'wall', 'wall'], [0.632, 0.762, 'verge', 'wall']]),
      features: features([0.049, 0.331, 0.611], [[0.178, [1, 2, 3]], [0.525, [0, 1, 2]], [0.805, [2, 3, 4]]],
        [[0.088, [2, 3]], [0.257, [3, 4]], [0.478, [1, 2]], [0.753, [2, 3]], [0.912, [1, 2]]],
        [[0.061, 0.106, [2, 3]], [0.163, 0.209, [3, 2]], [0.25, 0.322, [3, 2, 1]], [0.352, 0.392, [1, 2]], [0.486, 0.531, [2, 1]], [0.566, 0.606, [1, 2]], [0.683, 0.737, [3, 2]], [0.847, 0.918, [2, 3, 4]]],
        [[0.423, 'jump', allLanes, 'creek']],
        [[0.139, 'block', [0, 1]], [0.294, 'puddle', [0, 1]], [0.659, 'roller', [0, 1], 8, 0.2], [0.838, 'block', [3, 4]]]),
      pieces: [{ kind: 'ring', at: 0.436, lanes: [0, 1, 2, 3, 4] }],
      landmarks: landmarks([[0.56, -1, 72, 'hot_air_balloon'], [0.824, -1, 56, 'water_tower']])
    },
    shores: {
      name: 'Sandy Shores', cup: 'sunshine', theme: 'shores', seed: 1202,
      blurb: 'Skim the inlet, then chase a double line of boosts under the pier.',
      opts: { bankGain: 10, bankMax: 0.2, scale: 1, banks: [[0.166, 0.241, 0.34], [0.417, 0.485, 0.32], [0.688, 0.743, 0.27]] },
      layout: { route: [84, [-46, 140], 44, [-101, 82, 68], 109, [58, 88], 38, [-112, 72], 152, [-69, 90], null, [-90, 70], null],
        elev: [[0, 0], [0.098, 4], [0.205, 1], [0.296, 5], [0.404, 0], [0.501, 7], [0.58, 1], [0.687, 2], [0.777, 1], [0.848, 6], [0.94, 0]] },
      edges: edges([[0.15, 0.257, 'wall', 'verge'], [0.282, 0.339, 'verge', 'drop'], [0.438, 0.49, 'wall', 'verge'], [0.496, 0.581, 'wall', 'wall'], [0.622, 0.668, 'drop', 'verge'], [0.699, 0.814, 'wall', 'wall'], [0.826, 0.881, 'wall', 'verge']]),
      features: features([0.092, 0.425, 0.638, 0.883], [[0.232, [1, 2]], [0.591, [1, 2, 3]], [0.813, [0, 1]]],
        [[0.045, [1, 2]], [0.328, [3, 4]], [0.461, [0, 1]], [0.728, [0, 1]], [0.747, [3, 4]], [0.779, [1, 2]]],
        [[0.046, 0.093, [2, 1]], [0.133, 0.169, [2, 1]], [0.223, 0.275, [1, 2]], [0.334, 0.396, [3, 2, 1]], [0.422, 0.475, [1, 0]], [0.586, 0.629, [1, 2]], [0.717, 0.751, [1, 0]], [0.767, 0.807, [2, 1]], [0.865, 0.901, [1, 2]]],
        [[0.523, 'leap', allLanes, 'inlet']],
        [[0.194, 'block', [3, 4]], [0.303, 'roller', [1, 2], 6, 0.3], [0.387, 'puddle', [3, 4]], [0.612, 'block', [0, 1]], [0.857, 'roller', [2, 3], 7, 0.22]]),
      pieces: [{ kind: 'tunnel', at: 0.707, len: 141, side: -1 }],
      landmarks: landmarks([[0.233, 1, 68, 'lighthouse'], [0.741, -1, 59, 'pier']])
    },
    candy: {
      name: 'Candy Canyon', cup: 'sunshine', theme: 'candy', seed: 1303,
      blurb: 'Glide from the cake summit over chocolate, then take the left or right road around a candy island.',
      opts: { bankGain: 10, bankMax: 0.2, scale: 1, banks: [[0.073, 0.128, 0.29], [0.344, 0.398, 0.35], [0.532, 0.627, 0.38]] },
      layout: { route: [99, [68, 84], 55, [65, 74], 158, [68, 95, 66], 65, [-58, 68], 49, [129, 76], null, [88, 69], null],
        elev: [[0, 0], [0.07, 1], [0.2, 13], [0.247, 13], [0.365, 0], [0.464, 6], [0.577, 1], [0.635, 4], [0.789, 4], [0.868, 9], [0.949, 0]] },
      edges: edges([[0.105, 0.133, 'wall', 'drop'], [0.204, 0.346, 'wall', 'wall'], [0.435, 0.488, 'wall', 'verge'], [0.535, 0.635, 'verge', 'wall'], [0.639, 0.781, 'wall', 'wall'], [0.812, 0.867, 'verge', 'drop']]),
      features: features([0.037, 0.392, 0.603, 0.827], [[0.129, [0, 1, 2]], [0.514, [3, 4]], [0.916, [1, 2, 3]]],
        [[0.166, [2, 3]], [0.224, [3, 4]], [0.353, [0, 1, 2]], [0.535, [3, 4]], [0.701, [0, 1]], [0.727, [3, 4]], [0.863, [1, 2]]],
        [[0.063, 0.103, [2, 3]], [0.121, 0.158, [1, 0]], [0.186, 0.234, [2, 3]], [0.341, 0.414, [3, 2, 1]], [0.44, 0.48, [1, 0]], [0.521, 0.585, [2, 3, 4]], [0.611, 0.647, [3, 2]], [0.688, 0.728, [0, 1]], [0.837, 0.871, [3, 2]], [0.886, 0.926, [2, 1]]],
        [[0.248, 'glide', allLanes, 'choco']],
        [[0.091, 'roller', [3, 4], 6, 0.15], [0.194, 'block', [0, 1]], [0.369, 'puddle', [0, 1]], [0.484, 'block', [2, 3]], [0.567, 'roller', [0, 1], 5.5, 0.55], [0.802, 'puddle', [3, 4]]]),
      pieces: [{ kind: 'split', at: 0.663, len: 129, side: 1 }],
      landmarks: landmarks([[0.209, -1, 69, 'giant_cake'], [0.812, -1, 76, 'giant_cake']])
    },
    dunes: {
      name: 'Dusty Dunes', cup: 'sunshine', theme: 'dunes', seed: 1404,
      blurb: 'Flick through the desert S and spring across two cuts in the red canyon in quick succession.',
      opts: { bankGain: 11, bankMax: 0.21, scale: 1, banks: [[0.069, 0.15, 0.33], [0.183, 0.291, 0.37], [0.667, 0.728, 0.36]] },
      layout: { route: [86, ...sBend(-43, 81, 43, 77), 37, [-124, 84, 65], null, [-56, 69], 335, [-86, 78], 72, [-94, 95], null],
        elev: [[0, 0], [0.064, 2], [0.153, 8], [0.258, 1], [0.378, 9], [0.423, 12], [0.507, 6], [0.581, 13], [0.72, 1], [0.819, 5], [0.933, 0]] },
      edges: edges([[0.074, 0.147, 'wall', 'verge'], [0.245, 0.317, 'verge', 'drop'], [0.34, 0.401, 'drop', 'verge'], [0.409, 0.65, 'wall', 'wall'], [0.686, 0.727, 'verge', 'wall'], [0.819, 0.89, 'drop', 'wall']]),
      features: features([0.079, 0.294, 0.514, 0.859], [[0.197, [1, 2]], [0.386, [2, 3, 4]], [0.754, [0, 1]]],
        [[0.051, [1, 2]], [0.14, [3, 4]], [0.356, [0, 1]], [0.434, [2, 3]], [0.568, [1, 2]], [0.791, [2, 3]], [0.914, [3, 4]]],
        [[0.042, 0.079, [2, 1]], [0.112, 0.152, [2, 3]], [0.183, 0.255, [2, 1, 0]], [0.279, 0.319, [0, 1]], [0.338, 0.376, [1, 0]], [0.386, 0.432, [2, 3]], [0.513, 0.564, [2, 1]], [0.664, 0.729, [2, 1, 0]], [0.76, 0.811, [1, 2]], [0.879, 0.919, [2, 3]]],
        [[0.454, 'jump', allLanes, 'canyon'], [0.587, 'leap', allLanes, 'canyon']],
        [[0.106, 'roller', [0, 1], 6, 0.33], [0.236, 'block', [3, 4]], [0.323, 'puddle', [3, 4]], [0.677, 'block', [3, 4]], [0.727, 'roller', [2, 3], 7, 0.2], [0.832, 'puddle', [0, 1]]]),
      pieces: [{ kind: 'ring', at: 0.256, lanes: [2, 3] }],
      landmarks: landmarks([[0.237, 1, 68, 'pyramid'], [0.827, 1, 54, 'cat_statue']])
    },
    frost: {
      name: 'Frosty Peaks', cup: 'moonlight', theme: 'frost', seed: 2101,
      blurb: 'Take the short ski jump or stay low, soar across the ice and dodge snowballs in the summit chicane.',
      opts: { bankGain: 11, bankMax: 0.21, scale: 1, banks: [[0.12, 0.165, 0.35], [0.243, 0.295, 0.39], [0.474, 0.531, 0.42], [0.791, 0.817, 0.38]] },
      layout: { route: [153, [85, 93, 67], 72, [95, 72], 154, ...chicane(30, 89, 12), 75, [102, 68], null, [78, 65], null],
        elev: [[0, 0], [0.083, 3], [0.173, 1], [0.302, 14], [0.346, 14], [0.46, 1], [0.545, 10], [0.651, 0], [0.778, 13], [0.888, 2], [0.952, 0]] },
      edges: edges([[0.123, 0.189, 'wall', 'drop'], [0.209, 0.3, 'drop', 'wall'], [0.315, 0.433, 'wall', 'wall'], [0.458, 0.501, 'wall', 'verge'], [0.526, 0.566, 'verge', 'wall'], [0.657, 0.714, 'drop', 'verge'], [0.754, 0.792, 'wall', 'drop']]),
      features: features([0.119, 0.295, 0.461, 0.774], [[0.24, [1, 2, 3]], [0.594, [3, 4]], [0.887, [0, 1]]],
        [[0.088, [3, 4]], [0.178, [2, 3]], [0.324, [1, 2]], [0.441, [2, 3]], [0.527, [0, 1, 2]], [0.709, [3, 4]], [0.938, [0, 1]]],
        [[0.093, 0.129, [2, 1]], [0.157, 0.197, [3, 2]], [0.216, 0.265, [2, 3]], [0.274, 0.316, [3, 2]], [0.435, 0.475, [2, 1]], [0.498, 0.534, [1, 2]], [0.555, 0.627, [3, 2, 3]], [0.675, 0.709, [2, 1]], [0.739, 0.777, [3, 2]], [0.804, 0.844, [2, 1]], [0.882, 0.931, [1, 0]]],
        [[0.039, 'jump', [1, 2]], [0.341, 'glide', allLanes, 'crevasse']],
        [[0.151, 'snowball', [0, 1], 5, 0.15], [0.264, 'puddle', [0, 1]], [0.419, 'block', [3, 4]], [0.489, 'snowball', [3, 4], 4.7, 0.78], [0.563, 'snowball', [0, 1], 5.4, 0.3], [0.64, 'block', [3, 4]], [0.851, 'puddle', [3, 4]]]),
      pieces: [{ kind: 'ring', at: 0.368, lanes: [1, 2, 3] },
        { kind: 'ring', at: 0.396, lanes: [1, 2, 3] }],
      landmarks: landmarks([[0.159, -1, 53, 'igloo'], [0.702, 1, 51, 'ice_arch']])
    },
    spooky: {
      name: 'Spooky Woods', cup: 'moonlight', theme: 'spooky', seed: 2202,
      blurb: 'Thread a lantern tunnel, slip past swinging ghosts and choose a road through the haunted wood.',
      opts: { bankGain: 10, bankMax: 0.23, scale: 1, banks: [[0.07, 0.122, 0.34], [0.33, 0.37, 0.38], [0.412, 0.472, 0.43], [0.704, 0.807, 0.45]] },
      layout: { route: [90, [-76, 66, 98], 116, [-104, 64], 34, [57, 74], 18, [-139, 60], 38, [60, 64], null, [-158, 66], null],
        elev: [[0, 0], [0.11, 6], [0.189, 0], [0.295, 10], [0.371, 2], [0.449, 8], [0.529, 3], [0.712, 3], [0.784, 11], [0.892, 0], [0.95, 2]] },
      edges: edges([[0.112, 0.255, 'wall', 'wall'], [0.266, 0.306, 'verge', 'drop'], [0.343, 0.457, 'wall', 'drop'], [0.492, 0.511, 'drop', 'verge'], [0.551, 0.696, 'wall', 'wall'], [0.734, 0.778, 'drop', 'wall'], [0.828, 0.886, 'wall', 'verge']]),
      features: features([0.057, 0.262, 0.523, 0.831], [[0.185, [2, 3]], [0.376, [0, 1]], [0.719, [1, 2, 3]]],
        [[0.109, [1, 2]], [0.219, [0, 1]], [0.337, [3, 4]], [0.418, [0, 1]], [0.608, [0, 1]], [0.646, [3, 4]], [0.769, [1, 2]], [0.913, [2, 3]]],
        [[0.047, 0.087, [2, 1]], [0.132, 0.19, [2, 3]], [0.228, 0.268, [1, 0]], [0.305, 0.345, [3, 4]], [0.378, 0.456, [2, 1, 0]], [0.48, 0.527, [1, 0]], [0.601, 0.641, [3, 4]], [0.711, 0.785, [2, 1, 2]], [0.807, 0.847, [1, 2]], [0.866, 0.913, [3, 2]]],
        [],
        [[0.096, 'swing', [3, 4], 7, 0.6], [0.207, 'block', [0, 1]], [0.297, 'puddle', [0, 1]], [0.348, 'swing', [0, 1], 5, 0.2], [0.444, 'roller', [3, 4], 6, 0.37], [0.555, 'block', [2, 3]], [0.774, 'swing', [3, 4], 6, 0.44], [0.887, 'roller', [0, 1], 8, 0.86]]),
      pieces: [{ kind: 'tunnel', at: 0.131, len: 152, side: 1 },
        { kind: 'split', at: 0.585, len: 117, side: -1 },
        { kind: 'ring', at: 0.856, lanes: [1, 2] }],
      landmarks: landmarks([[0.596, 1, 87, 'haunted_house'], [0.143, -1, 48, 'bell_tower']])
    },
    lava: {
      name: 'Lava Castle', cup: 'moonlight', theme: 'lava', seed: 2303,
      blurb: 'Drop into a fortress tunnel, ride the cauldron wall and glide over the moat between lava bursts.',
      opts: { bankGain: 11, bankMax: 0.22, scale: 1, banks: [[0.061, 0.111, 0.43], [0.238, 0.299, 0.41], [0.416, 0.462, 0.44], [0.522, 0.651, 0.46]] },
      layout: { route: [76, [102, 57], 141, [112, 65], 122, [-109, 61], 68, hairpin(1, 63), null, [75, 68], null],
        elev: [[0, 0], [0.1, 8], [0.183, 2], [0.281, 12], [0.39, 0], [0.471, 7], [0.542, 2], [0.655, 14], [0.696, 14], [0.81, 1], [0.884, 8], [0.968, 0]] },
      edges: edges([[0, 0.102, 'wall', 'wall'], [0.102, 0.209, 'drop', 'drop'], [0.209, 0.247, 'wall', 'drop'], [0.247, 0.391, 'wall', 'wall'], [0.391, 0.478, 'drop', 'wall'], [0.478, 0.797, 'wall', 'wall'], [0.797, 0.87, 'drop', 'drop'], [0.87, 1, 'wall', 'wall']]),
      features: features([0.043, 0.219, 0.417, 0.807], [[0.166, [1, 2]], [0.353, [1, 2, 3]], [0.663, [3, 4]], [0.925, [0, 1, 2]]],
        [[0.091, [3, 4]], [0.264, [2, 3]], [0.315, [0, 1]], [0.45, [1, 2]], [0.585, [3, 4]], [0.781, [1, 2]], [0.893, [0, 1]]],
        [[0.041, 0.109, [2, 3, 2]], [0.143, 0.197, [2, 1]], [0.216, 0.285, [3, 2, 3]], [0.307, 0.347, [1, 0]], [0.37, 0.418, [1, 2]], [0.483, 0.523, [3, 2]], [0.583, 0.634, [2, 3]], [0.793, 0.858, [2, 1]], [0.88, 0.92, [1, 2]]],
        [[0.687, 'glide', allLanes, 'moat']],
        [[0.111, 'burst', [0, 1, 2], 6, 0.1], [0.19, 'roller', [3, 4], 6.5, 0.5], [0.277, 'block', [0, 1]], [0.373, 'burst', [3, 4], 5, 0.45], [0.477, 'geyser', [0, 1], 5.7, 0.4], [0.637, 'burst', [0, 1, 2], 5.6, 0.83], [0.844, 'puddle', [1, 2]], [0.901, 'burst', [3, 4], 6, 0.76]]),
      pieces: [{ kind: 'tunnel', at: 0.303, len: 108, side: -1 },
        { kind: 'halfpipe', at: 0.525, len: 133, side: 1 }],
      landmarks: landmarks([[0.296, -1, 66, 'castle_gate'], [0.749, 1, 96, 'volcano']])
    },
    starlight: {
      name: 'Starlight Road', cup: 'moonlight', theme: 'starlight', seed: 2404,
      blurb: 'Glide off a rainbow crest, loop through the stars and corkscrew toward the moon.',
      opts: { bankGain: 11, bankMax: 0.25, scale: 1, banks: [[0.066, 0.153, 0.45], [0.274, 0.313, 0.41], [0.402, 0.462, 0.48], [0.843, 0.891, 0.39]] },
      layout: { route: [86, [-124, 64, 84], 152, [60, 68], 79, [-146, 58], 203, [-60, 76], null, [-90, 61], null],
        elev: [[0, 0], [0.056, 4], [0.159, 14], [0.182, 14], [0.304, 0], [0.387, 8], [0.472, 1], [0.611, 1], [0.654, -3], [0.85, -3], [0.916, 4], [0.973, 0]] },
      edges: edges([[0, 0.04, 'wall', 'wall'], [0.04, 0.163, 'drop', 'drop'], [0.163, 0.277, 'wall', 'wall'], [0.277, 0.49, 'drop', 'drop'], [0.49, 0.594, 'wall', 'wall'], [0.594, 0.667, 'drop', 'drop'], [0.667, 0.839, 'wall', 'wall'], [0.839, 0.942, 'drop', 'drop'], [0.942, 1, 'wall', 'wall']]),
      features: features([0.089, 0.337, 0.623], [[0.272, [3, 4]], [0.463, [0, 1]], [0.898, [2, 3]]],
        [[0.048, [0, 1]], [0.136, [2, 3]], [0.312, [2, 3]], [0.401, [3, 4]], [0.665, [2, 3]], [0.829, [1, 2]]],
        [[0.065, 0.113, [1, 0]], [0.133, 0.169, [3, 2]], [0.27, 0.338, [2, 3, 4]], [0.356, 0.396, [2, 1]], [0.419, 0.464, [3, 4]], [0.593, 0.633, [2, 1]], [0.642, 0.678, [1, 2]], [0.824, 0.862, [2, 1]], [0.874, 0.935, [2, 3, 4]]],
        [[0.188, 'glide', allLanes, 'void']],
        [[0.114, 'block', [3, 4]], [0.305, 'roller', [0, 1], 6, 0.3], [0.384, 'geyser', [0, 1], 5, 0.52], [0.437, 'puddle', [0, 1]], [0.602, 'roller', [3, 4], 5, 0.6], [0.817, 'geyser', [3, 4], 6, 0.66], [0.871, 'block', [0, 1]]]),
      pieces: [{ kind: 'ring', at: 0.222, lanes: [0, 1, 2, 3, 4] },
        { kind: 'loop', at: 0.518, side: -1 },
        { kind: 'corkscrew', at: 0.703, len: 125, side: 1 }],
      landmarks: landmarks([[0.444, 1, 101, 'space_station'], [0.813, -1, 112, 'moon_big']])
    },
    jungle: {
      name: 'Jungle Falls', cup: 'wonder', theme: 'jungle', seed: 3101,
      blurb: 'Punch through temple falls, launch into a river gorge and climb a jungle loop before the stone head hairpin.',
      opts: { bankGain: 12, bankMax: 0.24, scale: 1, banks: [[0.117, 0.184, 0.48], [0.23, 0.253, 0.45], [0.334, 0.403, 0.47], [0.562, 0.593, 0.49], [0.786, 0.901, 0.55]] },
      layout: { route: [155, [112, 77, 58], 32, [-69, 54], 94, [137, 61], 200, [74, 52], null, [-66, 57], 54, [172, 65], null],
        elev: [[0, 0], [0.097, 2], [0.165, 9], [0.27, 0], [0.401, 14], [0.449, 14], [0.565, 2], [0.73, 2], [0.816, 10], [0.928, 0]] },
      edges: edges([[0.085, 0.114, 'wall', 'wall'], [0.172, 0.224, 'verge', 'drop'], [0.256, 0.322, 'drop', 'wall'], [0.381, 0.415, 'verge', 'wall'], [0.419, 0.549, 'wall', 'wall'], [0.552, 0.6, 'drop', 'wall'], [0.606, 0.695, 'wall', 'wall'], [0.702, 0.758, 'wall', 'verge'], [0.787, 0.898, 'verge', 'wall']]),
      features: features([0.056, 0.247, 0.407, 0.797], [[0.185, [2, 3]], [0.369, [0, 1, 2]], [0.565, [2, 3]], [0.901, [1, 2, 3]]],
        [[0.149, [3, 4]], [0.297, [0, 1]], [0.347, [2, 3]], [0.431, [3, 4]], [0.727, [0, 1]], [0.824, [3, 4]]],
        [[0.123, 0.187, [3, 2, 1]], [0.199, 0.238, [2, 1]], [0.262, 0.307, [1, 0]], [0.346, 0.386, [3, 2]], [0.408, 0.443, [2, 3]], [0.546, 0.581, [3, 2]], [0.706, 0.746, [1, 0]], [0.768, 0.842, [1, 2, 3]], [0.857, 0.91, [3, 4]]],
        [[0.449, 'glide', allLanes, 'gorge']],
        [[0.136, 'roller', [0, 1], 7, 0.2], [0.208, 'block', [3, 4]], [0.283, 'puddle', [2, 3]], [0.324, 'geyser', [0, 1], 5, 0.14], [0.54, 'roller', [0, 1], 6, 0.7], [0.742, 'block', [3, 4]], [0.837, 'geyser', [0, 1], 5.5, 0.67], [0.934, 'puddle', [3, 4]]]),
      pieces: [{ kind: 'falls', at: 0.095 },
        { kind: 'loop', at: 0.621, side: -1 },
        { kind: 'ring', at: 0.851, lanes: [0, 1, 2] }],
      landmarks: landmarks([[0.144, -1, 65, 'temple_big'], [0.821, 1, 46, 'stone_head']])
    },
    isles: {
      name: 'Floating Isles', cup: 'wonder', theme: 'isles', seed: 3202,
      blurb: 'Hop to a sky castle, loop on its bridge and soar through a waterfall with the cloud whales.',
      opts: { bankGain: 11, bankMax: 0.25, scale: 1, banks: [[0.057, 0.134, 0.49], [0.241, 0.282, 0.45], [0.33, 0.393, 0.52], [0.586, 0.639, 0.49], [0.825, 0.887, 0.44]] },
      layout: { route: [71, [-126, 62], 130, [101, 59], 16, [-157, 53], 249, [-94, 64], null, [-84, 79], null],
        elev: [[0, 0], [0.096, 8], [0.202, 1], [0.304, 11], [0.416, 0], [0.555, 0], [0.685, 14], [0.711, 14], [0.834, 1], [0.917, 6], [0.976, 0]] },
      edges: edges([[0, 0.037, 'wall', 'wall'], [0.037, 0.132, 'drop', 'drop'], [0.132, 0.23, 'wall', 'wall'], [0.23, 0.301, 'drop', 'wall'], [0.301, 0.406, 'verge', 'drop'], [0.406, 0.539, 'wall', 'wall'], [0.539, 0.646, 'drop', 'drop'], [0.646, 0.677, 'wall', 'drop'], [0.677, 0.804, 'wall', 'wall'], [0.804, 0.911, 'drop', 'drop'], [0.911, 1, 'wall', 'wall']]),
      features: features([0.069, 0.31, 0.656, 0.889], [[0.214, [0, 1]], [0.396, [2, 3]], [0.805, [0, 1, 2]]],
        [[0.114, [1, 2]], [0.288, [3, 4]], [0.377, [1, 2]], [0.576, [1, 2]], [0.69, [3, 4]], [0.842, [0, 1]], [0.931, [1, 2]]],
        [[0.046, 0.089, [2, 3]], [0.109, 0.147, [2, 1]], [0.217, 0.257, [3, 2]], [0.277, 0.34, [2, 3, 2]], [0.378, 0.418, [3, 2]], [0.557, 0.593, [2, 1]], [0.601, 0.655, [1, 2]], [0.664, 0.699, [2, 3]], [0.796, 0.861, [1, 0, 1]], [0.88, 0.92, [2, 1]]],
        [[0.161, 'leap', allLanes, 'sky'], [0.705, 'glide', allLanes, 'sky']],
        [[0.128, 'roller', [3, 4], 6, 0.4], [0.251, 'block', [0, 1]], [0.35, 'geyser', [0, 1, 2], 6, 0.7], [0.567, 'puddle', [3, 4]], [0.612, 'roller', [0, 1], 5.5, 0.44], [0.68, 'block', [0, 1]], [0.851, 'geyser', [3, 4], 5, 0.12], [0.92, 'puddle', [3, 4]]]),
      pieces: [{ kind: 'ring', at: 0.182, lanes: [0, 1, 2, 3, 4] },
        { kind: 'loop', at: 0.448, side: 1 },
        { kind: 'falls', at: 0.743, air: true }],
      islands: [[0.875, 0.162], [0.2, 0.421], [0.539, 0.71], [0.768, 0.84]],
      landmarks: landmarks([[0.788, -1, 117, 'sky_whale'], [0.315, 1, 127, 'sky_castle']])
    },
    reef: {
      name: 'Coral Reef', cup: 'wonder', theme: 'reef', seed: 3303,
      blurb: 'Dive through coral rings, burst through a bubble gate and roll upside down over the deep reef.',
      opts: { bankGain: 12, bankMax: 0.25, scale: 1, banks: [[0.063, 0.094, 0.41], [0.128, 0.187, 0.5], [0.307, 0.35, 0.49], [0.386, 0.479, 0.54], [0.611, 0.656, 0.5], [0.823, 0.859, 0.53]] },
      layout: { route: [74, [-65, 63], 44, [-94, 54], 158, [112, 53], 23, [-156, 58], 182, [-80, 65], null, [-77, 53], null],
        elev: [[0, 0], [0.113, 11], [0.218, 0], [0.286, 4], [0.375, -3], [0.502, 11], [0.518, 11], [0.64, 0], [0.845, 0], [0.926, 8], [0.992, 0]] },
      edges: edges([[0.105, 0.172, 'verge', 'wall'], [0.184, 0.285, 'wall', 'wall'], [0.294, 0.366, 'wall', 'verge'], [0.417, 0.462, 'verge', 'drop'], [0.482, 0.608, 'wall', 'wall'], [0.617, 0.654, 'wall', 'verge'], [0.665, 0.821, 'wall', 'wall'], [0.838, 0.904, 'verge', 'wall']]),
      features: features([0.032, 0.206, 0.459, 0.838], [[0.143, [3, 4]], [0.338, [1, 2]], [0.627, [0, 1]], [0.934, [1, 2, 3]]],
        [[0.088, [0, 1]], [0.19, [2, 3]], [0.316, [3, 4]], [0.407, [0, 1]], [0.493, [1, 2]], [0.866, [0, 1]]],
        [[0.046, 0.089, [2, 1]], [0.113, 0.153, [2, 3]], [0.182, 0.256, [3, 2, 1]], [0.28, 0.318, [2, 3]], [0.353, 0.393, [2, 1]], [0.435, 0.488, [1, 0]], [0.604, 0.673, [1, 2, 3]], [0.818, 0.858, [1, 0]], [0.891, 0.931, [2, 1]]],
        [[0.513, 'glide', allLanes, 'trench']],
        [[0.105, 'geyser', [0, 1], 5, 0.42], [0.174, 'roller', [1, 2], 7, 0.24], [0.301, 'roller', [0, 1], 6, 0.3], [0.374, 'block', [3, 4]], [0.431, 'puddle', [3, 4]], [0.602, 'geyser', [3, 4], 6, 0.5], [0.878, 'roller', [2, 3], 6, 0.6], [0.915, 'block', [3, 4]]]),
      pieces: [{ kind: 'arches', at: 0.048, prop: 'coral_ring', count: 7, spacing: 14 },
        { kind: 'falls', at: 0.243, style: 'bubbles', gate: 'coral_gate' },
        { kind: 'ring', at: 0.556, lanes: [2, 3] },
        { kind: 'corkscrew', at: 0.695, len: 132, side: -1 }],
      landmarks: landmarks([[0.334, -1, 57, 'treasure_galleon'], [0.718, 1, 61, 'giant_turtle']])
    },
    dino: {
      name: 'Dino Valley', cup: 'wonder', theme: 'dino', seed: 3404,
      blurb: 'Jump a tar pit, thread a ribcage, then glide over river giants into a steep wall ride.',
      opts: { bankGain: 12, bankMax: 0.23, scale: 1, banks: [[0.052, 0.073, 0.43], [0.094, 0.139, 0.51], [0.2, 0.277, 0.52], [0.39, 0.443, 0.49], [0.632, 0.652, 0.44], [0.724, 0.809, 0.55]] },
      layout: { route: [61, ...chicane(37, 74, 8), 21, [103, 64], null, [113, 57], 219, [-71, 57], 83, [134, 60], 63, [81, 57], null],
        elev: [[0, 0], [0.093, 8], [0.173, 0], [0.277, 9], [0.355, 2], [0.468, 14], [0.493, 14], [0.615, 2], [0.705, 11], [0.783, 3], [0.885, 13], [0.995, 0]] },
      edges: edges([[0.068, 0.179, 'verge', 'wall'], [0.216, 0.275, 'wall', 'drop'], [0.278, 0.374, 'wall', 'wall'], [0.378, 0.429, 'wall', 'wall'], [0.463, 0.589, 'wall', 'wall'], [0.607, 0.658, 'verge', 'wall'], [0.674, 0.704, 'verge', 'drop'], [0.707, 0.818, 'wall', 'wall'], [0.839, 0.909, 'drop', 'wall']]),
      features: features([0.095, 0.258, 0.441, 0.865], [[0.217, [0, 1]], [0.398, [2, 3]], [0.638, [1, 2, 3]]],
        [[0.057, [3, 4]], [0.17, [0, 1]], [0.356, [3, 4]], [0.472, [1, 2]], [0.611, [3, 4]], [0.77, [3, 4]], [0.902, [0, 1]]],
        [[0.097, 0.137, [1, 0]], [0.178, 0.243, [2, 1, 2]], [0.257, 0.292, [2, 3]], [0.365, 0.408, [3, 2]], [0.439, 0.479, [2, 1]], [0.581, 0.626, [2, 3]], [0.655, 0.718, [1, 0, 1]], [0.753, 0.807, [3, 4]], [0.844, 0.913, [2, 1, 2]]],
        [[0.304, 'leap', allLanes, 'tarpit'], [0.496, 'glide', allLanes, 'dinoriver']],
        [[0.037, 'block', [0, 1]], [0.134, 'roller', [3, 4], 6, 0.49], [0.236, 'geyser', [3, 4], 5, 0.27], [0.379, 'puddle', [0, 1]], [0.464, 'block', [3, 4]], [0.614, 'roller', [0, 1], 6.5, 0.2], [0.683, 'geyser', [3, 4], 5, 0.7], [0.841, 'block', [3, 4]], [0.914, 'roller', [2, 3], 5, 0.18]]),
      pieces: [{ kind: 'arches', at: 0.384, prop: 'rib_arch', count: 5, spacing: 14 },
        { kind: 'halfpipe', at: 0.721, len: 124, side: -1 },
        { kind: 'ring', at: 0.836, lanes: [0, 1] }],
      landmarks: [
        { at: .109, side: 1, off: 36, prop: 'valley_rex', scale: 1.55, turn: .2 },
        { at: .178, side: -1, off: 33, prop: 'triceratops_big', scale: 2.05, turn: .43 },
        { at: .348, side: 1, off: 35, prop: 'stegosaurus', scale: 1.36, turn: -.24 },
        { at: .463, side: -1, off: 46, prop: 'long_neck', scale: .92, turn: .14 },
        { at: .61, side: -1, off: 37, prop: 'valley_rex', scale: 1.5, turn: .32 },
        { at: .86, side: 1, off: 36, prop: 'stegosaurus', scale: 1.4, turn: -.35 },
        { at: .946, side: -1, off: 44, prop: 'long_neck', scale: .9, turn: .36 }
      ]
    },
    toybox: {
      name: 'Toy Room', cup: 'dream', theme: 'toybox', seed: 4101,
      blurb: 'Roll through a toy corkscrew, chase bouncing balls and leap a ball pit into a bubble machine.',
      opts: { bankGain: 13, bankMax: 0.25, scale: 1, banks: [[0.163, 0.208, 0.51], [0.276, 0.345, 0.49], [0.456, 0.528, 0.56], [0.612, 0.681, 0.58], [0.857, 0.901, 0.47]] },
      layout: { route: [235, [91, 53], 63, [139, 58, 80], 112, [-147, 57], 89, [132, 52], 102, [52, 69], null, [93, 69], null],
        elev: [[0, 0], [0.179, 0], [0.296, 13], [0.412, 2], [0.503, 11], [0.578, 3], [0.685, 14], [0.794, 2], [0.883, 10], [0.977, 0]] },
      edges: edges([[0.028, 0.161, 'wall', 'wall'], [0.203, 0.248, 'drop', 'verge'], [0.253, 0.344, 'wall', 'verge'], [0.365, 0.445, 'wall', 'wall'], [0.452, 0.524, 'verge', 'wall'], [0.547, 0.603, 'wall', 'wall'], [0.63, 0.663, 'wall', 'drop'], [0.709, 0.741, 'drop', 'verge'], [0.789, 0.834, 'wall', 'wall'], [0.843, 0.907, 'verge', 'wall']]),
      features: features([0.169, 0.351, 0.546, 0.734, 0.884], [[0.284, [2, 3]], [0.475, [0, 1]], [0.673, [3, 4]], [0.841, [1, 2]]],
        [[0.206, [3, 4]], [0.326, [0, 1]], [0.369, [1, 2]], [0.445, [1, 2]], [0.591, [1, 2]], [0.689, [2, 3]], [0.909, [1, 2]]],
        [[0.149, 0.197, [2, 3]], [0.206, 0.243, [3, 4]], [0.252, 0.292, [3, 2]], [0.317, 0.361, [1, 2]], [0.461, 0.507, [2, 1]], [0.524, 0.596, [2, 3, 4]], [0.614, 0.65, [3, 2]], [0.683, 0.73, [2, 3]], [0.786, 0.852, [2, 1, 0]], [0.876, 0.924, [1, 2]]],
        [[0.385, 'leap', allLanes, 'ballpit']],
        [[0.226, 'swing', [0, 1, 2], 5, 0.4], [0.308, 'geyser', [3, 4], 5, 0.31], [0.451, 'roller', [3, 4], 6, 0.26], [0.507, 'swing', [3, 4], 5, 0.3], [0.575, 'puddle', [0, 1]], [0.627, 'swing', [0, 1], 5, 0.1], [0.709, 'block', [0, 1]], [0.763, 'roller', [3, 4], 5, 0.4], [0.932, 'geyser', [3, 4], 5, 0.58]]),
      pieces: [{ kind: 'corkscrew', at: 0.056, len: 118, side: -1 },
        { kind: 'arches', at: 0.263, prop: 'toy_arch', count: 6, spacing: 16 },
        { kind: 'falls', at: 0.818, style: 'bubbles', gate: 'bubble_machine_gate' }],
      landmarks: landmarks([[0.179, -1, 86, 'teddy_giant'], [0.596, 1, 68, 'toy_rocket_big']])
    },
    carnival: {
      name: 'Funfair', cup: 'dream', theme: 'carnival', seed: 4202,
      blurb: 'Race through a midway of lights, jump the bumper cars and exit a victory loop into confetti.',
      opts: { bankGain: 13, bankMax: 0.26, scale: 1, banks: [[0.065, 0.098, 0.48], [0.165, 0.217, 0.54], [0.324, 0.369, 0.52], [0.409, 0.477, 0.6], [0.646, 0.755, 0.57]] },
      layout: { route: [88, [-57, 72], null, [-134, 57], 119, [92, 58], 29, [-135, 54], 153, [68, 56], 22, [-194, 53], null],
        elev: [[0, 0], [0.133, 13], [0.227, 2], [0.301, 10], [0.402, 0], [0.508, 11], [0.625, 0], [0.735, 12], [0.774, 12], [0.885, 12], [0.994, 0]] },
      edges: edges([[0.066, 0.112, 'drop', 'wall'], [0.145, 0.221, 'wall', 'verge'], [0.226, 0.324, 'wall', 'wall'], [0.348, 0.378, 'verge', 'wall'], [0.407, 0.47, 'wall', 'drop'], [0.485, 0.583, 'wall', 'wall'], [0.593, 0.631, 'drop', 'wall'], [0.649, 0.742, 'verge', 'wall'], [0.766, 0.869, 'wall', 'wall'], [0.881, 0.93, 'wall', 'wall']]),
      features: features([0.075, 0.226, 0.467, 0.637], [[0.192, [1, 2]], [0.367, [2, 3]], [0.607, [3, 4]], [0.759, [0, 1]]],
        [[0.035, [1, 2]], [0.135, [3, 4]], [0.295, [0, 1]], [0.428, [1, 2]], [0.489, [3, 4]], [0.574, [1, 2]], [0.716, [0, 1]], [0.937, [2, 3]]],
        [[0.052, 0.121, [1, 2, 3]], [0.151, 0.198, [2, 1]], [0.223, 0.262, [3, 2]], [0.276, 0.328, [2, 1]], [0.385, 0.44, [1, 2]], [0.456, 0.493, [2, 3]], [0.578, 0.618, [3, 2]], [0.641, 0.692, [1, 0]], [0.712, 0.755, [1, 2]], [0.877, 0.917, [2, 1]]],
        [[0.505, 'leap', allLanes, 'bumpercars']],
        [[0.112, 'block', [0, 1]], [0.158, 'roller', [3, 4], 5, 0.36], [0.282, 'geyser', [2, 3], 6, 0.1], [0.336, 'puddle', [0, 1]], [0.411, 'roller', [3, 4], 6, 0.55], [0.573, 'block', [3, 4]], [0.672, 'geyser', [3, 4], 6, 0.3], [0.733, 'puddle', [3, 4]]]),
      pieces: [{ kind: 'arches', at: 0.145, prop: 'light_arch', count: 7, spacing: 14 },
        { kind: 'ring', at: 0.354, lanes: [1, 2, 3] },
        { kind: 'loop', at: 0.788, side: 1 },
        { kind: 'falls', at: 0.906, style: 'confetti', gate: 'balloon_gate' }],
      landmarks: landmarks([[0.187, -1, 93, 'drop_tower'], [0.797, 1, 130, 'ferris_giant']])
    },
    neon: {
      name: 'Neon City', cup: 'dream', theme: 'neon', seed: 4303,
      blurb: 'Brake lights flash at the crossing. Thread a hologram, split around city towers and glide over the avenue.',
      opts: { bankGain: 13, bankMax: 0.26, scale: 1, banks: [[0.058, 0.101, 0.52], [0.161, 0.208, 0.55], [0.317, 0.357, 0.6], [0.4, 0.448, 0.54], [0.545, 0.583, 0.58], [0.747, 0.79, 0.59]] },
      layout: { route: [79, [90, 52], 73, [90, 55], 147, [-90, 51], 31, [90, 62], 122, [90, 51], null, [90, 61], null],
        elev: [[0, 0], [0.087, 8], [0.163, 0], [0.264, 11], [0.363, 1], [0.432, 8], [0.573, -4], [0.735, -4], [0.863, 10], [0.996, 0]] },
      edges: edges([[0.031, 0.061, 'drop', 'drop'], [0.078, 0.104, 'wall', 'drop'], [0.106, 0.163, 'wall', 'wall'], [0.198, 0.23, 'drop', 'drop'], [0.307, 0.333, 'drop', 'wall'], [0.373, 0.445, 'drop', 'wall'], [0.451, 0.534, 'wall', 'wall'], [0.548, 0.585, 'drop', 'drop'], [0.589, 0.742, 'wall', 'wall'], [0.745, 0.801, 'wall', 'drop'], [0.809, 0.941, 'wall', 'wall']]),
      features: features([0.051, 0.177, 0.372, 0.542, 0.783], [[0.14, [3, 4]], [0.288, [0, 1]], [0.474, [2, 3]], [0.75, [1, 2]]],
        [[0.098, [0, 1]], [0.193, [1, 2]], [0.305, [3, 4]], [0.443, [0, 1]], [0.67, [3, 4]], [0.691, [0, 1]], [0.809, [1, 2]]],
        [[0.039, 0.114, [2, 3, 4]], [0.13, 0.17, [3, 2]], [0.191, 0.231, [1, 2]], [0.248, 0.309, [1, 0, 1]], [0.324, 0.371, [3, 4]], [0.399, 0.439, [2, 1]], [0.465, 0.504, [2, 3]], [0.534, 0.581, [2, 1]], [0.637, 0.677, [1, 0]], [0.726, 0.767, [1, 2]], [0.788, 0.828, [2, 1]]],
        [[0.846, 'glide', allLanes, 'street']],
        [[0.083, 'block', [0, 1]], [0.214, 'train', [0, 1, 2], 6, 0.25], [0.32, 'puddle', [1, 2]], [0.403, 'roller', [3, 4], 5.25, 0.22], [0.454, 'geyser', [3, 4], 4.8, 0.19], [0.504, 'train', [2, 3, 4], 6, 0.6], [0.576, 'roller', [0, 1], 6, 0.5], [0.821, 'train', [0, 1], 5.2, 0.6], [0.934, 'block', [3, 4]]]),
      pieces: [{ kind: 'falls', at: 0.117, style: 'hologram', gate: 'holo_gate' },
        { kind: 'arches', at: 0.236, prop: 'neon_hoop', count: 8, spacing: 13 },
        { kind: 'tunnel', at: 0.457, len: 93, side: 1 },
        { kind: 'split', at: 0.613, len: 151, side: 1 }],
      landmarks: landmarks([[0.659, 1, 72, 'neon_tower'], [0.237, -1, 67, 'giant_cat_sign']])
    },
    factory: {
      name: 'Clockwork Factory', cup: 'dream', theme: 'factory', seed: 4404,
      blurb: 'Squeeze under steam pipes, dodge swinging oil drums and spin through the clock tower loop.',
      opts: { bankGain: 13, bankMax: 0.27, scale: 1, banks: [[0.06, 0.114, 0.55], [0.192, 0.265, 0.56], [0.315, 0.381, 0.61], [0.498, 0.552, 0.58], [0.578, 0.671, 0.6], [0.848, 0.896, 0.57]] },
      layout: { route: [74, [-90, 62], 101, ...sBend(64, 57, 64, 48), 56, [-131, 50], 146, [110, 55], 26, [-159, 57], null, [-90, 60], null],
        elev: [[0, 0], [0.106, 11], [0.178, 3], [0.264, 12], [0.369, 1], [0.405, 1], [0.527, 14], [0.677, 0], [0.822, 0], [0.905, 8], [0.997, 0]] },
      edges: edges([[0.084, 0.137, 'wall', 'verge'], [0.148, 0.178, 'wall', 'wall'], [0.178, 0.265, 'verge', 'wall'], [0.295, 0.366, 'drop', 'wall'], [0.38, 0.484, 'wall', 'wall'], [0.5, 0.554, 'verge', 'drop'], [0.564, 0.667, 'drop', 'wall'], [0.678, 0.835, 'wall', 'wall'], [0.858, 0.933, 'verge', 'wall']]),
      features: features([0.042, 0.298, 0.59, 0.857], [[0.143, [2, 3]], [0.249, [0, 1]], [0.479, [3, 4]], [0.701, [1, 2]]],
        [[0.087, [0, 1]], [0.199, [3, 4]], [0.367, [2, 3]], [0.493, [2, 3]], [0.546, [1, 2]], [0.647, [0, 1]], [0.9, [3, 4]]],
        [[0.045, 0.085, [2, 1]], [0.137, 0.204, [2, 3, 2]], [0.219, 0.259, [1, 0]], [0.305, 0.343, [2, 1]], [0.352, 0.397, [2, 3]], [0.481, 0.555, [3, 2, 3]], [0.571, 0.614, [2, 1]], [0.666, 0.707, [1, 2]], [0.819, 0.864, [3, 2]], [0.876, 0.916, [2, 3]]],
        [[0.414, 'leap', allLanes, 'gearpit']],
        [[0.103, 'swing', [3, 4], 5, 0.12], [0.186, 'geyser', [0, 1], 5, 0.9], [0.217, 'roller', [2, 3], 5, 0.22], [0.269, 'block', [3, 4]], [0.36, 'swing', [0, 1], 5, 0.71], [0.507, 'block', [0, 1]], [0.556, 'geyser', [3, 4], 5, 0.12], [0.637, 'swing', [3, 4], 6, 0.8], [0.678, 'puddle', [3, 4]], [0.926, 'roller', [1, 2], 5, 0.1]]),
      pieces: [{ kind: 'falls', at: 0.163, style: 'steam', gate: 'steam_gate' },
        { kind: 'arches', at: 0.208, prop: 'pipe_arch', count: 6, spacing: 14 },
        { kind: 'loop', at: 0.741, side: -1 }],
      landmarks: landmarks([[0.755, 1, 63, 'clock_tower'], [0.462, -1, 84, 'gear_tower']])
    },
    gridiron: {
      name: 'Gridiron Stadium', cup: 'champions', theme: 'gridiron', seed: 5101,
      blurb: 'Take the players’ tunnel onto the field and boost between giant goalposts before the defensive line closes.',
      opts: { bankGain: 13, bankMax: 0.26, scale: 1, banks: [[0.117, 0.173, 0.52], [0.233, 0.273, 0.5], [0.408, 0.557, 0.54], [0.609, 0.668, 0.56], [0.727, 0.778, 0.55]] },
      layout: { route: [151, [100, 69], 57, [80, 65], 178, ...chicane(-35, 82, 16), 65, [90, 67], null, [90, 62], null],
        elev: [[0, 0], [0.137, 12], [0.236, 3], [0.33, 0], [0.406, 0], [0.5, 9], [0.567, 2], [0.646, 10], [0.758, 0], [0.897, 11], [0.997, 0]] },
      edges: edges([[0.046, 0.092, 'verge', 'wall'], [0.162, 0.219, 'drop', 'wall'], [0.234, 0.324, 'wall', 'wall'], [0.341, 0.399, 'wall', 'verge'], [0.421, 0.526, 'verge', 'wall'], [0.587, 0.669, 'wall', 'drop'], [0.736, 0.833, 'drop', 'wall']]),
      features: features([0.073, 0.207, 0.432, 0.556, 0.823], [[0.184, [1, 2]], [0.328, [2, 3]], [0.534, [0, 1]], [0.652, [3, 4]], [0.911, [1, 2, 3]]],
        [[0.097, [0, 1]], [0.156, [3, 4]], [0.392, [2, 3]], [0.474, [2, 3]], [0.582, [3, 4]], [0.744, [2, 3]], [0.867, [0, 1]]],
        [[0.059, 0.114, [2, 1]], [0.143, 0.214, [3, 4, 3]], [0.233, 0.273, [1, 2]], [0.339, 0.388, [2, 3]], [0.404, 0.444, [2, 1]], [0.461, 0.54, [3, 2, 1]], [0.551, 0.596, [2, 3]], [0.648, 0.69, [3, 4]], [0.706, 0.746, [1, 2]], [0.786, 0.839, [2, 3]], [0.866, 0.908, [1, 0]]],
        [],
        [[0.12, 'swing', [0, 1], 6, 0.1], [0.246, 'block', [3, 4]], [0.376, 'swing', [0, 1, 2], 5, 0.41], [0.459, 'roller', [3, 4], 5.2, 0.66], [0.514, 'geyser', [1, 2], 6.4, 0.1], [0.611, 'swing', [0, 1, 2], 6, 0.24], [0.681, 'puddle', [0, 1]], [0.789, 'block', [0, 1]], [0.852, 'swing', [2, 3, 4], 5, 0.76], [0.94, 'roller', [0, 1], 5, 0.21]]),
      pieces: [{ kind: 'tunnel', at: 0.251, len: 94, side: -1 },
        { kind: 'arches', at: 0.331, prop: 'goalpost_arch', count: 4, spacing: 26 },
        { kind: 'ring', at: 0.357, lanes: [1, 2, 3] },
        { kind: 'ring', at: 0.71, lanes: [1, 2] }],
      landmarks: landmarks([[0.37, 1, 45, 'stadium_stand'], [0.341, -1, 46, 'stadium_board']])
    },
    homerun: {
      name: 'Home Run Park', cup: 'champions', theme: 'homerun', seed: 5202,
      blurb: 'Clear the outfield wall, whip past the giant scoreboard and glide over the dugout.',
      opts: { bankGain: 12, bankMax: 0.27, scale: 1, banks: [[0.075, 0.162, 0.52], [0.297, 0.322, 0.48], [0.367, 0.394, 0.56], [0.438, 0.502, 0.59], [0.701, 0.776, 0.6]] },
      layout: { route: [101, [-139, 62, 67], 162, [-41, 75], 39, [64, 53], 47, [-124, 57], null, [-120, 66], null],
        elev: [[0, 0], [0.098, 9], [0.181, 2], [0.265, 11], [0.38, 0], [0.463, 9], [0.525, 3], [0.644, 14], [0.735, 4], [0.821, 14], [0.843, 14], [0.945, 3], [0.986, 0]] },
      edges: edges([[0.109, 0.171, 'wall', 'drop'], [0.175, 0.284, 'wall', 'wall'], [0.318, 0.403, 'drop', 'wall'], [0.437, 0.513, 'verge', 'wall'], [0.535, 0.616, 'wall', 'wall'], [0.684, 0.741, 'drop', 'verge'], [0.798, 0.936, 'wall', 'wall']]),
      features: features([0.041, 0.294, 0.48, 0.674, 0.784], [[0.152, [0, 1]], [0.425, [1, 2]], [0.585, [2, 3, 4]], [0.932, [0, 1]]],
        [[0.073, [2, 3]], [0.181, [1, 2]], [0.275, [0, 1]], [0.41, [2, 3]], [0.517, [1, 2]], [0.65, [3, 4]], [0.725, [2, 3]], [0.823, [3, 4]]],
        [[0.043, 0.108, [2, 3, 4]], [0.119, 0.164, [2, 1]], [0.269, 0.309, [1, 0]], [0.35, 0.414, [2, 3, 2]], [0.432, 0.481, [1, 2]], [0.508, 0.548, [2, 1]], [0.593, 0.648, [2, 3]], [0.68, 0.745, [3, 2, 3]], [0.762, 0.806, [3, 4]]],
        [[0.212, 'leap', allLanes, 'outfield'], [0.838, 'glide', allLanes, 'dugout']],
        [[0.091, 'roller', [0, 1], 6, 0.3], [0.181, 'block', [3, 4]], [0.27, 'puddle', [3, 4]], [0.336, 'geyser', [0, 1], 5, 0.33], [0.391, 'roller', [0, 1], 5, 0.4], [0.504, 'block', [3, 4]], [0.637, 'roller', [1, 2], 5, 0.27], [0.743, 'geyser', [0, 1], 5, 0.66], [0.808, 'block', [0, 1]]]),
      pieces: [{ kind: 'ring', at: 0.238, lanes: [0, 1, 2, 3, 4] },
        { kind: 'tunnel', at: 0.548, len: 77, side: 1 },
        { kind: 'arches', at: 0.615, prop: 'outfield_arch', count: 3, spacing: 17 }],
      landmarks: landmarks([[0.398, 1, 45, 'ballpark_scoreboard'], [0.815, -1, 46, 'outfield_bleachers']])
    },
    skate: {
      name: 'Skate Park', cup: 'champions', theme: 'skate', seed: 5303,
      blurb: 'Surf two half-pipes, thread the grind rails and spin a full corkscrew over the park.',
      opts: { bankGain: 14, bankMax: 0.26, scale: 1, banks: [[0.041, 0.083, 0.53], [0.117, 0.188, 0.6], [0.225, 0.266, 0.58], [0.311, 0.345, 0.53], [0.4, 0.456, 0.62], [0.691, 0.729, 0.57], [0.819, 0.859, 0.56]] },
      layout: { route: [58, [-81, 53], 28, [136, 57], 21, [90, 53], 50, [-75, 53], null, [110, 47], 333, [90, 53], 115, [90, 50], null],
        elev: [[0, 0], [0.121, 12], [0.228, 0], [0.304, 8], [0.441, 1], [0.608, 1], [0.723, 13], [0.822, 3], [0.89, 9], [0.966, 0]] },
      edges: edges([[0, 0.105, 'verge', 'wall'], [0.105, 0.212, 'wall', 'wall'], [0.212, 0.291, 'wall', 'verge'], [0.325, 0.434, 'drop', 'wall'], [0.456, 0.647, 'wall', 'wall'], [0.655, 0.701, 'verge', 'drop'], [0.704, 0.818, 'wall', 'wall'], [0.855, 0.971, 'drop', 'wall']]),
      features: features([0.064, 0.288, 0.666, 0.866], [[0.243, [2, 3]], [0.371, [1, 2]], [0.818, [0, 1, 2]]],
        [[0.038, [0, 1]], [0.136, [0, 1]], [0.175, [3, 4]], [0.269, [2, 3]], [0.328, [1, 2]], [0.579, [0, 1]], [0.741, [3, 4]], [0.791, [0, 1]], [0.929, [3, 4]]],
        [[0.046, 0.09, [1, 2]], [0.136, 0.176, [0, 1]], [0.199, 0.26, [2, 3, 2]], [0.274, 0.319, [3, 2]], [0.347, 0.387, [2, 1]], [0.434, 0.473, [1, 2]], [0.664, 0.713, [2, 1]], [0.729, 0.765, [3, 4]], [0.773, 0.813, [1, 0]], [0.858, 0.926, [3, 2, 1]]],
        [[0.617, 'jump', [1, 2]]],
        [[0.089, 'block', [3, 4]], [0.222, 'roller', [0, 1], 5, 0.24], [0.312, 'geyser', [0, 1], 5, 0.4], [0.35, 'puddle', [3, 4]], [0.598, 'block', [3, 4]], [0.841, 'roller', [1, 2], 6, 0.51], [0.891, 'puddle', [0, 1]], [0.939, 'geyser', [0, 1], 5, 0.12]]),
      pieces: [{ kind: 'halfpipe', at: 0.131, len: 111, side: -1 },
        { kind: 'arches', at: 0.242, prop: 'grind_gate', count: 5, spacing: 15 },
        { kind: 'corkscrew', at: 0.484, len: 131, side: 1 },
        { kind: 'halfpipe', at: 0.712, len: 143, side: 1 },
        { kind: 'ring', at: 0.915, lanes: [2, 3] }],
      landmarks: landmarks([[0.199, 1, 43, 'skate_bowl'], [0.618, -1, 49, 'skate_tower']])
    },
    minigolf: {
      name: 'Mini Golf Mayhem', cup: 'champions', theme: 'minigolf', seed: 5404,
      blurb: 'Choose a fairway past a giant windmill, jump the water hazard and aim for the castle gate.',
      opts: { bankGain: 13, bankMax: 0.26, scale: 1, banks: [[0.045, 0.071, 0.5], [0.099, 0.156, 0.58], [0.185, 0.273, 0.61], [0.365, 0.394, 0.56], [0.421, 0.491, 0.64], [0.703, 0.732, 0.52], [0.864, 0.909, 0.56]] },
      layout: { route: [55, [-65, 48], 26, [114, 49], 15, [-179, 54], 98, [78, 51], 23, [-146, 48], 281, [-57, 73], null, [-105, 53], null],
        elev: [[0, 0], [0.112, 11], [0.193, 2], [0.274, 11], [0.384, 0], [0.458, 8], [0.515, 3], [0.705, 3], [0.792, 11], [0.894, 0], [0.949, 5]] },
      edges: edges([[0.041, 0.083, 'wall', 'verge'], [0.116, 0.159, 'wall', 'drop'], [0.195, 0.259, 'verge', 'wall'], [0.316, 0.364, 'drop', 'drop'], [0.423, 0.483, 'drop', 'wall'], [0.5, 0.69, 'wall', 'wall'], [0.705, 0.739, 'wall', 'drop'], [0.741, 0.864, 'wall', 'wall'], [0.868, 0.945, 'verge', 'wall']]),
      features: features([0.089, 0.212, 0.376, 0.689, 0.85], [[0.184, [2, 3]], [0.307, [1, 2]], [0.465, [3, 4]], [0.937, [0, 1]]],
        [[0.035, [1, 2]], [0.137, [3, 4]], [0.258, [2, 3]], [0.335, [1, 2]], [0.433, [0, 1]], [0.587, [0, 1]], [0.624, [3, 4]], [0.751, [2, 3]], [0.914, [1, 2]]],
        [[0.053, 0.093, [2, 1]], [0.119, 0.185, [3, 2, 1]], [0.229, 0.273, [2, 3]], [0.316, 0.356, [2, 1]], [0.412, 0.463, [1, 2]], [0.478, 0.518, [2, 3]], [0.557, 0.603, [0, 1]], [0.622, 0.674, [3, 4]], [0.694, 0.733, [2, 3]], [0.836, 0.879, [1, 2]], [0.899, 0.936, [2, 1]]],
        [[0.767, 'leap', allLanes, 'pond']],
        [[0.041, 'puddle', [3, 4]], [0.147, 'swing', [0, 1], 6, 0.31], [0.264, 'block', [0, 1]], [0.344, 'roller', [3, 4], 5, 0.41], [0.399, 'geyser', [2, 3, 4], 6, 0.52], [0.494, 'swing', [0, 1], 5, 0.24], [0.71, 'puddle', [0, 1]], [0.744, 'roller', [0, 1], 5, 0.36], [0.827, 'swing', [3, 4], 5, 0.64], [0.918, 'block', [3, 4]]]),
      pieces: [{ kind: 'ring', at: 0.197, lanes: [1, 2, 3] },
        { kind: 'split', at: 0.533, len: 164, side: -1 },
        { kind: 'arches', at: 0.868, prop: 'putt_gate', count: 4, spacing: 15 }],
      landmarks: landmarks([[0.591, 1, 48, 'putt_windmill'], [0.894, -1, 45, 'putt_castle']])
    },
    moonbase: {
      name: 'Moon Base', cup: 'cosmic', theme: 'moonbase', seed: 6101,
      blurb: 'Skim a small crater, leap a second and float past the moon domes on a giant third jump.',
      gravity: 0.77,
      opts: { bankGain: 13, bankMax: 0.28, scale: 1, banks: [[0.055, 0.113, 0.58], [0.197, 0.228, 0.57], [0.254, 0.321, 0.63], [0.441, 0.491, 0.55], [0.555, 0.589, 0.58], [0.781, 0.824, 0.59]] },
      layout: { route: [62, [124, 53], 99, [-85, 48], 17, [141, 51], 154, ...sBend(-53, 55, 53, 49), 61, [92, 50], null, [88, 59], null],
        elev: [[0, 0], [0.114, 12], [0.218, 1], [0.317, 11], [0.443, -3], [0.532, 4], [0.643, 15], [0.756, 2], [0.829, 8], [0.918, 0]] },
      edges: edges([[0.047, 0.099, 'wall', 'drop'], [0.106, 0.193, 'wall', 'wall'], [0.201, 0.219, 'verge', 'drop'], [0.219, 0.271, 'wall', 'wall'], [0.282, 0.32, 'drop', 'wall'], [0.331, 0.434, 'wall', 'wall'], [0.437, 0.493, 'verge', 'wall'], [0.531, 0.593, 'drop', 'drop'], [0.601, 0.758, 'wall', 'wall'], [0.779, 0.852, 'wall', 'drop'], [0.862, 0.918, 'drop', 'verge']]),
      features: features([0.071, 0.229, 0.494, 0.789], [[0.188, [1, 2]], [0.313, [0, 1]], [0.596, [2, 3, 4]], [0.903, [1, 2]]],
        [[0.117, [2, 3]], [0.263, [3, 4]], [0.333, [1, 2]], [0.424, [0, 1]], [0.558, [3, 4]], [0.632, [2, 3]], [0.761, [1, 2]], [0.841, [2, 3]], [0.94, [3, 4]]],
        [[0.041, 0.103, [3, 2, 1]], [0.178, 0.218, [2, 1]], [0.254, 0.289, [3, 4]], [0.303, 0.344, [2, 1]], [0.427, 0.467, [1, 0]], [0.475, 0.519, [2, 3]], [0.534, 0.574, [3, 2]], [0.591, 0.63, [2, 1]], [0.752, 0.796, [1, 2]], [0.82, 0.858, [2, 3]], [0.869, 0.937, [1, 2, 3]]],
        [[0.138, 'jump', allLanes, 'crater'], [0.354, 'leap', allLanes, 'crater'], [0.647, 'glide', allLanes, 'crater']],
        [[0.097, 'burst', [0, 1], 5, 0.3], [0.208, 'roller', [3, 4], 6, 0.4], [0.275, 'geyser', [0, 1], 5, 0.82], [0.421, 'block', [3, 4]], [0.462, 'burst', [0, 1], 5, 0.16], [0.565, 'puddle', [0, 1]], [0.616, 'burst', [0, 1, 2], 5, 0.36], [0.747, 'block', [3, 4]], [0.858, 'roller', [0, 1], 5, 0.76], [0.927, 'burst', [0, 1], 6, 0.51]]),
      pieces: [{ kind: 'arches', at: 0.225, prop: 'airlock_gate', count: 4, spacing: 12 },
        { kind: 'ring', at: 0.38, lanes: [1, 2, 3] },
        { kind: 'ring', at: 0.688, lanes: [0, 1, 2, 3, 4] }],
      landmarks: landmarks([[0.738, 1, 42, 'base_dome'], [0.298, -1, 49, 'lunar_dish']])
    },
    asteroid: {
      name: 'Asteroid Field', cup: 'cosmic', theme: 'asteroid', seed: 6202,
      blurb: 'Dodge drifting ore in a sharp chicane, choose a mining lane and launch back into space.',
      gravity: 0.72,
      opts: { bankGain: 14, bankMax: 0.28, scale: 1, banks: [[0.055, 0.127, 0.55], [0.183, 0.241, 0.6], [0.277, 0.349, 0.65], [0.408, 0.548, 0.59], [0.598, 0.641, 0.63], [0.813, 0.848, 0.56]] },
      layout: { route: [68, [-138, 53], 61, [108, 56], 21, [-150, 51], 75, ...chicane(-41, 69, 15), 37, [-101, 55], null, [-79, 52], null],
        elev: [[0, 0], [0.083, 8], [0.182, -2], [0.312, 12], [0.403, 2], [0.493, 11], [0.613, -2], [0.806, -2], [0.89, 7], [0.975, 0]] },
      edges: edges([[0, 0.037, 'wall', 'wall'], [0.037, 0.126, 'drop', 'drop'], [0.127, 0.178, 'wall', 'wall'], [0.179, 0.291, 'drop', 'drop'], [0.291, 0.372, 'wall', 'verge'], [0.372, 0.531, 'drop', 'drop'], [0.531, 0.567, 'verge', 'wall'], [0.567, 0.641, 'drop', 'drop'], [0.646, 0.808, 'wall', 'wall'], [0.808, 0.85, 'drop', 'drop'], [0.852, 0.967, 'wall', 'wall'], [0.967, 1, 'drop', 'drop']]),
      features: features([0.047, 0.227, 0.456, 0.634, 0.836], [[0.177, [3, 4]], [0.366, [1, 2]], [0.547, [0, 1]], [0.808, [2, 3]]],
        [[0.092, [0, 1]], [0.277, [3, 4]], [0.385, [1, 2]], [0.419, [0, 1]], [0.531, [2, 3]], [0.696, [3, 4]], [0.738, [0, 1]], [0.863, [1, 2]]],
        [[0.072, 0.11, [1, 0]], [0.135, 0.184, [3, 2]], [0.195, 0.235, [2, 1]], [0.26, 0.314, [3, 4]], [0.327, 0.367, [2, 1]], [0.386, 0.452, [1, 2, 3]], [0.469, 0.521, [3, 2]], [0.556, 0.597, [1, 0]], [0.685, 0.725, [3, 4]], [0.751, 0.794, [1, 0]], [0.819, 0.886, [2, 1, 0]]],
        [[0.892, 'jump', allLanes, 'void']],
        [[0.107, 'swing', [2, 3, 4], 5, 0.51], [0.195, 'roller', [3, 4], 5, 0.1], [0.258, 'geyser', [0, 1], 5, 0.26], [0.31, 'block', [0, 1]], [0.394, 'swing', [3, 4], 4, 0.41], [0.436, 'roller', [2, 3], 5, 0.58], [0.484, 'swing', [0, 1], 5, 0.22], [0.583, 'puddle', [3, 4]], [0.612, 'swing', [0, 1], 6, 0.35], [0.873, 'roller', [3, 4], 5, 0.14]]),
      pieces: [{ kind: 'tunnel', at: 0.136, len: 50, side: -1 },
        { kind: 'arches', at: 0.297, prop: 'mining_gate', count: 5, spacing: 15 },
        { kind: 'split', at: 0.673, len: 146, side: 1 },
        { kind: 'ring', at: 0.909, lanes: [1, 2, 3] }],
      landmarks: landmarks([[0.471, 1, 59, 'ore_titan'], [0.744, -1, 48, 'ore_tug']])
    },
    saturn: {
      name: 'Saturn\'s Rings', cup: 'cosmic', theme: 'saturn', seed: 6303,
      blurb: 'Surf a tightening orbit, soar through crystal gates and circle back on a sweeping wall of ice.',
      gravity: 0.7,
      opts: { bankGain: 15, bankMax: 0.29, scale: 1, banks: [[0.127, 0.282, 0.65], [0.352, 0.384, 0.61], [0.502, 0.543, 0.62], [0.598, 0.634, 0.58], [0.665, 0.794, 0.66]] },
      layout: { route: [172, sweep(211, 93, 52), 78, [-65, 62], 157, [80, 51], 65, [-69, 53], null, sweep(203, 49, 84), null],
        elev: [[0, 0], [0.124, 13], [0.258, -2], [0.382, 11], [0.402, 11], [0.541, -4], [0.645, 8], [0.738, 0], [0.859, 12], [0.989, 0]] },
      edges: edges([[0, 0.044, 'wall', 'wall'], [0.044, 0.119, 'drop', 'drop'], [0.12, 0.251, 'wall', 'verge'], [0.251, 0.306, 'drop', 'drop'], [0.306, 0.365, 'wall', 'drop'], [0.377, 0.503, 'wall', 'wall'], [0.503, 0.615, 'drop', 'drop'], [0.615, 0.656, 'drop', 'wall'], [0.656, 0.797, 'wall', 'wall'], [0.797, 0.849, 'drop', 'drop'], [0.849, 0.933, 'verge', 'wall'], [0.935, 1, 'wall', 'wall']]),
      features: features([0.103, 0.329, 0.526, 0.866], [[0.211, [3, 4]], [0.502, [0, 1]], [0.638, [1, 2]], [0.823, [2, 3]]],
        [[0.046, [2, 3]], [0.177, [3, 4]], [0.278, [2, 3]], [0.366, [0, 1]], [0.559, [2, 3]], [0.704, [3, 4]], [0.769, [0, 1]], [0.914, [1, 2]]],
        [[0.051, 0.116, [2, 1, 2]], [0.13, 0.172, [3, 2]], [0.185, 0.225, [3, 4]], [0.246, 0.295, [2, 3]], [0.307, 0.344, [1, 0]], [0.362, 0.402, [2, 1]], [0.504, 0.556, [2, 3]], [0.581, 0.655, [2, 3, 2]], [0.697, 0.737, [3, 4]], [0.747, 0.793, [1, 0]], [0.82, 0.883, [2, 3, 4]], [0.902, 0.942, [2, 1]]],
        [[0.407, 'glide', allLanes, 'void']],
        [[0.075, 'geyser', [3, 4], 4, 0.34], [0.149, 'roller', [0, 1], 5, 0.12], [0.233, 'puddle', [0, 1]], [0.276, 'roller', [0, 1], 5, 0.76], [0.353, 'block', [3, 4]], [0.385, 'geyser', [2, 3, 4], 4, 0.43], [0.546, 'block', [0, 1]], [0.607, 'roller', [0, 1], 5, 0.61], [0.844, 'geyser', [0, 1], 4, 0.43], [0.903, 'roller', [3, 4], 5, 0.17]]),
      pieces: [{ kind: 'arches', at: 0.135, prop: 'orbit_gate', count: 8, spacing: 19 },
        { kind: 'ring', at: 0.432, lanes: [0, 1, 2, 3, 4] },
        { kind: 'ring', at: 0.462, lanes: [0, 1, 2, 3, 4] },
        { kind: 'halfpipe', at: 0.671, len: 157, side: -1 },
        { kind: 'arches', at: 0.859, prop: 'orbit_gate', count: 5, spacing: 23 }],
      landmarks: landmarks([[0.222, -1, 56, 'ring_skiff'], [0.703, 1, 52, 'ring_crystal']])
    },
    supernova: {
      name: 'Supernova Finale', cup: 'cosmic', theme: 'supernova', seed: 6404,
      blurb: 'Roll into a wall ride, pick a fork, loop the star and burst through a curtain of solar fire.',
      gravity: 0.65,
      opts: { bankGain: 15, bankMax: 0.3, scale: 1, banks: [[0.154, 0.204, 0.64], [0.382, 0.431, 0.6], [0.594, 0.625, 0.58], [0.671, 0.733, 0.63], [0.867, 0.899, 0.65]] },
      layout: { route: [224, [-101, 48], 245, [-107, 48], 224, [65, 50], 42, [-135, 53], null, [-82, 49], null],
        elev: [[0, 0], [0.369, 0], [0.446, 7], [0.571, 7], [0.643, 0], [0.753, 12], [0.868, 0], [0.933, 6], [0.995, 0]] },
      edges: edges([[0, 0.213, 'wall', 'wall'], [0.213, 0.23, 'drop', 'drop'], [0.23, 0.369, 'wall', 'wall'], [0.369, 0.434, 'drop', 'drop'], [0.435, 0.576, 'wall', 'wall'], [0.576, 0.645, 'drop', 'drop'], [0.645, 0.742, 'wall', 'wall'], [0.742, 0.864, 'wall', 'wall'], [0.864, 0.914, 'wall', 'verge'], [0.914, 1, 'drop', 'drop']]),
      features: features([0.216, 0.403, 0.624, 0.864], [[0.367, [1, 2]], [0.574, [2, 3]], [0.734, [0, 1, 2]]],
        [[0.182, [0, 1]], [0.283, [3, 4]], [0.322, [0, 1]], [0.436, [3, 4]], [0.592, [1, 2]], [0.704, [2, 3]], [0.749, [3, 4]], [0.901, [0, 1]]],
        [[0.153, 0.201, [1, 0]], [0.219, 0.253, [3, 4]], [0.266, 0.303, [3, 4]], [0.321, 0.362, [1, 0]], [0.385, 0.44, [2, 1]], [0.559, 0.596, [3, 2]], [0.624, 0.662, [2, 1]], [0.674, 0.74, [1, 2, 3]], [0.862, 0.896, [1, 0]], [0.903, 0.943, [2, 3]]],
        [[0.765, 'glide', allLanes, 'void']],
        [[0.239, 'burst', [0, 1], 4, 0.16], [0.386, 'roller', [3, 4], 5, 0.28], [0.438, 'burst', [0, 1], 4, 0.35], [0.598, 'puddle', [3, 4]], [0.655, 'burst', [3, 4], 5, 0.45], [0.696, 'block', [0, 1]], [0.901, 'roller', [3, 4], 5, 0.21]]),
      pieces: [{ kind: 'corkscrew', at: 0.049, len: 116, side: -1 },
        { kind: 'halfpipe', at: 0.156, len: 76, side: 1 },
        { kind: 'split', at: 0.257, len: 132, side: -1 },
        { kind: 'loop', at: 0.477, side: 1 },
        { kind: 'tunnel', at: 0.651, len: 103, side: -1 },
        { kind: 'ring', at: 0.795, lanes: [0, 1, 2, 3, 4] },
        { kind: 'falls', at: 0.828, style: 'solar', air: true },
        { kind: 'arches', at: 0.873, prop: 'flare_gate', count: 4, spacing: 13 }],
      landmarks: landmarks([[0.468, 1, 58, 'nova_spire'], [0.728, -1, 48, 'nova_reactor']])
    }
  };

  const TRACKS = {};
  Object.keys(DEFS).forEach((id) => {
    const d = DEFS[id];
    const built = buildLayout(d.layout);
    if (built.corners) d.layout.corners = built.corners; // authoring overlay
    const float = 1 / Math.sqrt(d.gravity ?? 1);
    // Every ramp earns its place: its arc clears a visible themed obstacle.
    // Keep the link in data so drawing, collisions, guidance and validation
    // agree about the safe jump, including Mirror mode. `at` is useful to
    // layout tools; the world resolves the exact metre offset from rampAt.
    d.features.ramps.forEach((ramp) => {
      const jump = NK.C.JUMPS[ramp.kind];
      ramp.flightLength = jump.flightLength * float;
      ramp.peakHeight = jump.peakHeight * float;
      // A landscape gap is the thing the jump clears: no block on the road.
      if (ramp.gap) return;
      const offset = jump.rampLength + ramp.flightLength / 2;
      d.features.hazards.push({ at: (ramp.at + offset / built.length) % 1,
        kind: 'block', lanes: ramp.lanes.slice(), period: 0, phase: 0,
        jumpObstacle: true, rampAt: ramp.at, rampOffset: offset });
    });
    TRACKS[id] = Object.assign({ id: id, laps: 3 }, d, { points: built.points });
  });

  function get(id, opts) {
    let src = TRACKS[id];
    if (!src) { console.warn('NK.tracks.get: unknown track "' + id + '", using ' + CUPS[0].tracks[0]); src = TRACKS[CUPS[0].tracks[0]]; }
    const t = JSON.parse(JSON.stringify(src));
    t.mirror = !!(opts && opts.mirror);
    if (t.mirror) {
      const flip = (lane) => NK.C.mirrorLane(lane);
      ['itemRows', 'padRows', 'boostPads', 'ramps', 'hazards'].forEach((kind) => {
        t.features[kind].forEach((row) => { row.lanes = row.lanes.map(flip).sort((a, b) => a - b); });
      });
      t.features.coins.forEach((line) => { line.lane = Array.isArray(line.lane) ? line.lane.map(flip) : flip(line.lane); });
      t.edges.forEach((edge) => { const left = edge.left; edge.left = edge.right; edge.right = left; });
      t.landmarks.forEach((mark) => { mark.side = -mark.side; });
      (t.pieces || []).forEach((piece) => {
        if (piece.side) piece.side = -piece.side;
        if (piece.lanes) piece.lanes = piece.lanes.map(flip).sort((a, b) => a - b);
      });
      // The spline reflects the points itself from t.mirror. Reflecting them
      // here as well would silently cancel Mirror mode's road geometry.
    }
    return t;
  }

  return { CUPS: CUPS, TRACKS: TRACKS, get: get, buildLayout: buildLayout };
})();
