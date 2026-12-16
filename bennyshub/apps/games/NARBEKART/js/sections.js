/** Authored road sections. Geometry, race, items, camera and ghosts all
 * sample this surface in the original five-lane coordinate system. */
NK.sections = (function () {
  'use strict';
  const U = NK.util, C = NK.C, H = C.ROAD_HALF, TAU = Math.PI * 2;
  const vec = () => new THREE.Vector3();

  function create(ctx) {
    const { track, pieces, seg, L, N, mirror } = ctx;
    const zones = [], rings = [];
    for (const p of track.pieces || []) {
      if (p.kind === 'ring') {
        rings.push({ s: p.at * L, lanes: p.lanes.slice() });
        continue;
      }
      if (!['corkscrew', 'halfpipe', 'split', 'tunnel'].includes(p.kind)) continue;
      const i0 = Math.round(p.at * N) % N, n = Math.round(p.len / seg);
      const side = p.side || (mirror ? -1 : 1);
      const z = { kind: p.kind, s0: i0 * seg, len: n * seg, side, divider: -side * C.LANE_W / 2 };
      zones.push(z);
      if (p.kind !== 'tunnel') {
        for (let i = 0; i < n; i++) pieces.cut[(i + i0) % N] = 3;
      }
    }
    function at(s) {
      for (let i = 0; i < zones.length; i++) {
        const z = zones[i];
        if (U.mod(s - z.s0, L) < z.len) return z;
      }
      return null;
    }
    function branch(z, x) {
      return x === z.divider ? z.side : x < z.divider ? -1 : 1;
    }
    function route(s, x) {
      const z = at(s);
      if (!z || z.kind !== 'split') return null;
      return branch(z, x) < 0 ? z.left : z.right;
    }
    const f = {};
    function sample(z, d, x, out, laneSide) {
      const t = U.clamp(d / z.len, 0, 1), w = Math.sin(t * Math.PI) ** 2;
      window.NKSpline.sample(ctx.loop, z.s0 + d, f);
      let lateral = x, lift = -x * Math.sin(f.bank);
      if (z.kind === 'corkscrew') {
        // A helical ribbon with zero roll velocity where it meets the road.
        // The axle is above the track so the whole kart clears the terrain.
        const angle = z.side * TAU * U.smoothstep(t);
        const sn = Math.sin(angle), cs = Math.cos(angle), radius = 13;
        lateral = x * cs + radius * sn;
        lift = radius * (1 - cs) + x * sn + lift * (1 - w) + 6 * w;
      } else if (z.kind === 'halfpipe') {
        const u = x / H;
        lift *= 1 - w;
        lift += w * (0.65 + 5.9 * u * u + 1.9 * u ** 4);
      } else if (z.kind === 'split') {
        const side = laneSide || branch(z, x);
        lateral += side * 7.5 * w;
        lift += w * (side === z.side ? 5.6 : 2.2);
      }
      return out.set(f.x + Math.cos(f.h) * lateral, f.y + lift, f.z + Math.sin(f.h) * lateral);
    }
    const temp = vec(), back = vec(), basis = new THREE.Matrix4();
    const poseOut = { pos: vec(), right: vec(), forward: vec(), up: vec(), quat: new THREE.Quaternion() };
    function pose(z, s, x, out = poseOut, side) {
      const d = U.loopDelta(z.s0, s, L);
      const dir = side || branch(z, x);
      const { pos, right, forward, up, quat } = out;
      sample(z, d, x, pos, dir);
      sample(z, d, x + 0.02, right, dir).sub(sample(z, d, x - 0.02, temp, dir)).normalize();
      sample(z, d + 0.35, x, forward, dir).sub(sample(z, d - 0.35, x, temp, dir)).normalize();
      up.crossVectors(right, forward).normalize();
      // On a helix the lane runs diagonally across each rotating cross-section.
      // Keep the travel tangent so the kart and camera follow the same lane.
      if (z.kind === 'corkscrew') right.crossVectors(forward, up).normalize();
      else forward.crossVectors(up, right).normalize();
      quat.setFromRotationMatrix(basis.makeBasis(right, up, back.copy(forward).negate()));
      return out;
    }
    // Same distance interface as loopPath. Inverting this short table keeps
    // speed continuous through a full roll, including at the splice.
    const warped = [];
    for (const z of zones) {
      if (z.kind === 'split') {
        for (const side of [-1, 1]) {
          const minLane = side < 0 ? 0 : z.divider > 0 ? 3 : 2;
          const maxLane = side > 0 ? 4 : z.divider > 0 ? 2 : 1;
          z[side < 0 ? 'left' : 'right'] = Object.freeze({ minLane, maxLane, side,
            minX: side < 0 ? -H + C.KART_HALF : z.divider + C.KART_HALF,
            maxX: side > 0 ? H - C.KART_HALF : z.divider - C.KART_HALF });
        }
      }
      if (z.kind !== 'corkscrew' && z.kind !== 'split') continue;
      const n = Math.ceil(z.len), ds = z.len / n;
      const a = new Float64Array(n + 1), last = sample(z, 0, 0, vec());
      for (let i = 1; i <= n; i++) {
        sample(z, i * ds, 0, temp);
        a[i] = a[i - 1] + temp.distanceTo(last);
        last.copy(temp);
      }
      const bin = d => U.clamp(Math.floor(d / ds), 0, n - 1);
      z.path = {
        arc: a[n],
        sigmaOf(d) { const i = bin(d); return U.lerp(a[i], a[i + 1], d / ds - i); },
        warp(d) { const i = bin(d); return ds / (a[i + 1] - a[i]); },
        uOf(s) {
          let i = 0, j = n;
          while (j > i + 1) { const m = (i + j) >> 1; if (a[m] < s) i = m; else j = m; }
          return (i + (s - a[i]) / (a[j] - a[i])) * ds;
        }
      };
      warped.push(z);
    }
    return { at, route, zones, rings, warped, sample, pose };
  }

  // A rigid ellipse on a steep bank either rolls onto its side or cuts
  // through the uphill lane. Keep the crown nearly level and let each
  // end meet the road at its own lane boundary.
  function roadRing(half, slope, radius, width) {
    const lean = slope * 0.2;
    const rise = 2.35 + half * Math.abs(slope - lean);
    const outer = half + 0.28 + radius - 3.12;
    const foot = x => vec().set(x, -slope * x - 0.45, 0);
    const crown = (x, y) => vec().set(x, rise + y - lean * x, 0);
    const path = new THREE.CatmullRomCurve3([
      foot(-half), crown(-outer, -0.95), crown(-outer, 0.65),
      crown(-outer * 0.7, radius * 0.77), crown(0, radius),
      crown(outer * 0.7, radius * 0.77), crown(outer, 0.65),
      crown(outer, -0.95), foot(half)
    ]);
    return new THREE.TubeGeometry(path, 44, width, 6);
  }

  function draw(ctx, road, gapLift) {
    const { root, theme, sections, L, railed } = ctx;
    const A = NK.art, mat = A.mat;
    const tile = L / Math.max(1, Math.round(L / road.tile));
    const asphalt = mat.lambert(0xffffff, { map: road.tex, smooth: true, side: 'double',
      emissive: 0x181428, emissiveIntensity: 0.55 });
    const accent = mat.basic(theme.rail.a, { side: 'double' });
    const white = mat.basic(theme.rail.b, { side: 'double' });
    const ink = mat.lambert(theme.wall.color, { side: 'double' });
    const curb = mat.lambert(0x35314d, { side: 'double' });
    const strips = new Map();
    const decks = [];
    // Batch all strips with the same material, including both sides of a fork.
    function strip(material, steps, across, vertex) {
      let b = strips.get(material);
      if (!b) { b = { p: [], uv: [], idx: [] }; strips.set(material, b); }
      const start = b.p.length / 3;
      for (let i = 0; i <= steps; i++) for (let j = 0; j <= across; j++) {
        const [v, u, t] = vertex(i / steps, j / across);
        b.p.push(v.x, v.y, v.z);
        b.uv.push(u || 0, t || 0);
        if (i === steps || j === across) continue;
        const a = start + i * (across + 1) + j, c = a + across + 1;
        b.idx.push(a, a + 1, c, a + 1, c + 1, c);
      }
      return start;
    }
    const v = vec();
    function arch(z) {
      const stadium = theme.id === 'gridiron';
      const shell = mat.lambert(stadium ? 0x344467 : theme.wall.color, { side: 'double' });
      function band(m, start, length, a, end, inset) {
        strip(m, Math.max(1, Math.ceil(length / 3)), Math.max(1, Math.ceil((end - a) * 16)), (t, u) => {
          const d = start + t * length, theta = Math.PI * U.lerp(a, end, u);
          const x = (14.5 - inset) * Math.cos(theta);
          const f = ctx.frame(z.s0 + d);
          return [v.set(f.x + f.cos * x, f.y - 3 + (17 - inset) * Math.sin(theta), f.z + f.sin * x)];
        });
      }
      band(shell, 0, z.len, 0, 1, 0);
      for (const u of [0.13, 0.85]) band(accent, 0, z.len, u, u + 0.02, 0.18);
      const bays = Math.ceil(z.len / 10);
      for (let i = 0; i <= bays; i++) {
        const d = i * (z.len - 0.9) / bays;
        band(i === 0 || i === bays ? accent : curb, d, 0.9, 0, 1, 0.36);
        band(white, d + 0.15, 0.55, 0.37, 0.63, 0.54);
      }
    }
    for (const z of sections.zones) {
      if (z.kind === 'tunnel') { arch(z); continue; }
      const n = Math.ceil(z.len / 1.15);
      const fork = z.kind === 'split';
      const spans = fork ? [[-H, z.divider, -1], [z.divider, H, 1]] : [[-H, H, 0]];
      for (const [left, right, side] of spans) {
        const across = z.kind === 'halfpipe' ? 24 : 8;
        const offset = strip(asphalt, n, across, (t, u) => {
          const x = U.lerp(left, right, u), d = z.len * t;
          return [sections.sample(z, d, x, v, side), (x + H) / (2 * H), (z.s0 + d) / tile];
        });
        decks.push({ zone:z, left, right, across, offset, rows:n, step:z.len/n });
        for (const x of [left, right]) {
          const inner = fork && x === z.divider;
          const line = (m, h0, h1, inset) => strip(m, n, 1, (t, u) => {
            const o = sections.pose(z, z.s0 + z.len * t, x, undefined, side);
            const scale = inner ? Math.min(1, 16 * t, 16 * (1 - t)) : 1;
            return [v.copy(o.pos).addScaledVector(o.up, U.lerp(h0, h1, u) * scale)
              .addScaledVector(o.right, (x === left ? -1 : 1) * inset)];
          });
          line(curb, -0.95, railed ? 0.94 : 0.66, 0);
          line(accent, 0.06, 0.36, -0.035);
          line(white, railed ? 0.72 : 0.53, railed ? 1.02 : 0.75, -0.04);
          if (z.kind === 'halfpipe') line(ink, -7.3, -0.9, 0);
        }
      }
    }
    for (const [material, b] of strips) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3));
      if (material === asphalt) for (const deck of decks) {
        deck.positions = g.attributes.position.array;
        ctx.sectionDecks.push(deck);
      }
      g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
      g.setIndex(b.idx);
      g.computeVertexNormals();
      const mesh = new THREE.Mesh(g, material);
      mesh.name = 'section';
      mesh.receiveShadow = ctx.quality.shadows;
      root.add(mesh);
    }

    // Gold-edged boost gates, positioned at the real arc height over gaps.
    for (const gate of sections.rings) {
      const x0 = C.laneX(Math.min(...gate.lanes)), x1 = C.laneX(Math.max(...gate.lanes));
      const x = (x0 + x1) / 2;
      const f = ctx.frame(gate.s);
      const gateGroup = new THREE.Group();
      gateGroup.name = 'boostRing';
      const lift = gapLift(gate.s), airborne = lift > 0;
      const y = f.y - x * f.sinB + (airborne ? lift + 2.35 : 0);
      gateGroup.position.set(f.x + f.cos * x, y, f.z + f.sin * x);
      gateGroup.rotation.y = -f.h;
      if (airborne) gateGroup.scale.x = (x1 - x0 + 4.6) / 5.9;
      const half = (x1 - x0 + C.LANE_W) / 2;
      // Ground hoops don't get the sideways stretch of the airborne torus.
      const thickness = airborne ? 1 : 1.45;
      for (const [radius, width, color] of [[3.12, 0.29, 0x482041], [3.12, 0.22, 0xff902f], [2.95, 0.08, 0xfff7b0]]) {
        const geometry = airborne ? new THREE.TorusGeometry(radius, width, 6, 44)
          : roadRing(half, f.sinB, radius, width * thickness);
        const ring = new THREE.Mesh(geometry, mat.basic(color));
        ring.position.z = thickness * (3.16 - radius + (width < 0.25 ? 0.12 : 0));
        gateGroup.add(ring);
      }
      root.add(gateGroup);
    }
  }
  return { create, draw };
})();
