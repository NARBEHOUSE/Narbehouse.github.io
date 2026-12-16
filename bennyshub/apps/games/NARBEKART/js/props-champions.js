/**
 * Champions Cup. Low-poly stadiums, a concrete skate park and a putting
 * kingdom. The Cosmic kit shares these drawing tools. All colours are baked
 * into vertices so world.js can batch scenery across an entire sector.
 * Roadside fronts point down -Z. Obstacles face +Z, towards approaching karts.
 */
NK.propsChampions = (function () {
  'use strict';

  const A = NK.art, TAU = Math.PI * 2, HALF = Math.PI / 2;
  const glow = color => ({ color });
  const up = new THREE.Vector3(0, 1, 0);

  // Geometry is always local to the model. Movable parts retain a separate
  // pivot until the world decides which animations fit the frame budget.
  class Kit {
    constructor(hazard) {
      this.root = new THREE.Group();
      this.hazard = hazard;
      this.surface = hazard ? A.mat.toonV() : A.mat.lambertV();
    }
    add(geo, x, y, z, color, rot, outline) {
      const lit = typeof color === 'object';
      const mat = lit ? A.mat.basic(0xffffff, { vertexColors: true }) : this.surface;
      A.paint(geo, lit ? color.color : color, lit ? 0 : 0.055);
      const m = A.part(geo, mat, { pos: [x, y, z], rot: typeof rot === 'number' ? [0, 0, rot] : rot, outline });
      this.root.add(m);
      return m;
    }
    box(x, y, z, w, h, d, c, rot, ink) {
      return this.add(new THREE.BoxGeometry(w, h, d), x, y, z, c, rot, ink);
    }
    cyl(x, y, z, top, bottom, h, c, n = 10, rot, ink) {
      return this.add(new THREE.CylinderGeometry(top, bottom, h, n), x, y, z, c, rot, ink);
    }
    oval(x, y, z, w, h, d, c, n = 10, rot, ink) {
      return this.add(new THREE.SphereGeometry(1, n, Math.max(4, Math.floor(n / 3) * 2)).scale(w, h, d), x, y, z, c, rot, ink);
    }
    gem(x, y, z, w, h, d, c, rot, detail = 0, ink) {
      return this.add(new THREE.IcosahedronGeometry(1, detail).scale(w, h, d), x, y, z, c, rot, ink);
    }
    ring(x, y, z, radius, tube, c, rot, n = 16) {
      return this.add(new THREE.TorusGeometry(radius, tube, 5, n), x, y, z, c, rot);
    }
    beam(a, b, w, d, c) {
      const v = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      const m = this.box(a[0] + v.x / 2, a[1] + v.y / 2, a[2] + v.z / 2, w, v.length(), d, c);
      m.quaternion.setFromUnitVectors(up, v.normalize());
      return m;
    }
    // Keep animations on the returned root, including when it is welded.
    pivot(x, y, z, draw, tick) {
      const part = new Kit(this.hazard);
      draw(part);
      const node = A.mergeByMaterial(part.root);
      node.position.set(x, y, z);
      node.userData.keep = true;
      this.root.add(node);
      if (tick) {
        const previous = this.root.userData.anim;
        this.root.userData.anim = (t, dt) => {
          if (previous) previous(t, dt);
          tick(node, t, dt);
        };
      }
      return node;
    }
  }

  function register(table, name, build, faceRoad, hazard) {
    table[name] = rng => {
      const k = new Kit(hazard);
      k.root.name = name;
      if (faceRoad) k.root.userData.faceRoad = true;
      build(k, rng || NK.util.rng(NK.util.hash(name)));
      return A.mergeByMaterial(k.root);
    };
  }
  function prop(name, build, faceRoad = false) { register(A.props, name, build, faceRoad, false); }
  function hazard(theme, kind, build, name = theme + '_' + kind) {
    register(A.hazard, name, build, false, true);
    A.hazard[kind + ':' + theme] = A.hazard[name];
  }

  // All eight tracks use the same collision footprints. Preserve the raised
  // edge and two bright reflections even on the darker cosmic surfaces.
  function spill(k, edge, fill, glint) {
    k.add(new THREE.CylinderGeometry(1, 1, 0.035, 20).scale(1.8, 1, 3), 0, 0.03, 0, edge);
    k.oval(0, 0.052, 0, 1.62, 0.032, 2.76, fill, 20);
    k.oval(-0.92, 0.087, -0.8, 0.16, 0.018, 0.64, glow(glint), 10, [0, 0.18, 0]);
    k.oval(0.79, 0.087, 1.3, 0.3, 0.018, 0.23, glow(glint), 8);
  }

  // The world owns timing, warning and collision. An idle nozzle lies flat.
  function jet(k, casing, stream, hot) {
    k.cyl(0, 0.075, 0, 0.83, 0.92, 0.15, casing, 12, 0, 0.024);
    k.cyl(0, 0.16, 0, 0.59, 0.7, 0.1, 0x211f3c, 12);
    const warning = k.pivot(0, 0.19, 0, p => {
      p.ring(0, 0, 0, 0.73, 0.11, glow(0xffc438), [HALF, 0, 0]);
      p.cyl(0, 0.2, 0, 0.12, 0.55, 0.44, glow(hot), 8);
    });
    const plume = k.pivot(0, 0.15, 0, p => {
      p.cyl(0, 2.55, 0, 0.33, 0.62, 5.1, glow(stream), 8);
      for (let i = 0; i < 5; i++) {
        const a = i * TAU / 5, h = 2 + i * 0.46;
        p.cyl(0.46 * Math.cos(a), h / 2, 0.46 * Math.sin(a), 0.035, 0.32, h, glow(hot), 5);
        p.gem(0.54 * Math.cos(a), 4.1 + i * 0.36, 0.54 * Math.sin(a), 0.19, 0.31, 0.19, glow(hot));
      }
    }, (o, t) => { o.rotation.y = t * 2; o.scale.y = 0.97 + 0.03 * Math.sin(t * 9); });
    k.root.userData.setState = (active, warn) => {
      warning.visible = !!warn;
      plume.visible = !!active;
    };
  }

  const navy = 0x202d52, red = 0xd93d54, gold = 0xffb527, white = 0xf4f6ee;
  const green = 0x12634f, teal = 0x16baab, pink = 0xec467a, plum = 0x513568;
  const sides = [-1, 1];
  const fans = [0xfdf0cc, 0xdb3855, 0x308bcf, 0xffbd20, 0x93dfde, 0x4c4d91];

  function pennant(k, x, y, z, h, c) {
    k.cyl(x, y + h / 2, z, 0.075, 0.1, h, white, 6);
    k.cyl(x + 1.01, y + h - 0.63, z, 0, 0.83, 2.12, c, 4, -HALF);
    k.oval(x, y + h + 0.12, z, 0.18, 0.18, 0.18, gold, 6);
  }

  prop('sideline_flag', (k, r) => {
    k.cyl(0, 0.18, 0, 0.6, 0.78, 0.36, navy, 8);
    pennant(k, 0, 0.3, 0, r.range(4.8, 6.5), r.pick([0x2069c3, red, gold]));
  }, true);

  function bench(k, x, y, z, w, c) {
    for (const s of sides) k.box(x + s * 0.4 * w, y + 0.44, z, 0.27, 0.88, 1.15, navy);
    k.box(x, y + 0.92, z, w, 0.25, 1.22, c);
    k.box(x, y + 1.55, z + 0.53, w, 1.1, 0.19, c, [-0.09, 0, 0]);
  }
  // The same bear club sits in the dugouts and takes a turn at the skate park.
  function bear(k, x, y, z, s, fur, cap) {
    k.oval(x, y, z, 0.62 * s, 0.51 * s, 0.5 * s, fur, 8);
    for (const side of sides) {
      k.gem(x + side * 0.48 * s, y + 0.32 * s, z, 0.22 * s, 0.24 * s, 0.19 * s, fur);
      k.gem(x + side * 0.23 * s, y + 0.04 * s, z - 0.46 * s, 0.069 * s, 0.102 * s, 0.06 * s, navy);
    }
    k.gem(x, y - 0.15 * s, z - 0.47 * s, 0.29 * s, 0.21 * s, 0.17 * s, 0xffe0ae);
    k.gem(x, y - 0.08 * s, z - 0.61 * s, 0.11 * s, 0.084 * s, 0.07 * s, navy);
    k.oval(x, y + 0.34 * s, z, 0.59 * s, 0.31 * s, 0.53 * s, cap, 8);
    k.box(x, y + 0.24 * s, z - 0.46 * s, 0.91 * s, 0.09 * s, 0.51 * s, cap);
    k.box(x, y + 0.44 * s, z - 0.49 * s, 0.16 * s, 0.16 * s, 0.08 * s, white, 0.79);
  }
  function player(k, x, y, z, jersey, fur) {
    k.cyl(x, y + 0.37, z, 0.51, 0.39, 0.81, jersey, 7);
    k.box(x, y + 0.4, z - 0.46, 0.26, 0.25, 0.09, white, 0.78);
    for (const s of sides) {
      k.box(x + 0.26 * s, y + 0.07, z - 0.53, 0.4, 0.4, 0.88, navy);
      k.gem(x + 0.26 * s, y - 0.17, z - 0.98, 0.23, 0.29, 0.29, white);
      k.gem(x + 0.51 * s, y + 0.43, z - 0.22, 0.19, 0.24, 0.31, fur);
    }
    bear(k, x, y + 1.14, z, 1, fur, jersey);
  }
  prop('team_bench', (k, r) => {
    const c = r.pick([red, 0x2d65ab, white]);
    bench(k, 0, 0, 0, 6, c);
    player(k, -1.47, 1.04, -0.18, c === red ? navy : red, 0xbc7145);
    player(k, 1.47, 1.04, -0.18, c === red ? navy : red, 0xf8ba74);
  }, true);

  function pad(k, c) {
    k.cyl(0, 0.14, 0, 0.82, 0.98, 0.28, navy, 10, 0, k.hazard ? 0.048 : 0);
    k.cyl(0, 1.21, 0, 0.81, 0.75, 1.97, c, 10, 0, k.hazard ? 0.046 : 0);
    k.oval(0, 2.19, 0, 0.81, 0.28, 0.81, c, 10);
    for (const y of [0.58, 1.95]) k.cyl(0, y, 0, 0.83, 0.83, 0.16, white, 10);
    for (const s of sides) k.box(0, 1.26, s * 0.8, 0.88, 0.19, 0.13, gold, s * 0.8);
  }
  prop('tackle_dummy', (k, r) => pad(k, r.pick([red, 0x366abc])));
  prop('yard_marker', k => {
    k.box(0, 0.12, 0, 1.2, 0.24, 1.2, navy);
    k.cyl(0, 1.55, 0, 0.11, 0.13, 3.1, 0xff7022, 6);
    k.cyl(0, 3.14, 0, 0.91, 0.91, 0.27, 0xff6526, 8, [HALF, 0, 0]);
    k.ring(0, 3.14, -0.15, 0.51, 0.17, navy);
  }, true);

  prop('stadium_lights', (k, r) => {
    const h = r.range(17, 29);
    k.cyl(0, 1.3, 0, 0.88, 1.18, 2.6, navy, 8);
    k.cyl(0, h / 2, 0, 0.26, 0.53, h, 0x8596b2, 7);
    k.box(0, h, 0, 8.4, 4.3, 0.7, navy);
    for (let i = -3; i <= 3; i += 2) for (const s of sides) {
      k.box(i, h + s, -0.38, 1.78, 1.68, 0.12, glow(0xfff6c5));
    }
  }, true);

  // The terraces repeat all along the course. Build the crowd as one strip
  // of coloured facets instead of allocating meshes per face or jersey.
  function crowd(k, r, rows) {
    const pos = [], colors = [], tint = new THREE.Color();
    function panel(c, x, y, z, w, h, lean = 0, depth = 0) {
      const l = x - w / 2, u = x + w / 2;
      pos.push(l, y, z, l + lean, y + h, z + depth, u + lean, y + h, z + depth,
        u + lean, y + h, z + depth, u, y, z, l, y, z);
      tint.set(c);
      for (let i = 0; i < 6; i++) colors.push(tint.r, tint.g, tint.b);
    }
    for (let j = 0; j < rows; j++) for (let i = -7; i <= 7; i++) {
      if (Math.abs(i) === 4) continue; // stairs
      const x = 2.45 * i, y = 5.42 + 2 * j, z = -6.74 + 2 * j;
      const h = r.range(0.84, 1.32), c = r.pick(fans);
      const fur = [0xf2ab60, 0xab5a3d, 0xffdbac][(i + 7 + j) % 3];
      panel(c, x, y, z, 1.5, h, 0, 0.26);
      panel(fur, x, y + h, z + 0.26, 1.06, 0.81);
      panel(c, x, y + h + 0.75, z + 0.22, 1.28, 0.34, 0, 0.18);
      for (const s of sides) {
        panel(navy, x + 0.24 * s, y + h + 0.39, z + 0.22, 0.14, 0.19);
        const reach = (i + j + s) % 3 ? h : 0.44;
        panel(c, x + 0.64 * s, y + h - 0.37, z + 0.1, 0.33, reach, s * 0.37);
        panel(fur, x + s, y + h + reach - 0.4, z + 0.09, 0.36, 0.36);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    k.root.add(A.part(geo, k.surface));
  }
  function stands(k, r, baseball) {
    const color = baseball ? green : navy;
    const trim = baseball ? gold : red;
    const rows = baseball ? 5 : 7, h = 5 + 2 * rows;
    k.box(0, 2.2, 0, 39, 4.4, 16, color);
    for (let j = 0; j < rows; j++) {
      const y = 4.5 + j * 2;
      k.box(0, y, 0.5 + j, 38, 2, 15 - j * 2, j % 2 ? color : 0x717f9a);
    }
    crowd(k, r, rows);
    for (const s of sides) {
      k.box(s * 18, h / 2, 7, 1.2, h + 4, 1.2, color);
      k.beam([s * 18, h - 1, 7], [s * 18, h + 4, -5], 0.65, 0.65, color);
    }
    k.box(0, h + 3.8, 1, 41, 1.14, 16, white, [-0.05, 0, 0]);
    k.box(0, h + 3.52, -7.12, 41, 1.27, 0.47, trim);
    k.box(0, 3.6, -8.14, 39.3, 0.51, 0.34, trim);
    for (let i = -4; i <= 4; i++) {
      k.cyl(4.11 * i, 2.13, -8.13, 1.69, 0, 2.72, i % 2 ? trim : white, 4);
    }
    for (const x of [-16, 0, 16]) pennant(k, x, h + 4, 1, 4, trim);
  }
  prop('stadium_stand', (k, r) => stands(k, r, false), true);
  prop('outfield_bleachers', (k, r) => stands(k, r, true), true);

  // LED digits built from raised segments. The board faces local -Z, so
  // screen-right runs towards -X when read from the track.
  function digit(k, x, y, z, n) {
    const mask = [63, 6, 91, 79, 102, 109, 125, 7, 127, 111][n];
    const segments = [[0, 2, 0], [-1.18, 1, 1], [-1.18, -1, 1], [0, -2, 0],
      [1.18, -1, 1], [1.18, 1, 1], [0, 0, 0]];
    segments.forEach(([dx, dy, upright], i) => {
      if (mask & (1 << i)) k.box(x + dx, y + dy, z, upright ? 0.41 : 2.21, upright ? 1.83 : 0.4, 0.2, glow(0xffdf56));
    });
  }
  function board(k, baseball) {
    const trim = baseball ? green : red;
    for (const s of sides) {
      k.box(9 * s, 7, 0, 2, 14, 2.1, navy);
      k.beam([s * 9, 5, 0], [s * 3, 12, 0], 0.8, 1, 0x72839e);
      pennant(k, 12 * s, 24, 0, 4.8, s > 0 ? red : 0x3582da);
    }
    k.box(0, 17, 0, 29, 14, 2.4, trim);
    k.box(0, 17, -1.27, 27.8, 12.6, 0.28, white);
    k.box(0, 17, -1.53, 27, 11.9, 0.4, 0x131b37);
    for (const s of sides) {
      k.box(s * 7.1, 21.1, -1.8, 10.3, 1.1, 0.2, glow(s > 0 ? 0xe84c5e : 0x478efa));
      for (let i = 0; i < 5; i++) k.box(s * (3 + i * 2), 12.93, -1.8, 1.2, 0.72, 0.2, glow(i > 2 ? 0x483e59 : 0x60eaba));
    }
    const scores = baseball ? [0, 7, 0, 4] : [2, 1, 1, 4];
    scores.forEach((n, i) => digit(k, [9.1, 5.2, -5.2, -9.1][i], 17, -1.84, n));
    k.box(0, 17, -1.83, 2.8, 0.64, 0.2, glow(white));
    k.pivot(0, 21.1, -1.98, p => {
      for (const s of sides) {
        p.box(7.1 * s, 0, 0, 0.85, 1.1, 0.11, glow(white), -0.27);
        p.box(7.1 * s + 0.93, 0, 0, 0.32, 1.1, 0.11, glow(white), -0.27);
      }
    }, (o, t) => { o.position.x = Math.sin(t * 1.43) * 3.6; });
    k.pivot(0, 27.3, 0, p => {
      if (baseball) baseballModel(p, 3.9);
      else football(p, 3.7);
    }, (o, t) => { o.rotation.y = t * 0.57; });
  }
  prop('stadium_board', k => board(k, false), true);
  prop('ballpark_scoreboard', k => board(k, true), true);

  prop('goalpost_arch', k => {
    for (const s of sides) {
      k.cyl(s * 14.6, 14.6, 0, 0.48, 0.62, 29.2, gold, 10);
      k.cyl(s * 14.6, 2.5, 0, 1.04, 1.04, 7, red, 10);
      for (const y of [1, 5]) k.cyl(s * 14.6, y, 0, 1.08, 1.08, 0.38, white, 10);
      pennant(k, s * 14.6, 29, 0, 2.1, red);
    }
    k.cyl(0, 13.5, 0, 0.64, 0.64, 29.4, gold, 10, HALF);
  });

  function football(k, s) {
    const ink = k.hazard ? 0.044 : 0;
    k.oval(0, 0, 0, 1.03 * s, 0.77 * s, 0.77 * s, 0xb44c27, 12, 0, ink);
    for (const sign of sides) {
      k.cyl(sign * 0.66 * s, 0, 0, 0.62 * s, 0.62 * s, 0.137 * s, white, 10, HALF);
      k.box(0, 0, 0.759 * sign * s, 0.78 * s, 0.055 * s, 0.047 * s, white);
      for (let i = -2; i <= 2; i++) k.box(i * 0.147 * s, 0, sign * (0.779 - i * i * 0.008) * s, 0.061 * s, 0.23 * s, 0.052 * s, white);
    }
  }
  function baseballModel(k, s, h = 0) {
    k.oval(0, h, 0, s, s, s, white, 16, 0, k.hazard ? 0.046 : 0);
    for (const side of sides) {
      for (let i = 0; i < 12; i++) {
        const a = TAU * i / 12;
        k.box(0.54 * s * side, h + 0.844 * s * Math.cos(a), 0.844 * s * Math.sin(a),
          0.21 * s, 0.064 * s, 0.073 * s, red, [a, side * 0.5, 0]);
      }
    }
  }
  prop('dugout', k => {
    k.box(0, 0.19, 0, 19, 0.38, 7, 0x9a8f84);
    k.box(0, 2, 3.18, 19, 4, 0.64, green);
    for (const s of sides) {
      k.box(9.18 * s, 2, 0, 0.64, 4, 7, green);
      k.box(4 * s, 2, -3, 0.31, 4, 0.31, white);
      bench(k, s * 4.4, 0.35, -1.22, 8.3, 0xd59556);
      player(k, 1.88 * s, 1.39, -1.4, green, 0xe7975d);
      k.box(s * 6.7, 1.09, -3, 4.69, 0.18, 0.24, gold);
    }
    player(k, 6.45, 1.39, -1.4, green, 0xf9c488);
    k.box(-6.54, 2.09, -1.45, 2.4, 1.38, 1.56, red);
    k.box(-6.54, 2.81, -1.45, 2.59, 0.28, 1.79, white);
    k.box(-6.54, 2.47, -2.29, 0.46, 0.42, 0.16, gold);
    k.box(0, 3.75, 0, 19.4, 0.56, 7.3, green);
    k.box(0, 3.72, -3.7, 19.4, 0.33, 0.15, gold);
    for (let i = -3; i <= 3; i++) k.box(i * 2.6, 4.06, 0, 0.12, 0.08, 7.26, 0x288867);
  }, true);
  prop('outfield_fence', k => {
    k.box(0, 4.3, 0, 34, 8.6, 1.3, green);
    k.box(0, 8.7, 0, 34.5, 0.45, 1.65, gold);
    for (let x = -15; x <= 15; x += 5) k.box(x, 4.1, -0.68, 0.25, 8.2, 0.14, 0x134839);
  }, true);
  prop('foul_pole', k => {
    k.cyl(0, 8, 0, 0.18, 0.25, 16, gold, 7);
    k.cyl(0, 1.7, 0, 0.62, 0.62, 3.4, green, 8);
    for (let i = 0; i < 5; i++) k.box(0.85, 11.8 + i, 0, 1.8, 0.11, 0.12, gold);
    k.box(1.72, 13.8, 0, 0.1, 4, 0.12, gold);
  }, true);
  prop('ball_plinth', k => {
    k.cyl(0, 0.67, 0, 0.89, 1.15, 1.34, green, 8);
    k.cyl(0, 1.38, 0, 1, 1, 0.14, gold, 8);
    baseballModel(k, 1.66, 2.94);
  });
  function bats(k, s) {
    k.box(0, 0.5 * s, 0, 2.4 * s, s, 1.28 * s, green, 0, k.hazard ? 0.046 : 0);
    for (let i = -2; i <= 2; i++) {
      k.cyl(i * 0.43 * s, 1.49 * s, 0, 0.181 * s, 0.077 * s, 1.87 * s, i % 2 ? gold : 0xffd39a, 7, -i * 0.066);
    }
    for (const z of sides) k.box(0, 0.72 * s, z * 0.65 * s, 2.38 * s, 0.17 * s, 0.13 * s, white);
  }
  prop('bat_rack', k => bats(k, 1.65), true);
  prop('outfield_arch', k => {
    for (const s of sides) {
      k.cyl(15 * s, 8, 0, 1.68, 0.64, 16, 0xe1a25d, 10, -0.05 * s);
      k.cyl(14.7 * s, 1.5, 0, 0.94, 0.98, 5, green, 10);
      k.cyl(15.38 * s, 14.5, 0, 1.66, 1.66, 0.67, red, 10);
    }
    k.box(0, 14.1, 0, 31, 2.7, 1.8, green);
    k.box(0, 15.59, 0, 31, 0.32, 2, gold);
    for (const s of sides) for (let i = 0; i < 5; i++) {
      k.box(s * (4 + i * 2.2), 14.1, 0, 0.92, 2, 1.94, white, -s * 0.36);
    }
    baseballModel(k, 2.7, 15.43);
  });

  /* ── Skate park ───────────────────────────────────────────────────── */
  function deck(k, s, c, y = 0) {
    k.box(0, y, 0, 1.62 * s, 0.18 * s, 0.14 * s, navy);
    k.box(0, y, 0, 1.69 * s, 0.11 * s, 0.52 * s, c);
    for (const sign of sides) {
      k.box(sign * 0.94 * s, y + 0.064 * s, 0, 0.31 * s, 0.11 * s, 0.52 * s, c, 0.35 * sign);
      k.cyl(sign * 0.61 * s, y - 0.17 * s, 0, 0.056 * s, 0.056 * s, 0.48 * s, navy, 6, [HALF, 0, 0]);
      for (const z of sides) k.cyl(sign * 0.61 * s, y - 0.18 * s, z * 0.22 * s, 0.113 * s, 0.113 * s, 0.1 * s, gold, 8, [HALF, 0, 0]);
    }
    for (let i = -1; i <= 1; i++) k.box(0.23 * i * s, y + 0.063 * s, 0, 0.106 * s, 0.022 * s, 0.48 * s, white, [0, 0.25, 0]);
  }
  prop('skate_deck', (k, r) => deck(k, 2.8, r.pick([teal, pink, 0x8664e8]), 0.82), true);
  prop('grind_rail', (k, r) => {
    const c = r.pick([teal, pink, gold]);
    for (const s of sides) {
      k.box(s * 3, 0.83, 0, 0.23, 1.66, 0.23, navy);
      k.box(s * 3, 0.13, 0, 0.46, 0.26, 1.48, navy);
    }
    k.cyl(0, 1.73, 0, 0.22, 0.22, 8.4, c, 8, HALF);
  }, true);
  prop('skate_ledge', k => {
    for (let i = 0; i < 4; i++) k.box(0, i * 0.54 + 0.27, i * 0.54, 6.3, 0.54, 4.5 - i * 1.08, i % 2 ? 0x918aa7 : 0xbcb9cc);
    k.beam([3, 1.19, -2.26], [3, 3.27, 1.7], 0.18, 0.18, pink);
    for (const s of sides) k.box(3, s > 0 ? 2.65 : 0.79, s > 0 ? 1.64 : -2.12, 0.2, 1.23, 0.2, navy);
  }, true);
  prop('skate_kicker', k => {
    k.box(0, 1.12, 0, 6, 0.4, 5.42, 0xcc9968, [-0.38, 0, 0]);
    for (const s of sides) k.box(s * 2.89, 1, 2.35, 0.24, 2, 0.24, plum);
    k.cyl(0, 2.28, 2.47, 0.17, 0.17, 6.05, teal, 8, HALF);
  }, true);
  function cans(k, s) {
    for (let i = -1; i <= 1; i++) {
      const h = (i ? 1.42 : 1.91) * s, x = i * 0.82 * s;
      k.cyl(x, h / 2, 0, 0.41 * s, 0.41 * s, h, [pink, teal, gold][i + 1], 8, 0, k.hazard ? 0.047 : 0);
      k.cyl(x, h + 0.14 * s, 0, 0.18 * s, 0.42 * s, 0.29 * s, 0xc8c5cf, 8);
      k.box(x, h + 0.36 * s, 0, 0.25 * s, 0.22 * s, 0.25 * s, navy);
      k.cyl(x, h * 0.57, 0, 0.43 * s, 0.43 * s, 0.22 * s, white, 8);
    }
  }
  prop('paint_cans', k => cans(k, 1.47), true);
  function skater(k) {
    deck(k, 3, pink);
    for (const s of sides) {
      const ankle = [1.39 * s, 0.54, 0], knee = [1.16 * s, 1.25, -0.27];
      k.oval(ankle[0], 0.46, -0.12, 0.55, 0.35, 0.62, white, 7);
      k.beam(ankle, knee, 0.51, 0.49, navy);
      k.beam(knee, [0.4 * s, 1.68, 0.1], 0.63, 0.63, navy);
      k.gem(knee[0], knee[1], -0.46, 0.38, 0.46, 0.31, plum);
      k.beam([0.61 * s, 2.61, 0], [2.06 * s, 2.76 - 0.42 * s, 0], 0.54, 0.53, teal);
      k.gem(2.19 * s, 2.76 - 0.42 * s, 0, 0.41, 0.41, 0.42, 0xe3914f);
    }
    k.cyl(0, 2.19, 0, 0.93, 0.76, 1.47, teal, 9);
    k.box(0, 2.23, -0.84, 0.59, 0.59, 0.14, white, 0.78);
    bear(k, 0, 3.57, 0, 2, 0xe3914f, pink);
    k.oval(0, 4.34, 0, 1.24, 0.81, 1.11, pink, 10);
    for (const s of sides) k.box(0.27 * s, 5.01, 0, 0.14, 0.16, 0.58, white);
  }
  prop('skate_bowl', k => {
    // Quarter circles meet a central flat deck to make the halfpipe.
    k.box(0, 0.58, 0, 12.3, 1.16, 18, 0xe9b375);
    for (const s of sides) {
      for (let i = 0; i < 9; i++) {
        const a = (i + 0.5) * HALF / 9;
        const x = s * (6 + 12 * Math.sin(a)), y = 12.36 - 12 * Math.cos(a);
        k.box(x, y, 0, 2.37, 1.5, 18, i % 2 ? 0xe2ac6f : 0xd9a06c, s * a);
        k.box(x, y, -9.02, 2.48, 1.63, 0.38, i % 2 ? pink : teal, s * a);
      }
      k.cyl(s * 18, 12.4, 0, 0.34, 0.34, 18.6, navy, 8, [HALF, 0, 0]);
      k.box(s * 19, 6.02, 0, 1.73, 12.04, 17.6, plum);
      k.box(s * 19, 12.26, 0, 2.36, 0.56, 18.1, teal);
    }
    // Follow the same flat and circular sections as the ramp. The deck
    // stays tangent to the wall, one wheel assembly above the surface.
    const scale = 1.36, deckY = 1.16 + 0.88 * scale, radius = 12.36 - deckY;
    k.pivot(0, deckY, 0, skater, (o, t) => {
      const d = 21 * Math.sin(0.96 * t);
      const a = Math.sign(d) * Math.max(0, Math.abs(d) - 6) / radius;
      o.position.set(Math.min(6, Math.max(-6, d)) + radius * Math.sin(a), 12.36 - radius * Math.cos(a), 0);
      o.rotation.z = a;
    }).scale.setScalar(scale);
  }, true);
  function mural(k, y, z) {
    for (let i = -2; i <= 2; i++) {
      const x = i * 5.4;
      k.box(x, y, z, 3.4, 6.9, 0.28, i % 2 ? pink : teal, -0.39);
      k.box(x - 0.46, y + 1.15, z - 0.23, 1.02, 6, 0.28, gold, 0.53);
      k.box(x + 1.58, y - 2, z - 0.23, 1.22, 2.9, 0.26, white, 0.54);
    }
  }
  prop('skate_mural', k => {
    k.box(0, 5, 0, 31, 10, 1.4, plum);
    mural(k, 5, -0.78);
    k.box(0, 10.1, 0, 31.2, 0.55, 1.7, teal);
  }, true);
  prop('skate_tower', k => {
    for (const s of sides) {
      k.box(4 * s, 11, 0, 1.2, 22, 2, plum);
      k.beam([4 * s, 0, -3], [4 * -s, 19, 0], 0.81, 1.21, teal);
    }
    k.box(0, 19, 0, 32, 11.3, 2, navy);
    mural(k, 18.5, -1.1);
    k.pivot(0, 29, 0, p => deck(p, 12, pink), (o, t) => { o.rotation.z = Math.sin(t) * 0.15; });
  }, true);
  prop('grind_gate', k => {
    for (const s of sides) {
      // The bank lifts the outside post clear of the sloping park.
      k.box(14.8 * s, 5.4, 0, 2.27, 20.8, 2.4, plum);
      k.box(14.8 * s, -1.71, 0, 2.54, 0.57, 2.55, pink, s * 0.3);
      for (let i = 0; i < 4; i++) k.box(14.8 * s, 1 + i * 3.5, 0, 2.67, 1.4, 2.55, i % 2 ? pink : teal, s * 0.3);
    }
    deck(k, 14.1, teal, 16.56);
  });

  /* ── Mini Golf Mayhem ─────────────────────────────────────────────── */
  function golfBall(k, y, s) {
    k.oval(0, y, 0, s, s, s, 0xfffafa, 16, 0, k.hazard ? 0.048 : 0);
    // Staggered, flat dimples on the ball surface.
    for (let i = -1; i <= 1; i++) for (let j = 0; j < 8; j++) {
      const a = TAU * (j + 0.5 * i) / 8, r = s * (i ? 0.858 : 0.98);
      k.gem(Math.cos(a) * r, y + 0.46 * i * s, Math.sin(a) * r, 0.085 * s, 0.11 * s, 0.11 * s, 0xb2bccc, [0, -a, 0]);
    }
  }
  prop('putt_lily', (k, r) => {
    k.cyl(0, 0.08, 0, 1.8, 1.65, 0.16, 0x40994c, 10);
    const c = r.pick([0xff7d9a, 0xffead1, 0xe492de]);
    for (let i = 0; i < 5; i++) {
      const a = i * TAU / 5;
      k.gem(0.45 * Math.cos(a), 0.35, 0.45 * Math.sin(a), 0.62, 0.35, 0.36, c, [0, -a, 0.37]);
    }
    k.oval(0, 0.54, 0, 0.38, 0.26, 0.38, gold, 8);
  });
  prop('putt_flag', k => {
    k.cyl(0, 0.07, 0, 0.8, 0.8, 0.14, white, 12);
    k.cyl(0, 0.16, 0, 0.67, 0.67, 0.06, navy, 12);
    pennant(k, 0, 0.15, 0, 5.4, red);
    for (const y of [1, 2.5, 4]) k.cyl(0, y, 0, 0.119, 0.119, 0.76, red, 6);
  }, true);
  prop('putt_tee', (k, r) => {
    k.cyl(0, 1.17, 0, 0.79, 0.26, 2.34, r.pick([red, teal, gold]), 8);
    golfBall(k, 3.43, 1.29);
  });
  prop('putt_topiary', (k, r) => {
    const h = r.range(3.2, 5.8);
    k.cyl(0, 0.74, 0, 1.3, 0.95, 1.48, 0xbe5847, 8);
    k.cyl(0, 1.34, 0, 1.41, 1.4, 0.38, 0xffb76b, 8);
    k.cyl(0, 1.95, 0, 0.23, 0.29, 1.1, 0x7d4a38, 6);
    k.gem(0, 3, 0, 1.74, 1.34, 1.74, 0x239458, 0, 1);
    k.gem(0, h * 0.31 + 3.44, 0, 1.09, h * 0.32, 1.09, 0x72c937, 0, 1);
  });
  function shroom(k, x, s, c) {
    k.cyl(x, 0.6 * s, 0, 0.32 * s, 0.47 * s, 1.2 * s, 0xffeac0, 8, 0, k.hazard ? 0.04 : 0);
    k.oval(x, 1.38 * s, 0, 1.05 * s, 0.69 * s, 1.05 * s, c, 10, 0, k.hazard ? 0.04 : 0);
    for (let i = 0; i < 5; i++) {
      const a = i * TAU / 5;
      k.gem(x + 0.72 * s * Math.cos(a), 1.77 * s, 0.72 * s * Math.sin(a), 0.23 * s, 0.195 * s, 0.23 * s, white);
    }
  }
  prop('putt_mushrooms', k => { shroom(k, -0.97, 1.55, red); shroom(k, 0.95, 0.93, gold); });
  prop('putt_loop', k => {
    k.ring(0, 10, 0, 9.6, 1.1, red, 0, 24);
    k.ring(0, 10, 0, 9.05, 0.83, 0x4aad59, 0, 24);
    k.box(0, 0.77, 0, 25, 1.54, 3.3, 0x48a657);
    for (const s of sides) k.box(0, 1.11, s * 1.52, 25, 1.34, 0.48, red);
    k.pivot(0, 10, 0, p => golfBall(p, -6.96, 1.25), (o, t) => {
      o.rotation.z = 1.28 + 1.57 * t + 0.29 * Math.sin(1.57 * t + 1.28);
    }).rotation.z = 1.28;
  }, true);

  function turret(k, x, h, r) {
    k.cyl(x, h / 2, 0, r, r * 1.12, h, 0xfac792, 8);
    k.cyl(x, h - 1.3, 0, r * 1.16, r, 2.1, 0xc25d5b, 8);
    k.cyl(x, h + 2.78, 0, 0.18, r * 1.31, 6.2, 0x7951ab, 8);
    k.cyl(x, h - 0.36, 0, r * 1.34, r * 1.26, 0.51, plum, 8);
    k.cyl(x, h + 1.71, 0, r * 0.87, r * 1.01, 0.53, 0xab7bca, 8);
    k.cyl(x, h - 2.37, 0, r * 1.07, r * 1.07, 0.41, gold, 8);
    for (let i = 0; i < 4; i++) {
      const a = HALF * i, dx = Math.sin(a), dz = Math.cos(a);
      const wx = x + r * dx, wz = r * dz;
      k.box(wx, h - 5.27, wz, 1.52, 2.75, 0.42, plum, [0, a, 0]);
      k.box(wx, h - 3.94, wz, 1.08, 1.08, 0.41, plum, [0, a, 0.785]);
      k.box(wx, h - 5.29, wz, 0.29, 2.55, 0.47, gold, [0, a, 0]);
      k.box(wx, h - 6.67, wz, 2, 0.44, 0.86, 0xc25d5b, [0, a, 0]);
    }
    k.gem(x, h + 5.64, 0, 0.63, 0.63, 0.63, gold);
    pennant(k, x, h + 5.4, 0, 3.3, red);
  }
  function hole(k, y, z) {
    k.box(0, y + 2.6, z, 5.4, 5.2, 0.25, plum);
    k.cyl(0, y + 5, z, 2.69, 2.69, 0.22, plum, 16, [HALF, 0, 0]);
    for (let i = -4; i <= 4; i++) {
      const a = Math.PI * i / 9;
      k.box(3.03 * Math.sin(a), y + 5 + 3.03 * Math.cos(a), z, 0.96, i ? 0.83 : 1.23,
        0.77, i % 2 ? 0xeb805a : 0xffb764, -a);
    }
    for (const s of sides) k.box(s * 3.09, y + 2.5, z, 0.83, 5, 0.72, 0xc25d5b);
    k.box(0, y + 0.25, z - 1.6, 5.7, 0.5, 3.9, 0x459d50);
    for (const s of sides) k.box(s * 2.83, y + 0.52, z - 1.6, 0.37, 0.69, 3.9, white);
  }
  prop('putt_castle', k => {
    k.box(0, 6.5, 0, 20, 13, 7.8, 0xffce93);
    k.box(0, 12, 0, 20, 1, 8.3, 0xe2856e);
    for (let i = -3; i <= 3; i++) k.box(i * 2.42, 13.43, 0, 1.56, 1.6, 8.3, 0xffce93);
    for (const s of sides) turret(k, s * 9.5, 18, 4.25);
    hole(k, 0, -4);
    k.ring(0, 9.85, -4.07, 1.5, 0.38, gold);
    k.box(0, 9.85, -4.15, 1.29, 1.29, 0.47, pink, 0.79);
  }, true);
  prop('putt_gate', k => {
    // The gate sits on a steeply banked bend. Sink the high-side foot
    // into the fairway and lift the span to preserve the view of the exit.
    for (const s of sides) {
      const x = s * 17.5;
      turret(k, x, 23.45, 3.51);
      k.cyl(x, -6.94, 0, 3.94, 4.35, 14, 0xe7aa79, 8);
      k.cyl(x, 0.76, 0, 4.14, 4.3, 1.65, 0xba5758, 8);
      k.beam([s * 15.4, 14.8, 0], [s * 8.6, 20.1, 0], 1.22, 3.46, 0xe7aa79);
    }
    k.box(0, 20.43, 0, 34.5, 2.67, 4.8, 0xffce93);
    k.box(0, 19.19, 0, 34.5, 0.51, 5.04, red);
    for (let i = -4; i <= 4; i++) k.box(i * 2.66, 20.58, 0, 1.22, 1.22, 5.01, i % 2 ? red : plum, 0.79);
    for (let i = -5; i <= 5; i++) k.box(i * 2.66, 22.4, 0, 1.62, 1.5, 4.8, 0xffce93);
    golfBall(k, 24.91, 2.64);
  });
  prop('putt_windmill', k => {
    k.cyl(0, 10.5, 0, 4.8, 7.1, 21, 0xffdec1, 12);
    for (const y of [4, 12, 20]) k.cyl(0, y, 0, 7.25 - y * 0.108, 7.36 - y * 0.108, 1.14, red, 12);
    k.cyl(0, 24.4, 0, 0.32, 6.4, 7.5, 0xa23864, 12);
    k.cyl(0, 20.86, 0, 6.55, 6.34, 0.63, plum, 12);
    k.gem(0, 28.14, 0, 0.83, 0.94, 0.83, gold);
    pennant(k, 0, 28.23, 0, 3.7, red);
    k.cyl(0, 9.08, 0, 7.05, 6.78, 0.52, plum, 12);
    k.ring(0, 10.53, 0, 6.74, 0.22, red, [HALF, 0, 0], 12);
    for (let i = 0; i < 12; i++) {
      const a = i * TAU / 12;
      k.box(6.74 * Math.sin(a), 9.87, 6.74 * Math.cos(a), 0.3, 1.42, 0.3, white);
      if (i % 2) k.box(5.51 * Math.sin(a), 14.76, 5.51 * Math.cos(a), 1.73, 2.83, 0.62, plum, [0, a, 0]);
    }
    hole(k, 0, -7.15);
    k.cyl(0, 16.5, -6.46, 0.86, 0.86, 4.64, navy, 8, [HALF, 0, 0]);
    k.pivot(0, 16.5, -9.14, p => {
      for (let i = 0; i < 4; i++) {
        const a = HALF * i, x = Math.cos(a), y = Math.sin(a);
        p.box(x * 6.91, y * 6.91, 0, 13.81, 0.77, 0.53, plum, a);
        p.box(x * 9.4 - y * 1.37, y * 9.4 + x * 1.37, 0, 8.79, 2.74, 0.42, white, a);
        p.box(x * 9.4 - y * 2.71, y * 9.4 + x * 2.71, 0, 8.8, 0.32, 0.53, red, a);
        for (let j = 5; j <= 13; j += 2) p.box(x * j - y * 1.41, y * j + x * 1.41, 0, j === 13 ? 1.56 : 0.26, 2.83, 0.56, red, a);
      }
      p.cyl(0, 0, -0.18, 1.91, 1.91, 1.23, gold, 12, [HALF, 0, 0]);
      p.cyl(0, 0, -0.82, 1.22, 0.87, 0.74, red, 8, [HALF, 0, 0]);
    }, (o, t) => { o.rotation.z = 0.26 + 0.47 * t; });
  }, true);

  /* ── Track hazards ────────────────────────────────────────────────── */
  hazard('gridiron', 'block', k => {
    pad(k, red);
    for (const s of sides) k.box(s * 0.96, 1.54, 0, 0.73, 0.85, 1.18, red, 0, 0.047);
  });
  hazard('gridiron', 'swing', k => pad(k, 0xe6522c));
  hazard('gridiron', 'roller', k => {
    // Build the ball around its centre, then raise it onto the road.
    football(k, 1);
    k.root.children.forEach(c => { c.position.y += 0.825; });
  });
  hazard('gridiron', 'geyser', k => jet(k, navy, 0x367fdb, 0x7fceff));
  hazard('gridiron', 'puddle', k => spill(k, 0x462537, 0x8b492f, 0xd89468));
  hazard('homerun', 'block', k => bats(k, 0.985));
  hazard('homerun', 'roller', k => baseballModel(k, 0.96, 1));
  hazard('homerun', 'geyser', k => jet(k, green, 0x1a95ca, 0x7bebff));
  hazard('homerun', 'puddle', k => spill(k, 0x602b38, 0x995135, 0xf7b570));
  hazard('skate', 'block', k => cans(k, 1.02));
  hazard('skate', 'roller', k => {
    k.cyl(0, 1, 0, 0.94, 0.94, 1.1, pink, 16, [HALF, 0, 0], 0.06);
    for (const s of sides) {
      k.cyl(0, 1, 0.57 * s, 0.61, 0.61, 0.09, teal, 12, [HALF, 0, 0]);
      k.cyl(0, 1, 0.66 * s, 0.26, 0.26, 0.13, navy, 8, [HALF, 0, 0]);
      k.box(0, 1.75, 0.57 * s, 0.24, 0.24, 0.07, white);
    }
  });
  hazard('skate', 'geyser', k => jet(k, plum, 0xd53269, 0xff9aa9));
  hazard('skate', 'puddle', k => spill(k, plum, 0xdb3575, 0xffc4e3));
  hazard('minigolf', 'block', k => shroom(k, 0, 1.17, red));
  hazard('minigolf', 'roller', k => golfBall(k, 1, 0.95));
  hazard('minigolf', 'swing', k => {
    k.box(0, 0.56, 0, 2.04, 1.04, 1.56, 0x67a6b9, 0, 0.061);
    k.box(0, 0.57, 0, 1.54, 0.54, 1.63, 0xffe864);
    k.cyl(0, 1.87, 0, 0.19, 0.26, 1.66, 0xeaeafa, 8, 0, 0.041);
    k.cyl(0, 2.66, 0, 0.26, 0.26, 0.49, red, 8);
  });
  hazard('minigolf', 'geyser', k => jet(k, green, 0x2797cb, 0x7ff2ef));
  hazard('minigolf', 'puddle', k => spill(k, 0x153b78, 0x1da5be, 0xb0fcff));

  // Neon City's crossing is a short two-axle tram, lit on both sides.
  hazard('neon', 'train', k => {
    k.box(0, 1.37, 0, 2.87, 1.91, 2.38, 0x325282, 0, 0.058);
    k.box(0, 1.71, 0, 2.95, 0.85, 2.43, 0x111732);
    k.box(0, 2.31, 0, 2.92, 0.21, 2.44, glow(0xf24697));
    k.box(0, 0.81, 0, 2.93, 0.19, 2.47, glow(0x38e2ff));
    for (const s of sides) {
      for (const x of [-0.91, 0.86]) k.cyl(x, 0.37, s * 1.03, 0.36, 0.36, 0.29, 0x191c32, 8, [HALF, 0, 0]);
      k.box(1.46, 1.071, 0.76 * s, 0.073, 0.27, 0.48, glow(0xffec9f));
      k.box(-0.37, 1.68, 1.231 * s, 1.43, 0.61, 0.06, glow(0x467bd4));
      k.box(0.77, 1.68, 1.231 * s, 0.6, 0.61, 0.06, glow(0x467bd4));
    }
  }, 'neon_train');

  return { prop, hazard, glow, spill, jet };
})();
