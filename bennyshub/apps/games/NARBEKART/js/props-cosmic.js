/**
 * Cosmic Cup. A polar science outpost, the copper ore belt, Saturn's
 * crystalline rings and the solar forge. Scenery uses the same sector-welded
 * materials as Champions. Drifting props move within their own footprint.
 */
NK.propsCosmic = (function () {
  'use strict';

  const { prop, hazard, glow, spill, jet } = NK.propsChampions;
  const TAU = Math.PI * 2, HALF = Math.PI / 2, sides = [-1, 1];
  const graphite = 0x253151, alloy = 0x8696b0, porcelain = 0xe4edf3;
  const orange = 0xf17236, copper = 0xa95235, iris = 0x51427c, indigo = 0x34294e;
  const frost = 0x7dbbdc, gold = 0xf6ae56, pink = 0xdf3a72;
  const cyan = glow(0x4be8fa), honey = glow(0xffbd58), rose = glow(0xff5175);
  const flat = [HALF, 0, 0];

  function drift(k, h, amp, r, draw) {
    const phase = r.range(0, TAU), speed = r.range(0.3, 0.65);
    k.pivot(0, h, 0, draw, (o, t) => {
      const a = phase + speed * t;
      o.position.y = h + amp * Math.sin(a);
      o.rotation.z = 0.11 * Math.cos(a);
      o.rotation.y = 0.22 * Math.sin(a * 0.76);
    });
  }

  /* ── Moon Base ────────────────────────────────────────────────────── */
  prop('lunar_rock', (k, r) => {
    const n = r.int(2, 5);
    for (let i = 0; i < n; i++) {
      const s = r.range(0.5, 2.1);
      k.gem(i * 1.43 - n * 0.59, 0.32 * s, r.range(-1, 1), s, 0.84 * s, 1.1 * s,
        r.pick([0x8388a0, 0xb8b6c4, 0x777a8f]), [0.24, r.range(0, TAU), -0.31]);
    }
    k.root.userData.embed = true;
  });
  prop('lunar_ridge', (k, r) => {
    for (let i = 0; i < 5; i++) {
      const s = r.range(12, 26);
      k.gem(10 * i - 20, 0, r.range(-5, 5), s * 0.96, s * r.range(1, 1.7), s,
        r.pick([0x636b84, 0x797f9a, 0x8f90a7]), [0.16, i, -0.2], 1);
    }
    k.root.userData.embed = true;
  });
  prop('lunar_crater', (k, r) => {
    // A raised rim beds into the moon terrain. Concentric shadow bands make
    // the floor read as a depression even on a modest slope.
    k.cyl(0, 0.63, 0, 4.55, 6.18, 1.31, 0x9fa1b8, 14);
    k.cyl(0, 1.35, 0, 4.54, 4.72, 0.14, 0xc4c6ce, 14);
    k.cyl(0, 1.44, 0, 4.01, 4.08, 0.055, 0x666e88, 14);
    k.cyl(0.37, 1.48, 0, 3.4, 3.47, 0.05, 0x424a66, 14);
    for (let i = 0; i < 5; i++) {
      const a = r.range(0, TAU);
      k.gem(4.43 * Math.cos(a), 1.28, 4.43 * Math.sin(a), 0.82, 0.55, 0.9, alloy);
    }
  });
  prop('lunar_beacon', k => {
    k.cyl(0, 0.45, 0, 0.71, 0.92, 0.9, graphite, 6);
    k.cyl(0, 2.14, 0, 0.13, 0.24, 3.4, porcelain, 6);
    k.box(0, 3.74, 0, 0.87, 1.71, 0.87, orange);
    k.box(0, 3.9, 0, 0.9, 0.9, 0.9, cyan);
    k.cyl(0, 4.68, 0, 0.28, 0.59, 0.28, graphite, 6);
  });
  prop('lunar_array', k => {
    const tilt = [0.61, 0, 0];
    k.cyl(0, 1.83, 0, 0.28, 0.4, 3.67, alloy, 6);
    k.cyl(0, 0.36, 0, 0.88, 1.11, 0.72, graphite, 6);
    k.box(0, 3.9, 0, 8.38, 0.24, 4.36, porcelain, tilt);
    for (let i = -2; i <= 2; i++) {
      k.box(i * 1.62, 4.02, 0.09, 1.48, 0.13, 3.93, 0x274592, tilt);
    }
  }, true);
  prop('lunar_rover', k => {
    k.box(0, 1.58, 0, 4.76, 1.36, 2.61, porcelain);
    k.box(0, 1.55, 0, 4.81, 0.35, 2.7, orange);
    k.box(0, 1.18, 0, 5.19, 0.39, 2.89, graphite);
    k.box(-2.4, 1.82, 0, 0.18, 0.61, 2.32, graphite);
    for (const s of sides) {
      k.box(-2.5, 1.84, 0.76 * s, 0.13, 0.38, 0.53, 0xffef9b);
      // Rocker links sit outside the tyres, connecting each axle to a
      // pivot on the body. The raised ribs pick up a glint at wheel scale.
      for (const side of sides) {
        const joint = [1.05 * side, 1.87, 2.16 * s];
        k.box(joint[0], joint[1], 1.71 * s, 0.41, 0.32, 0.93, graphite);
        k.beam([0, 0.86, 2.16 * s], joint, 0.18, 0.22, alloy);
        k.beam([side * 2.1, 0.86, 2.16 * s], joint, 0.18, 0.22, alloy);
        k.cyl(...joint, 0.19, 0.19, 0.31, orange, 6, flat);
      }
      for (const x of [-2.1, 0, 2.1]) {
        k.cyl(x, 0.86, 1.68 * s, 0.83, 0.83, 0.83, graphite, 12, flat);
        k.cyl(x, 0.86, 2.12 * s, 0.51, 0.51, 0.13, alloy, 8, flat);
        k.cyl(x, 0.86, 2.23 * s, 0.28, 0.28, 0.17, orange, 8, flat);
        for (let i = 0; i < 6; i++) {
          const a = i * TAU / 6;
          k.box(x + 0.8 * Math.cos(a), 0.86 + 0.8 * Math.sin(a), 1.68 * s, 0.13, 0.27, 0.87, 0x424966, a);
        }
      }
      k.box(-1.11, 2.75, 1.057 * s, 1.68, 0.61, 0.06, 0x48c7df);
      k.box(-0.69, 2.75, 1.11 * s, 0.12, 0.74, 0.06, graphite, -0.37);
      k.box(-1.6, 2.86, 1.11 * s, 0.14, 0.39, 0.06, porcelain, -0.37);
      k.box(0.88, 2.4, 0.89 * s, 1.76, 0.51, 0.59, alloy);
    }
    k.box(-1.11, 2.69, 0, 1.92, 1.08, 2.1, 0x27587b);
    k.box(-1.11, 3.27, 0, 2.07, 0.27, 2.18, porcelain);
    for (let i = -1; i <= 1; i++) k.box(-1.11, 3.42, i * 0.63, 1.86, 0.07, 0.56, 0x335899);
    k.cyl(1.41, 3.6, 0, 0.12, 0.21, 2.8, graphite, 6);
    k.cyl(1.41, 2.55, 0, 0.32, 0.53, 0.69, orange, 6);
    k.cyl(1.41, 4.41, 0, 0.3, 0.19, 0.38, alloy, 6);
    k.pivot(1.41, 4.99, 0, p => {
      p.box(0, 0, 0, 1.84, 0.98, 0.88, porcelain);
      p.box(0, 0, -0.43, 1.72, 0.78, 0.18, graphite);
      p.box(0, 0.52, -0.1, 1.96, 0.15, 1.15, orange);
      for (const side of sides) {
        p.cyl(side * 0.43, 0, -0.57, 0.33, 0.33, 0.22, 0x37cce6, 8, flat);
        p.cyl(side * 0.43, 0, -0.71, 0.21, 0.21, 0.12, graphite, 8, flat);
        p.gem(side * 0.43 - 0.08, 0.1, -0.79, 0.095, 0.095, 0.055, porcelain);
      }
    }, (o, t) => { o.rotation.y = 0.79 * Math.sin(t * 0.93); o.rotation.x = 0.12 * Math.cos(t); });
  }, true);

  function dome(k, x, z, s) {
    k.cyl(x, 0.17 * s, z, s, 1.13 * s, 0.34 * s, alloy, 16);
    k.cyl(x, 0.34 * s, z, 1.045 * s, 1.055 * s, 0.11 * s, orange, 16);
    k.add(new THREE.SphereGeometry(s, 16, 7, 0, TAU, 0, HALF).scale(1, 0.82, 1), x, 0.37 * s, z, 0x4b9ab9);
    for (let i = 0; i < 5; i++) {
      k.add(new THREE.TorusGeometry(s, 0.024 * s, 4, 12, Math.PI).scale(1, 0.82, 1),
        x, 0.37 * s, z, porcelain, [0, i * Math.PI / 5, 0]);
    }
    k.ring(x, 0.89 * s, z, 0.779 * s, 0.035 * s, cyan, flat);
    k.cyl(x, 1.18 * s, z, 0.2 * s, 0.32 * s, 0.12 * s, porcelain, 12);
    for (let i = 0; i < 12; i++) {
      const a = i * TAU / 12;
      k.box(x + Math.sin(a) * s * 1.072, 0.19 * s, z + Math.cos(a) * s * 1.072,
        0.29 * s, 0.1 * s, 0.06 * s, cyan, [0, a, 0]);
    }
  }
  prop('base_dome', k => {
    dome(k, 0, 3, 14.1);
    k.cyl(0, 3.38, -13, 3.67, 3.67, 9.5, porcelain, 10, flat);
    k.cyl(0, 3.38, -17.78, 3.3, 3.3, 0.6, graphite, 10, flat);
    k.ring(0, 3.38, -18.18, 2.96, 0.23, cyan);
    k.box(0, 3.38, -18.18, 0.28, 5.76, 0.16, alloy);
    k.cyl(0, 21.41, 3, 0.24, 0.39, 8.3, alloy, 7);
    k.oval(0, 25.68, 3, 0.69, 0.69, 0.69, rose, 8);
    for (const s of sides) {
      k.box(s * 13, 2.4, -4, 12, 4.8, 4.2, porcelain);
      dome(k, s * 20, -4, 6.2);
    }
  }, true);
  prop('lunar_dish', k => {
    k.cyl(0, 1.24, 0, 5.3, 6.34, 2.49, graphite, 10);
    k.cyl(0, 7.86, 0, 2.21, 3.6, 13.8, porcelain, 10);
    k.cyl(0, 10.2, 0, 2.84, 2.97, 1.3, orange, 10);
    k.pivot(0, 15, 0, p => {
      // A parabolic receiving dish with three feed supports.
      const profile = [0, 2, 4, 6, 8, 10, 12].map(r => new THREE.Vector2(r, r * r / 38));
      p.add(new THREE.LatheGeometry(profile, 20), 0, 0, 0, porcelain);
      p.add(new THREE.LatheGeometry(profile.slice().reverse(), 20), 0, -0.17, 0, alloy);
      p.ring(0, 3.7, 0, 12, 0.42, orange, flat, 20);
      for (let i = 0; i < 3; i++) {
        const a = TAU * i / 3;
        p.beam([10 * Math.cos(a), 2.62, 10 * Math.sin(a)], [0, 11, 0], 0.33, 0.33, graphite);
      }
      p.cyl(0, 11.17, 0, 1.25, 1.05, 2.22, graphite, 8);
      p.cyl(0, 12.41, 0, 0.85, 0.84, 0.55, cyan, 8);
    }, (o, t) => { o.rotation.set(-0.72, 0.49 * Math.sin(t * 0.34), 0, 'YXZ'); }).rotation.x = -0.72;
  }, true);

  /* ── Asteroid Field ───────────────────────────────────────────────── */
  const ores = [0x995644, 0x794558, 0x986659, 0x724054];
  function rock(k, r, size, x, y, z, detail) {
    const c = r.pick(ores), a = r.range(-0.52, 0.52);
    k.gem(x, y, z, 1.09 * size, 0.89 * size, 0.97 * size, c, [0.21, a, a], detail);
    for (let i = 0; i < 3; i++) {
      const t = i * TAU / 3 + a;
      k.gem(x + 0.67 * size * Math.cos(t), y + 0.34 * size, z + 0.61 * size * Math.sin(t),
        size * 0.44, size * 0.54, size * 0.42, r.pick(ores), [a, t, a]);
    }
  }
  function crystal(k, x, y, z, s, c, tip, tilt) {
    const rot = tilt || 0;
    k.cyl(x, y, z, s * 0.36, s * 0.22, s, c, 5, rot);
    k.cyl(x - 0.77 * s * Math.sin(rot), y + 0.77 * s * Math.cos(rot), z,
      0, s * 0.36, s * 0.56, tip, 5, rot);
  }
  prop('ore_chunk', (k, r) => {
    const s = r.range(1.69, 5.21);
    rock(k, r, s, 0, r.range(-5, 5), 0, 0);
  });
  prop('ore_drift', (k, r) => {
    const s = r.range(3.33, 6.84);
    drift(k, r.range(-1, 7), 3.5, r, p => {
      rock(p, r, s, 0, 0, 0, 1);
      crystal(p, -0.31 * s, 0.79 * s, 0, s * 0.67, 0x277a88, cyan, 0.35);
    });
  });
  prop('ore_shards', (k, r) => {
    const y = r.range(-9, 5);
    for (let i = -1; i <= 1; i++) crystal(k, i * 1.38, y, 0, r.range(2.3, 4.8), 0x287f95, cyan, -i * 0.47);
  });
  prop('ore_beacon', k => {
    k.cyl(0, 1, 0, 1.21, 0.64, 3.87, graphite, 6);
    k.cyl(0, 2.88, 0, 1.22, 1.22, 0.81, orange, 6);
    k.cyl(0, 4.34, 0, 0.38, 0.61, 2.33, honey, 6);
    for (const s of sides) k.box(s * 1.41, 1.96, 0, 0.64, 1.94, 1.71, copper);
  });
  prop('ore_titan', (k, r) => {
    drift(k, 0, 4.5, r, p => {
      rock(p, r, 18.2, 0, 0, 0, 1);
      for (let i = 0; i < 7; i++) {
        const a = i * TAU / 7;
        crystal(p, 12.7 * Math.sin(a), 9.6, 12.7 * Math.cos(a), r.range(6, 12.7), 0x217788, cyan, -0.51 * Math.sin(a));
      }
      for (const s of sides) rock(p, r, 4.7, s * 20.91, -10.8, 1.64, 0);
    });
  });
  prop('ore_field', (k, r) => {
    for (let i = 0; i < 8; i++) rock(k, r, r.range(2, 7), r.range(-20, 20), r.range(-13, 13), r.range(-8, 8), 0);
  });
  prop('ore_tug', (k, r) => {
    drift(k, 0, 2.5, r, p => {
      p.box(0, 0, 0, 18, 6, 7.7, graphite);
      p.box(4.36, 3.1, 0, 6.3, 3.1, 6.2, orange);
      p.box(4.86, 4.67, 0, 5.78, 1.64, 5.82, cyan);
      p.box(4.79, 5.83, 0, 6.6, 0.8, 6.54, graphite);
      p.cyl(3.11, 7.32, 0, 0.14, 0.25, 2.43, alloy, 6);
      p.gem(3.11, 8.45, 0, 0.38, 0.54, 0.38, rose);
      for (let x = -6; x < 0; x += 2) p.box(x, 3.2, 0, 1.3, 0.59, 6.6, alloy, -0.12);
      for (const s of sides) {
        const z = s * 4.62;
        p.cyl(-5, 0, z, 2.36, 2.68, 12, copper, 10, HALF);
        p.cyl(-10.84, 0, z, 2.82, 2.42, 1.65, graphite, 10, HALF);
        p.cyl(-11.67, 0, z, 2.25, 2.25, 0.31, honey, 10, HALF);
        p.cyl(-12.2, 0, z, 1.34, 1.91, 1.13, glow(0xffefd3), 10, HALF);
        for (const x of [-8.86, -6.48, -0.44]) p.cyl(x, 0, z, 2.78, 2.78, 0.64, x === -6.48 ? orange : graphite, 10, HALF);
        p.box(-3.46, 0.2, 7.21 * s, 4.41, 0.47, 0.2, honey);
        p.box(-8.07, 3.47, z, 1.22, 4.16, 0.57, orange, 0.39);
        for (const x of [3.32, 5.89]) p.box(x, 4.67, 2.92 * s, 0.37, 1.63, 0.31, graphite, -0.29);
        p.box(5.15, 0.64, 3.87 * s, 6.83, 0.82, 0.24, orange);
        for (let i = 0; i < 3; i++) p.box(3 + i * 1.44, 0.64, 4.01 * s, 0.59, 0.91, 0.15, porcelain, -0.35);
        p.beam([6, -1, s * 2.89], [13, -2.6, s * 4.5], 1.6, 1.6, orange);
        p.beam([13, -2.6, s * 4.5], [17.3, -4.62, s * 1.83], 1.38, 1.38, graphite);
        p.cyl(13, -2.6, s * 4.5, 1.19, 1.19, 2, graphite, 8, flat);
        p.cyl(13, -2.6, s * 5.52, 0.68, 0.68, 0.31, gold, 8, flat);
      }
      for (let i = -2; i <= 2; i++) p.box(i * 2.8, -2.8, 0, 1.6, 1.53, 8.04, gold, 0.29);
      rock(p, r, 3.59, 14.24, -3.21, 0, 0);
    });
  }, true);

  /* ── Saturn's Rings ───────────────────────────────────────────────── */
  function ice(k, r, x, y, z, s) {
    k.gem(x, y, z, 1.12 * s, 0.37 * s, 0.77 * s, r.pick([frost, 0xdde3f5, 0xd2a2a1]), [0.14, r.range(0, 0.7), -0.19]);
  }
  prop('ring_floe', (k, r) => {
    const y = r.range(-10, 0);
    for (let i = -2; i <= 2; i++) ice(k, r, i * 2.77, y + i * 0.42, r.range(-1.71, 1.71), r.range(1, 3.5));
  });
  prop('ring_ice', (k, r) => {
    const y = r.range(-5, 6);
    for (let i = -1; i <= 1; i++) crystal(k, i * 1.64, y, i, i ? 3.84 : 6.31, frost, porcelain, -i * 0.42);
  });
  prop('ring_buoy', k => {
    k.gem(0, 1, 0, 1.12, 3.21, 1.12, iris);
    k.ring(0, 1, 0, 1.91, 0.17, honey, [HALF, 0.33, 0], 12);
    k.gem(0, 3.64, 0, 0.52, 0.94, 0.52, cyan);
  });
  prop('ring_dust', (k, r) => {
    // Thin, slightly tilted sheets of icy ring matter, deliberately left
    // open between stones to keep the sky and planet legible.
    for (let i = 0; i < 19; i++) {
      const x = r.range(-37, 37);
      ice(k, r, x, 0.18 * x + r.range(-3, 3), r.range(-5, 5), r.range(0.9, 5.2));
    }
  });
  prop('ring_crystal', (k, r) => {
    drift(k, 0, 1.76, r, p => {
      for (let i = -2; i <= 2; i++) {
        const s = 19 - Math.abs(i) * 4;
        crystal(p, i * 5.14, i * -0.42, i % 2 * 2.15, s, frost, porcelain, -0.34 * i);
      }
      p.ring(0, 1.3, 0, 17.2, 0.49, honey, [HALF, -0.3, 0], 24);
      p.ring(0, 0, 0, 18.6, 0.22, gold, [HALF, -0.3, 0], 24);
    });
  });
  function skiff(k, s) {
    k.oval(0, 0, 0, 1.05 * s, 0.23 * s, 0.31 * s, iris, 10);
    k.oval(0.35 * s, 0.17 * s, 0, 0.33 * s, 0.18 * s, 0.21 * s, 0x3a9cc6, 8);
    k.cyl(-0.81 * s, 0, 0, 0.21 * s, 0.28 * s, 0.21 * s, honey, 8, HALF);
    k.cyl(-0.94 * s, 0, 0, 0.15 * s, 0.19 * s, 0.12 * s, cyan, 8, HALF);
    k.cyl(0, 0.72 * s, 0, 0.018 * s, 0.034 * s, 1.42 * s, gold, 6);
    k.gem(0, 1.46 * s, 0, 0.065 * s, 0.12 * s, 0.065 * s, cyan);
    // Pleat the foil across its width. Both windings are needed because
    // the skiffs are also visible from the opposite side of the circuit.
    const foil = [0xf4aa51, 0xffdc86, 0xffefd0, 0x5cd7ea, 0xffdb91, 0xf59b53];
    for (const side of sides) {
      const w = side * s;
      k.beam([0, 1.44 * s, 0], [0.72 * w, 0.38 * s, 0], s * 0.04, s * 0.04, porcelain);
      const tip = [0, 1.44, 0];
      let a = [0, 0.31, 0];
      foil.forEach((c, i) => {
        const u = (i + 1) / foil.length;
        const b = [0.72 * side * u, 0.31 + 0.07 * u, Math.sin(Math.PI * u) * (i % 2 ? 0.12 : 0.17)];
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute([...tip, ...a, ...b, ...tip, ...b, ...a], 3));
        geo.computeVertexNormals();
        k.add(geo.scale(s, s, s), 0, 0, 0, c);
        a = b;
      });
      const brace = [0.36 * w, 0.345 * s, 0.17 * s];
      k.beam([0, 0.31 * s, 0], brace, 0.06 * s, 0.05 * s, honey);
      k.beam(brace, [0.72 * w, 0.38 * s, 0], 0.06 * s, 0.05 * s, honey);
      k.beam([-0.87 * s, 0, 0.14 * w], [0, -0.04 * s, 0.31 * w], 0.04 * s, 0.04 * s, porcelain);
      k.beam([0, -0.04 * s, 0.31 * w], [0.88 * s, 0, 0.1 * w], 0.04 * s, 0.04 * s, porcelain);
      for (let i = 1; i <= 3; i++) {
        k.gem(-0.17 * i * s, 0.057 * s, (0.31 - i * 0.019) * w, 0.053 * s, 0.043 * s, 0.026 * s, cyan);
      }
    }
  }
  prop('ring_skiff', (k, r) => drift(k, 0, 3.62, r, p => skiff(p, 14)), true);
  prop('ring_shuttle', (k, r) => drift(k, r.range(-3, 6), 2.1, r, p => skiff(p, 3.3)), true);

  /* ── Supernova Finale ─────────────────────────────────────────────── */
  function plasma(k, s) {
    // Fixed bands of hot and cooling gas rotate with the core. Tint the
    // vertices once, so even the large reactor needs no extra pass.
    const core = k.gem(0, 0, 0, s, s, s, glow(0xff7640), 0, s >= 4 ? 2 : 1);
    const { position, color } = core.geometry.attributes;
    const cool = new THREE.Color(0xff483d), hot = new THREE.Color(0xffeb89), tint = new THREE.Color();
    for (let i = 0; i < position.count; i++) {
      const y = position.getY(i) / s, x = position.getX(i) / s;
      const heat = 0.45 + 0.21 * y + 0.31 * Math.sin(7 * y + 1.36 * Math.sin(4 * x));
      tint.copy(cool).lerp(hot, Math.max(0, heat));
      color.setXYZ(i, tint.r, tint.g, tint.b);
    }
    if (s >= 4) for (const side of sides) {
      k.add(new THREE.TorusGeometry(s * 0.36, s * 0.047, 4, 10, Math.PI),
        side * 0.42 * s, side * 0.76 * s, 0, rose, [0, 0.39, side > 0 ? -0.43 : Math.PI - 0.43]);
    }
    for (const i of [0, 1, 2]) {
      k.ring(0, 0, 0, s * (1.28 + 0.19 * i), 0.088 * s, i === 1 ? rose : honey, [i * 0.87, 0.41 + i * 0.67, 0]);
    }
  }
  prop('nova_shard', (k, r) => {
    const h = r.range(2.6, 6.2);
    k.cyl(0, 0, 0, h * 0.37, 0, h, indigo, 5);
    k.cyl(0, h * 0.58, 0, h * 0.22, h * 0.37, 0.16 * h, rose, 5);
    k.cyl(0, 0.89 * h, 0, 0, 0.22 * h, h * 0.48, pink, 5);
  });
  prop('nova_spark', (k, r) => {
    drift(k, r.range(-5, 8), 2.36, r, p => plasma(p, 1.83));
  });
  prop('nova_prism', (k, r) => {
    const a = r.range(0, TAU);
    k.box(0, 2, 0, 3.4, 3.4, 3.4, 0x922e65, [0.67, a, 0.52]);
    k.ring(0, 2, 0, 3.24, 0.17, rose, [HALF, -0.6, 0], 6);
    k.ring(0, 2.66, 0, 3.44, 0.13, honey, [HALF, -0.6, 0], 6);
  });
  prop('nova_relay', k => {
    k.cyl(0, 0, 0, 0.94, 0.24, 5.28, indigo, 6);
    k.cyl(0, 2.45, 0, 1.01, 1.01, 0.56, rose, 6);
    k.ring(0, 4.37, 0, 1.61, 0.29, iris, 0, 8);
    k.gem(0, 4.37, 0, 0.61, 1.01, 0.61, honey);
  }, true);
  prop('nova_spire', k => {
    k.cyl(0, -5, 0, 8.62, 0.21, 29.2, indigo, 6);
    for (let i = 0; i < 6; i++) {
      const a = i * TAU / 6;
      const x = 8.17 * Math.cos(a), z = 8.17 * Math.sin(a);
      k.cyl(x, 10.41, z, 0.28, 3.41, i % 2 ? 31 : 25, i % 2 ? iris : 0x902462, 5);
      k.cyl(x, 9, z, 2.56, 2.9, 1.4, rose, 5);
      k.gem(x, i % 2 ? 26.52 : 23.52, z, 0.74, 2.28, 0.74, honey);
    }
    k.ring(0, 10, 0, 12, 0.68, pink, flat);
    k.pivot(0, 20, 0, p => plasma(p, 4.42), (o, t) => { o.rotation.y = 0.47 * t; });
  });
  prop('nova_reactor', k => {
    k.pivot(0, 0, 0, p => {
      plasma(p, 9.63);
      for (let i = 0; i < 8; i++) {
        const a = TAU * i / 8;
        p.box(18.38 * Math.cos(a), 18.38 * Math.sin(a), 0, 3.33, 7.97, 4.33, indigo, a);
        p.box(18.38 * Math.cos(a), 18.38 * Math.sin(a), 0, 3.39, 2.6, 4.41, rose, a);
        p.box(20.25 * Math.cos(a), 20.25 * Math.sin(a), 0, 0.85, 5.76, 4.92, iris, a);
        p.box(20.74 * Math.cos(a), 20.74 * Math.sin(a), 0, 0.43, 3.32, 5, honey, a);
        for (const side of sides) {
          const b = a + side * 0.164;
          p.cyl(18.24 * Math.cos(b), 18.24 * Math.sin(b), 0, 0.59, 0.59, 4.62, honey, 6, flat);
        }
      }
      p.ring(0, 0, 0, 18.34, 0.72, honey, 0, 32);
    }, (o, t) => { o.rotation.z = t * 0.21; o.rotation.y = 0.2 * Math.sin(t * 0.7); });
  }, true);
  prop('nova_flare', (k, r) => {
    const s = r.range(9, 24);
    k.gem(0, 0, 0, s * 0.38, s * 0.38, s * 0.38, glow(0xf56054), 0, 1);
    for (let i = 0; i < 8; i++) {
      const a = i * TAU / 8;
      k.cyl(s * 0.74 * Math.cos(a), s * 0.74 * Math.sin(a), 0, 0, s * 0.1, s * (i % 2 ? 0.77 : 1.47), i % 2 ? pink : rose, 5, a - HALF);
    }
  }, true);

  /* ── Road-spanning arches, clear for 25 metres by 12 metres ───────── */
  // A fixed lift jet supports each foot beyond the road deck. Use the
  // gate's existing two materials so a whole row still batches together.
  function liftJet(k, x, y, r, housing, light) {
    k.cyl(x, y, 0, r, 0.91 * r, 0.83, housing, 8);
    k.cyl(x, y - 0.53, 0, 0.93 * r, 0.88 * r, 0.29, light, 8);
    k.cyl(x, y - 1.01, 0, 0.68 * r, 0.82 * r, 0.73, housing, 8);
    k.cyl(x, y - 2.07, 0, 0.69 * r, 0.37 * r, 1.45, light, 8);
    k.cyl(x, y - 3.37, 0, 0.38 * r, 0, 1.19, glow(0xfff8ce), 8);
  }
  prop('airlock_gate', k => {
    for (const s of sides) {
      // The high side of the bank overhangs the crater rim.
      liftJet(k, s * 15, 0, 2.37, graphite, cyan);
      k.box(s * 15, 7.1, 0, 3.52, 14.2, 4.6, porcelain);
      k.box(s * 15, 3.22, 0, 3.8, 3.32, 4.82, orange);
      k.box(s * 14.97, 9.38, 0, 1.11, 6.73, 4.71, graphite);
      k.box(s * 14.97, 9.38, 0, 0.43, 5.41, 4.84, cyan);
      k.beam([s * 14.83, 12.9, 0], [s * 9.85, 16.9, 0], 3.28, 4.6, porcelain);
    }
    k.box(0, 16.71, 0, 22.48, 3.42, 4.64, porcelain);
    k.box(0, 15.15, 0, 22.61, 0.74, 4.81, orange);
    for (let i = -2; i <= 2; i++) k.box(i * 4.1, 16.83, 0, 2.9, 0.84, 4.82, cyan);
  });
  prop('mining_gate', k => {
    for (const s of sides) {
      liftJet(k, s * 15.25, 0, 2.31, copper, cyan);
      k.box(s * 15.25, 7, 0, 3.83, 14, 3.36, graphite);
      for (let j = 0; j < 4; j++) k.box(s * 15.25, 2 + 3 * j, 0, 3.99, 1.39, 3.52, orange, s * 0.19);
      k.box(s * 15.25, 14.71, 0, 4.27, 5.19, 4.02, copper);
      k.box(s * 15.25, 15.1, 0, 2.7, 1.1, 4.26, cyan);
    }
    for (const h of [13.21, 16.3]) k.box(0, h, 0, 29.94, 0.86, 2.87, copper);
    for (let i = 0; i < 12; i++) {
      k.beam([-13.2 + 2.2 * i, i % 2 ? 16.3 : 13.21, 0], [-11 + 2.2 * i, i % 2 ? 13.21 : 16.3, 0], 0.63, 1.32, gold);
    }
  });
  prop('orbit_gate', k => {
    // Only the upper arc crosses the road, leaving the lower sky open.
    for (const z of [-1.7, 1.7]) {
      k.add(new THREE.TorusGeometry(19.74, 0.62, 6, 28, Math.PI), 0, 0, z, honey);
    }
    k.add(new THREE.TorusGeometry(19.74, 1.26, 6, 28, Math.PI), 0, 0, 0, 0xb08c70);
    for (const s of sides) {
      liftJet(k, s * 19.74, 0, 3.09, iris, cyan);
      crystal(k, s * 19.5, 3.12, 0, 7, frost, porcelain, -s * 0.41);
      k.ring(s * 19.74, 0, 0, 3.19, 0.29, cyan, flat);
    }
  });
  prop('flare_gate', k => {
    for (const s of sides) {
      liftJet(k, s * 15.26, -2.31, 2.4, iris, rose);
      k.cyl(15.26 * s, 6.9, 0, 1.54, 2.18, 18.7, indigo, 6);
      k.cyl(15.26 * s, 10.62, 0, 2.03, 2.08, 2.1, rose, 6);
      k.beam([15.26 * s, 13.57, 0], [0, 19.39, 0], 1.93, 2.42, iris);
      k.beam([15.26 * s, 12.93, 0], [0, 18.75, 0], 0.59, 2.58, honey);
      crystal(k, s * 15.26, 18.1, 0, 6, pink, rose, -0.53 * s);
    }
    k.pivot(0, 19.25, 0, p => plasma(p, 2.6), (o, t) => { o.rotation.y = t * 0.4; });
  });

  /* ── Themed obstacles ─────────────────────────────────────────────── */
  hazard('moonbase', 'block', k => {
    k.box(0, 1.01, 0, 2.59, 1.87, 2.21, porcelain, 0, 0.068);
    k.box(0, 1.41, 0, 2.66, 0.67, 2.28, orange);
    k.box(0, 1.42, 0, 1.31, 0.43, 2.32, graphite);
    k.box(0, 1.42, 0, 0.88, 0.23, 2.39, cyan);
    for (const x of sides) k.box(x, 2.01, 0, 0.47, 0.22, 2.2, alloy);
  });
  hazard('moonbase', 'roller', k => {
    k.cyl(0, 1, 0, 0.95, 0.95, 1.38, graphite, 12, flat, 0.046);
    for (const s of sides) {
      k.cyl(0, 1, 0.73 * s, 0.64, 0.64, 0.18, porcelain, 10, flat);
      k.cyl(0, 1, 0.85 * s, 0.32, 0.32, 0.17, orange, 8, flat);
    }
    for (let i = 0; i < 8; i++) {
      const a = TAU * i / 8;
      k.box(0.94 * Math.cos(a), 1 + 0.94 * Math.sin(a), 0, 0.15, 0.16, 1.44, alloy, a);
    }
  });
  hazard('moonbase', 'geyser', k => jet(k, orange, 0x4187d0, 0x85e4ff));
  hazard('moonbase', 'burst', k => jet(k, graphite, 0xf27832, 0xffd868));
  hazard('moonbase', 'puddle', k => spill(k, 0x89eaff, 0x27355e, 0x93c9f4));

  function obstacleRock(k, s, h, c) {
    k.gem(0, h, 0, s, s, s, c, [0.2, 0.18, 0.47], 1, 0.057);
    for (const side of sides) {
      k.box(0, h, side * s * 0.91, s * 1.16, 0.15 * s, s * 0.17, honey, 0.53);
      k.box(0, h - 0.31 * s, side * s * 0.84, s * 1.14, 0.15 * s, s * 0.17, honey, 0.53);
    }
  }
  hazard('asteroid', 'block', k => obstacleRock(k, 1.21, 1.23, copper));
  hazard('asteroid', 'swing', k => {
    obstacleRock(k, 0.99, 1.03, 0x874157);
    k.cyl(0, 1.95, 0, 0.39, 0.55, 0.46, graphite, 8);
    k.ring(0, 2.31, 0, 0.29, 0.12, orange, 0, 8);
  });
  hazard('asteroid', 'roller', k => obstacleRock(k, 0.94, 0.99, 0xb7694a));
  hazard('asteroid', 'geyser', k => jet(k, copper, 0x0cbabb, 0x91ffff));
  hazard('asteroid', 'puddle', k => spill(k, 0xe97938, 0xa23d30, 0xffc077));

  hazard('saturn', 'block', k => {
    for (const i of [-1, 0, 1]) {
      k.cyl(i * 0.74, 0.71, 0, 0.54, 0.46, 1.28, frost, 6, -0.16 * i, 0.05);
      k.cyl(i * 0.83, 1.71, 0, 0, 0.54, i ? 0.82 : 1.42, porcelain, 6);
    }
    k.box(0, 0.39, 0, 2.55, 0.47, 1.48, gold, 0, 0.049);
  });
  hazard('saturn', 'roller', k => {
    k.oval(0, 1, 0, 0.91, 0.91, 0.91, frost, 12, 0, 0.045);
    k.ring(0, 1, 0, 0.89, 0.1, honey, [1.18, -0.29, 0]);
    k.ring(0, 1, 0, 0.89, 0.1, honey, [-1.18, 0.29, 0]);
  });
  hazard('saturn', 'geyser', k => jet(k, iris, 0x478fda, 0x93f4fa));
  hazard('saturn', 'puddle', k => spill(k, 0x91efff, 0x316e99, 0xc4fcfd));

  hazard('supernova', 'block', k => {
    k.box(0, 1.2, 0, 2.46, 2.23, 2.28, indigo, 0, 0.071);
    k.box(0, 1.2, 0, 0.48, 2.33, 2.39, rose);
    k.box(0, 1.2, 0, 2.56, 0.48, 2.39, rose);
    k.box(0, 1.2, 0, 1.06, 1.06, 2.48, honey, 0.785);
  });
  hazard('supernova', 'roller', k => {
    k.gem(0, 1, 0, 0.89, 0.89, 0.89, 0xe63955, 0, 1, 0.054);
    for (let i = 0; i < 6; i++) {
      const a = TAU * i / 6;
      k.cyl(0.86 * Math.cos(a), 1 + 0.86 * Math.sin(a), 0, 0, 0.23, 0.37, honey, 5, a - HALF);
    }
    k.cyl(0, 1, 0, 0.41, 0.41, 1.82, honey, 8, flat);
  });
  hazard('supernova', 'geyser', k => jet(k, indigo, 0xb65cf7, 0xfc8cdd));
  hazard('supernova', 'burst', k => jet(k, pink, 0xfc4924, 0xffbf46));
  hazard('supernova', 'puddle', k => spill(k, 0x942669, 0xcb2457, 0xf8bc58));
})();
