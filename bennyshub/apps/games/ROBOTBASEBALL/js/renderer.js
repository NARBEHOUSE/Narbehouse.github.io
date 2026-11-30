/* ROBOTBASEBALL — procedural night ballpark, robot poses, ball flight and cameras. */
(function () {
  'use strict';
  const T = window.THREE, Sim = window.BaseballSim, PI = Math.PI;
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
  const mix = (a, b, t) => a + (b - a) * t;
  const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const BASES = Sim.BASES, MOUND = Sim.MOUND, fenceAt = Sim.fenceAt;
  const FOUL_OFFSET = 19;
  // The robot's leg (robots.js): hip to knee, knee to ankle, ankle to sole, standing hip-to-sole height.
  const LEG = Object.freeze({ thigh: .44, shin: .397, foot: .1645, stand: .985 });
  // Sole corners in the foot's own frame (the foot hinges at the ankle).
  const SOLE = [[-.12, -.1645, -.11], [.12, -.1645, -.11], [-.12, -.1645, .26], [.12, -.1645, .26]];
  // Hip sockets left and right of the body's centre, and how long a settling step takes.
  const HIP_X = [-.158, .158], HIP_Y = 1.04, STEP_TIME = .26;
  // The mound is a raised cone; everything else is flat.
  const groundAt = (x, z) => { const r = Math.hypot(x - MOUND.x, z - MOUND.z); return r <= 2.1 ? .26 : r >= 2.9 ? 0 : .26 * (2.9 - r) / .8; };
  // A joint part way from q to target, turning the same way round as it did last frame. Near a half
  // turn the shortest way round swaps sides from one frame to the next, and a part-way blend would
  // swing the hand right across with it.
  function slerpKeep(q, target, t, last) {
    if (t <= 0) return q;
    if (t >= 1) return q.copy(target);
    const way = sign => {
      let cos = q.dot(target) * sign;
      const s = new T.Quaternion(target.x * sign, target.y * sign, target.z * sign, target.w * sign);
      cos = clamp(cos, -1, 1);
      const theta = Math.acos(cos), sin = Math.sin(theta);
      if (sin < 1e-5) return q.clone().slerp(target, t);
      const a = Math.sin((1 - t) * theta) / sin, b = Math.sin(t * theta) / sin;
      return new T.Quaternion(q.x * a + s.x * b, q.y * a + s.y * b, q.z * a + s.z * b, q.w * a + s.w * b).normalize();
    };
    const short = way(q.dot(target) < 0 ? -1 : 1);
    if (!last) return q.copy(short);
    // (The long way only when it is clearly where the joint already is: at the start of a blend the
    // two are nearly the same, and a joint sent the long way round folds through itself.)
    const long = way(q.dot(target) < 0 ? 1 : -1), off = r => 2 * Math.acos(Math.min(1, Math.abs(r.dot(last))));
    return q.copy(off(long) + .25 < off(short) ? long : short);
  }
  // Keyframes [time, [values]], eased between keys.
  function keyPath(keys, t) {
    if (t <= keys[0][0]) return keys[0][1].slice();
    for (let i = 1; i < keys.length; i++) if (t <= keys[i][0]) { const [t0, a] = keys[i - 1], [t1, b] = keys[i], u = smooth((t - t0) / (t1 - t0)); return a.map((v, k) => mix(v, b[k], u)); }
    return keys[keys.length - 1][1].slice();
  }
  // A throwing hand runs through its keys on one smooth curve (Catmull-Rom tangents), so it keeps its
  // speed through each key, the release above all, instead of stopping at every one. Held keys hold.
  function keySpline(keys, t) {
    const n = keys.length;
    if (t <= keys[0][0]) return keys[0][1].slice();
    if (t >= keys[n - 1][0]) return keys[n - 1][1].slice();
    let i = 1; while (keys[i][0] < t) i++;
    const [t0, a] = keys[i - 1], [t1, b] = keys[i], h = t1 - t0, u = (t - t0) / h;
    const same = (j, k) => keys[j][1].every((v, c) => Math.abs(v - keys[k][1][c]) < 1e-6);
    const tangent = j => {
      if (j <= 0 || j >= n - 1 || same(j - 1, j) || same(j, j + 1)) return keys[j][1].map(() => 0);
      const [ta, pa] = keys[j - 1], [tb, pb] = keys[j + 1]; return pa.map((v, c) => (pb[c] - v) / (tb - ta));
    };
    const m0 = tangent(i - 1), m1 = tangent(i), u2 = u * u, u3 = u2 * u;
    const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = 3 * u2 - 2 * u3, h11 = u3 - u2;
    return a.map((v, c) => h00 * v + h10 * h * m0[c] + h01 * b[c] + h11 * h * m1[c]);
  }
  // The swing: contact comes half way through, exactly the simulation's swing lead (0.2 s).
  const SWING_TIME = .4;
  // The batter is laid out in his chest's own frame (+Z out of the chest, +X his left side, +Y up),
  // which coils and turns with the twist: the bottom hand's position and the bat's heading (yaw from
  // straight out of the chest toward his left, elevation up from level). The hands stay in front of
  // the chest; the bat rests over the back shoulder, comes around the front and finishes over the
  // front shoulder (tools/batter-clip.cjs checks nothing passes through him).
  const BAT = Object.freeze({
    stance: { H: [-.07, 1.5, .41], yaw: -2.3, elev: 1.0 },
    load: { H: [-.1, 1.46, .4], yaw: -2.55, elev: .92 },
    finish: { H: [.06, 1.56, .41], yaw: 2.3, elev: .62 },
    rest: { H: [-.01, 1.34, .5], yaw: -.15, elev: 1.2 },
    // With no pitch to aim at (the menu's hero batter): a swing down the middle.
    contact: { H: [-.1, 1.12, .43], yaw: -.35, elev: -.02 }
  });
  const TWIST = Object.freeze({ stance: -.32, load: -.62, finish: 1.15, bunt: .75 });
  // Squared around to bunt, he holds the bat back along itself this far until he pushes it out.
  const BUNT_PULL = .09;
  // A fist round the bat (radians): knuckles and fingertips folded toward the palm, the thumb swung
  // across the front of them (tools/grip-view.cjs shows it close up).
  const FIST = Object.freeze({ knuckle: -1.45, tip: -1.6, thumbX: -1.0, thumbZ: -1.2 });
  const batDir = (yaw, elev) => new T.Vector3(Math.cos(elev) * Math.sin(yaw), Math.sin(elev), Math.cos(elev) * Math.cos(yaw));
  // The chest as built (robots.js, inner torso frame), for keeping hands and bat clear of it: the
  // six-sided armour shell extruded front to back, the number plates and the core (tools/rig-clip.cjs).
  const HEX = [[-.205, -.25], [.205, -.25], [.3, .08], [.255, .235], [-.255, .235], [-.3, .08]].map(([x, y]) => [x, y + 1.425]);
  const boxGap = (q, c, h) => { const d = [Math.abs(q.x - c[0]) - h[0], Math.abs(q.y - c[1]) - h[1], Math.abs(q.z - c[2]) - h[2]]; const o = Math.hypot(Math.max(d[0], 0), Math.max(d[1], 0), Math.max(d[2], 0)); return o > 0 ? o : Math.max(...d); };
  // Reaching across his body a shoulder rolls forward and in; the elbow then sits where the two-bone
  // arm puts it, bent toward the hint (as _solveGrip does).
  const HINT = [new T.Vector3(-.6, -.3, .8), new T.Vector3(.6, -.3, .8)];
  const shoulderFor = (i, target) => { const side = i ? 1 : -1, k = smooth((.3 - side * target.x) / .4) * smooth((target.z - .1) / .25); return new T.Vector3(side * (.39 - .04 * k), 1.55 + .025 * k, .16 * k); };
  function elbowFor(shoulder, target, hint, L1 = .34, L2 = .325) {
    const dir = target.clone().sub(shoulder), d = clamp(dir.length(), .06, L1 + L2 - .003); dir.normalize();
    const along = (L1 * L1 - L2 * L2 + d * d) / (2 * d), height = Math.sqrt(Math.max(0, L1 * L1 - along * along));
    const h = hint.clone().addScaledVector(dir, -hint.dot(dir)); if (h.lengthSq() < 1e-6) h.set(0, -1, 0); h.normalize();
    return shoulder.clone().addScaledVector(dir, along).addScaledVector(h, height);
  }
  function chestGap(q) {
    let hex = -Infinity;
    for (let i = 0; i < 6; i++) { const [ax, ay] = HEX[i], [bx, by] = HEX[(i + 1) % 6], len = Math.hypot(bx - ax, by - ay); hex = Math.max(hex, ((q.x - ax) * (by - ay) - (q.y - ay) * (bx - ax)) / len); }
    hex -= .022;
    const dz = Math.abs(q.z) - .1725, armour = hex > 0 || dz > 0 ? Math.hypot(Math.max(hex, 0), Math.max(dz, 0)) : Math.max(hex, dz);
    return Math.min(armour, boxGap(q, [0, 1.407, .194], [.22, .1775, .0175]), boxGap(q, [0, 1.42, -.194], [.215, .1775, .016]), boxGap(q, [0, 1.34, 0], [.2175, .205, .14]));
  }
  // Hand paths in his chest's own frame (+Z out of the chest, -X his throwing side, +Y up; the chest
  // leans and turns with the throw, and the hands ride with it), kept clear of his body
  // (tools/pose-clip.cjs). Feet are [forward, hip-to-sole].
  // The pitch is released at 1.0 s (the simulation's windup); the throw at 0.28 s; the toss at 0.35 s.
  // Pitch and throw are three-quarter deliveries: the throwing hand drops past the hip, swings out and
  // up to cocked (upper arm level out to the side, forearm up), passes wide of the head and is let go
  // with the arm about 32° out from the trunk, then finishes across the body. It stays out on the
  // throwing side the whole way (the shoulder is at x −0.39 in this frame); an over-the-top hand
  // behind the head read as the arm turning backwards. The follow-through stops in front of the
  // throwing-side half of the chest with the elbow bent: a hand brought to the middle on a straight
  // arm drags the upper arm through the chest's front corner.
  const PITCH = {
    R: [[0, [-.04, 1.36, .37]], [.42, [-.04, 1.36, .37]], [.52, [-.3, 1.18, .3]], [.62, [-.56, 1.02, .06]], [.73, [-.86, 1.36, -.14]], [.84, [-.76, 1.86, -.16]], [.93, [-.74, 2.0, -.02]], [1.0, [-.68, 2.04, .2]], [1.15, [-.4, 1.5, .55]], [1.3, [-.18, 1.24, .42]], [1.7, [-.22, 1.3, .5]], [2.3, [-.04, 1.36, .37]]],
    G: [[0, [.05, 1.37, .38]], [.42, [.05, 1.37, .38]], [.75, [.33, 1.5, .5]], [1.0, [.4, 1.36, .22]], [1.4, [.42, 1.22, .12]], [1.9, [.3, 1.3, .42]], [2.3, [.05, 1.37, .38]]],
    lead: [[0, [.12, .975]], [.22, [.1, .72]], [.45, [.08, .52]], [.8, [.62, .9]], [1.8, [.62, .9]], [2.05, [.38, .78]], [2.3, [.12, .975]]],
    back: [[0, [-.02, .975]], [.6, [-.06, .95]], [.85, [-.4, .9]], [1.05, [-.46, .9]], [1.3, [-.62, .72]], [1.6, [-.25, .82]], [1.8, [-.02, .975]]],
    twist: [[0, [0]], [.42, [-.75]], [.82, [-.9]], [1.0, [.5]], [1.3, [.75]], [2.3, [0]]],
    lean: [[0, [.06]], [.82, [.03]], [1.0, [.45]], [1.3, [.7]], [1.8, [.3]], [2.3, [.06]]]
  };
  const THROW = { end: .75,
    R: [[0, [-.03, 1.38, .37]], [.05, [-.36, 1.2, .3]], [.1, [-.62, 1.08, .02]], [.17, [-.76, 1.84, -.14]], [.23, [-.76, 1.98, .02]], [.28, [-.7, 2.02, .22]], [.4, [-.36, 1.45, .55]], [.5, [-.18, 1.24, .42]], [.75, [-.22, 1.18, .38]]],
    G: [[0, [.06, 1.39, .38]], [.16, [.36, 1.52, .5]], [.3, [.38, 1.33, .2]], [.75, [.22, 1.26, .36]]],
    lead: [[0, [.06, .95]], [.1, [.2, .84]], [.2, [.34, .93]], [.75, [.34, .93]]], back: [[0, [-.06, .95]], [.2, [-.18, .9]], [.28, [-.24, .95]], [.75, [-.24, .95]]],
    twist: [[0, [0]], [.16, [-.55]], [.3, [.45]], [.6, [.3]], [.9, [0]]], lean: [[0, [.05]], [.3, [.3]], [.6, [.18]], [.9, [.05]]] };
  const TOSS = { end: .8,
    R: [[0, [-.03, 1.36, .37]], [.09, [-.32, 1.2, .3]], [.18, [-.38, 1.0, .06]], [.35, [-.2, 1.24, .55]], [.55, [-.12, 1.45, .55]], [.8, [-.04, 1.3, .4]]],
    G: [[0, [.06, 1.37, .38]], [.8, [.2, 1.28, .36]]],
    lead: [[0, [.06, .975]], [.8, [.06, .975]]], back: [[0, [-.06, .975]], [.8, [-.06, .975]]],
    twist: [[0, [0]], [.18, [-.3]], [.4, [.15]], [.8, [0]]], lean: [[0, [.05]], [.35, [.15]], [.8, [.05]]] };
  // Elbows out to the side and a touch forward, so a forearm never sweeps through the chest.
  const ARM_HINT = [[-1, -.2, .3], [1, -.45, .25]];
  // The brawl (simulation.js BRAWL, _benchesClear). Hand shapes: how far the fingers fold (0 open, 1 a
  // fist), the pointing finger left out, how far the fingertips fold.
  const BRAWL = Sim.BRAWL;
  const HAND = Object.freeze({ fist: { fold: 1 }, open: { fold: 0 }, point: { fold: 1, point: 1 }, grip: { fold: .62, tip: .45 } });
  // A fist's knuckles in the hand's own frame (robots.js, fingers folded): what a punch lands with.
  const KNUCKLES = [0, -.08, .012];
  // Fists up in a guard, knuckles forward (a punch starts and ends here): the left out in front at his
  // chest, the right back and up by his chin. Squared up, each robot's lead hand faces the other's rear
  // hand, one low and one high, so the two guards never meet; and the punches go round them (the lead
  // jabs to the body under the other's high hand, the right goes to the head over his low one).
  const GUARD = i => ({ t: i ? [.2, 1.45, .42] : [-.25, 1.68, .28], palmDir: [i ? -1 : 1, 0, 0], fingers: [0, .55, .85], shape: HAND.fist });
  // Shouting nose to nose, in his chest's frame (hand i: 0 his right, 1 his left; beat pumps them):
  // both hands up, palms out; pointing in the other's face; arms out wide, palms up; and, while the
  // other one shouts, his guard up, glaring back (so a shouting match turns into a fight with only
  // the shouter's hands to come round).
  const JAW = [
    (i, beat) => ({ t: [i ? .34 : -.34, 1.74 + .05 * beat, .23], palmDir: [0, 0, 1], fingers: [0, 1, .2], shape: HAND.open }),
    (i, beat) => (i ? { t: [.34, 1.6, .26], palmDir: [0, 0, 1], fingers: [0, 1, .2], shape: HAND.open } : { t: [-.13, 1.75 + .03 * beat, .37], palmDir: [0, -1, 0], fingers: [.12, .08, 1], shape: HAND.point, hint: [-1, .1, .2] }),
    (i, beat) => ({ t: [i ? .52 : -.52, 1.42 + .04 * beat, .24], palmDir: [0, 1, 0], fingers: [i ? .4 : -.4, 0, 1], shape: HAND.open }),
    i => GUARD(i)
  ];
  const blendShape = (a, b, w) => ({ fold: mix(a.fold, b.fold, w), point: mix(a.point || 0, b.point || 0, w), tip: mix(a.tip ?? 1, b.tip ?? 1, w) });
  const blendHand = (a, b, w) => ({ t: a.t.map((v, c) => mix(v, b.t[c], w)), palmDir: a.palmDir.map((v, c) => mix(v, b.palmDir[c], w)), fingers: a.fingers.map((v, c) => mix(v, b.fingers[c], w)), shape: blendShape(a.shape, b.shape, w) });
  // A matrix part way between two (position along a line, turn along the short way).
  const blendMatrix = (a, b, e) => {
    const pa = new T.Vector3(), qa = new T.Quaternion(), sa = new T.Vector3(), pb = new T.Vector3(), qb = new T.Quaternion(), sb = new T.Vector3();
    a.decompose(pa, qa, sa); b.decompose(pb, qb, sb);
    return new T.Matrix4().compose(pa.lerp(pb, e), qa.slerp(qb, e), sa.lerp(sb, e));
  };
  // Picking up what came off and putting it back (_carry): how low he crouches over it (hip-to-sole,
  // chest lean, feet), where he carries it (an offset in his chest's frame from where it belongs: a
  // head in front of his chest, an arm just out in front of its socket), the reach the arm going back
  // on is held across him with (its own hand's target), and the middle of a palm in the hand's frame.
  const PICKUP = Object.freeze({ h: .48, lean: 1.1, back: -.24, front: .04, splay: .3 });
  // Where the hands take hold of a part, in its own frame: a head by its two sides (x either way)
  // just above the ear rods, an arm on the front of its forearm near the wrist (the elbow's frame).
  const GRIP = Object.freeze({ head: [.215, .05], arm: [0, -.22, .085] });
  const CARRY = Object.freeze({ head: [0, -.5, .46], arm: [0, -.05, .14], reach: i => [i ? .1 : -.1, 1.45, .38] });
  // Reaching across his own chest (an arm held out to go back on, the hand that holds it, a hand to
  // the empty shoulder), the elbow goes out in front so only the forearm crosses him.
  const PALM = [0, -.04, .045];
  // The five pitch locations are regions of the strike zone that tile it (metres, at the plate): a
  // middle rectangle and four corners, each its quarter of the zone around the middle (an L). box is
  // each one's bounding rectangle, for the click targets ui.js lays over them (the middle's on top).
  const ZONE_REGIONS = (() => {
    const zx = .22, yc = 1.05, zy = .3, cw = .09, ch = .12, g = .006, out = {};
    for (const zone of ['High Inside', 'High Outside', 'Low Outside', 'Low Inside']) {
      const sx = zone.includes('Inside') ? -1 : 1, sy = zone.startsWith('High') ? 1 : -1, X = v => sx * v, Y = v => yc + sy * v;
      out[zone] = { points: [[X(zx), Y(zy)], [X(g), Y(zy)], [X(g), Y(ch + g)], [X(cw + g), Y(ch + g)], [X(cw + g), Y(g)], [X(zx), Y(g)]],
        box: { x0: Math.min(0, X(zx)), x1: Math.max(0, X(zx)), y0: Math.min(yc, Y(zy)), y1: Math.max(yc, Y(zy)) } };
    }
    out.Center = { points: [[-cw, yc - ch], [cw, yc - ch], [cw, yc + ch], [-cw, yc + ch]], box: { x0: -cw, x1: cw, y0: yc - ch, y1: yc + ch } };
    return Object.freeze(out);
  })();
  function canvasTexture(w, h, draw) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const texture = new T.CanvasTexture(c); texture.colorSpace = T.SRGBColorSpace;
    return texture;
  }
  // The inside edge of the stands, by angle from straight away to center field.
  function edgeRadius(theta) {
    const a = Math.abs(theta);
    if (a <= PI / 4) return fenceAt(theta) + 3;
    const pole = fenceAt(PI / 4) + 3, d = .7071 * (Math.sin(a) - Math.cos(a));
    return Math.min(pole, d > 1e-4 ? FOUL_OFFSET / d : pole);
  }
  const polar = (theta, r) => ({ x: Math.sin(theta) * r, z: -Math.cos(theta) * r });
  const hex = css => new T.Color(css).getHex();

  class BaseballRenderer {
    constructor(container) {
      if (!T) throw new Error('The local 3D engine is unavailable.');
      this.graphics = NarbeGraphics.openGame('robotbaseball');
      this.container = container; this.time = 0; this.models = new Map(); this.shake = 0; this.lift = 0;
      this.teams = { away: { id: 'blue', name: 'Blueborgs', colorName: 'Blue', short: 'BLU', color: '#2b5cd9', accent: '#6b9bff' }, home: { id: 'red', name: 'Rustbots', colorName: 'Red', short: 'RST', color: '#d92b2b', accent: '#ff6b6b' } };
      this.renderer = new T.WebGLRenderer(this.graphics.rendererOptions({ antialias: true, alpha: false, powerPreference: 'high-performance' }));
      this.renderer.setPixelRatio(this.graphics.pixelRatio(Math.min(window.devicePixelRatio || 1, 1.65), container.clientWidth || innerWidth, container.clientHeight || innerHeight));
      this.renderer.outputColorSpace = T.SRGBColorSpace;
      this.renderer.toneMapping = T.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.12;
      this.renderer.shadowMap.enabled = !this.graphics.isLightweight(); this.renderer.shadowMap.type = T.PCFSoftShadowMap;
      this.renderer.domElement.setAttribute('aria-hidden', 'true');
      container.appendChild(this.renderer.domElement);
      this.scene = new T.Scene(); this.scene.fog = new T.FogExp2(0x16233a, .0026);
      this.camera = new T.PerspectiveCamera(50, 1, .1, 1200);
      this.camera.position.set(2.6, 1.75, 5.4); this.look = new T.Vector3(-.7, 1.25, -2.6); this.camera.lookAt(this.look);
      this.desiredCamera = new T.Vector3(); this.desiredLook = new T.Vector3(); this._v = new T.Vector3(); this._v2 = new T.Vector3();
      this.geometries = { box: new T.BoxGeometry(1, 1, 1), sphere: new T.SphereGeometry(1, 16, 12), limb: new T.CylinderGeometry(1, 1, 1, 10), plane: new T.PlaneGeometry(1, 1) };
      this.materials = {
        navy: new T.MeshStandardMaterial({ color: 0x15324d, roughness: .7 }), dark: new T.MeshStandardMaterial({ color: 0x17212d, roughness: .84 }),
        metal: new T.MeshStandardMaterial({ color: 0xb9cbd0, metalness: .6, roughness: .35 }), white: new T.MeshStandardMaterial({ color: 0xf2f4f0, roughness: .6 }),
        concrete: new T.MeshStandardMaterial({ color: 0x2a3d4c, roughness: .95, side: T.DoubleSide }), seat: new T.MeshStandardMaterial({ color: 0x2f4c64, roughness: 1, side: T.DoubleSide }),
        dirt: new T.MeshStandardMaterial({ color: 0x9a6a45, roughness: 1 }), pad: new T.MeshStandardMaterial({ color: 0x10263b, roughness: .8 }), yellow: new T.MeshStandardMaterial({ color: 0xffd23f, emissive: 0x8a6400, emissiveIntensity: .6, roughness: .4 }),
        wood: new T.MeshStandardMaterial({ color: 0xc8a065, roughness: .45, metalness: .1 }), woodDark: new T.MeshStandardMaterial({ color: 0x5c3a1c, roughness: .6 })
      };
      this.materials.homePrimary = new T.MeshStandardMaterial({ color: 0xd92b2b }); this.materials.homeAccent = new T.MeshStandardMaterial({ color: 0xff6b6b });
      this.materials.awayPrimary = new T.MeshStandardMaterial({ color: 0x2b5cd9 }); this.materials.awayAccent = new T.MeshStandardMaterial({ color: 0x6b9bff });
      this._lighting(); this._field(); this._walls(); this._stands(); this._dugouts(); this._towers(); this._scoreboard();
      this._batchRigid(this.scene); this._equipment(); this._hero(); this.resize();
      this.stopGraphics = this.graphics.subscribe(() => this.resize());
    }
    mesh(geometry, material, parent, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, shadow = false) {
      const m = new T.Mesh(geometry, material); m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.castShadow = shadow;
      if (parent) parent.add(m); return m;
    }
    _lighting() {
      const sky = new T.Mesh(new T.SphereGeometry(800, 32, 24), new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, fog: false, uniforms: { top: { value: new T.Color(0x040a1d) }, middle: { value: new T.Color(0x1d3a63) }, bottom: { value: new T.Color(0x3d8fa8) } },
        vertexShader: 'varying vec3 vPos; void main(){ vPos=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
        fragmentShader: 'varying vec3 vPos; uniform vec3 top; uniform vec3 middle; uniform vec3 bottom; float hash(vec3 p){p=fract(p*.3183099+.1);p*=17.0;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));} void main(){vec3 d=normalize(vPos);float h=d.y; vec3 color=mix(bottom,middle,smoothstep(-0.12,0.2,h)); color=mix(color,top,smoothstep(0.1,0.85,h)); float star=step(.9972,hash(floor(d*190.0)))*smoothstep(.08,.45,h); color+=star*vec3(.75,.88,1.0);gl_FragColor=vec4(color,1.0);}' }));
      this.scene.add(sky);
      this.scene.add(new T.HemisphereLight(0xc4e5ff, 0x2f4a3a, 1.35));
      const key = new T.DirectionalLight(0xffecd6, 2.1); key.position.set(-40, 80, 30); key.target.position.set(0, 0, -30); key.castShadow = true;
      key.shadow.mapSize.set(2048, 2048); Object.assign(key.shadow.camera, { left: -70, right: 70, top: 75, bottom: -75, near: 1, far: 220 });
      key.shadow.bias = -.0003; key.shadow.normalBias = .035; this.scene.add(key, key.target); this.keyLight = key;
      const fill = new T.DirectionalLight(0xc1e0ff, 1.05); fill.position.set(45, 50, -90); this.scene.add(fill);
      this.glowTexture = canvasTexture(128, 128, (ctx, w, h) => { const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 62); g.addColorStop(0, 'rgba(230,248,255,1)'); g.addColorStop(.1, 'rgba(196,229,255,.7)'); g.addColorStop(.35, 'rgba(144,199,255,.12)'); g.addColorStop(1, 'rgba(144,199,255,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h); });
      const contact = canvasTexture(64, 64, (ctx) => { const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30); g.addColorStop(0, 'rgba(0,0,0,.46)'); g.addColorStop(.45, 'rgba(0,0,0,.3)'); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64); });
      this.shadowMaterial = new T.MeshBasicMaterial({ map: contact, transparent: true, depthWrite: false });
    }
    // The whole field is painted in meters: canvas x = world x, canvas y = world z.
    _paintField(ctx, x0, z0, size, px) {
      const s = px / size, home = this.teams.home;
      ctx.setTransform(s, 0, 0, s, -x0 * s, -z0 * s);
      const fair = () => { ctx.beginPath(); ctx.moveTo(0, 0); for (let i = 0; i <= 48; i++) { const a = -PI / 4 + i / 48 * PI / 2, p = polar(a, fenceAt(a)); ctx.lineTo(p.x, p.z); } ctx.closePath(); };
      ctx.fillStyle = '#2c6338'; ctx.fillRect(x0, z0, size, size);
      // Crosshatch mowing parallel to the foul lines.
      for (const turn of [PI / 4, -PI / 4]) { ctx.save(); ctx.rotate(turn); for (let k = -40; k < 40; k++) { ctx.fillStyle = k % 2 ? 'rgba(255,255,255,.04)' : 'rgba(0,0,0,.05)'; ctx.fillRect(k * 5, -220, 5, 440); } ctx.restore(); }
      ctx.save(); fair(); ctx.clip(); ctx.fillStyle = 'rgba(70,160,80,.16)'; ctx.fillRect(x0, z0, size, size);
      // Warning track inside the wall.
      ctx.beginPath(); for (let i = 0; i <= 48; i++) { const a = -PI / 4 + i / 48 * PI / 2, p = polar(a, fenceAt(a) + .5); i ? ctx.lineTo(p.x, p.z) : ctx.moveTo(p.x, p.z); } for (let i = 48; i >= 0; i--) { const a = -PI / 4 + i / 48 * PI / 2, p = polar(a, fenceAt(a) - 4.6); ctx.lineTo(p.x, p.z); } ctx.closePath(); ctx.fillStyle = '#8c5f3e'; ctx.fill();
      ctx.restore();
      // The infield skin: an arc around the mound, widened a little past the lines at the bags.
      ctx.save(); ctx.beginPath(); ctx.moveTo(0, 2); ctx.lineTo(-34, -34); ctx.lineTo(-34, -60); ctx.lineTo(34, -60); ctx.lineTo(34, -34); ctx.closePath(); ctx.clip();
      ctx.fillStyle = '#a5714a'; ctx.beginPath(); ctx.arc(MOUND.x, MOUND.z, 29, 0, PI * 2); ctx.fill(); ctx.restore();
      for (const base of ['first', 'third']) { ctx.fillStyle = '#a5714a'; ctx.beginPath(); ctx.arc(BASES[base].x, BASES[base].z, 2.8, 0, PI * 2); ctx.fill(); }
      // Infield grass.
      ctx.fillStyle = '#33733f'; ctx.beginPath(); ctx.moveTo(0, -3.6); ctx.lineTo(16.6, -19.6); ctx.lineTo(0, -35.4); ctx.lineTo(-16.6, -19.6); ctx.closePath(); ctx.fill();
      for (const turn of [PI / 4, -PI / 4]) { ctx.save(); ctx.beginPath(); ctx.moveTo(0, -3.6); ctx.lineTo(16.6, -19.6); ctx.lineTo(0, -35.4); ctx.lineTo(-16.6, -19.6); ctx.closePath(); ctx.clip(); ctx.rotate(turn); for (let k = -20; k < 20; k++) { ctx.fillStyle = k % 2 ? 'rgba(255,255,255,.045)' : 'rgba(0,0,0,.05)'; ctx.fillRect(k * 3.3, -60, 3.3, 120); } ctx.restore(); }
      // Base paths from home, home plate circle and the mound.
      ctx.strokeStyle = '#a5714a'; ctx.lineWidth = 1.9; ctx.lineCap = 'round';
      for (const base of ['first', 'third']) { ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(BASES[base].x, BASES[base].z); ctx.stroke(); }
      ctx.fillStyle = '#a5714a'; ctx.beginPath(); ctx.arc(0, .4, 4.2, 0, PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(MOUND.x, MOUND.z, 2.9, 0, PI * 2); ctx.fill();
      // Dirt grain.
      let seed = 41; const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
      for (let i = 0; i < 2600; i++) { const a = rand() * PI * 2, r = Math.sqrt(rand()) * 29; ctx.fillStyle = i % 2 ? 'rgba(255,230,200,.06)' : 'rgba(60,30,10,.07)'; ctx.fillRect(MOUND.x + Math.cos(a) * r, MOUND.z + Math.sin(a) * r, .18, .18); }
      // Chalk: foul lines, batter's boxes, catcher's box, coach's boxes and the on-deck circles.
      ctx.strokeStyle = '#f4f6ef'; ctx.lineWidth = .16; ctx.lineCap = 'butt';
      for (const sign of [-1, 1]) { const end = polar(sign * PI / 4, fenceAt(PI / 4)); ctx.beginPath(); ctx.moveTo(sign * .3, -.3); ctx.lineTo(end.x, end.z); ctx.stroke(); }
      for (const sign of [-1, 1]) ctx.strokeRect(sign > 0 ? .37 : -1.59, -.92, 1.22, 1.84);
      ctx.beginPath(); ctx.moveTo(-.55, .92); ctx.lineTo(-.55, 3); ctx.lineTo(.55, 3); ctx.lineTo(.55, .92); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(BASES.first.x / 2 + .5, BASES.first.z / 2 + .5); ctx.lineTo(BASES.first.x + .5, BASES.first.z + .5); ctx.stroke();
      for (const sign of [-1, 1]) { const c = { x: sign * (7.1 + 4.8), z: -7.1 - 4.8 + 6 }; ctx.strokeRect(c.x - 1, c.z - 3, 2, 6); }
      for (const sign of [-1, 1]) { const c = { x: sign * .7071 * 2.6 + sign * .7071 * 7.6, z: -.7071 * 2.6 + .7071 * 7.6 }; ctx.beginPath(); ctx.arc(c.x, c.z, .9, 0, PI * 2); ctx.fillStyle = sign < 0 ? 'rgba(255,255,255,.1)' : 'rgba(255,255,255,.1)'; ctx.fill(); ctx.stroke(); }
      // The name behind home plate reads from the pitcher's view.
      ctx.save(); ctx.translate(0, 11.5); ctx.rotate(PI); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = '700 3.2px Arial, sans-serif'; ctx.fillStyle = 'rgba(240,246,236,.85)'; ctx.fillText('ROBOT  BASEBALL', 0, 0);
      ctx.font = '700 1.5px Arial, sans-serif'; ctx.fillStyle = home.color === '#222222' ? '#9aa7b0' : home.color; ctx.fillText(String(home.name || '').toUpperCase() + ' HOME FIELD', 0, 2.6); ctx.restore();
      // Center field stays plain mown grass: a faded logo there read as a dirt patch.
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }
    _field() {
      const low = this.graphics.isLightweight();
      this.fieldCanvases = [];
      const paint = (x0, z0, size, px, y, offset) => {
        const texture = canvasTexture(px, px, ctx => this._paintField(ctx, x0, z0, size, px));
        texture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
        const material = new T.MeshStandardMaterial({ map: texture, roughness: 1, polygonOffset: offset, polygonOffsetFactor: offset ? -1 : 0, polygonOffsetUnits: offset ? -2 : 0 });
        const plane = new T.Mesh(new T.PlaneGeometry(size, size), material); plane.rotation.x = -PI / 2; plane.position.set(x0 + size / 2, y, z0 + size / 2); plane.receiveShadow = true; this.scene.add(plane);
        this.fieldCanvases.push({ plane, x0, z0, size, px });
      };
      paint(-100, -140, 200, low ? 1024 : 2048, 0, false);
      paint(-32, -52, 64, low ? 1024 : 2048, .004, true);
      const m = this.materials;
      // Mound, rubber, bases and home plate.
      const mound = this.mesh(new T.CylinderGeometry(2.1, 2.9, .26, 32), m.dirt, this.scene, MOUND.x, .13, MOUND.z); mound.receiveShadow = true;
      this.mesh(this.geometries.box, m.white, this.scene, MOUND.x, .27, MOUND.z + .05, .61, .04, .15);
      for (const base of ['first', 'second', 'third']) { const b = this.mesh(this.geometries.box, m.white, this.scene, BASES[base].x, .045, BASES[base].z, .42, .09, .42, true); b.rotation.y = PI / 4; }
      const plate = new T.Shape(); plate.moveTo(-.215, -.215); plate.lineTo(.215, -.215); plate.lineTo(.215, 0); plate.lineTo(0, .215); plate.lineTo(-.215, 0); plate.closePath();
      const home = this.mesh(new T.ExtrudeGeometry(plate, { depth: .03, bevelEnabled: false }), m.white, this.scene, 0, .03, 0); home.rotation.x = PI / 2;
      // Glow rings that mark bases during throws.
      this.baseRings = {};
      for (const base of ['home', 'first', 'second', 'third']) {
        const ring = new T.Mesh(new T.RingGeometry(.95, 1.5, 40), new T.MeshBasicMaterial({ color: 0x3de7ff, transparent: true, opacity: .85, depthWrite: false, side: T.DoubleSide, toneMapped: false }));
        ring.rotation.x = -PI / 2; ring.position.set(BASES[base].x, .06, BASES[base].z); ring.visible = false; this.scene.add(ring); this.baseRings[base] = ring;
        // A light column over the bag reads from any camera height.
        const beam = new T.Mesh(new T.CylinderGeometry(.5, .9, 5, 20, 1, true), new T.MeshBasicMaterial({ color: 0x3de7ff, transparent: true, opacity: .22, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending, toneMapped: false }));
        beam.position.set(BASES[base].x, 2.5, BASES[base].z); beam.visible = false; this.scene.add(beam); ring.userData.beam = beam;
      }
      // The runner a steal would send: a ring at his feet and a light over him while Steal is highlighted.
      this.runnerRing = new T.Mesh(new T.RingGeometry(.7, 1.05, 40), new T.MeshBasicMaterial({ color: 0x3de7ff, transparent: true, opacity: .9, depthWrite: false, side: T.DoubleSide, toneMapped: false }));
      this.runnerRing.rotation.x = -PI / 2; this.runnerRing.visible = false; this.scene.add(this.runnerRing);
      const runnerBeam = new T.Mesh(new T.CylinderGeometry(.45, .8, 4.2, 20, 1, true), new T.MeshBasicMaterial({ color: 0x3de7ff, transparent: true, opacity: .24, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending, toneMapped: false }));
      runnerBeam.visible = false; this.scene.add(runnerBeam); this.runnerRing.userData.beam = runnerBeam;
    }
    _walls() {
      const m = this.materials, segments = 48;
      this.wallBand = new T.MeshBasicMaterial({ color: 0x3de7ff, toneMapped: false });
      this.wallPad = new T.MeshStandardMaterial({ color: 0x10263b, roughness: .85 });
      // The outfield wall, panel by panel around the arc.
      for (let i = 0; i < segments; i++) {
        const a0 = -PI / 4 + i / segments * PI / 2, a1 = -PI / 4 + (i + 1) / segments * PI / 2, p0 = polar(a0, fenceAt(a0) + .3), p1 = polar(a1, fenceAt(a1) + .3);
        const len = Math.hypot(p1.x - p0.x, p1.z - p0.z) + .04, cx = (p0.x + p1.x) / 2, cz = (p0.z + p1.z) / 2, yaw = Math.atan2(p1.x - p0.x, p1.z - p0.z) + PI / 2;
        const wall = this.mesh(this.geometries.box, this.wallPad, this.scene, cx, 1.7, cz, len, 3.4, .5); wall.rotation.y = yaw; wall.receiveShadow = true;
        const band = this.mesh(this.geometries.box, this.wallBand, this.scene, cx, 3.45, cz, len, .14, .56); band.rotation.y = yaw;
      }
      // Distance markers, in feet, at the poles, the gaps and center.
      for (const a of [-PI / 4 + .05, -PI / 8, 0, PI / 8, PI / 4 - .05]) {
        const r = fenceAt(a), feet = Math.round(r * 3.281), p = polar(a, r - .02);
        const tex = canvasTexture(256, 128, ctx => { ctx.fillStyle = 'rgba(0,0,0,0)'; ctx.clearRect(0, 0, 256, 128); ctx.font = '700 92px Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#f4f7ee'; ctx.fillText(String(feet), 128, 66); });
        const sign = this.mesh(this.geometries.plane, new T.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }), this.scene, p.x, 1.9, p.z, 2.6, 1.3, 1);
        sign.rotation.y = Math.atan2(-p.x, -p.z);
      }
      // Foul poles.
      for (const sign of [-1, 1]) { const p = polar(sign * PI / 4, fenceAt(PI / 4) + .4); this.mesh(this.geometries.limb, m.yellow, this.scene, p.x, 9, p.z, .2, 18, .2); const flag = this.mesh(this.geometries.box, m.yellow, this.scene, p.x + sign * .5, 12, p.z + .5, .06, 7, 1.2); flag.rotation.y = sign * PI / 4; }
      // The low padded wall along foul territory, with a net behind home plate.
      const pts = []; for (let i = 0; i <= 90; i++) { const a = PI / 4 + i / 90 * (PI * 1.5); const t = a > PI ? a - PI * 2 : a; pts.push(polar(t, edgeRadius(t) - .2)); }
      this.netMaterial = new T.MeshBasicMaterial({ color: 0xb8d4e8, transparent: true, opacity: .14, depthWrite: false, side: T.DoubleSide });
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[i], p1 = pts[i + 1], len = Math.hypot(p1.x - p0.x, p1.z - p0.z) + .04, cx = (p0.x + p1.x) / 2, cz = (p0.z + p1.z) / 2, yaw = Math.atan2(p1.x - p0.x, p1.z - p0.z) + PI / 2;
        const wall = this.mesh(this.geometries.box, this.wallPad, this.scene, cx, .7, cz, len, 1.4, .4); wall.rotation.y = yaw;
        const band = this.mesh(this.geometries.box, this.wallBand, this.scene, cx, 1.42, cz, len, .08, .44); band.rotation.y = yaw;
        if (cz > 8) { const net = this.mesh(this.geometries.plane, this.netMaterial, this.scene, cx, 6, cz, len, 9, 1); net.rotation.y = yaw; }
      }
    }
    _edgeLoop(count = 260) {
      const pts = [];
      // Start at center field so the seats behind home plate are one unbroken run.
      for (let i = 0; i < count; i++) { const u = i / count * PI * 2, t = u > PI ? u - PI * 2 : u; pts.push(polar(t, edgeRadius(t))); }
      const normals = pts.map((p, i) => {
        const a = pts[(i - 1 + count) % count], b = pts[(i + 1) % count];
        let nx = b.z - a.z, nz = -(b.x - a.x); const len = Math.hypot(nx, nz) || 1; nx /= len; nz /= len;
        if (nx * p.x + nz * (p.z + 35) < 0) { nx = -nx; nz = -nz; }
        return { x: nx, z: nz };
      });
      return { pts, normals };
    }
    _stands() {
      const m = this.materials, { pts, normals } = this._edgeLoop();
      const strip = (d0, d1, y0, y1, material) => {
        const pos = [], uv = [], idx = [], n = pts.length;
        for (let i = 0; i <= n; i++) { const p = pts[i % n], q = normals[i % n]; pos.push(p.x + q.x * d0, y0, p.z + q.z * d0, p.x + q.x * d1, y1, p.z + q.z * d1); uv.push(i / 6, 0, i / 6, 1); if (i < n) { const k = i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); } }
        const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
        const mesh = new T.Mesh(g, material); mesh.receiveShadow = true; this.scene.add(mesh); return mesh;
      };
      this.tiers = [];
      for (let k = 0; k < 3; k++) {
        const d0 = 1 + k * 9.6, y0 = 1.3 + k * 6.4;
        strip(d0, d0 + 8.8, y0, y0 + 5.6, m.seat);
        strip(d0 - .02, d0 - .02, y0 - (k ? 1.4 : 1.3), y0, m.concrete);
        strip(d0 + 8.8, d0 + 9.6, y0 + 5.6, y0 + 5.6, m.concrete);
        for (let r = 0; r < 7; r++) { const t = (r + .5) / 7; strip(d0 + t * 8.8 - .08, d0 + t * 8.8 + .08, y0 + t * 5.6 + .1, y0 + t * 5.6 + .1, m.dark); }
        this.tiers.push({ d0, y0 });
      }
      // A neon ribbon along each tier front.
      this.neon = new T.MeshBasicMaterial({ color: 0x3de7ff, toneMapped: false });
      for (const tier of this.tiers.slice(1)) strip(tier.d0 - .05, tier.d0 - .05, tier.y0 - .2, tier.y0 - .05, this.neon);
      // Robot spectators: three instanced draws. Each row is filled along its own length: the seats fan
      // out round the corner behind home plate, and spacing them by the front edge (a couple of metres
      // there) left a big empty wedge. The aisles still line up, by where they meet the front edge.
      const spots = [];
      let seed = 313; const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
      const n = pts.length, lens = []; let total = 0; for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; lens.push(total); total += Math.hypot(b.x - a.x, b.z - a.z); }
      for (const tier of this.tiers) for (let r = 0; r < 7; r++) {
        const t = (r + .55) / 7, d = tier.d0 + t * 8.8, y = tier.y0 + t * 5.6;
        let gap = rand() * .95;
        for (let i = 0; i < n; i++) {
          const q0 = normals[i], q1 = normals[(i + 1) % n], p0 = pts[i], p1 = pts[(i + 1) % n];
          const ax = p0.x + q0.x * d, az = p0.z + q0.z * d, bx = p1.x + q1.x * d, bz = p1.z + q1.z * d, len = Math.hypot(bx - ax, bz - az);
          for (; gap < len; gap += .95 + rand() * .25) {
            const k = gap / len, s = lens[i] + k * ((i + 1 < n ? lens[i + 1] : total) - lens[i]);
            if (Math.abs((s % 26) - 13) < .8) continue; // aisles
            spots.push({ x: mix(ax, bx, k), y, z: mix(az, bz, k), face: Math.atan2(-mix(q0.x, q1.x, k), -mix(q0.z, q1.z, k)) });
          }
          gap -= len;
        }
      }
      const count = spots.length, torso = new T.InstancedMesh(new T.BoxGeometry(.42, .5, .3), new T.MeshLambertMaterial({ color: 0xffffff }), count);
      const heads = new T.InstancedMesh(new T.BoxGeometry(.28, .25, .24), new T.MeshLambertMaterial({ color: 0xffffff }), count);
      const visors = new T.InstancedMesh(new T.BoxGeometry(.21, .05, .02), new T.MeshBasicMaterial({ color: 0x70e3ff }), count);
      const dummy = new T.Object3D(), color = new T.Color(), shirts = [0xd4e6dd, 0x244759, 0x9fbd6d, 0xc5d2ce, 0x185365, 0xe59468, 0x486276, 0x94a49b, 0xd9b45a];
      this.crowdColors = [];
      spots.sort(() => rand() - .5).forEach((spot, i) => {
        dummy.position.set(spot.x, spot.y + .34, spot.z); dummy.rotation.set(0, spot.face, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); torso.setMatrixAt(i, dummy.matrix);
        const shirt = shirts[Math.floor(rand() * shirts.length)]; torso.setColorAt(i, color.setHex(shirt)); this.crowdColors.push(shirt);
        dummy.position.y += .39; dummy.updateMatrix(); heads.setMatrixAt(i, dummy.matrix); heads.setColorAt(i, color.setHex([0x799098, 0x425564, 0xb4bdc0][Math.floor(rand() * 3)]));
        dummy.translateZ(.13); dummy.updateMatrix(); visors.setMatrixAt(i, dummy.matrix);
      });
      torso.instanceMatrix.needsUpdate = true; heads.instanceMatrix.needsUpdate = true; visors.instanceMatrix.needsUpdate = true;
      this.crowd = { meshes: [torso, heads, visors], spots: count, torso };
      this.scene.add(torso, heads, visors);
      // A roof over the seats behind home plate.
      const roofPts = pts.map((p, i) => ({ p, q: normals[i] })).filter(({ p }) => p.z > -6);
      if (roofPts.length > 2) {
        const pos = [], idx = [];
        roofPts.forEach(({ p, q }, i) => { pos.push(p.x + q.x * 6, 26, p.z + q.z * 6, p.x + q.x * 32, 27.5, p.z + q.z * 32); if (i < roofPts.length - 1) { const k = i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); } });
        const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
        this.scene.add(new T.Mesh(g, new T.MeshStandardMaterial({ color: 0x142b3c, roughness: .6, metalness: .35, side: T.DoubleSide })));
        roofPts.filter((_, i) => i % 9 === 0).forEach(({ p, q }) => this.mesh(this.geometries.limb, m.concrete, this.scene, p.x + q.x * 30, 13.5, p.z + q.z * 30, .35, 27, .35));
      }
    }
    _dugouts() {
      const m = this.materials;
      this.dugoutTrim = { '-1': new T.MeshBasicMaterial({ color: 0x3de7ff, toneMapped: false }), '1': new T.MeshBasicMaterial({ color: 0xff5a67, toneMapped: false }) };
      for (const sign of [-1, 1]) {
        const at = (along, off) => ({ x: sign * .7071 * along + sign * .7071 * off, z: -.7071 * along + .7071 * off });
        // A covered bench against the wall; local -sign*X points away from the field.
        const center = at(9.6, FOUL_OFFSET - 1.6), yaw = Math.atan2(sign * .7071, -.7071);
        const g = new T.Group(); g.position.set(center.x, 0, center.z); g.rotation.y = yaw; this.scene.add(g);
        this.mesh(this.geometries.box, m.dark, g, 0, .02, 0, 3, .04, 15);
        this.mesh(this.geometries.box, m.navy, g, -sign * 1.4, 1.35, 0, .2, 2.7, 15);
        for (const end of [-7.5, 7.5]) this.mesh(this.geometries.box, m.navy, g, 0, 1.35, end, 3, 2.7, .2);
        this.mesh(this.geometries.box, m.navy, g, 0, 2.75, 0, 3.3, .2, 15.4);
        this.mesh(this.geometries.box, this.dugoutTrim[sign], g, sign * 1.6, 2.63, 0, .08, .16, 15.4);
        this.mesh(this.geometries.box, m.metal, g, sign * 1.45, .95, 0, .07, .07, 14.6);
        this.mesh(this.geometries.box, m.wood, g, -sign * .95, .45, 0, .55, .1, 14);
      }
    }
    _towers() {
      const m = this.materials;
      const glow = new T.SpriteMaterial({ map: this.glowTexture, transparent: true, opacity: .75, depthWrite: false, blending: T.AdditiveBlending });
      const lamp = new T.MeshBasicMaterial({ color: 0xeeffff });
      for (const a of [-2.75, -1.95, -1.05, -.38, .38, 1.05, 1.95, 2.75]) {
        const p = polar(a, edgeRadius(a) + 36), h = 40;
        this.mesh(this.geometries.limb, m.metal, this.scene, p.x, h / 2, p.z, .4, h, .4);
        const lamps = new T.Group(); lamps.position.set(p.x, h, p.z); lamps.lookAt(0, 0, -30); this.scene.add(lamps);
        this.mesh(this.geometries.box, m.dark, lamps, 0, 0, 0, 9, 3.4, .5);
        for (let i = 0; i < 8; i++) for (let j = 0; j < 3; j++) this.mesh(this.geometries.plane, lamp, lamps, -3.6 + i * 1.03, -1.1 + j * 1.1, .27, .8, .8, 1);
        const halo = new T.Sprite(glow); halo.position.set(p.x, h, p.z); halo.scale.set(20, 15, 1); this.scene.add(halo);
      }
    }
    _scoreboard() {
      const c = document.createElement('canvas'); c.width = 1536; c.height = 600; this.boardCtx = c.getContext('2d');
      this.boardTexture = new T.CanvasTexture(c); this.boardTexture.colorSpace = T.SRGBColorSpace; this.boardKey = '';
      const r = edgeRadius(0) + 34, g = new T.Group(); g.position.set(0, 27, -r); this.scene.add(g);
      this.mesh(this.geometries.box, this.materials.dark, g, 0, 0, -.5, 46, 19, 1);
      this.boardFrame = new T.MeshBasicMaterial({ color: 0x3de7ff, toneMapped: false });
      this.mesh(this.geometries.box, this.boardFrame, g, 0, 9.3, 0, 45, .3, .3); this.mesh(this.geometries.box, this.boardFrame, g, 0, -9.3, 0, 45, .3, .3);
      this.mesh(this.geometries.plane, new T.MeshBasicMaterial({ map: this.boardTexture, toneMapped: false }), g, 0, 0, .05, 44, 17.2, 1);
      for (const x of [-16, 16]) this.mesh(this.geometries.limb, this.materials.metal, this.scene, x, 9, -r - .6, .6, 18, .6);
      this._drawBoard(null);
    }
    _drawBoard(s) {
      const away = this.teams.away, home = this.teams.home;
      const key = s ? JSON.stringify([s.board, s.line, s.stats.away.hits, s.stats.home.hits, away.name, home.name, this.bigBoard]) : 'menu' + away.name + home.name;
      if (key === this.boardKey) return; this.boardKey = key;
      const ctx = this.boardCtx, w = 1536, h = 600;
      ctx.fillStyle = '#040b14'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(61,231,255,.05)'; for (let y = 0; y < h; y += 6) ctx.fillRect(0, y, w, 2);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      if (!s) {
        ctx.font = '700 132px Bahnschrift, Arial'; ctx.fillStyle = '#eaf6ff'; ctx.fillText('ROBOT BASEBALL', w / 2, 230);
        ctx.font = '600 52px Bahnschrift, Arial'; ctx.fillStyle = '#3de7ff'; ctx.fillText('P L A Y   B A L L', w / 2, 360);
        this.boardTexture.needsUpdate = true; return;
      }
      if (this.bigBoard) {
        ctx.font = '800 170px Bahnschrift, Arial'; ctx.fillStyle = '#ffd23f'; ctx.fillText(this.bigBoard, w / 2, 260, w - 80);
        ctx.font = '600 50px Bahnschrift, Arial'; ctx.fillStyle = '#eaf6ff'; ctx.fillText(away.short + ' ' + s.board.score.away + '   ·   ' + home.short + ' ' + s.board.score.home, w / 2, 430);
        this.boardTexture.needsUpdate = true; return;
      }
      const innings = Math.max(9, s.inning), first = innings - 9, colW = 92, x0 = 300;
      ctx.font = '600 40px Consolas, monospace'; ctx.fillStyle = '#8fb3c8';
      for (let i = 0; i < 9; i++) ctx.fillText(String(first + i + 1), x0 + i * colW + colW / 2, 70);
      ctx.fillStyle = '#ffd23f'; ctx.fillText('R', x0 + 9 * colW + 60, 70); ctx.fillText('H', x0 + 9 * colW + 160, 70);
      [['away', away, 170], ['home', home, 290]].forEach(([side, team, y]) => {
        ctx.fillStyle = team.color; ctx.fillRect(30, y - 46, 230, 92);
        ctx.fillStyle = '#ffffff'; ctx.font = '700 54px Bahnschrift, Arial'; ctx.fillText(team.short, 145, y + 2);
        ctx.font = '600 52px Consolas, monospace';
        for (let i = 0; i < 9; i++) { const v = s.line[side][first + i]; const played = v !== undefined && (first + i + 1 < s.inning || side === 'away' || s.half === 'bottom'); ctx.fillStyle = '#eaf6ff'; ctx.fillText(played ? String(v) : '', x0 + i * colW + colW / 2, y); }
        ctx.fillStyle = '#ffd23f'; ctx.fillText(String(s.board.score[side]), x0 + 9 * colW + 60, y); ctx.fillStyle = '#eaf6ff'; ctx.fillText(String(s.stats[side].hits), x0 + 9 * colW + 160, y);
      });
      ctx.fillStyle = '#3de7ff'; ctx.fillRect(0, 370, w, 4);
      ctx.font = '700 58px Bahnschrift, Arial'; ctx.fillStyle = '#eaf6ff';
      ctx.fillText((s.half === 'top' ? '▲ TOP ' : '▼ BOT ') + s.inning, 250, 470);
      const label = (text, x, n, max, color) => { ctx.fillStyle = '#8fb3c8'; ctx.font = '600 44px Consolas, monospace'; ctx.fillText(text, x, 470); for (let i = 0; i < max; i++) { ctx.beginPath(); ctx.arc(x + 70 + i * 52, 470, 18, 0, PI * 2); ctx.fillStyle = i < n ? color : '#1b2a3a'; ctx.fill(); } };
      label('B', 600, s.board.balls, 3, '#62ffa3'); label('S', 860, s.board.strikes, 2, '#ffd23f'); label('O', 1120, s.board.outs, 2, '#ff5a67');
      this.boardTexture.needsUpdate = true;
    }
    // Sparks, dirt, fireworks share one additive point cloud.
    _effects() {
      const count = 640, fx = { count, next: 0, pos: new Float32Array(count * 3), col: new Float32Array(count * 3), base: new Float32Array(count * 3), vel: new Float32Array(count * 3), life: new Float32Array(count), max: new Float32Array(count), gravity: new Float32Array(count) };
      for (let i = 0; i < count; i++) fx.pos[i * 3 + 1] = -50;
      const geometry = new T.BufferGeometry(); geometry.setAttribute('position', new T.BufferAttribute(fx.pos, 3)); geometry.setAttribute('color', new T.BufferAttribute(fx.col, 3));
      this.fx = fx; this.fxPoints = new T.Points(geometry, new T.PointsMaterial({ size: .9, map: this.glowTexture, vertexColors: true, transparent: true, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false }));
      this.fxPoints.frustumCulled = false; this.scene.add(this.fxPoints); this._fireworks = [];
    }
    burst(x, y, z, n, kind, color) {
      const fx = this.fx; if (!fx) return;
      const tint = new T.Color(), palette = { impact: [0xffd23f, 0xff8a2a, 0xffffff], spark: [0x3de7ff, 0xa6f5ff, 0xffffff], dirt: [0xc9905c, 0xa87148, 0xe0b88a], trail: [color || 0xffffff], firework: [color || 0xffd23f, 0xffd23f, 0xffffff] }[kind] || [0xffffff];
      for (let k = 0; k < n; k++) {
        const i = fx.next; fx.next = (fx.next + 1) % fx.count;
        const a = Math.random() * PI * 2, up = kind === 'firework' ? Math.random() * 2 - 1 : Math.random(), speed = kind === 'trail' ? .3 : kind === 'firework' ? 6 + Math.random() * 5 : kind === 'dirt' ? 1.2 + Math.random() * 2 : 2.5 + Math.random() * 4.5;
        const flat = Math.sqrt(Math.max(0, 1 - up * up));
        fx.pos[i * 3] = x; fx.pos[i * 3 + 1] = y; fx.pos[i * 3 + 2] = z;
        fx.vel[i * 3] = Math.cos(a) * flat * speed; fx.vel[i * 3 + 1] = kind === 'trail' ? 0 : up * speed + (kind === 'firework' ? 0 : 1.4); fx.vel[i * 3 + 2] = Math.sin(a) * flat * speed;
        fx.max[i] = fx.life[i] = kind === 'trail' ? .3 : kind === 'firework' ? 1.1 + Math.random() * .7 : kind === 'dirt' ? .5 + Math.random() * .4 : .35 + Math.random() * .4;
        fx.gravity[i] = kind === 'trail' ? 0 : kind === 'firework' ? 3.2 : 9;
        tint.setHex(palette[k % palette.length]); fx.base[i * 3] = tint.r; fx.base[i * 3 + 1] = tint.g; fx.base[i * 3 + 2] = tint.b;
      }
    }
    _stepEffects(dt) {
      const fx = this.fx;
      for (let i = 0; i < fx.count; i++) {
        if (fx.life[i] <= 0) continue;
        fx.life[i] -= dt;
        if (fx.life[i] <= 0) { fx.pos[i * 3 + 1] = -50; fx.col[i * 3] = fx.col[i * 3 + 1] = fx.col[i * 3 + 2] = 0; continue; }
        fx.vel[i * 3 + 1] -= fx.gravity[i] * dt;
        for (let c = 0; c < 3; c++) fx.pos[i * 3 + c] += fx.vel[i * 3 + c] * dt;
        if (fx.pos[i * 3 + 1] < .05 && fx.gravity[i] > 0) { fx.pos[i * 3 + 1] = .05; fx.vel[i * 3 + 1] *= -.3; }
        const fade = Math.min(1, fx.life[i] / fx.max[i] * 1.6);
        for (let c = 0; c < 3; c++) fx.col[i * 3 + c] = fx.base[i * 3 + c] * fade;
      }
      this.fxPoints.geometry.attributes.position.needsUpdate = true; this.fxPoints.geometry.attributes.color.needsUpdate = true;
      for (const show of this._fireworks) show.delay -= dt;
      for (const show of this._fireworks.filter(show => show.delay <= 0)) this.burst(show.x, show.y, show.z, this.reducedMotion ? 22 : 48, 'firework', show.color);
      this._fireworks = this._fireworks.filter(show => show.delay > 0);
    }
    _equipment() {
      const m = this.materials;
      // The ball: white with red stitches, plus a soft halo so it reads against the night sky.
      const leather = canvasTexture(256, 128, (ctx, w, h) => { ctx.fillStyle = '#f4f2ea'; ctx.fillRect(0, 0, w, h); ctx.strokeStyle = '#c8202a'; ctx.lineWidth = 5; for (const off of [0, w / 2]) { ctx.beginPath(); for (let x = 0; x <= w / 2; x += 4) { const y = h / 2 + Math.sin(x / (w / 2) * PI * 2) * h * .3; x ? ctx.lineTo(off + x, y) : ctx.moveTo(off + x, y); } ctx.stroke(); } });
      this.ball = this.mesh(new T.SphereGeometry(.1, 18, 12), new T.MeshStandardMaterial({ map: leather, roughness: .55 }), this.scene, 0, 1, 0, 1, 1, 1, true);
      this.ballGlow = new T.Sprite(new T.SpriteMaterial({ map: this.glowTexture, color: 0xffffff, transparent: true, opacity: .55, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false }));
      this.ballGlow.scale.setScalar(.9); this.scene.add(this.ballGlow);
      this.ballShadow = this.mesh(new T.PlaneGeometry(.5, .5), this.shadowMaterial, this.scene, 0, .02, 0); this.ballShadow.rotation.x = -PI / 2;
      // The bat: a tapered barrel and knob, attached each frame to the batter's hands.
      const bat = new T.Group(); this.scene.add(bat); this.bat = bat;
      const batGeo = new T.CylinderGeometry(.048, .019, .82, 14); batGeo.translate(0, .48, 0);
      this.mesh(batGeo, m.wood, bat, 0, 0, 0, 1, 1, 1, true); this.mesh(new T.CylinderGeometry(.03, .03, .03, 12), m.woodDark, bat, 0, .055, 0); this.mesh(new T.CylinderGeometry(.021, .021, .12, 10), m.woodDark, bat, 0, .13, 0);
      this.droppedBat = bat.clone(); this.droppedBat.visible = false; this.scene.add(this.droppedBat);
      // Strike zone frame, the called pitch's target and your five pitch zones.
      const frame = new T.Group(); this.zoneFrame = frame; this.scene.add(frame); frame.visible = false;
      const line = new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .75, depthWrite: false, toneMapped: false });
      // The strike zone (simulation.js plateCrossing at ±1).
      const zx = .22, y0 = .75, y1 = 1.35;
      for (const [x, y, w, h] of [[0, y0, zx * 2 + .03, .025], [0, y1, zx * 2 + .03, .025], [-zx, (y0 + y1) / 2, .025, y1 - y0], [zx, (y0 + y1) / 2, .025, y1 - y0]]) this.mesh(this.geometries.plane, line, frame, x, y, 0, w, h, 1);
      // Behind the pitch locations while you choose: a dark plate, so their colours read against any
      // uniform behind the plate. (Seen from the mound, -z is nearer: plate, blocks, middle diamond and
      // outline are layered toward the pitcher in that order as well as by renderOrder.)
      this.zoneBacking = new T.Mesh(this.geometries.plane, new T.MeshBasicMaterial({ color: 0x050d16, transparent: true, opacity: .62, depthWrite: false, side: T.DoubleSide, toneMapped: false }));
      this.zoneBacking.scale.set(zx * 2 + .2, y1 - y0 + .2, 1); this.zoneBacking.position.set(0, (y0 + y1) / 2, -.01); this.zoneBacking.renderOrder = 1; this.zoneBacking.visible = false; this.scene.add(this.zoneBacking);
      this.targetRing = new T.Mesh(new T.RingGeometry(.085, .13, 32), new T.MeshBasicMaterial({ color: 0x62ffa3, transparent: true, opacity: .95, depthWrite: false, side: T.DoubleSide, toneMapped: false }));
      this.scene.add(this.targetRing); this.targetRing.visible = false;
      this.zonePanels = Sim.ZONES.map(zone => {
        // Each location is its region of the strike zone, tinted its badge's colour, with a white outline
        // round it when highlighted (ZONE_REGIONS; ui.js lays a click target over each).
        const pts = ZONE_REGIONS[zone].points, shape = new T.Shape();
        pts.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y))); shape.closePath();
        const panel = new T.Mesh(new T.ShapeGeometry(shape), new T.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: .5, depthWrite: false, side: T.DoubleSide, toneMapped: false }));
        panel.position.z = -.04; panel.renderOrder = 2; panel.visible = false; this.scene.add(panel);
        const edgeMaterial = new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, side: T.DoubleSide, toneMapped: false }), edge = new T.Group();
        pts.forEach(([ax, ay], i) => {
          const [bx, by] = pts[(i + 1) % pts.length], strip = new T.Mesh(this.geometries.plane, edgeMaterial);
          strip.position.set((ax + bx) / 2, (ay + by) / 2, -.06); strip.scale.set(Math.hypot(bx - ax, by - ay) + .016, .016, 1); strip.rotation.z = Math.atan2(by - ay, bx - ax); strip.renderOrder = 4; edge.add(strip);
        });
        edge.visible = false; this.scene.add(edge);
        return { zone, panel, edge, edgeMaterial };
      });
      // The throw aim arrow: it lies on the grass and swings from base to base.
      const arrow = new T.Group(); this.aim = arrow; arrow.visible = false; this.scene.add(arrow);
      this.aimMaterial = new T.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: .92, depthWrite: false, side: T.DoubleSide, toneMapped: false });
      this.aimShaft = this.mesh(this.geometries.plane, this.aimMaterial, arrow, 0, 0, 0, .45, 1, 1); this.aimShaft.rotation.x = -PI / 2;
      const head = new T.Shape(); head.moveTo(-.75, 0); head.lineTo(.75, 0); head.lineTo(0, 1.3); head.closePath();
      this.aimHead = this.mesh(new T.ShapeGeometry(head), this.aimMaterial, arrow, 0, 0, 0); this.aimHead.rotation.x = PI / 2;
      this.aimArc = new T.Line(new T.BufferGeometry().setFromPoints(Array.from({ length: 33 }, () => new T.Vector3())), new T.LineDashedMaterial({ color: 0xffffff, dashSize: .5, gapSize: .35, transparent: true, opacity: .7 }));
      this.aimArc.frustumCulled = false; this.scene.add(this.aimArc); this.aimArc.visible = false;
      this.aimYaw = 0;
      this._effects();
    }
    _numberTexture(number, team) {
      return canvasTexture(128, 160, (ctx, w) => {
        const t = this.teams[team] || this.teams.home;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = '900 100px Arial'; ctx.strokeStyle = '#10212e'; ctx.lineWidth = 8;
        ctx.strokeText(String(number || 1), w / 2, 88); ctx.fillStyle = t.color === '#e8e8e8' || t.color === '#ffffff' ? '#1d2a3b' : t.color; ctx.fillText(String(number || 1), w / 2, 88);
        ctx.font = '700 15px Arial'; ctx.fillStyle = '#1d2a3b'; ctx.fillText(String(t.short || '').toUpperCase(), w / 2, 22, w * .92);
      });
    }
    // Bake rigid pieces sharing a material into one mesh; joints and swappable gear stay separate.
    _batchRigid(group, keep = new Set()) {
      for (const child of [...group.children]) if (child.isGroup) this._batchRigid(child, keep);
      const byMaterial = new Map();
      for (const child of group.children) if (child.isMesh && !keep.has(child) && !child.isInstancedMesh && child.geometry.attributes.normal) { if (!byMaterial.has(child.material)) byMaterial.set(child.material, []); byMaterial.get(child.material).push(child); }
      for (const [material, meshes] of byMaterial) {
        if (meshes.length < 2) continue;
        const geometries = meshes.map(mesh => { mesh.updateMatrix(); const clone = mesh.geometry.clone().applyMatrix4(mesh.matrix); if (!clone.index) return clone; const plain = clone.toNonIndexed(); clone.dispose(); return plain; });
        const geometry = new T.BufferGeometry();
        for (const name of ['position', 'normal', 'uv']) {
          const size = name === 'uv' ? 2 : 3, total = geometries.reduce((n, g) => n + g.attributes.position.count * size, 0), array = new Float32Array(total); let offset = 0;
          for (const source of geometries) { const attribute = source.attributes[name]; if (attribute) array.set(attribute.array, offset); offset += source.attributes.position.count * size; }
          geometry.setAttribute(name, new T.BufferAttribute(array, size));
        }
        geometry.computeBoundingSphere(); const mesh = new T.Mesh(geometry, material); mesh.castShadow = meshes.some(m => m.castShadow); mesh.receiveShadow = meshes.some(m => m.receiveShadow); group.add(mesh);
        for (const original of meshes) group.remove(original); for (const source of geometries) source.dispose();
      }
    }
    _athlete(p) { return window.BaseballRobotFactory.create(this, p); }
    _hero() {
      this.heroGroup = new T.Group(); this.heroGroup.visible = false; this.scene.add(this.heroGroup); this.heroModels = [];
      for (const p of [{ id: 'hero-batter', team: 'home', number: 7, x: Sim.BOX.x, z: Sim.BOX.z, heading: PI / 2, anim: 'stance' }, { id: 'hero-catcher', team: 'away', number: 22, x: 0, z: 1.25, heading: PI, anim: 'squat' }, { id: 'hero-ump', team: 'ump', number: 0, x: .25, z: 2.3, heading: PI, anim: 'crouch' }, { id: 'hero-pitcher', team: 'away', number: 31, x: 0, z: MOUND.z + .35, heading: 0, anim: 'set' }]) {
        const model = this._athlete(p); model.hero = p; this.heroGroup.add(model.group); this.heroModels.push(model);
        window.BaseballRobotFactory.dress(model, p.id === 'hero-batter' ? 'helmet' : p.id === 'hero-catcher' ? 'catcher' : 'cap');
      }
    }
    _applyTeams(teams) {
      if (!teams) return;
      const key = JSON.stringify([teams.away, teams.home]);
      if (key === this.teamKey) return;
      this.teamKey = key; this.teams = { away: teams.away, home: teams.home };
      const lift = css => { const c = new T.Color(css); return c.getHSL({}).l < .18 ? c.lerp(new T.Color(0x6c7a86), .35) : c; };
      this.materials.homePrimary.color.copy(lift(teams.home.color)); this.materials.homeAccent.color.set(teams.home.accent);
      this.materials.awayPrimary.color.copy(lift(teams.away.color)); this.materials.awayAccent.color.set(teams.away.accent);
      const glowOf = team => new T.Color(team.accent || team.color).lerp(new T.Color(0xffffff), .3);
      if (this.materials.homeGlow) { this.materials.homeGlow.color.copy(glowOf(teams.home)); this.materials.homeGlow.emissive.copy(glowOf(teams.home)); this.materials.awayGlow.color.copy(glowOf(teams.away)); this.materials.awayGlow.emissive.copy(glowOf(teams.away)); }
      this.wallBand.color.set(teams.home.accent);
      for (const model of [...this.models.values(), ...this.heroModels]) { if (model.team === 'ump') continue; const old = model.numberMaterial.map; model.numberMaterial.map = this._numberTexture(model.number, model.team); model.numberMaterial.needsUpdate = true; old?.dispose(); }
      for (const field of this.fieldCanvases) { const old = field.plane.material.map, tex = canvasTexture(field.px, field.px, ctx => this._paintField(ctx, field.x0, field.z0, field.size, field.px)); tex.anisotropy = old.anisotropy; field.plane.material.map = tex; field.plane.material.needsUpdate = true; old.dispose(); }
      this.boardKey = '';
    }
    // The player's dugout is on the third-base side; its trim takes the player's colours.
    _trimDugouts(side) { const key = side + this.teamKey; if (key === this.trimKey) return; this.trimKey = key; const mine = this.teams[side], theirs = this.teams[side === 'home' ? 'away' : 'home']; if (mine && theirs) { this.dugoutTrim['-1'].color.set(mine.accent); this.dugoutTrim['1'].color.set(theirs.accent); } }

    /* ── Poses ─────────────────────────────────────────────────────────── */
    // Every robot is posed from scratch each frame:
    //  1. a gait cycle advanced by the distance travelled, so a planted foot moves with the ground;
    //  2. the animation's own pose (crouches, signals) and keyframed hand paths (pitch, throw, toss);
    //  3. two-bone IK for both legs, then the body lowered until the lowest sole touches the ground;
    //  4. arm IK for the hand paths, the bat grip, and the glove reaching for the incoming ball.
    // A frozen clock (dt 0) changes nothing, so a frozen throw choice freezes every joint.
    // Hip and knee put the ankle at (lat across, f ahead, h - foot below the hip). The leg swings
    // forward in its own plane and that plane then tips out to the side (rotation order ZXY), so the
    // two bones span the whole 3D distance; the foot is levelled and rolled back flat (pitch 0 is
    // flat on the ground, positive lifts the heel).
    _legIK(leg, f, h, pitch = 0, lat = 0) {
      if (leg.rotation.order !== 'ZXY') leg.rotation.order = 'ZXY';
      const L1 = LEG.thigh, L2 = LEG.shin, ah = Math.max(.05, h - LEG.foot), down = Math.hypot(ah, lat), d = clamp(Math.hypot(f, down), .2, L1 + L2 - .003);
      const knee = PI - Math.acos(clamp((L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2), -1, 1));
      const beta = Math.acos(clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1)), roll = Math.atan2(lat, ah);
      leg.rotation.x = -(Math.atan2(f, down) + beta); leg.rotation.z = roll; leg.userData.calf.rotation.x = knee;
      const foot = leg.userData.calf.userData.foot; foot.rotation.x = -(leg.rotation.x + knee) + pitch; foot.rotation.z = -roll;
    }
    // Feet have three modes. TRAVELLING: a gait cycle advanced by the distance travelled; a foot that
    // touches down is pinned to its spot until it lifts (no sliding, even through a turn or a burst
    // of speed) and a lifted foot swings through to land half a stride ahead. STANDING: each foot
    // stays pinned where it landed; when the pose wants it elsewhere (settling after a stop, a lunge,
    // turning in place) it takes a real step there, one foot at a time. POSED: choreographed feet
    // (the pitcher's leg kick, the batter's stride, the catcher's squat) follow the animation.
    _gaitParams(v) { const run = smooth((v - 1.8) / 2.6); return { run, S: mix(.6, .33, run), step: clamp(.35 + v * .08, .35, .9) }; }
    _foot(i, f, h, x, pitch = 0) { return { f, h, x, roll: Math.atan2(x - HIP_X[i], Math.max(.2, h - LEG.foot)), pitch }; }
    // Distance along his path to the next bag he must step on, or null.
    _touchAhead(p) {
      if (!p.path || !p.path.length) return null;
      let d = 0, from = p;
      for (const q of p.path) {
        const step = Math.hypot(q.x - from.x, q.z - from.z); d += step;
        if (q.touch) {
          // Where the bag's middle is, across his line as he gets there (+ is his left).
          const bag = BASES[q.touch] || q, ux = (q.x - from.x) / (step || 1), uz = (q.z - from.z) / (step || 1);
          return { d, lat: (bag.x - q.x) * uz - (bag.z - q.z) * ux };
        }
        from = q;
      }
      return null;
    }
    _gait(model, moved, v, touch) {
      let { run, S, step } = this._gaitParams(v);
      // Coming up on a bag he lengthens or shortens his last strides so a foot lands on it: the
      // touchdown that is nearest to the bag is stretched onto it (every stride scales together).
      let want = 1;
      // (The cycle phase is still last frame's, so the bag is measured from where he was then.)
      const D = touch ? touch.d + moved : 0;
      if (touch && D > .15 && D < 8) {
        const gap = step / (2 * S), c = model.cycle || 0;
        // Each foot's next touchdown, then they alternate half a cycle apart.
        const next = [0, 1].map(i => ((1 - (c + i * .5) % 1) % 1) * step / S), first = next[0] <= next[1] ? 0 : 1;
        let best = null;
        for (let k = 0; k < 10; k++) {
          const foot = k % 2 ? 1 - first : first, side = HIP_X[foot] + (foot ? .03 : -.03);
          if (Math.abs(side - touch.lat) > .2) continue;
          const r = (next[first] + k * gap + step / 2) / D;
          if (r > .8 && r < 1.25 && (best === null || Math.abs(r - 1) < Math.abs(best - 1))) best = r;
        }
        if (best !== null) want = best;
        if (this.debugTouch) this.debugTouch(model, { D: +D.toFixed(2), want: +want.toFixed(3), scale: +(model.strideScale || 1).toFixed(3), next: next.map(n => +n.toFixed(2)), first, gap: +gap.toFixed(2), step: +step.toFixed(2), S: +S.toFixed(2), moved: +moved.toFixed(3) });
      }
      model.strideScale = mix(model.strideScale || 1, want, .3);
      step /= model.strideScale;
      // The hip drops at full stride rather than stretching the leg past its length.
      const reach = (f, lat) => LEG.foot + Math.sqrt(Math.max(.04, .828 * .828 - f * f - lat * lat));
      model.cycle = ((model.cycle || 0) + moved * S / step) % 1;
      const legs = [], arms = [];
      for (let i = 0; i < 2; i++) {
        const u = (model.cycle + i * .5) % 1, lock = model.locks[i], hipX = HIP_X[i], footX = hipX + (i ? 1 : -1) * .03;
        let f, h, x, pitch = 0;
        if (u < S) {
          const t = u / S;
          if (!lock.world) lock.world = model.group.localToWorld(new T.Vector3(footX, 0, step * (.5 - t)));
          const local = model.group.worldToLocal(lock.world.clone());
          f = local.z; x = local.x; h = Math.min(LEG.stand - mix(.015, .07, run) * Math.sin(PI * t), reach(f, x - hipX));
        } else {
          if (lock.world) { const local = model.group.worldToLocal(lock.world.clone()); lock.liftF = local.z; lock.liftX = local.x; lock.world = null; }
          const t = (u - S) / (1 - S), e = smooth(t);
          f = mix(lock.liftF ?? -step * .5, step * .5, e); x = mix(lock.liftX ?? footX, footX, e);
          h = Math.min(LEG.stand - mix(.12, .32, run) * Math.sin(PI * t), reach(f, x - hipX));
          // Toe-off, then the toe comes up for the heel strike.
          pitch = mix(.5, -.22, e) * Math.min(1, run + .4);
        }
        legs.push(this._foot(i, f, h, x, pitch));
        // Each arm swings against its own leg: right foot forward, right arm back.
        arms.push({ x: clamp(f / step, -.7, .7) * mix(.55, 1.5, run), z: mix(.12, .2, run), e: mix(-.3, -1.35, run) });
      }
      return { legs, arms, run };
    }
    // Starting off: the foot further back lifts first; the other stays planted where it is.
    _startGait(model, v) {
      const { S } = this._gaitParams(v), cur = model.feet, back = cur[0].f <= cur[1].f ? 0 : 1, front = 1 - back;
      model.cycle = ((S + .002 - back * .5) % 1 + 1) % 1;
      model.locks = [{}, {}];
      model.locks[back] = { liftF: cur[back].f, liftX: cur[back].x };
      model.locks[front] = { world: model.group.localToWorld(new T.Vector3(cur[front].x, 0, cur[front].f)) };
    }
    // Stopping: planted feet stay put; a foot still in the air finishes its step.
    _startStand(model) {
      const fromGait = model.legMode === 'gait' && model.locks;
      model.stand = model.feet.map((c, i) => {
        const lock = fromGait ? model.locks[i] : null;
        if (lock && lock.world) return { anchor: lock.world.clone(), step: null };
        return { anchor: model.group.localToWorld(new T.Vector3(c.x, 0, c.f)), step: fromGait ? { f0: c.f, x0: c.x, s: 0, lift0: Math.max(0, LEG.stand - c.h) } : null };
      });
    }
    _standFeet(model, pose, dt) {
      const wants = pose.legs.map((want, i) => ({ f: want.f, x: want.x ?? HIP_X[i] + Math.max(.2, want.h - LEG.foot) * Math.tan((i ? 1 : -1) * pose.splay), h: want.h }));
      // A cover keeps one foot on the bag; the pose places the other.
      if (model.footOn) { const q = model.footOn.local, i = model.footOn.index; if (Math.hypot(q.z, q.x - HIP_X[i]) < .74) wants[i] = { f: q.z, x: q.x, h: wants[i].h }; }
      const here = model.stand.map(st => model.group.worldToLocal(st.anchor.clone()));
      // One step at a time, the foot furthest from where the pose wants it first.
      if (dt > 0 && !model.stand.some(st => st.step)) {
        const err = here.map((h, i) => Math.hypot(h.z - wants[i].f, h.x - wants[i].x)), i = err[0] >= err[1] ? 0 : 1;
        if (err[i] > .07) model.stand[i].step = { f0: here[i].z, x0: here[i].x, s: 0, lift0: 0 };
      }
      const out = model.stand.map((st, i) => {
        const want = wants[i];
        let f = here[i].z, x = here[i].x, lift = 0, pitch = 0;
        if (st.step) {
          st.step.s = Math.min(1, st.step.s + dt / STEP_TIME);
          const e = smooth(st.step.s);
          f = mix(st.step.f0, want.f, e); x = mix(st.step.x0, want.x, e);
          lift = Math.sin(PI * st.step.s) * .13 + (1 - e) * st.step.lift0; pitch = Math.sin(PI * st.step.s) * .25;
          if (st.step.s >= 1) { st.anchor = model.group.localToWorld(new T.Vector3(want.x, 0, want.f)); st.step = null; }
        }
        return { f, x, lift, pitch };
      });
      // Both planted soles are on the ground, so both legs share one hip height: the pose's, and
      // never higher than straight legs reach to the feet where they stand.
      return { feet: out, hip: Math.min(...wants.map(w => w.h)), maxHip: Math.min(...out.map((o, j) => o.lift > 0 ? Infinity : LEG.foot + Math.sqrt(Math.max(.04, .826 * .826 - o.f * o.f - (o.x - HIP_X[j]) ** 2)))) };
    }
    // A hand to a target: in his chest's frame (frame 'chest'), else in his feet's frame.
    _armIK(model, i, target, hint, weight, palmToward, frame) {
      if (weight <= .001) return;
      const torso = model.arms[i].parent, chest = frame === 'chest';
      const local = chest ? new T.Vector3(target[0], target[1], target[2]) : torso.worldToLocal(model.group.localToWorld(new T.Vector3(target[0], target[1], target[2])));
      const palm = palmToward ? (chest ? new T.Vector3(...palmToward) : torso.worldToLocal(model.group.localToWorld(new T.Vector3(palmToward[0], palmToward[1], palmToward[2])))) : local.clone().add(new T.Vector3(0, 0, .3));
      const roll = shoulderFor(i, local), home = new T.Vector3(i ? .39 : -.39, 1.55, 0); model.arms[i].position.copy(home.lerp(roll, weight));
      this._solveGrip(model, i, local, palm, new T.Vector3(0, 1, 0), weight, hint && new T.Vector3(hint[0], hint[1], hint[2]));
    }
    // A hand to a target in his chest's frame with its palm facing palmDir and its fingers pointing along
    // `fingers`; with `contact` (a point in the hand's own frame, such as the knuckles) that point, not
    // the wrist, goes onto the target (solve, measure, correct once). Then the fingers take their shape.
    _handIK(model, i, ik) {
      if (ik.w <= .001) return;
      const arm = model.arms[i], torso = arm.parent, local = new T.Vector3(...ik.t), w = ik.w;
      const long = new T.Vector3(...ik.fingers).multiplyScalar(i === 0 ? -1 : 1), hint = new T.Vector3(...(ik.hint || ARM_HINT[i]));
      const saved = [arm.quaternion.clone(), arm.userData.lower.quaternion.clone(), arm.userData.hand.quaternion.clone()];
      const solve = (at, weight) => {
        arm.position.copy(new T.Vector3(i ? .39 : -.39, 1.55, 0).lerp(shoulderFor(i, at), ik.roll === false ? 0 : weight));
        this._solveGrip(model, i, at, at.clone().addScaledVector(new T.Vector3(...ik.palmDir), .3), long, weight, hint);
      };
      if (ik.contact) {
        solve(local, 1); model.group.updateMatrixWorld(true);
        const got = torso.worldToLocal(arm.userData.hand.localToWorld(new T.Vector3(...ik.contact)));
        arm.quaternion.copy(saved[0]); arm.userData.lower.quaternion.copy(saved[1]); arm.userData.hand.quaternion.copy(saved[2]);
        solve(local.clone().add(local.clone().sub(got)), w);
      } else solve(local, w);
      this._handShape(model, i, ik.shape, w);
      model.group.updateMatrixWorld(true);
    }
    // Fingers to a shape (HAND), blended in with the hand's weight.
    _handShape(model, i, shape, w) {
      if (!shape || w <= .001) return;
      const hand = model.arms[i].userData.hand, side = hand.userData.side || 1;
      (hand.userData.fingers || []).forEach((finger, n) => {
        const fold = shape.fold * (n === 1 ? 1 - (shape.point || 0) : 1);
        finger.rotation.x = mix(finger.rotation.x, mix(-.06, FIST.knuckle, fold), w);
        if (finger.userData.tip) finger.userData.tip.rotation.x = mix(finger.userData.tip.rotation.x, FIST.tip * fold * (shape.tip ?? 1), w);
      });
      const thumb = hand.userData.thumb;
      if (thumb) thumb.rotation.set(mix(thumb.rotation.x, FIST.thumbX * shape.fold, w), 0, mix(thumb.rotation.z, -side * mix(.62, FIST.thumbZ, shape.fold), w));
    }
    _sole(model) {
      // The lowest sole corner of either foot, measured from the robot's root.
      model.group.updateMatrixWorld(true);
      let low = Infinity;
      for (const leg of model.legs) for (const p of SOLE) { this._v2.set(p[0], p[1], p[2]); leg.userData.calf.userData.foot.localToWorld(this._v2); low = Math.min(low, this._v2.y); }
      return low - model.group.position.y;
    }
    _pose(model, p, dt, s, battingId) {
      this._dt = dt;
      const clock = s.clock ?? this.time, age = Math.max(0, clock - (p.animAt ?? 0)), anim = p.anim || 'idle';
      const moved = Math.hypot(p.x - model.lastX, p.z - model.lastZ), teleport = dt > 0 ? moved / dt > 40 : moved > .3;
      model.lastX = p.x; model.lastZ = p.z;
      if (dt > 0) { const now = teleport ? 0 : Math.min(moved / dt, 14); model.velocity = mix(model.velocity, now, 1 - Math.exp(-dt * (now < model.velocity ? 18 : 10))); }
      const ground = groundAt(p.x, p.z);
      let diff = (p.heading || 0) - model.heading; diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      // He turns quickly but never snaps round (a big turn eases out at up to 10 rad/s); a throw, pitch
      // or toss turns as fast as it needs to, so the ball leaves the hand where the simulation has it.
      if (teleport) model.heading = p.heading || 0;
      else if (dt > 0) { const step = diff * (1 - Math.exp(-dt * (model.velocity < 1 ? 15 : 9))), cap = /^(throw|pitch|toss)$/.test(anim) ? Infinity : 10 * dt; model.heading += clamp(step, -cap, cap); }
      model.group.rotation.y = model.heading;
      // A lunge carries the body forward off the spot he stands on (his planted feet stay put).
      if (teleport) model.lunge = 0;
      const lunge = model.lunge || 0; model.appliedLunge = lunge;
      model.group.position.set(p.x + Math.sin(model.heading) * lunge, ground, p.z + Math.cos(model.heading) * lunge);
      model.group.updateMatrixWorld(true);
      if (p.footOn) {
        if (!model.footOn || model.footOn.src !== p.footOn) { const q = model.group.worldToLocal(new T.Vector3(p.footOn.x, 0, p.footOn.z)); model.footOn = { src: p.footOn, index: q.x > .1 ? 1 : 0 }; }
        model.footOn.local = model.group.worldToLocal(new T.Vector3(p.footOn.x, 0, p.footOn.z));
      } else model.footOn = null;
      const v = model.velocity, w = smooth((v - .25) / .8);
      const pose = this._animPose(model, p, anim, age, s, battingId);
      const legsFree = pose.gaitLegs !== false, armsFree = pose.gaitArms !== false;
      model.group.updateMatrixWorld(true);
      const rate = dt <= 0 ? 0 : this.reducedMotion ? 1 : 1 - Math.exp(-dt * (pose.rate || 16));
      const posed = pose.legs.map((leg, i) => this._foot(i, leg.f, leg.h, leg.x ?? HIP_X[i] + Math.max(.2, leg.h - LEG.foot) * Math.tan((i ? 1 : -1) * pose.splay), leg.pitch || 0));
      if (!model.feet || teleport) { model.feet = posed.map(f => ({ ...f })); model.legMode = null; }
      // Which mode the feet are in this frame (a frozen clock keeps the last one).
      const mode = !legsFree ? 'posed' : dt <= 0 ? (model.legMode || 'stand') : (!teleport && moved / dt > .15 ? 'gait' : 'stand');
      if (mode === 'gait' && model.legMode !== 'gait') this._startGait(model, v);
      if (mode === 'stand' && model.legMode !== 'stand') this._startStand(model);
      let gait = { arms: [{ x: 0, z: .09, e: -.3 }, { x: 0, z: .09, e: -.3 }], run: 0, legs: model.feet };
      if (mode !== 'gait') model.strideScale = 1;
      if (mode === 'gait') { gait = this._gait(model, teleport || dt <= 0 ? 0 : moved, v, this._touchAhead(p)); model.feet = gait.legs.map(f => ({ ...f })); }
      else if (mode === 'stand') {
        // Pinned feet are exact; the hips ease up or down with the pose (a crouch, standing up) but
        // never higher than both planted feet reach, so no planted foot ever hovers.
        const st = this._standFeet(model, pose, dt);
        if (model.legMode !== 'stand' || model.hipH == null) model.hipH = Math.max(model.feet[0].h, model.feet[1].h);
        const hip = Math.min(mix(model.hipH, st.hip, rate), st.maxHip);
        model.hipH = hip;
        model.feet = st.feet.map((c, i) => this._foot(i, c.f, hip - Math.min(c.lift, Math.max(.015, hip - .47)), c.x, c.pitch));
      } else {
        model.feet.forEach((f, i) => { const t = posed[i]; f.f = mix(f.f, t.f, rate); f.h = mix(f.h, t.h, rate); f.x = mix(f.x ?? t.x, t.x, rate); f.roll = mix(f.roll ?? t.roll, t.roll, rate); f.pitch = mix(f.pitch ?? t.pitch, t.pitch, rate); });
      }
      model.legMode = mode;
      if (dt > 0) model.lunge = mix(model.lunge || 0, pose.lunge || 0, rate);
      const B = model.body, U = model.torso, A = model.arms, L = model.legs;
      B.position.set(0, 0, 0); B.rotation.set(pose.body[0], pose.body[1], pose.body[2]);
      A[0].position.set(-.39, 1.55, 0); A[1].position.set(.39, 1.55, 0);
      const k = armsFree && mode === 'gait' ? w : 0, lean = mix(pose.torso[0], .06 + gait.run * .2, k);
      U.rotation.set(lean, mix(pose.torso[1], -(gait.legs[0].f) * .25 * gait.run, k), pose.torso[2]);
      model.head.rotation.set(pose.head[0], pose.head[1], 0);
      for (let i = 0; i < 2; i++) {
        const a = pose.arms[i], g = gait.arms[i], side = i ? 1 : -1;
        A[i].rotation.set(mix(a.x, g.x, k), 0, side * mix(a.z, g.z, k)); A[i].userData.lower.rotation.set(mix(a.e, g.e, k), 0, 0);
        const hand = A[i].userData.hand;
        hand.quaternion.identity(); for (const finger of hand.userData.fingers) { finger.rotation.x = -.25; if (finger.userData.tip) finger.userData.tip.rotation.x = 0; }
        if (hand.userData.thumb) hand.userData.thumb.rotation.set(0, 0, -hand.userData.side * .48);
      }
      this._smooth(model, rate);
      for (let i = 0; i < 2; i++) { const ft = model.feet[i]; this._legIK(L[i], ft.f, ft.h, ft.pitch, (ft.x ?? HIP_X[i]) - HIP_X[i]); }
      // A body tipped back (a slide) pivots about the hips, which stay over his spot.
      if (pose.pivotHip) B.position.z = -HIP_Y * Math.sin(B.rotation.x);
      // Plant: lower the body until the lowest sole meets the ground (a jump says otherwise).
      if (pose.plant !== false) B.position.y = -this._sole(model) + .004;
      B.position.y += pose.lift || 0;
      model.group.updateMatrixWorld(true);
      // Hands: keyframed paths and the bat ease in and out, so no arm ever snaps between poses.
      model.ik = model.ik || [{ w: 0 }, { w: 0 }];
      // (A part he is picking up or putting back leads: his hands go where it is this frame.)
      if (pose.carry) this._carry(model, p, s, pose);
      const chestFrame = model.arms[0].parent, move = anim + '@' + (p.animAt ?? 0);
      // (When one move of the brawl gives way to the next, a hand that was going somewhere slides from
      // there to where the new move sends it instead of jumping; so does a hand just taking up a pose,
      // from wherever it hangs.)
      if (dt > 0 && model.handMove !== move) { model.handFrom = model.ik.map(ik => (ik.free && ik.w > .05 ? { at: this.time, t: ik.t.slice(), palmDir: ik.palmDir.slice(), fingers: ik.fingers.slice() } : null)); model.handMove = move; }
      for (let i = 0; i < 2; i++) {
        const want = pose.hands && pose.hands[i], ik = model.ik[i];
        if (want && (want.world || want.shape)) {
          const live = ik.free && ik.w > .05;
          // A hand with somewhere to be in the world (a punch landing, a part held) and a shape: the
          // target is taken into his chest's frame now that the chest is posed for this frame.
          const at = want.world ? chestFrame.worldToLocal(want.world.clone()) : null, t = want.t ? new T.Vector3(...want.t) : at;
          const k = at ? want.k ?? 1 : 0, target = at ? t.clone().lerp(at, k) : t;
          let fingers = new T.Vector3(...(want.fingers || [0, 0, 1]));
          if (want.aim && at) fingers.lerp(at.clone().sub(new T.Vector3(i ? .39 : -.39, 1.55, 0)).normalize(), k);
          if (want.fingersW) fingers = chestFrame.worldToLocal(want.fingersW.clone().add(chestFrame.getWorldPosition(new T.Vector3()))).normalize();
          const palm = want.palmW ? chestFrame.worldToLocal(want.palmW.clone().add(chestFrame.getWorldPosition(new T.Vector3()))) : new T.Vector3(...(want.palmDir || [0, 0, 1]));
          Object.assign(ik, { t: target.toArray(), hint: want.hint || ARM_HINT[i], palmDir: palm.normalize().toArray(), fingers: fingers.normalize().toArray(), shape: want.shape || null, contact: want.contact || null, roll: want.roll, free: true });
          if (!live && dt > 0 && !want.contact && (want.w ?? 1) > .5 && (model.handFrom = model.handFrom || [])) {
            const hand = model.arms[i].userData.hand, q = chestFrame.getWorldQuaternion(new T.Quaternion()).invert().multiply(hand.getWorldQuaternion(new T.Quaternion()));
            model.handFrom[i] = { at: this.time, t: chestFrame.worldToLocal(hand.getWorldPosition(new T.Vector3())).toArray(), palmDir: new T.Vector3(0, 0, 1).applyQuaternion(q).toArray(), fingers: new T.Vector3(0, -1, 0).applyQuaternion(q).toArray(), whole: true };
          }
          const from = model.handFrom && model.handFrom[i], slide = from ? smooth((this.time - from.at) / .22) : 1;
          // (A hand taking up a pose from where it hangs is on it from the start, so it goes there along
          // the swing, not by the weight blending in.)
          if (from && from.whole && slide < 1) ik.w = Math.max(ik.w, want.w ?? 1);
          if (slide < 1) {
            for (const key of ['palmDir', 'fingers']) ik[key] = from[key].map((v, c) => mix(v, ik[key][c], slide));
            // (Swinging round his shoulder at arm's length rather than in a straight line, it stays out in
            // front of him and never cuts across the corner of his chest.)
            const S = new T.Vector3(i ? .39 : -.39, 1.55, 0), a = new T.Vector3(...from.t).sub(S), c = new T.Vector3(...ik.t).sub(S);
            const way = a.clone().normalize().multiplyScalar(1 - slide).addScaledVector(c.clone().normalize(), slide);
            // (Coming up from where it hangs, it swings out to his side and up, not forward at his man.)
            if (from.whole) way.x += (i ? 1 : -1) * .6 * Math.sin(PI * slide);
            way.normalize();
            ik.t = way.multiplyScalar(mix(a.length(), c.length(), slide)).add(S).toArray();
          }
        } else if (want) Object.assign(ik, { t: want.t, hint: want.hint, palm: want.palm, frame: want.frame || 'chest', free: false, shape: null, contact: null });
        const target = want ? (want.w ?? 1) : 0;
        ik.w = dt <= 0 ? ik.w : pose.snapHands && want ? target : mix(ik.w, target, 1 - Math.exp(-dt * (want && want.ease || 14)));
        if (ik.t) { if (ik.free) this._handIK(model, i, ik); else this._armIK(model, i, ik.t, ik.hint, ik.w, ik.palm, ik.frame); }
      }
      if (pose.bat) { model.batFromAnim = anim; this._gripBat(model, pose.bat); } else { model.batGrip = null; model.batFrom = null; model.batBlend = null; }
      this._reach(model, p, s, dt);
      this._look(model, p, s, pose);
      // Arms never snap when what drives them changes (the bat taken up or dropped, the pitch's hands
      // snapping onto their path): every joint eases over from where it was last drawn. (The bat
      // stays where the swing puts it; the hands close on it.)
      // A throw or toss eases out of wherever the arms were too: a catcher still holding the pitch out
      // where he took it (the glove's reach lets go the moment the throw takes his arms), a fielder
      // coming out of his run. That takes 0.12 s, before the arm whips up to cocked and long before the
      // ball leaves the hand (0.28 s, 0.35 s).
      const drive = pose.bat ? 'bat' : pose.snapHands ? 'snap' : 'free', started = anim + '@' + (p.animAt ?? 0);
      const fresh = /^(throw|toss)$/.test(anim) && model.started !== started;
      if (teleport) { model.jointPrev = null; model.fade = null; }
      else if (dt > 0 && model.jointPrev && ((model.drive && model.drive !== drive) || fresh)) model.fade = { from: model.jointPrev, at: this.time, dur: fresh && model.drive === drive ? .12 : .2 };
      if (dt > 0 || teleport) { model.drive = drive; model.started = started; }
      if (model.fade) {
        const k = smooth((this.time - model.fade.at) / (model.fade.dur || .2));
        if (k >= 1) model.fade = null;
        else {
          model.arms.forEach((arm, i) => {
            const from = model.fade.from[i], last = model.jointPrev && model.jointPrev[i];
            [arm.quaternion, arm.userData.lower.quaternion, arm.userData.hand.quaternion].forEach((q, j) => { const now = q.clone(); q.copy(from.q[j]); slerpKeep(q, now, k, last && last.q[j]); });
            arm.position.lerpVectors(from.pos, arm.position.clone(), k);
          });
          model.group.updateMatrixWorld(true);
        }
      }
      if (dt > 0) model.jointPrev = model.arms.map(arm => ({ q: [arm.quaternion.clone(), arm.userData.lower.quaternion.clone(), arm.userData.hand.quaternion.clone()], pos: arm.position.clone() }));
      return pose;
    }
    _smooth(model, k) {
      const B = model.body, U = model.torso, A = model.arms;
      const joints = [B.rotation, 'x', B.rotation, 'y', B.rotation, 'z', U.rotation, 'x', U.rotation, 'y', U.rotation, 'z', model.head.rotation, 'x', model.head.rotation, 'y',
        A[0].rotation, 'x', A[0].rotation, 'y', A[0].rotation, 'z', A[0].userData.lower.rotation, 'x', A[1].rotation, 'x', A[1].rotation, 'y', A[1].rotation, 'z', A[1].userData.lower.rotation, 'x'];
      if (!model.prev) { model.prev = []; for (let i = 0; i < joints.length; i += 2) model.prev.push(joints[i][joints[i + 1]]); return; }
      for (let i = 0, j = 0; i < joints.length; i += 2, j++) { const target = joints[i][joints[i + 1]], value = model.prev[j] + (target - model.prev[j]) * k; joints[i][joints[i + 1]] = value; model.prev[j] = value; }
    }
    // The pose each animation asks for: feet {f forward, h hip-to-sole}, torso, head, Euler arms
    // (x pitch, z outward, e elbow) and optional IK hand targets in the robot's own frame.
    _animPose(model, p, anim, age, s, battingId) {
      const breath = this.reducedMotion ? 0 : Math.sin(this.time * 1.8 + (p.number || 0)) * .012;
      const pose = { legs: [{ f: -.02, h: LEG.stand }, { f: .02, h: LEG.stand }], splay: .06, torso: [.03 + breath, 0, 0], head: [0, 0], body: [0, 0, 0], lift: 0,
        arms: [{ x: -.05, z: .08, e: -.22 }, { x: -.05, z: .08, e: -.22 }], rate: 16 };
      const stand = (h, f0, f1, splay) => { pose.legs = [{ f: f0, h }, { f: f1, h }]; pose.splay = splay; };
      const arms = (a, b) => { pose.arms = [a, b]; };
      const keyed = keys => keyPath(keys, age);
      switch (anim) {
        case 'ready': stand(.8, -.07, .09, .2); pose.torso = [.48, 0, 0]; pose.head = [-.4, 0]; arms({ x: -.85, z: .28, e: -.55 }, { x: -.85, z: .28, e: -.55 }); pose.rate = 12; break;
        // Set: ball and glove together at his chest (once the ball is in his glove).
        case 'set': stand(.975, -.02, .12, .1); pose.torso = [.06, 0, 0]; if (s.ball && s.ball.holder === p.id) pose.hands = [{ t: [-.05, 1.33, .38], hint: ARM_HINT[0] }, { t: [.1, 1.38, .44], hint: ARM_HINT[1] }]; pose.gaitArms = false; break;
        case 'squat': stand(.46, -.03, .03, .44); pose.torso = [.22, 0, 0]; pose.head = [-.25, 0]; arms({ x: -.35, z: .36, e: -1.2 }, { x: -1.2, z: .15, e: -.5 }); pose.gaitLegs = false; pose.gaitArms = false; pose.rate = 10; break;
        case 'crouch': stand(.66, -.1, .05, .3); pose.torso = [.45, 0, 0]; pose.head = [-.42, 0]; arms({ x: -.65, z: .1, e: -.55 }, { x: -.65, z: .1, e: -.55 }); pose.gaitLegs = false; pose.rate = 10; break;
        case 'field': stand(.5, -.12, .16, .3); pose.torso = [1.12, 0, 0]; pose.head = [-.85, 0]; arms({ x: -1.05, z: .05, e: -.4 }, { x: -1.25, z: .1, e: -.15 }); pose.gaitArms = false; pose.rate = 20; break;
        case 'catch': stand(.95, -.04, .12, .14); pose.torso = [.12, 0, 0]; arms({ x: -1.15, z: .05, e: -.65 }, { x: -1.45, z: .1, e: -.4 }); pose.gaitArms = false; break;
        case 'catch-high': stand(.98, -.04, .06, .1); pose.torso = [-.12, 0, 0]; pose.head = [-.75, 0]; arms({ x: -2.2, z: .1, e: -.5 }, { x: -2.7, z: .15, e: -.2 }); pose.gaitArms = false; break;
        case 'stretch': {
          // The foot on the bag stays; the other strides at the throw and the body lunges after it.
          const bag = model.footOn ? model.footOn.index : 0;
          pose.legs = [{ f: -.4, h: .85 }, { f: -.4, h: .85 }]; pose.legs[1 - bag] = { f: .36, h: .85, x: (bag ? -1 : 1) * .2 };
          pose.splay = .1; pose.lunge = 0;
          // He lunges after the throw as far as the foot on the bag still reaches.
          if (model.footOn) { const q = model.footOn.local, room = Math.sqrt(Math.max(0, .66 * .66 - (q.x - HIP_X[bag]) ** 2)); pose.lunge = clamp(q.z + (model.lunge || 0) + room, 0, .3); }
          pose.torso = [.42, 0, 0]; pose.head = [-.3, 0]; arms({ x: -.6, z: .3, e: -.7 }, { x: -1.55, z: .1, e: -.1 }); pose.gaitArms = false; pose.rate = 14; break;
        }
        case 'tag': {
          // Low and set to take the throw; with the ball he dives at the runner's foot.
          stand(.66, -.1, .25, .3); pose.torso = [.45, 0, 0]; pose.head = [-.35, 0]; arms({ x: -.8, z: .1, e: -.5 }, { x: -1.2, z: .08, e: -.15 }); pose.gaitArms = false; pose.rate = 16;
          // Knees bent deep so the glove gets right down to a shoe on the dirt, and his chest turned to
          // bring the glove side round to it: reaching straight ahead, the glove arm would cut across
          // the front of his chest (tools/motion-qa.cjs measures the tag on the shoe).
          if (p.tagAt && s.ball && s.ball.holder === p.id) { stand(.52, -.16, .3, .34); pose.lunge = .26; pose.torso = [1.1, -.6, 0]; pose.head = [-.6, .48]; }
          break;
        }
        // Up out of the fielding crouch with the ball in both hands, set to throw.
        case 'gather': stand(.95, -.06, .06, .12); pose.torso = [.14, 0, 0]; pose.head = [-.1, 0];
          pose.hands = [{ t: [-.03, 1.38, .37], hint: ARM_HINT[0] }, { t: [.06, 1.39, .38], hint: ARM_HINT[1] }]; pose.gaitArms = false; pose.rate = 9; break;
        case 'pitch': {
          const k = PITCH;
          pose.legs = [{ f: keyed(k.back)[0], h: keyed(k.back)[1] }, { f: keyed(k.lead)[0], h: keyed(k.lead)[1] }]; pose.splay = .1;
          pose.torso = [keyed(k.lean)[0], keyed(k.twist)[0], 0]; pose.head = [-.1, -keyed(k.twist)[0] * .8];
          pose.hands = [{ t: keySpline(k.R, age), hint: ARM_HINT[0] }, { t: keyed(k.G), hint: ARM_HINT[1] }];
          pose.gaitLegs = false; pose.gaitArms = false; pose.rate = 70; pose.snapHands = true; break;
        }
        case 'throw': case 'toss': {
          const k = anim === 'throw' ? THROW : TOSS;
          pose.legs = [{ f: keyed(k.back)[0], h: keyed(k.back)[1] }, { f: keyed(k.lead)[0], h: keyed(k.lead)[1] }]; pose.splay = .12;
          pose.torso = [keyed(k.lean)[0], keyed(k.twist)[0], 0]; pose.head = [0, -keyed(k.twist)[0] * .7];
          const fade = 1 - smooth((age - k.end) / .35);
          pose.hands = [{ t: anim === 'throw' ? keySpline(k.R, age) : keyed(k.R), hint: ARM_HINT[0], w: fade }, { t: keyed(k.G), hint: ARM_HINT[1], w: fade }];
          // He eases out of whatever he was doing for the first instant, then the throw is exact.
          pose.gaitLegs = anim === 'toss' || age > k.end; pose.gaitArms = false; pose.rate = mix(12, 60, smooth(age / .16)); break;
        }
        case 'slide': {
          // Feet first: the hips drop to the dirt, the lead leg reaches along the ground for the bag,
          // the other tucks under it, and he sits up to watch it with his hands up out of the way.
          const down = smooth(age / .2);
          pose.body = [-1.35 * down, 0, 0]; pose.pivotHip = true;
          pose.legs = [{ f: -.1 * down, h: mix(LEG.stand, .55, down), pitch: -.5 * down }, { f: 0, h: LEG.stand, pitch: -.35 * down }]; pose.splay = mix(.06, -.12, down);
          pose.torso = [.78 * down, 0, 0];
          arms({ x: -2.3 * down, z: .3, e: -.4 }, { x: -2.0 * down, z: .3, e: -.4 }); pose.head = [.3 * down, 0];
          pose.gaitLegs = false; pose.gaitArms = false; pose.rate = 40; break;
        }
        // The brawl when the benches clear (_scrapPose): shouting nose to nose, trading punches that land,
        // reeling from the big one, and picking up and putting back what it knocked off.
        case 'jaw': case 'brawl': case 'reel': case 'pickup': case 'refit': this._scrapPose(model, p, anim, age, s, pose); break;
        case 'safe-pose': arms({ x: -.25, z: 1.3, e: -.1 }, { x: -.25, z: 1.3, e: -.1 }); pose.rate = 12; break;
        case 'strike-sign': { const punch = smooth(age / .25); arms({ x: mix(-.3, -1.0, punch), z: 1.25 * punch, e: mix(-.3, -1.6, punch) }, { x: -.3, z: .1, e: -.4 }); pose.torso = [.1, -.35 * punch, 0]; pose.rate = 30; break; }
        case 'out-sign': { const up = smooth(age / .25); arms({ x: -2.6 * up, z: .2, e: -1.55 * up }, { x: -.3, z: .1, e: -.4 }); pose.rate = 30; break; }
        case 'safe-sign': { const sweep = smooth(age / .35); arms({ x: -1.45 + sweep * 1.2, z: 1.45 * sweep, e: -.05 }, { x: -1.45 + sweep * 1.2, z: 1.45 * sweep, e: -.05 }); pose.rate = 30; break; }
        case 'foul-sign': arms({ x: -2.6, z: .25, e: -.1 }, { x: -2.6, z: .25, e: -.1 }); break;
        case 'celebrate': case 'wall': {
          const beat = this.reducedMotion ? 0 : Math.sin(this.time * 6 + (p.number || 0));
          arms({ x: -2.65 + beat * .12, z: .22, e: -.5 }, { x: -2.45 - beat * .12, z: .22, e: -.7 });
          if (!this.reducedMotion && model.velocity < .5) pose.lift = Math.max(0, beat) * (anim === 'wall' ? .22 : .08);
          pose.gaitArms = false; break;
        }
        case 'hbp': { const f = smooth(age / .18) * (1 - smooth((age - .9) / .5)); pose.torso = [-.3 * f, .55 * f, .2 * f]; pose.legs = [{ f: -.25 * f, h: .96 }, { f: .05, h: .98 }]; arms({ x: -.4, z: .2, e: -.5 }, { x: -1.9 * f, z: .4 * f, e: -1.4 * f }); pose.rate = 40; break; }
        case 'dust': { const sweep = this.reducedMotion ? 0 : Math.sin(this.time * 7) * .35; pose.torso = [.18, 0, 0]; arms({ x: -.95 + sweep, z: -.04, e: -1.05 }, { x: -.7 - sweep, z: -.04, e: -1.05 }); pose.gaitArms = false; break; }
        case 'stance': case 'load-normal': case 'load-power': case 'load-bunt': case 'swing-normal': case 'swing-power': case 'swing-bunt':
          if (p.id === battingId || p.hero) this._batterPose(model, p, anim, age, s, pose); break;
        default: break;
      }
      return pose;
    }
    // The batter: wide stance, the stride into the swing, and the bat's path (BAT). At the contact
    // instant the bat is on the ball (or passes over it on a swing and a miss).
    _batterPose(model, p, anim, age, s, pose) {
      pose.legs = [{ f: -.1, h: .93 }, { f: .1, h: .93 }]; pose.splay = .2; pose.torso = [.15, 0, 0]; pose.head = [0, 1.15]; pose.gaitLegs = false; pose.gaitArms = false; pose.rate = 50;
      const key = (a, b, t) => ({ H: a.H.map((x, i) => mix(x, b.H[i], t)), yaw: mix(a.yaw, b.yaw, t), elev: mix(a.elev, b.elev, t) });
      if (anim === 'load-bunt' || anim === 'swing-bunt') {
        // Square around toward the pitcher with the bat level over the plate; the bunt pushes out to meet the ball.
        const t = anim === 'swing-bunt' ? 1 : smooth(age / .3), push = anim === 'swing-bunt' ? smooth(age / .2) : 0;
        const aim = this._pitchAim(s, p), across = aim ? clamp(aim.x / .22, -1.2, 1.2) : 0, shift = across * .14, sink = aim ? clamp((1.02 - aim.y) / .3, 0, 1) * .08 : 0;
        pose.head = [0, mix(1.15, .3, t)]; pose.torso = [.15 + .12 * t, 0, 0]; pose.lunge = shift * t;
        pose.legs = [{ f: mix(-.1, -.02, t) - (model.lunge || 0) * (1 - t), h: mix(.93, .87 - sink, t) }, { f: mix(.1, .16, t) - (model.lunge || 0) * (1 - t), h: mix(.93, .87 - sink, t) }];
        pose.bat = { from: BAT.stance, to: this._contactPlan(model, s, p, 'bunt', TWIST.bunt, sink, shift), e: t, pull: BUNT_PULL * (1 - push), twist: mix(TWIST.stance, TWIST.bunt, t), top: .3 };
        return;
      }
      if (anim === 'stance' || anim === 'load-normal' || anim === 'load-power') {
        const deep = anim === 'load-power' ? 1 : anim === 'load-normal' ? .6 : 0, t = smooth(age / .3) * deep;
        const wag = this.reducedMotion || deep ? 0 : Math.sin(this.time * 2.4) * .12, k = key(BAT.stance, BAT.load, t);
        k.yaw += wag;
        // Loading lifts the front foot a little; a power load lifts it higher.
        pose.legs[1] = { f: mix(.1, .02, t), h: .93 - t * (anim === 'load-power' ? .16 : .08) };
        pose.bat = { from: k, to: null, e: 0, twist: mix(TWIST.stance, TWIST.load, t), top: .11 };
        return;
      }
      const power = anim === 'swing-power', u = clamp(age / SWING_TIME, 0, 1.6);
      // The hips and chest turn through the ball (fastest at contact), less open on a pitch in on his
      // hands and more on one away; he sinks into his legs for a low pitch. The hands ride the turn.
      const aim = this._pitchAim(s, p), across = aim ? clamp(aim.x / .22, -1.2, 1.2) : 0, open = across * .18, sink = aim ? clamp((1.02 - aim.y) / .3, 0, 1) * .1 : 0;
      // On the stride he backs off a pitch in on his hands and leans in to one away.
      const shift = across * .14;
      const turn = u2 => mix(TWIST.load, TWIST.finish, smooth(u2)) + (power ? .1 : 0) + open * Math.sin(PI * clamp(u2, 0, 1));
      const contact = this._contactPlan(model, s, p, power ? 'power' : 'swing', turn(.5), sink, shift);
      let bat;
      if (u <= .5) bat = { from: BAT.load, to: contact, e: (u / .5) * (u / .5) };
      else bat = { from: BAT.finish, to: contact, e: Math.max(0, 1 - (u - .5) / .5) ** 2 };
      bat.twist = turn(u); bat.top = .11;
      // Past the ball he lets go with his top hand and finishes one-handed over his front shoulder;
      // the free arm follows through out in front of him.
      const release = smooth((u - .52) / .35), relax = smooth((age - .3) / .55);
      if (release > 0) pose.arms[0] = { x: mix(mix(-.7, -1.15, release), -.45, relax), z: mix(.32, .22, relax), e: mix(-.35, -.75, relax) };
      pose.head = [0, mix(1.15, .7, smooth(u))];
      // The stride: the front foot reaches out toward the pitcher and plants as the hands come through;
      // the back heel comes up as he turns through the ball.
      const stride = smooth(u * 2.2), turnHeel = smooth((u - .45) / .4), low = sink * smooth(u * 2.5), lean = shift * stride;
      // (The back foot stays where it is as his body shifts; the front foot lands in the new spot.)
      pose.lunge = lean;
      pose.legs = [{ f: -.08 - (model.lunge || 0), x: -.31, h: .92 - low, pitch: .45 * turnHeel }, { f: mix(.03 - (model.lunge || 0), .07, stride), x: mix(.31, .5, stride), h: .9 - low - Math.sin(PI * stride) * .07 }];
      // After the follow-through the bat comes down in front of him, then back up to his stance.
      const down = smooth((age - 1.3) / .45), back = smooth((age - 1.75) / .5);
      bat.topHand = 1 - release;
      if (down > 0) {
        pose.lunge = shift * (1 - back);
        // (The top hand takes the bat again as it comes down.)
        bat = { from: back > 0 ? key(BAT.rest, BAT.stance, back) : key(BAT.finish, BAT.rest, down), to: null, e: 0, top: .11, topHand: 1 - release * (1 - down), twist: back > 0 ? mix(.45, TWIST.stance, back) : mix(bat.twist, .45, down) };
        pose.legs = [{ f: -.08 - (model.lunge || 0), x: -.31, h: mix(.92 - sink, .93, back), pitch: .45 * (1 - back) }, { f: mix(.07, .1, back), x: mix(.5, .31, back), h: mix(.9 - sink, .93, back) - Math.sin(PI * back) * .06 }];
        pose.head = [0, mix(.7, 1.15, back)];
      }
      pose.bat = bat;
    }
    // Where the hands and bat meet this pitch, planned once per pitch: the chest as it will be at
    // contact, the bottom hand somewhere in front of it that both arms reach, and the bat pointed from
    // the hands through the ball so the ball meets the barrel (a swing and a miss passes over it; a
    // bunt misses under it). Kept in the batter's own frame (his spot on the ground) so the contact
    // is exact wherever his chest has got to.
    // The pitch he is swinging at (or lining up on before the swing), if there is one.
    _pitchAim(s, p) { return s.swing && s.swing.id === p.id ? s.swing.target : p.id === s.batterId && s.pitch && s.pitch.target ? s.pitch.target : null; }
    _contactPlan(model, s, p, kind, contactTwist, sink = 0, shift = 0) {
      // Before the swing he lines up on the pitch that was called.
      const sw = s.swing && s.swing.id === p.id ? s.swing : (p.id === s.batterId && s.pitch && s.pitch.target ? { target: s.pitch.target, pending: s.pitch } : null), target = sw && sw.target;
      if (!target) return { key: BAT.contact };
      const ref = sw.pending || sw;
      if (model.swingRef === ref && model.swingKind === kind && model.swingPlan) return model.swingPlan;
      const bunt = kind === 'bunt', twist = bunt ? TWIST.bunt : contactTwist ?? .265;
      // The chest at contact: coiled to that twist (and leaning in for a bunt).
      const U = model.torso, saved = U.rotation.clone();
      U.rotation.set(bunt ? .27 : .15, twist, 0); model.group.updateMatrixWorld(true);
      const chest = model.arms[0].parent, toChest = new T.Matrix4().copy(chest.matrixWorld).invert().multiply(model.group.matrixWorld), toFeet = toChest.clone().invert();
      U.rotation.copy(saved); model.group.updateMatrixWorld(true);
      // The ball in his spot's frame (his body may be shifted off it right now), then as his chest will
      // see it at contact: shifted with his stride, sunk into his legs. A swing and a miss goes under a
      // high pitch and over the rest; a missed bunt goes under it.
      const ball = model.group.worldToLocal(new T.Vector3(target.x, target.y, target.z)); ball.z += model.appliedLunge || 0;
      if (sw.miss) ball.y += bunt ? (target.y < .95 ? .14 : -.16) : target.y > 1.15 ? -.26 : .26;
      const B = ball.clone().add(new T.Vector3(0, 0, -shift)).applyMatrix4(toChest); B.y += sink;
      // Search the bottom hand's spot in front of the chest; the ball goes on the barrel.
      const ideal = bunt ? .55 : .68, lo = bunt ? .42 : .5, hi = bunt ? .72 : .8, top = bunt ? .3 : .11;
      const reach = .64;
      // His chest, hips (they do not twist: a round column) and head, in the chest's frame.
      const head = new T.Vector3(0, 1.945, -.01), clear = q => Math.min(chestGap(q), q.y > .9 && q.y < 1.2 ? Math.hypot(q.x, q.z) - .3 : 9, q.distanceTo(head) - .21);
      let best = null;
      for (let x = -.36; x <= .18; x += .02) for (let y = Math.max(.9, B.y - .12); y <= Math.min(1.78, B.y + .34); y += .03) for (let z = .36; z <= .68; z += .026) {
        const H = new T.Vector3(x, y, z), toBall = B.clone().sub(H), dist = toBall.length(); if (dist < lo || dist > hi) continue;
        const D = toBall.divideScalar(dist), elev = Math.asin(D.y), yaw = Math.atan2(D.x, D.z);
        if (elev < (bunt ? -.4 : -.6) || elev > (bunt ? .3 : .35) || yaw < -1.75 || yaw > 1.1) continue;
        const Ht = H.clone().addScaledVector(D, top), sL = shoulderFor(1, H), sR = shoulderFor(0, Ht);
        const reachL = H.distanceTo(sL), reachR = Ht.distanceTo(sR); if (reachL > reach || reachR > reach) continue;
        // Hands and the bat up to the ball stay clear of the chest, hips and head.
        let gap = Math.min(clear(H) - .075, clear(Ht) - .075);
        for (let k = .3; k <= dist; k += .12) gap = Math.min(gap, clear(H.clone().addScaledVector(D, k)) - .045);
        if (gap < .015) continue;
        // So do both arms: upper arm (past the shoulder joint) and forearm.
        let arms = Infinity, fists = Infinity;
        const elbows = [[sL, H, HINT[1], 1], [sR, Ht, HINT[0], 0]].map(([sh, hand, hint, i]) => {
          const el = elbowFor(sh, hand, hint);
          for (let k = .45; k <= 1; k += .11) arms = Math.min(arms, chestGap(sh.clone().lerp(el, k)) - .07);
          for (let k = 0; k <= 1; k += .2) arms = Math.min(arms, chestGap(el.clone().lerp(hand, k)) - .06);
          // The fist hangs past the wrist along the fingers (the hand carries on from the forearm, its
          // knuckles along the handle, as _solveGrip holds it). A bunt first holds the bat pulled back
          // 9 cm along it (BUNT_PULL) before pushing out to the ball.
          const X = D.clone().multiplyScalar(i ? -1 : 1), Y = el.clone().sub(hand); Y.addScaledVector(X, -Y.dot(X)).normalize();
          const fist = hand.clone().addScaledVector(Y, -.05).addScaledVector(new T.Vector3().crossVectors(X, Y), .01);
          for (const back of bunt ? [0, BUNT_PULL] : [0]) fists = Math.min(fists, clear(fist.clone().addScaledVector(D, -back)) - .075);
          return el;
        });
        if (fists < .005) continue;
        gap = Math.min(gap, fists);
        // (Near the wrists two hands on one handle are meant to be close.)
        for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) if (i <= 6 || j <= 6) arms = Math.min(arms, elbows[0].clone().lerp(H, i / 10).distanceTo(elbows[1].clone().lerp(Ht, j / 10)) - .12);
        if (arms < -.01) continue;
        gap = Math.min(gap, arms + .02);
        const cost = (dist - ideal) ** 2 * 6 + (z - .44) ** 2 * 3 + elev * elev * .6 + (y - (B.y + .07)) ** 2 * 2 + Math.max(0, .06 - gap) * 4 + Math.max(0, reachL - .6) + Math.max(0, reachR - .6);
        if (!best || cost < best.cost) best = { cost, H, D, yaw, elev, dist };
      }
      // Nothing fits (a ball he cannot reach cleanly): aim straight at it from in front of his chest.
      if (!best) { const H = new T.Vector3(-.08, clamp(B.y + .06, .95, 1.5), .44), D = B.clone().sub(H).normalize(); best = { H, D, yaw: Math.atan2(D.x, D.z), elev: Math.asin(D.y), fallback: true }; }
      model.swingRef = ref; model.swingKind = kind;
      best.H.y -= sink;
      model.swingPlan = { H: best.H.clone().applyMatrix4(toFeet).add(new T.Vector3(0, 0, shift)), D: best.D.clone().transformDirection(toFeet), ball, chest: { H: best.H.toArray(), yaw: best.yaw, elev: best.elev, ball: B.toArray(), dist: best.dist, fallback: !!best.fallback } };
      return model.swingPlan;
    }
    // The bat in his hands: the chest turns to the twist, then the bottom hand and the bat's heading
    // come from the keys (blended in the chest's frame) and both arms reach for the handle.
    _gripBat(model, bat) {
      if (model.drive !== 'bat') model.gripPalm = null;
      model.torso.rotation.y = bat.twist;
      model.group.updateMatrixWorld(true);
      const chest = model.arms[0].parent, toChest = new T.Matrix4().copy(chest.matrixWorld).invert().multiply(model.group.matrixWorld);
      let H = new T.Vector3(...bat.from.H), yaw = bat.from.yaw, elev = bat.from.elev;
      if (bat.to && bat.e > 0) {
        // The planned contact (kept in his feet's frame) as it sits in front of his chest right now.
        let Hc, yc, ec;
        if (bat.to.key) { Hc = new T.Vector3(...bat.to.key.H); yc = bat.to.key.yaw; ec = bat.to.key.elev; }
        else { Hc = bat.to.H.clone().add(new T.Vector3(0, 0, -(model.appliedLunge || 0))).applyMatrix4(toChest); const Dc = bat.to.D.clone().transformDirection(toChest); yc = Math.atan2(Dc.x, Dc.z); ec = Math.asin(clamp(Dc.y, -1, 1)); }
        H.lerp(Hc, bat.e); yaw = mix(yaw, yc, bat.e); elev = mix(elev, ec, bat.e);
      }
      // A change of animation eases the bat over from where it was (he never snaps).
      const now = { H, yaw, elev };
      if (model.batFromAnim !== model.lastBatAnim) { if (model.batFrom) model.batBlend = { from: { ...model.batFrom, slow: /^swing/.test(model.lastBatAnim || '') }, at: this.time }; model.lastBatAnim = model.batFromAnim; }
      if (model.batBlend) {
        // (Over by the time a swing reaches the ball, 0.2 s in; slower back from a swing.)
        const k = smooth((this.time - model.batBlend.at) / (model.batBlend.from.slow ? .45 : .15)), f = model.batBlend.from;
        if (k >= 1) model.batBlend = null; else { H = f.H.clone().lerp(H, k); yaw = mix(f.yaw, yaw, k); elev = mix(f.elev, elev, k); }
      }
      model.batFrom = { H: H.clone(), yaw, elev };
      const D = batDir(yaw, elev);
      if (bat.pull) H.addScaledVector(D, -bat.pull);
      const Ht = H.clone().addScaledVector(D, bat.top);
      // Reaching across his body, a shoulder rolls forward (and in) so the upper arm passes in front
      // of the chest instead of through its corner.
      model.arms[1].position.copy(shoulderFor(1, H)); model.arms[0].position.copy(shoulderFor(0, H.clone().addScaledVector(D, bat.top)));
      model.group.updateMatrixWorld(true);
      // Left hand at the knob end, right hand above it (a right-handed grip). The elbows come forward
      // and out, so the upper arms pass outside the chest's front corners on the way to the handle.
      const e1 = this._solveGrip(model, 1, H, null, D, 1, HINT[1], true);
      model.topHand = mix(model.topHand ?? 1, bat.topHand ?? 1, (bat.topHand ?? 1) < (model.topHand ?? 1) ? 1 : .18);
      const top = model.topHand, e0 = top > .001 ? this._solveGrip(model, 0, Ht, null, D, top, HINT[0], true) : 0;
      const worldH = chest.localToWorld(H.clone()), worldD = D.clone().transformDirection(chest.matrixWorld);
      model.batGrip = { position: worldH.clone().addScaledVector(worldD, -.08), direction: worldD, handle: worldH, error: Math.max(top > .999 ? e0 : 0, e1) };
    }
    _solveGrip(model, index, target, ballCenter, longAxis, weight = 1, hintVector, handle = false) {
      const arm = model.arms[index], lower = arm.userData.lower, hand = arm.userData.hand;
      const upperLength = arm.userData.upperLength || .34, lowerLength = arm.userData.lowerLength || .325;
      const shoulder = arm.position.clone(), direction = target.clone().sub(shoulder);
      const distance = clamp(direction.length(), .06, upperLength + lowerLength - .003); direction.normalize();
      const reachable = shoulder.clone().addScaledVector(direction, distance);
      const along = (upperLength * upperLength - lowerLength * lowerLength + distance * distance) / (2 * distance);
      const height = Math.sqrt(Math.max(0, upperLength * upperLength - along * along));
      const hint = (hintVector ? hintVector.clone() : new T.Vector3(index === 0 ? -.82 : .82, -1.1, -.3)).add(shoulder).sub(shoulder);
      hint.addScaledVector(direction, -hint.dot(direction));
      if (hint.lengthSq() < .00001) hint.set(index === 0 ? -1 : 1, 0, 0); hint.normalize();
      const elbow = shoulder.clone().addScaledVector(direction, along).addScaledVector(hint, height);
      const down = new T.Vector3(0, -1, 0);
      const upperQ = new T.Quaternion().setFromUnitVectors(down, elbow.clone().sub(shoulder).normalize());
      const lowerVector = reachable.clone().sub(elbow).applyQuaternion(upperQ.clone().invert()).normalize();
      const lowerQ = new T.Quaternion().setFromUnitVectors(down, lowerVector);
      // (An elbow only ever bends the short way; the shoulder and wrist keep to last frame's way round.)
      const last = model.jointPrev && model.jointPrev[index];
      slerpKeep(arm.quaternion, upperQ, weight, last && last.q[0]); slerpKeep(lower.quaternion, lowerQ, weight, null);
      let palmX, palmY, palmZ;
      if (handle) {
        // Wrapped round a handle along longAxis: the knuckles run along it with the thumb toward the
        // barrel (each thumb sits on the hand's -side x), and the hand carries on from the forearm.
        palmX = longAxis.clone().normalize().multiplyScalar(index === 0 ? 1 : -1);
        palmY = elbow.clone().sub(reachable); palmY.addScaledVector(palmX, -palmY.dot(palmX));
        if (palmY.lengthSq() < 1e-8) palmY.set(0, 1, 0).addScaledVector(palmX, -palmX.y);
        palmY.normalize(); palmZ = new T.Vector3().crossVectors(palmX, palmY);
      } else {
        palmZ = ballCenter.clone().sub(reachable).normalize();
        palmY = longAxis.clone().multiplyScalar(index === 0 ? 1 : -1); palmY.addScaledVector(palmZ, -palmY.dot(palmZ));
        // (A long axis along the palm's facing would leave the hand's roll to rounding noise, spinning
        // it every frame: the forearm takes over.)
        const lean = 1 - smooth(palmY.length() / .3);
        if (lean > 0) { const fore = elbow.clone().sub(reachable); fore.addScaledVector(palmZ, -fore.dot(palmZ)); if (fore.lengthSq() > 1e-8) palmY.normalize().multiplyScalar(1 - lean).addScaledVector(fore.normalize(), lean); }
        palmY.normalize();
        palmX = new T.Vector3().crossVectors(palmY, palmZ).normalize(); palmY.crossVectors(palmZ, palmX).normalize();
      }
      if (this.debugGrip) (model.gripDebug = model.gripDebug || [])[index] = { up: +elbow.clone().sub(shoulder).normalize().y.toFixed(2), fold: +lowerVector.y.toFixed(2), hint: +hintVector?.clone().addScaledVector(direction, -hintVector.dot(direction)).length().toFixed(2), fore: handle ? +(elbow.clone().sub(reachable).normalize().cross(palmX).length()).toFixed(2) : null, palmUp: handle ? null : +palmZ.y.toFixed(2), w: +weight.toFixed(2) };
      const palmWorld = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(palmX, palmY, palmZ));
      if (handle) {
        // (Where the forearm comes in near the handle's line its roll round the handle turns fast;
        // the hand keeps to a wrist's pace. Only the hand's roll: the hands and bat stay exact.)
        const was = model.gripPalm && model.gripPalm[index], dt = this._dt || 0;
        if (was && dt > 0) palmWorld.copy(was.clone().rotateTowards(palmWorld, 20 * dt));
        if (dt > 0) (model.gripPalm = model.gripPalm || [])[index] = palmWorld.clone();
      }
      const parentQ = arm.quaternion.clone().multiply(lower.quaternion).invert();
      slerpKeep(hand.quaternion, parentQ.multiply(palmWorld), weight, last && last.q[2]);
      // Fingers: curled round a ball or into a glove's pocket; round the bat's handle a fist, the tips
      // folded in and the thumb across them, so no fingertip sticks out.
      const fist = handle ? weight : 0, side = hand.userData.side || 1;
      for (const finger of hand.userData.fingers || []) { finger.rotation.x = mix(-.92 * weight, FIST.knuckle, fist); if (finger.userData.tip) finger.userData.tip.rotation.x = FIST.tip * fist; }
      if (hand.userData.thumb) hand.userData.thumb.rotation.set(FIST.thumbX * fist, 0, -side * mix(.48, FIST.thumbZ, fist));
      model.group.updateMatrixWorld(true);
      const actual = hand.getWorldPosition(new T.Vector3()), wanted = arm.parent.localToWorld(target.clone());
      return actual.distanceTo(wanted);
    }
    // Where a tag's glove goes: down by the bag where the slide will end (the simulation's tagPoint),
    // and onto the runner's lead foot as he slides in, the glove's pocket down on top of his shoe. Only
    // a slide: the feet of a runner coming in standing up swing past each other, and a glove chasing
    // the nearer one would jump between them. The glove eases on and off the shoe.
    _tagTarget(p, s, model, dt) {
      const at = new T.Vector3(p.tagAt.x, p.tagAt.y, p.tagAt.z), id = p.tagAt.runner, m = id && this.models.get(id), runner = m && (s.players || []).find(q => q.id === id);
      if (model.tagFor !== p.tagAt) { model.tagFor = p.tagAt; model.tagPull = 0; model.tagFoot = null; model.tagLeg = null; }
      let pull = 0;
      if (runner && runner.anim === 'slide') {
        const feet = m.legs.map(leg => leg.userData.calf.userData.foot.localToWorld(new T.Vector3(0, -.082, .075)).add(new T.Vector3(0, .1, 0))), d = feet.map(f => f.distanceTo(at));
        // (The same foot all the way in, unless the other comes clearly nearer.)
        if (model.tagLeg == null || d[1 - model.tagLeg] < d[model.tagLeg] - .05) model.tagLeg = d[0] <= d[1] ? 0 : 1;
        model.tagFoot = feet[model.tagLeg]; pull = 1 - smooth((d[model.tagLeg] - .3) / .6);
      } else model.tagLeg = null;
      model.tagPull = dt > 0 ? mix(model.tagPull || 0, pull, 1 - Math.exp(-dt * 12)) : model.tagPull || 0;
      return model.tagFoot && model.tagPull > .001 ? at.lerp(model.tagFoot, model.tagPull) : at;
    }
    // The glove meets the ball: from 0.7 s before it arrives the glove reaches for where it will be,
    // and after the catch the glove eases back to the pose with the ball in it.
    _reach(model, p, s, dt) {
      const b = s.ball, f = b && b.flight, clock = s.clock ?? this.time, torso = model.arms[1].parent;
      model.group.updateMatrixWorld(true);
      let target = null, weight = 0;
      if (f && (f.reach === p.id || f.catcher === p.id) && (!f.done || !b.holder)) {
        const left = f.t0 + f.dur - clock;
        // (A pitch says where the catcher will take it, beyond the plate it is flying to.)
        const at = f.glove || f.to;
        weight = smooth(1 - left / .7); target = new T.Vector3(at.x, at.y, at.z);
        model.caughtAt = null;
      } else if (b && b.holder === p.id && b.hand !== 'hand' && !['throw', 'toss', 'pitch'].includes(p.anim)) {
        // Once caught, the ball stays in the glove where he caught it as seen from his chest: it turns
        // with him (a glove left behind in the air would drag his arm across his body).
        if (model.caughtAt == null) { model.caughtAt = clock; model.caughtLocal = f && f.done ? torso.worldToLocal(new T.Vector3(f.to.x, f.to.y, f.to.z)) : null; }
        // (A ball taken across his body comes back to his glove side as he brings it in.)
        const held = clock - model.caughtAt;
        if (model.caughtLocal && model.caughtLocal.x < .1 && dt > 0 && held > .08) model.caughtLocal.x = mix(model.caughtLocal.x, .1, 1 - Math.exp(-dt * 10));
        const caught = model.caughtLocal ? torso.localToWorld(model.caughtLocal.clone()) : null;
        if (p.anim === 'tag' && p.tagAt) {
          const k = smooth((held - .05) / .3), at = this._tagTarget(p, s, model, dt);
          target = (caught || at).clone().lerp(at, k); weight = 1;
        } else if (caught) { target = caught; weight = 1 - smooth((held - .15) / .45); }
      } else model.caughtAt = null;
      // The weight moves on continuously: a reach begun late ramps in (fast enough to meet the ball on
      // time) and one called off (the ball hit away) fades out where it was, as seen from his chest (so
      // it turns and runs with him and never ends up behind him).
      const was = model.reachWeight || 0;
      if (dt > 0) {
        if (target) weight = clamp(weight, was - dt * 5, was + dt * 7);
        // (A throw, toss or pitch drives that arm itself: blending the two could fold the elbow.)
        else if (was > .001 && model.reachTo && !/^(throw|toss|pitch)$/.test(p.anim)) { target = torso.localToWorld(model.reachTo.clone()); weight = Math.max(0, was - dt * 5); }
      }
      model.reachTo = target && weight > .001 ? torso.worldToLocal(target.clone()) : null;
      model.reachWeight = weight;
      if (!target || weight <= .001) return;
      // The glove stays on its own side of him and in front of his chest: a ball he has not turned to
      // yet is met out in front (he faces it by the time it gets there).
      // (The guard eases off as the ball arrives: the catch itself is where the ball is.)
      const q = torso.worldToLocal(target.clone()), guard = model.caughtAt == null ? 1 - smooth((weight - .75) / .25) : 0, q0 = q.clone();
      q.x = Math.max(q.x, -.14);
      if (q.y > .95 && q.y < 1.75 && q.x < .42) q.z = Math.max(q.z, .34 + Math.max(0, .1 - q.x) * .3);
      q.lerp(q0, 1 - guard);
      // (Reaching across, his shoulder rolls forward with the glove arm.)
      model.arms[1].position.copy(new T.Vector3(.39, 1.55, 0).lerp(shoulderFor(1, q), weight)); model.group.updateMatrixWorld(true);
      // Aim the glove's pocket, not the wrist, at the ball: solve, measure the pocket, correct once.
      const world = torso.localToWorld(q.clone());
      const from = f ? new T.Vector3(f.from.x, f.from.y, f.from.z) : model.group.localToWorld(new T.Vector3(0, 1.4, 2));
      const arm = model.arms[1], saved = [arm.quaternion.clone(), arm.userData.lower.quaternion.clone(), arm.userData.hand.quaternion.clone()];
      const solve = (point, w) => this._solveGrip(model, 1, torso.worldToLocal(point.clone()), torso.worldToLocal(from.clone()), new T.Vector3(0, 1, 0), w, new T.Vector3(1, -.5, .2));
      solve(world, 1);
      const aim = world.clone().add(world.clone().sub(this._handWorld(model, 'glove')));
      arm.quaternion.copy(saved[0]); arm.userData.lower.quaternion.copy(saved[1]); arm.userData.hand.quaternion.copy(saved[2]);
      model.reachError = solve(aim, weight);
    }
    // Fielders, runners and umpires watch the ball while it is live.
    _look(model, p, s, pose) {
      const b = s.ball;
      if (!b || !b.visible || p.anim === 'stance' || /^(load|swing|pitch|throw|toss|slide)/.test(p.anim || '')) return;
      const live = b.flight && !b.flight.done || b.holder && b.holder !== p.id;
      if (!live) return;
      const dx = b.x - p.x, dz = b.z - p.z, yaw = Math.atan2(dx, dz) - model.heading, rel = Math.atan2(Math.sin(yaw), Math.cos(yaw));
      const pitch = -Math.atan2(b.y - 1.9, Math.hypot(dx, dz));
      model.head.rotation.y = mix(model.head.rotation.y, clamp(rel, -1.15, 1.15), .5);
      model.head.rotation.x = mix(model.head.rotation.x, clamp(pitch, -.85, .45) - model.torso.rotation.x * .6, .5);
    }
    _dress(model, p, s, battingSide) {
      if (p.team === 'ump') return;
      const onBase = s.bases && Object.values(s.bases).includes(p.id);
      const runnerish = p.team === battingSide && (p.id === s.batterId || onBase || ['run', 'trot', 'slide', 'safe-pose', 'stance', 'hbp'].includes(p.anim) || /^(swing|load)/.test(p.anim));
      const look = p.team === battingSide ? (runnerish ? 'helmet' : 'bench') : p.pos === 'C' ? 'catcher' : 'cap';
      window.BaseballRobotFactory.dress(model, s.scuffle ? (p.team === battingSide ? 'helmet' : 'cap') : look);
    }
    _handWorld(model, which) {
      const hand = model.arms[which === 'glove' ? 1 : 0].userData.hand, v = new T.Vector3(0, which === 'glove' ? -.1 : -.08, which === 'glove' ? .1 : .05);
      model.group.updateMatrixWorld(true);
      return hand.localToWorld(v);
    }

    /* ── Cameras ───────────────────────────────────────────────────────── */
    _camera(s, dt, options) {
      const menu = options.menu, focus = options.focus || {}, broadcast = options.cameraStyle === 'broadcast';
      // Steal highlighted at your at-bat: the camera goes out to the runner it would send (the same shot
      // the steal plays out in).
      const preview = !menu && s.phase === 'atbat' && focus.kind === 'steal' ? { mode: 'steal', base: focus.value, from: focus.value === 'second' ? 'first' : 'second', runner: s.bases[focus.value === 'second' ? 'first' : 'second'] } : null;
      const cam = menu ? { mode: 'menu' } : preview || s.cam || { mode: 'wide' };
      let mode = cam.mode, fov = 50;
      const ball = this.ball.position, P = this.desiredCamera, L = this.desiredLook;
      if (broadcast && ['ball', 'trot'].includes(mode)) mode = 'wide-follow';
      if (mode === 'menu') { const sway = options.reducedMotion ? 0 : Math.sin(this.time * .08) * .3; P.set(3.3 + sway, 1.55, -3.4); L.set(-2.2, 1.35, 1.6); fov = 42; }
      // Behind the catcher and a little above him: the pitch comes straight down the middle toward
      // you, the plate centred and the zone clear of the swing button (tools/batting-view.cjs).
      else if (mode === 'batting') { P.set(-.45, 3.35, 7.2); L.set(-.1, .15, -10); fov = 40; }
      // Choosing a pitch looks in at the plate; the delivery is seen from behind the mound.
      else if (mode === 'pitching' && s.phase === 'pitchcall') { P.set(.3, 1.6, -4.7); L.set(-.08, 1.1, 0); fov = 32; }
      else if (mode === 'pitching') { P.set(1.25, 3.3, MOUND.z - 8.6); L.set(0, 1.05, 0); fov = 44; }
      else if (mode === 'swap') { P.set(0, 34, 36); L.set(0, 0, -34); fov = 56; }
      else if (mode === 'ball') {
        let dx = ball.x, dz = ball.z; const d = Math.hypot(dx, dz); if (d < 3) { dx = 0; dz = -1; } else { dx /= d; dz /= d; }
        const back = clamp(9 + d * .22, 9, 24);
        P.set(ball.x - dx * back, 4.5 + ball.y * .45 + (cam.high ? 3 : 0), Math.min(20, ball.z - dz * back)); L.set(ball.x + dx * 3, Math.max(.8, ball.y * .75), ball.z + dz * 3); fov = 54;
      } else if (mode === 'wide-follow') { P.set(0, 18, 26); L.set(ball.x * .4, 0, -26 + Math.min(0, ball.z + 26) * .35); fov = 54; }
      else if (mode === 'fielder') {
        const f = s.players.find(p => p.id === cam.id) || { x: 0, z: -20 }, opts = s.throwInfo?.options || [];
        const targets = opts.filter(o => o.value !== 'hold').map(o => BASES[o.value]);
        const aim = targets.length ? { x: targets.reduce((n, b) => n + b.x, 0) / targets.length, z: targets.reduce((n, b) => n + b.z, 0) / targets.length } : { x: 0, z: -19.4 };
        let dx = aim.x - f.x, dz = aim.z - f.z; const d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d;
        P.set(f.x - dx * 6.2 - dz * 1.6, 3.4, f.z - dz * 6.2 + dx * 1.6); L.set(f.x + dx * Math.min(16, d), .6, f.z + dz * Math.min(16, d)); fov = 58;
      } else if ((mode === 'steal' || mode === 'runner') && cam.from) {
        // Up behind the runner's outfield shoulder, looking down the base path: him in the middle of the
        // picture and the bag he goes for ahead of him, where the throw comes in; it rides with him.
        const from = BASES[cam.from], bag = BASES[cam.base] || BASES.second, r = s.players.find(p => p.id === cam.runner) || from;
        let ux = bag.x - from.x, uz = bag.z - from.z; const len = Math.hypot(ux, uz) || 1; ux /= len; uz /= len;
        let nx = -uz, nz = ux; if (nx * ((from.x + bag.x) / 2 - MOUND.x) + nz * ((from.z + bag.z) / 2 - MOUND.z) < 0) { nx = -nx; nz = -nz; }
        // It looks over his outfield shoulder, unless the base umpire would stand in the way of that
        // view of him (checked once per runner and bag, so it never swaps sides mid-play).
        const key = cam.runner + cam.base;
        if (this.stealKey !== key) {
          const ump = s.players.find(p => p.id === 'ump-base'), blocked = side => {
            if (!ump) return false;
            const px = r.x - ux * 11 + nx * side * 3, pz = r.z - uz * 11 + nz * side * 3, dx = r.x - px, dz = r.z - pz, t = clamp(((ump.x - px) * dx + (ump.z - pz) * dz) / (dx * dx + dz * dz), 0, 1);
            return Math.hypot(px + dx * t - ump.x, pz + dz * t - ump.z) < .9 && 8 + (1.2 - 8) * t < 2.4;
          };
          this.stealKey = key; this.stealSide = blocked(1) && !blocked(-1) ? -1 : 1;
        }
        nx *= this.stealSide; nz *= this.stealSide;
        // (While you choose, the choice panel covers the bottom 30% of the picture: from high and further
        // back, aimed just past him, his feet clear it, the bag sits in the top fifth and the view passes
        // over the base umpire's head.)
        if (s.phase === 'atbat') { P.set(r.x - ux * 11 + nx * 3, 8, r.z - uz * 11 + nz * 3); L.set(r.x + ux * 6.6, 0, r.z + uz * 6.6); }
        else { P.set(r.x - ux * 6.5 + nx * 2.4, 3.8, r.z - uz * 6.5 + nz * 2.4); L.set(mix(r.x, bag.x, .5), 1.0, mix(r.z, bag.z, .5)); }
        fov = 50;
      } else if (mode === 'throw' || mode === 'steal') {
        const bag = BASES[cam.base] || BASES.first, c = { x: 0, z: -19.4 };
        let ox = bag.x - c.x, oz = bag.z - c.z; const d = Math.hypot(ox, oz) || 1; ox /= d; oz /= d;
        if (cam.base === 'home') { ox = .35; oz = .94; }
        P.set(bag.x + ox * 8.5 - oz * 3, 4.6, bag.z + oz * 8.5 + ox * 3); L.set(mix(bag.x, c.x, .22), .9, mix(bag.z, c.z, .22)); fov = 54;
      } else if (mode === 'trot') { const r = s.players.find(p => p.id === s.batterId) || s.players.find(p => p.anim === 'trot') || { x: 0, z: -19 }; P.set(r.x * .35, 15, 21 + Math.min(0, r.z) * .1); L.set(r.x * .7, 0, r.z * .7 - 6); fov = 54; }
      // The brawl, from up on the first-base side of the plate, framing the robots who have got to their
      // man (the first fight by the plate close up, widening as the rest pile in); once it is over, the
      // robots picking up what they lost and where it lies.
      else if (mode === 'benches') {
        const sc = s.scuffle, pts = [];
        if (sc && sc.repair == null) { for (const q of s.players || []) if (q.brawl && q.brawl.there) pts.push(q); }
        else for (const q of s.players || []) if (q.knock) pts.push(q, q.knock.land);
        if (!pts.length && sc) pts.push(...(sc.spots || []).slice(0, 1));
        if (!pts.length) pts.push({ x: 0, z: -5 });
        const c = { x: pts.reduce((n, q) => n + q.x, 0) / pts.length, z: pts.reduce((n, q) => n + q.z, 0) / pts.length };
        const r = Math.max(1.6, ...pts.map(q => Math.hypot(q.x - c.x, q.z - c.z))) + 1.4, d = Math.max(6, r * 1.9);
        P.set(c.x + .58 * d, .9 + .3 * d, c.z + .76 * d); L.set(c.x, .9, c.z); fov = 54;
      }
      else if (mode === 'final') { const a = this.time * .12; P.set(Math.sin(a) * 16, 5.5, -7 + Math.cos(a) * 16); L.set(0, 1.2, -8); fov = 52; }
      else { P.set(0, 15, 27); L.set(0, 0, -30); fov = 52; }
      const changed = this.lastMode !== mode || this.lastMenu !== menu;
      const speed = options.reducedMotion || !this.hasRendered ? 1 : 1 - Math.exp(-dt * (changed ? 2.4 : mode === 'ball' ? 5 : 3.5));
      this.camera.position.lerp(P, speed); this.look.lerp(L, speed); this.camera.fov = mix(this.camera.fov, fov, speed);
      this.lastMode = mode; this.lastMenu = menu; this.hasRendered = true;
      const base = this.camera.position.clone();
      if (this.shake > 0 && !options.reducedMotion) { this.camera.position.add(new T.Vector3((Math.random() - .5) * this.shake, (Math.random() - .5) * this.shake, 0)); this.shake = Math.max(0, this.shake - dt * 1.6); }
      this.camera.lookAt(this.look);
      // Lift the picture above the choice bar so it never covers the batter or the bases.
      const lift = mix(this.lift, options.lift || 0, options.reducedMotion ? 1 : 1 - Math.exp(-dt * 6)); this.lift = lift;
      const w = this.width, h = this.height;
      if (lift > .5) { this.camera.setViewOffset(w, h + 2 * lift, 0, 2 * lift, w, h); this.camera.aspect = w / (h + 2 * lift); }
      else { this.camera.clearViewOffset(); this.camera.aspect = w / h; }
      this.camera.updateProjectionMatrix();
      this._camBase = base;
    }
    // Moments the interface tells us about: sparks, dirt, fireworks and shake.
    effect(type, data = {}, s = null) {
      const b = this.ball.position;
      if (type === 'contact') { this.burst(b.x, b.y, b.z, data.big ? 46 : 26, 'impact'); if (data.big) this.shake = .35; }
      else if (type === 'homerun') { this.shake = .55; const team = this.teams[s?.half === 'top' ? 'away' : 'home']; const color = new T.Color(team?.accent || '#ffd23f').getHex(); for (let k = 0; k < (this.reducedMotion ? 3 : 7); k++) this._fireworks.push({ delay: k * .28, x: (Math.random() * 2 - 1) * 40, y: 30 + Math.random() * 12, z: -90 - Math.random() * 30, color: k % 2 ? 0xffd23f : color }); this.bigBoard = data.grand ? 'GRAND SLAM!' : 'HOME RUN!'; this.boardKey = ''; clearTimeout(this._boardTimer); this._boardTimer = setTimeout(() => { this.bigBoard = null; this.boardKey = ''; }, 6000); }
      else if (type === 'out' && data.base) { const bag = BASES[data.base]; this.burst(bag.x, 1.2, bag.z, data.mine ? 40 : 20, data.mine ? 'spark' : 'impact'); if (data.mine) this.shake = Math.max(this.shake, .18); }
      else if (type === 'glove') this.burst(b.x, b.y, b.z, 8, 'spark');
      else if (type === 'run') this.burst(0, .6, 0, 22, 'spark');
      else if (type === 'final' && data.won) for (let k = 0; k < (this.reducedMotion ? 3 : 8); k++) this._fireworks.push({ delay: k * .35, x: (k % 2 ? 1 : -1) * (20 + k * 4), y: 26 + (k % 3) * 4, z: -60 - k * 6, color: k % 3 ? 0xffd23f : 0xffffff });
      // (A punch's own spark is drawn where it lands, _scrapPose; the big one bursts off the part it knocks off.)
      else if (type === 'pow') {
        const p = s && s.players.find(q => q.id === data.id), m = p && this.models.get(p.id);
        if (p) { const at = m ? (data.part && data.part !== 'head' ? m.arms[data.part === 'armL' ? 1 : 0] : m.head).getWorldPosition(new T.Vector3()) : new T.Vector3(p.x, 1.7, p.z); this.burst(at.x, at.y, at.z, this.reducedMotion ? 10 : 26, 'spark'); }
        this.shake = Math.max(this.shake, .12);
      }
    }
    // Every pose of the brawl (simulation.js _benchesClear), with the hands going where they must:
    //   jaw     squared up to his man, shouting. By turns one of them leans in, chin up, hands up,
    //           pointing in the other's face or arms out wide, while the other glares back with his
    //           fists up; until his man gets there he shouts at him as he comes in.
    //   brawl   fists up in a guard. Each punch (the simulation's list, shared by the two of them) winds
    //           up and lands on the other robot where his visor, chest or shoulder is this very frame, so
    //           the knuckles meet it, his chest turning into it; a punch that lands snaps the other's
    //           head back or doubles him over.
    //   reel    the big one has knocked something off: he staggers back, his hands to his neck, or the
    //           hand he has left to the empty shoulder.
    //   pickup, refit   crouching for what came off and standing to put it back (_carry moves it and
    //           puts his hands on it).
    _scrapPose(model, p, anim, age, s, pose) {
      const clock = s.clock ?? this.time, b = p.brawl, k = p.knock, rm = this.reducedMotion;
      const foeP = b && (s.players || []).find(q => q.id === b.foe), foe = foeP && this.models.get(foeP.id);
      const hint = (h, i) => Object.assign(h, { hint: ARM_HINT[i] });
      pose.gaitArms = false; pose.rate = 24;
      if (anim !== 'refit') model.letGo = null;
      if (anim === 'refit' && model.letGo && age >= BRAWL.FIT) { pose.legs = [{ f: -.06, h: .95 }, { f: .1, h: .95 }]; pose.splay = .14; pose.torso = [.05, 0, 0]; this._letGo(model, age, pose); pose.rate = 12; return; }
      if (anim === 'pickup' || anim === 'refit') {
        const down = anim === 'pickup' ? smooth(age / .45) * (1 - smooth((age - BRAWL.GRAB - .05) / (BRAWL.LIFT - BRAWL.GRAB - .2))) : 0;
        const h = mix(.95, PICKUP.h, down);
        pose.legs = [{ f: mix(-.06, PICKUP.back, down), h }, { f: mix(.1, PICKUP.front, down), h }]; pose.splay = mix(.14, PICKUP.splay, down);
        pose.torso = [mix(.05, PICKUP.lean, down), 0, 0]; pose.head = [mix(.05, .45, down), 0];
        pose.carry = true; pose.rate = 12; return;
      }
      if (anim === 'reel') {
        const f = 1 - smooth((age - .2) / .7), wob = rm ? 0 : Math.sin(age * 12) * f;
        pose.legs = [{ f: -.2, h: .9 }, { f: .12, h: .93 }]; pose.splay = .22;
        pose.torso = [.05 - .3 * f, .22 * wob, .1 * wob]; pose.head = [-.35 * f, .4 * wob];
        pose.arms = [{ x: -1.0 + .3 * wob, z: 1.25, e: -.7 }, { x: -1.0 - .3 * wob, z: 1.25, e: -.7 }];
        // (His hands go up only once the fist that did it has been pulled back out of his face.)
        const up = smooth((age - BRAWL.BACK) / .25);
        if (k && k.part === 'head') pose.hands = [0, 1].map(i => ({ t: [i ? .15 : -.15, 1.82, .16], palmDir: [i ? -1 : 1, 0, 0], fingers: [0, 1, .3], shape: HAND.open, hint: [i ? 1 : -1, .1, .15], w: up }));
        else if (k) { const gone = k.part === 'armL' ? 1 : 0, side = gone ? 1 : -1; pose.hands = []; pose.hands[1 - gone] = { t: [side * .04, 1.52, .36], palmDir: [side, 0, -.5], fingers: [side * .3, 1, .1], shape: HAND.open, hint: [-side, .1, .8], w: up }; }
        pose.rate = 30; return;
      }
      pose.legs = [{ f: -.12, h: .95 }, { f: .15, h: .95 }]; pose.splay = .16;
      // (His hands come up once he has turned to face his man, not while he swings round.)
      let turn = (p.heading || 0) - model.heading; turn = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)));
      const squared = 1 - smooth((turn - .12) / .35);
      if (anim === 'jaw') {
        const SEG = .75, base = b && b.met != null ? b.met : p.animAt ?? 0, t = Math.max(0, clock - base), seg = Math.floor(t / SEG);
        // (Turn and turn about once they are both there; nobody points in a face before the second turn,
        // so a robot just getting there never swings a pointing hand in across the other's fists.)
        const style = n => { if (b && b.met != null && (n + b.role) % 2) return 3; const st = ((p.number | 0) + (n >> 1)) % 3; return st === 1 && (!b || b.met == null || n < 2) ? 0 : st; };
        // (Each change of pose eases over from the one he was in, whenever it changes: a new turn, or his
        // man getting there and the two of them starting to take turns.)
        const cur = style(seg);
        if (model.jawCur !== cur || model.jawAnim !== p.animAt) { model.jawPrev = model.jawAnim === p.animAt && model.jawCur != null ? model.jawCur : cur; model.jawCur = cur; model.jawAt = clock; model.jawAnim = p.animAt; }
        const prev = model.jawPrev, w = rm ? 1 : smooth((clock - model.jawAt) / .25), beat = rm ? 0 : Math.sin(clock * 13 + (p.number || 0));
        const lean = st => (st === 3 ? -.02 : .06), chin = st => (st === 3 ? .1 : -.18), loud = cur === 3 ? 0 : w;
        pose.torso = [mix(lean(prev), lean(cur), w) + .025 * beat * loud, 0, 0];
        pose.head = [mix(chin(prev), chin(cur), w) + .07 * beat * loud, cur === 3 ? .1 * w : 0];
        pose.hands = [0, 1].map(i => { const from = JAW[prev](i, beat), to = JAW[cur](i, beat); return Object.assign(blendHand(from, to, w), { hint: w < .5 ? from.hint || ARM_HINT[i] : to.hint || ARM_HINT[i], w: squared }); });
        pose.rate = 18; return;
      }
      // Trading punches.
      pose.legs = [{ f: -.2, h: .9 }, { f: .2, h: .9 }]; pose.splay = .2;
      const hands = [0, 1].map(i => Object.assign(hint(GUARD(i), i), { w: squared })), landed = this._landed = this._landed || new WeakSet();
      let twist = 0, lean = .1, headHit = 0, bodyHit = 0, from = 0;
      for (const pu of b ? b.punches : []) {
        if (pu.by === p.id && clock >= pu.at - BRAWL.WIND && clock <= pu.at + BRAWL.BACK) {
          const ph = clock - pu.at, kk = ph < 0 ? (1 + ph / BRAWL.WIND) ** 2 : ph < .05 ? 1 : 1 - smooth((ph - .05) / (BRAWL.BACK - .05));
          // (Once it lands it stays where it landed: the head it hit snaps back off it, or flies off.)
          const hit = this._hitAt = this._hitAt || new WeakMap();
          let at = ph >= 0 && hit.get(pu);
          if (!at) { at = foe && this._punchSpot(foe, pu); if (at && ph >= 0) hit.set(pu, at.clone()); }
          if (!at) continue;
          Object.assign(hands[pu.hand], { world: at, k: kk, contact: KNUCKLES, aim: true });
          twist += (pu.hand ? -1 : 1) * .38 * kk; lean += .12 * kk;
          if (ph >= 0 && !landed.has(pu)) { landed.add(pu); if (!pu.big) this.burst(at.x, at.y, at.z, rm ? 3 : 7, 'impact'); }
        }
        // The big one lands because his guard on that side has dropped (his forearm would be in front
        // of the shoulder it knocks off).
        if (pu.to === p.id && pu.big && pu.big !== 'head' && clock >= pu.at - .4 && clock < pu.at + .1) {
          const i = pu.big === 'armL' ? 1 : 0, low = smooth((clock - pu.at + .4) / .18);
          Object.assign(hands[i], { t: hands[i].t.map((v, c) => mix(v, [i ? .34 : -.34, 1.22, .24][c], low)) });
        }
        if (pu.to === p.id && clock >= pu.at && clock <= pu.at + .5) {
          const d = clock - pu.at, f = smooth(d / .05) * (1 - smooth((d - .05) / .4)) * (pu.big ? 1.3 : 1);
          if (pu.aim === 'body') bodyHit = Math.max(bodyHit, f); else if (f > headHit) { headHit = f; from = pu.hand ? 1 : -1; }
        }
      }
      pose.hands = hands;
      // (A body blow folds him a little as it rocks him back off it, so he never folds into the puncher.)
      pose.torso = [lean - .22 * headHit + .14 * bodyHit, twist + from * .12 * headHit, from * .1 * headHit];
      pose.head = [-.06 - .5 * headHit + .2 * bodyHit, from * .35 * headHit]; pose.lunge = -.1 * bodyHit - .04 * headHit;
      pose.rate = 40;
    }
    // Where a punch lands on the robot it is thrown at, this frame: the lower half of his visor, the
    // number on his chest (on the side the punching hand comes from), or the front of a shoulder. (The
    // big one follows through where the head was: the hidden part stays with him.)
    _punchSpot(foe, pu) {
      if (pu.aim === 'armL' || pu.aim === 'armR') { const i = pu.aim === 'armL' ? 1 : 0; return foe.arms[i].localToWorld(new T.Vector3(i ? .02 : -.02, 0, .145)); }
      if (pu.aim === 'head') return foe.head.localToWorld(new T.Vector3(0, -.035, .2));
      return foe.arms[0].parent.localToWorld(new T.Vector3(pu.hand ? -.07 : .07, 1.42, .222));
    }
    // Picking up what came off and putting it back on (simulation.js 'pickup', then 'refit'; BRAWL
    // times). The part leads and his hands hold on to it, so they never let go of it or pass through
    // it. He crouches and his hands go to it where it lies (a head by its two sides, an arm by its
    // forearm with the hand he has left); he stands up lifting it in front of his chest; then he raises
    // it and sets it in place, where it clicks on and is his own again (the hidden part is shown and
    // the loose copy goes). A head goes up and over onto his neck. An arm is held out across his chest,
    // its hand toward his other shoulder (the only way the other hand can reach it), pushed into its
    // socket, and then swings free.
    _carry(model, p, s, pose) {
      const k = p.knock, L = k && (this.loose || []).find(q => q.owner === p.id && q.key === k.part + k.at);
      if (!L || L.done) return;
      const clock = s.clock ?? this.time, age = Math.max(0, clock - (p.animAt ?? 0)), torso = model.arms[0].parent, head = k.part === 'head';
      const gone = head ? -1 : k.part === 'armL' ? 1 : 0;
      model.group.updateMatrixWorld(true);
      // The arm going back on reaches across him from its own socket (hidden until it clicks on; then
      // it swings free). It is posed first, so where it belongs is where it will be drawn.
      const reach = !head && { t: CARRY.reach(gone), hint: [gone ? 1 : -1, .2, .8], palmDir: [gone ? -1 : 1, 0, 0], fingers: [gone ? -1 : 1, 0, .3], shape: HAND.open, roll: false };
      if (reach) this._handIK(model, gone, Object.assign({ w: 1 }, reach));
      // Where the part belongs, in his chest's frame, and where he carries it: shifted from there.
      L.part.updateWorldMatrix(true, true);
      const chest = torso.matrixWorld, home = chest.clone().invert().multiply(L.part.matrixWorld);
      const off = head ? CARRY.head : CARRY.arm, carry = new T.Matrix4().makeTranslation(off[0], off[1], off[2]).multiply(home);
      // An arm's own elbow and wrist come round to the reach it goes back on with.
      if (!head) {
        const e = p.anim === 'pickup' ? smooth((age - BRAWL.GRAB) / .5) : 1;
        L.elbow.quaternion.copy(L.elbowLie).slerp(L.part.userData.lower.quaternion, e);
        L.hand.quaternion.copy(L.handLie).slerp(L.part.userData.hand.quaternion, e);
        L.elbow.updateMatrix();
      }
      // It turns about where his hands hold it (a head about its middle, an arm about its forearm), so
      // the hands never have to chase it round.
      const at = head ? new T.Vector3(0, GRIP.head[1], 0) : new T.Vector3(...GRIP.arm.slice(0, 2), 0).applyMatrix4(L.elbow.matrix);
      const to = new T.Matrix4().makeTranslation(at.x, at.y, at.z), back = to.clone().invert();
      const turn = (a, b, e) => blendMatrix(a.clone().multiply(to), b.clone().multiply(to), e).multiply(back);
      let M;
      if (p.anim === 'pickup') {
        const e = smooth((age - BRAWL.GRAB) / (BRAWL.LIFT - BRAWL.GRAB - .1));
        M = e > 0 ? turn(L.rest, chest.clone().multiply(carry), e) : L.rest.clone();
      } else {
        if (age >= BRAWL.FIT) {
          model.letGo = { head, gone, reach, from: model.ik.map(ik => (ik.free && ik.w > .5 ? { t: ik.t.slice(), palmDir: ik.palmDir.slice(), fingers: ik.fingers.slice(), hint: ik.hint } : null)) };
          this._reattach(L); this._letGo(model, age, pose); return;
        }
        const e = smooth(age / BRAWL.FIT), arc = Math.sin(PI * e);
        const lift = head ? new T.Matrix4().makeTranslation(0, .24 * arc, .04 * arc) : new T.Matrix4().makeTranslation(0, .05 * arc, .07 * arc);
        M = chest.clone().multiply(lift.multiply(turn(carry, home, e)));
      }
      M.decompose(L.piece.position, L.piece.quaternion, L.piece.scale);
      L.piece.updateMatrixWorld(true);
      // (His hands go down for it as he crouches, not before: a hand sent at the ground from standing
      // would swing his arm through his chest.)
      const reachDown = p.anim === 'pickup' ? .02 + .98 * smooth((age - .12) / .3) : 1;
      pose.hands = [];
      if (head) {
        for (const i of [0, 1]) {
          const sx = i ? 1 : -1, grip = L.piece.localToWorld(new T.Vector3(sx * GRIP.head[0], GRIP.head[1], 0)), mid = L.piece.localToWorld(new T.Vector3(0, GRIP.head[1], 0));
          pose.hands[i] = { world: grip, palmW: mid.sub(grip).normalize(), fingersW: new T.Vector3(0, .35, 1).applyQuaternion(L.piece.quaternion).normalize(), contact: PALM, shape: HAND.grip, hint: [sx, -.6, .1], ease: 10, w: reachDown };
        }
      } else {
        const i = 1 - gone, grip = L.elbow.localToWorld(new T.Vector3(...GRIP.arm)), axis = L.elbow.localToWorld(new T.Vector3(0, GRIP.arm[1], 0));
        const palm = axis.clone().sub(grip).normalize(), along = L.elbow.localToWorld(new T.Vector3(0, -.32, 0)).sub(axis).normalize();
        // (Reaching down for it his elbow goes out to the side; holding it across him, out in front.)
        const up = p.anim === 'pickup' ? smooth((age - BRAWL.GRAB) / (BRAWL.LIFT - BRAWL.GRAB)) : 1, side = i ? 1 : -1;
        pose.hands[i] = { world: grip, palmW: palm, fingersW: new T.Vector3().crossVectors(along, palm).multiplyScalar(gone ? 1 : -1).normalize(), contact: PALM, shape: HAND.grip, hint: [side, mix(-.4, .1, up), mix(.15, .8, up)], ease: 10, w: reachDown };
        // (The same reach again, so the hand's weight and shape carry on from here.)
        pose.hands[gone] = reach;
      }
    }
    // It is on: his hands open and come off it, out to the sides (from a head) or out in front (off an
    // arm), and an arm just put back holds where it went on a moment, swings out to its own side, and
    // drops to hang there (never back across his chest).
    _letGo(model, age, pose) {
      const lg = model.letGo, after = age - BRAWL.FIT, u = smooth(after / .25), drop = 1 - smooth((after - .2) / .25);
      pose.hands = lg.from.map((f, i) => {
        if (!f) return undefined;
        const side = i ? 1 : -1;
        if (!lg.head && i === lg.gone) {
          const out = smooth((after - .1) / .3), to = [side * .44, 1.25, .3];
          return Object.assign({}, lg.reach, { t: lg.reach.t.map((v, c) => mix(v, to[c], out)), w: 1 - smooth((after - .4) / .3) });
        }
        if (lg.head) return { t: f.t.map((v, c) => v + [side * .1, .04, 0][c] * u), palmDir: f.palmDir, fingers: f.fingers, shape: blendShape(HAND.grip, HAND.open, u), hint: f.hint, w: drop };
        const out = smooth(after / .35), to = [side * .42, 1.28, .32];
        return { t: f.t.map((v, c) => mix(v, to[c], out)), palmDir: f.palmDir, fingers: f.fingers, shape: blendShape(HAND.grip, HAND.open, u), hint: f.hint, w: 1 - smooth((after - .35) / .3) };
      });
    }
    // Back on: the hidden part is shown where the copy was, the copy goes, and it clicks.
    _reattach(L) {
      if (L.done) return;
      L.done = true; this.scene.remove(L.piece); L.part.visible = true;
      if (L.clicked) return;
      L.clicked = true; L.part.updateWorldMatrix(true, false);
      const at = L.part.getWorldPosition(new T.Vector3()); this.burst(at.x, at.y, at.z, this.reducedMotion ? 4 : 12, 'spark');
    }
    // Where a knocked-off part comes to rest: a head sitting up, an arm on its back with the elbow
    // nearly straight, turned to k.yaw, with k.land under where his hands will take it and its lowest
    // point on the grass.
    _restMatrix(L, k) {
      const piece = L.piece, at = [piece.position.clone(), piece.quaternion.clone()];
      const q = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), k.yaw);
      if (L.elbow) { q.multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), -PI / 2)); L.elbow.quaternion.copy(L.elbowLie); L.hand.quaternion.copy(L.handLie); }
      piece.position.set(0, 0, 0); piece.quaternion.copy(q); piece.updateMatrixWorld(true);
      const box = new T.Box3();
      piece.traverse(o => { if (!o.isMesh || !o.geometry) return; for (let a = o; a && a !== piece.parent; a = a.parent) if (!a.visible) return; if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); box.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld)); });
      const grip = L.elbow ? L.elbow.localToWorld(new T.Vector3(0, GRIP.arm[1], 0)) : new T.Vector3(0, GRIP.head[1], 0).applyQuaternion(q);
      const pos = new T.Vector3(k.land.x - grip.x, groundAt(k.land.x, k.land.z) - box.min.y + .002, k.land.z - grip.z);
      piece.position.copy(at[0]); piece.quaternion.copy(at[1]);
      if (L.elbow) { L.elbow.quaternion.copy(L.elbowFly); L.hand.quaternion.copy(L.handFly); }
      piece.updateMatrixWorld(true);
      return new T.Matrix4().compose(pos, q, new T.Vector3(1, 1, 1));
    }
    // Brawl damage: a knocked-off head or arm (the simulation's p.knock) becomes a copy of the part that
    // flies off the punch, tumbling, to the spot the simulation picked (k.land), bounces once and lies
    // there; the part itself is hidden on him. _carry takes it from there. If the fight is cut short (or
    // the menu comes up) everything is simply back on. (With reduced motion the simulation knocks
    // nothing off.)
    _brawlParts(s, menu) {
      this.loose = this.loose || [];
      const clock = s.clock ?? this.time;
      for (const p of s.players || []) {
        const model = this.models.get(p.id), k = p.knock;
        if (!model) continue;
        if (!k) { model.knockSeen = null; continue; }
        // (Each knock once: a part back on stays on, though the simulation clears the knock a moment later.)
        if (menu || model.knockSeen === k.part + k.at) continue;
        model.knockSeen = k.part + k.at;
        const part = k.part === 'head' ? model.head : model.arms[k.part === 'armR' ? 0 : 1];
        if (!part.visible) continue;
        model.group.updateMatrixWorld(true);
        const piece = part.clone(true); this.scene.add(piece);
        part.matrixWorld.decompose(piece.position, piece.quaternion, piece.scale);
        part.visible = false;
        const L = { piece, part, owner: p.id, key: k.part + k.at, k, axis: new T.Vector3(Math.random() - .5, .4, Math.random() - .5).normalize(), turns: k.part === 'head' ? 2 : 1 };
        if (k.part !== 'head') {
          L.elbow = piece.getObjectByName('elbow'); L.hand = L.elbow.getObjectByName('articulated-grip');
          L.elbowFly = L.elbow.quaternion.clone(); L.handFly = L.hand.quaternion.clone();
          L.elbowLie = new T.Quaternion().setFromEuler(new T.Euler(-.2, 0, 0)); L.handLie = new T.Quaternion();
        }
        L.from = new T.Matrix4().compose(piece.position.clone(), piece.quaternion.clone(), new T.Vector3(1, 1, 1));
        L.rest = this._restMatrix(L, k);
        this.loose.push(L);
      }
      for (let i = this.loose.length - 1; i >= 0; i--) {
        const L = this.loose[i], owner = (s.players || []).find(q => q.id === L.owner);
        if (!L.done && (menu || !s.scuffle || !owner || !owner.knock || owner.knock.part + owner.knock.at !== L.key)) this._reattach(L);
        if (L.done) { this.loose.splice(i, 1); continue; }
        if (owner.anim === 'pickup' || owner.anim === 'refit') continue;
        // In flight (a high arc, tumbling, the turns coming out whole as it lands), one bounce, then still.
        const u = clamp((clock - L.k.at) / L.k.fly, 0, 1), after = clock - L.k.at - L.k.fly;
        const pa = new T.Vector3(), qa = new T.Quaternion(), pb = new T.Vector3(), qb = new T.Quaternion(), sc = new T.Vector3();
        L.from.decompose(pa, qa, sc); L.rest.decompose(pb, qb, sc);
        const pos = pa.lerp(pb, u); pos.y += (L.elbow ? 1.0 : 1.3) * 4 * u * (1 - u) + (after > 0 && after < .32 ? Math.sin(PI * after / .32) * .14 : 0);
        L.piece.position.copy(pos);
        L.piece.quaternion.copy(qa.slerp(qb, smooth(u))).premultiply(new T.Quaternion().setFromAxisAngle(L.axis, (1 - (1 - u) ** 2) * PI * 2 * L.turns));
        if (L.elbow) { L.elbow.quaternion.copy(L.elbowFly).slerp(L.elbowLie, smooth(u)); L.hand.quaternion.copy(L.handFly).slerp(L.handLie, smooth(u)); }
      }
    }

    render(s, dt, options = {}) {
      if (!s) return;
      dt = clamp(Number.isFinite(dt) ? dt : .016, 0, .08); this.time += dt; this.reducedMotion = !!options.reducedMotion;
      this._applyTeams(options.teams); this._trimDugouts(options.playerSide === 'away' ? 'away' : 'home');
      const menu = !!options.menu, worldDt = menu ? dt : (s.frozen ? 0 : dt), battingSide = s.half === 'top' ? 'away' : 'home';
      this.heroGroup.visible = menu;
      const seen = new Set();
      let batPose = null;
      for (const p of s.players || []) {
        let model = this.models.get(p.id);
        if (!model) { model = this._athlete(p); this.models.set(p.id, model); this.scene.add(model.group); }
        model.group.visible = !menu; seen.add(p.id);
        if (menu) continue;
        this._dress(model, p, s, battingSide);
        this._pose(model, p, worldDt, s, s.batterId);
        if (model.lastAnim !== p.anim) { if (p.anim === 'slide' && worldDt > 0) this.burst(p.x, .3, p.z, this.reducedMotion ? 10 : 24, 'dirt'); model.lastAnim = p.anim; }
      }
      for (const [id, model] of this.models) if (!seen.has(id)) model.group.visible = false;
      this._brawlParts(s, menu);
      if (menu) for (const model of this.heroModels) this._pose(model, { ...model.hero, animAt: 0 }, dt, { clock: this.time, players: [], ball: null }, 'hero-batter');
      const batterModel = menu ? this.heroModels[0] : this.models.get(s.batterId);
      batPose = batterModel && batterModel.group.visible !== false ? batterModel.batGrip : null;
      // The bat in the batter's hands, or lying where he dropped it.
      this.bat.visible = !!batPose;
      if (batPose) { this.bat.position.copy(batPose.position); this.bat.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), batPose.direction); }
      const dropped = !menu && s.droppedBat; this.droppedBat.visible = !!dropped;
      if (dropped) { this.droppedBat.position.set(dropped.x, .05, dropped.z); this.droppedBat.rotation.set(0, dropped.heading || 0, PI / 2); }
      this._presentBall(s, menu, options, worldDt);
      this._choiceVisuals(s, menu, options, dt);
      this._drawBoard(menu ? null : s);
      for (const glow of [this.materials.homeGlow, this.materials.awayGlow]) if (glow) glow.emissiveIntensity = (options.contrast ? 2.4 : 1.8) * (menu && !this.reducedMotion ? .9 + Math.sin(this.time * 2.2) * .15 : 1);
      this._stepEffects(dt);
      this._camera(s, dt, options);
      this.renderer.render(this.scene, this.camera);
    }
    // Where the ball is drawn: in a glove, in a throwing hand, or on its flight. Every hand-off
    // (glove to hand, hand to flight, flight to glove) starts from where the ball was last drawn
    // and the difference melts away in a few frames, so the ball never jumps.
    _presentBall(s, menu, options, dt) {
      const b = s.ball || {};
      let visible = !menu && b.visible !== false, key = 'none';
      const target = (this._ballTarget || (this._ballTarget = new T.Vector3())).set(b.x || 0, b.y || 0, b.z || 0);
      if (menu) { visible = true; target.copy(this._handWorld(this.heroModels[3], 'glove')); key = 'menu'; }
      else if (visible && b.holder) {
        const model = this.models.get(b.holder), p = s.players.find(q => q.id === b.holder);
        // A pitcher or fielder winding up has the ball in his throwing hand.
        const winding = p && ['throw', 'toss', 'pitch'].includes(p.anim) && (s.clock - p.animAt) > .12;
        const hand = b.hand === 'hand' || winding ? 'hand' : 'glove';
        if (model) target.copy(this._handWorld(model, hand));
        key = 'held:' + b.holder + ':' + hand;
      } else if (visible) key = 'flight:' + (b.flight ? b.flight.t0 : 'none');
      if (!this._ballOffset) this._ballOffset = new T.Vector3();
      if (key !== this._ballKey) {
        const jump = this._ballShown && this._ballWasVisible && visible ? this._ballShown.clone().sub(target) : null;
        this._ballOffset.copy(jump && jump.length() < 1.6 ? jump : new T.Vector3());
        this._ballKey = key;
      }
      if (dt > 0) this._ballOffset.multiplyScalar(Math.exp(-dt * 16));
      this.ball.position.copy(target).add(this._ballOffset);
      this._ballShown = this.ball.position.clone(); this._ballWasVisible = visible;
      this.ball.visible = visible; this.ballShadow.visible = visible && !b.holder && this.ball.position.y > .15;
      this.ballShadow.position.set(this.ball.position.x, .02, this.ball.position.z); this.ballShadow.scale.setScalar(clamp(1.3 - this.ball.position.y * .04, .4, 1.3));
      // The pitch glows red in flight and green in the swing window; otherwise a soft white halo.
      const charge = s.charge, inFlight = !b.holder && b.flight && !b.flight.done;
      const color = charge && charge.flight ? (charge.inZone ? 0x62ffa3 : 0xff5a67) : 0xffffff;
      this.ballGlow.material.color.setHex(color);
      this.ballGlow.visible = visible && (inFlight || !!charge || options.contrast);
      this.ballGlow.position.copy(this.ball.position);
      this.ballGlow.scale.setScalar((options.contrast ? 1.5 : 1) * (charge ? (charge.inZone ? 1.25 : .95) : .85));
      if (visible && inFlight && !this.reducedMotion && (this._trail = (this._trail || 0) - 1) <= 0) { this._trail = 2; this.burst(this.ball.position.x, this.ball.position.y, this.ball.position.z, 1, 'trail', color); }
    }
    _choiceVisuals(s, menu, options, dt) {
      const phase = s.phase, focus = options.focus || {};
      // Batting: the strike zone and the called pitch's spot.
      const batting = !menu && (phase === 'atbat' || phase === 'swing' || s.cam?.mode === 'batting' && s.pitch && !s.ball.holder && s.ball.flight && !s.ball.flight.done);
      this.zoneFrame.visible = batting || (!menu && phase === 'pitchcall');
      const target = s.pitch?.target, tierColor = { favorable: 0x62ffa3, neutral: 0xffd23f, difficult: 0xff5a67 }[s.pitch?.profile?.tier] || 0xffffff;
      this.targetRing.visible = !menu && phase === 'atbat' && !!target && options.showTarget !== false;
      if (this.targetRing.visible) { this.targetRing.position.set(target.x, target.y, .02); this.targetRing.material.color.setHex(tierColor); const pulse = this.reducedMotion ? 1 : 1 + Math.sin(this.time * 5) * .08; this.targetRing.scale.setScalar(pulse); }
      // Pitching: five coloured locations at the plate (green Favorable, yellow Neutral, red Risky), the
      // scanned one bright and outlined.
      const pitching = !menu && phase === 'pitchcall' && s.grid;
      this.zoneBacking.visible = !!pitching;
      for (const z of this.zonePanels) {
        const cell = pitching && s.grid.find(c => c.zone === z.zone), on = cell && focus.kind === 'zone' && focus.value === cell.zoneIndex;
        z.panel.visible = z.edge.visible = !!cell;
        if (!cell) continue;
        z.panel.material.color.setHex(cell.risk ? 0xff5a67 : cell.edge ? 0x62ffa3 : 0xffd23f);
        z.panel.material.opacity = on ? .95 : focus.kind === 'zone' && focus.value !== undefined ? .45 : .62;
        z.edgeMaterial.opacity = on ? (this.reducedMotion ? 1 : .8 + Math.sin(this.time * 6) * .2) : 0;
      }
      // Steal highlighted: a ring and a light on the runner it would send, and the bag he would go for lit.
      const stealTo = !menu && phase === 'atbat' && focus.kind === 'steal' ? focus.value : null;
      const thief = stealTo && s.players.find(p => p.id === s.bases[stealTo === 'second' ? 'first' : 'second']), thiefModel = thief && this.models.get(thief.id);
      this.runnerRing.visible = this.runnerRing.userData.beam.visible = !!thiefModel;
      if (thiefModel) { const at = thiefModel.group.position, k = this.reducedMotion ? 1 : 1 + Math.sin(this.time * 6) * .08; this.runnerRing.position.set(at.x, .06, at.z); this.runnerRing.scale.setScalar(k); this.runnerRing.userData.beam.position.set(at.x, 2.1, at.z); }
      // Throwing: rings on every base you can throw to; the arrow swings to the scanned one.
      const info = !menu && phase === 'throw' ? s.throwInfo : null;
      for (const [base, ring] of Object.entries(this.baseRings)) {
        const option = info && info.options.find(o => o.value === base), on = option && focus.kind === 'throw' && focus.value === base;
        ring.visible = ring.userData.beam.visible = !!option || base === stealTo;
        if (!option && base === stealTo) { ring.material.color.setHex(0x3de7ff); ring.material.opacity = .9; ring.scale.setScalar(1); ring.userData.beam.material.color.setHex(0x3de7ff); ring.userData.beam.material.opacity = .26; }
        if (option) { ring.material.color.setHex(on ? 0xffd23f : 0x3de7ff); ring.material.opacity = on ? 1 : .55; ring.scale.setScalar(on && !this.reducedMotion ? 1.15 + Math.sin(this.time * 6) * .08 : 1); ring.userData.beam.material.color.setHex(on ? 0xffd23f : 0x3de7ff); ring.userData.beam.material.opacity = on ? .38 : .14; }
      }
      const fielder = info && s.players.find(p => p.id === info.fielderId);
      const aimOption = info && focus.kind === 'throw' && info.options.find(o => o.value === focus.value);
      this.aim.visible = this.aimArc.visible = !!(fielder && aimOption);
      if (this.aim.visible) {
        const to = aimOption.value === 'hold' ? s.players.find(p => p.id === aimOption.coverId) : BASES[aimOption.value];
        const yaw = Math.atan2(to.x - fielder.x, to.z - fielder.z);
        let diff = yaw - this.aimYaw; diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        this.aimYaw += this.reducedMotion ? diff : diff * (1 - Math.exp(-dt * 9));
        const dist = Math.hypot(to.x - fielder.x, to.z - fielder.z), len = clamp(dist * .45, 2.5, 9);
        this.aim.position.set(fielder.x, .08, fielder.z); this.aim.rotation.y = this.aimYaw;
        this.aimShaft.scale.set(.45, len, 1); this.aimShaft.position.set(0, 0, len / 2 + .7); this.aimHead.position.set(0, .001, len + .7);
        this.aimMaterial.color.setHex(aimOption.value === 'hold' ? 0x9fb4c6 : 0xffd23f);
        const arr = this.aimArc.geometry.attributes.position.array, h = Math.min(6, dist * .12);
        for (let i = 0; i <= 32; i++) { const t = i / 32; arr[i * 3] = mix(fielder.x, to.x, t); arr[i * 3 + 1] = 1.6 + Math.sin(t * PI) * h - t * .4; arr[i * 3 + 2] = mix(fielder.z, to.z, t); }
        this.aimArc.geometry.attributes.position.needsUpdate = true; this.aimArc.geometry.computeBoundingSphere(); this.aimArc.computeLineDistances();
      }
    }
    projectWorld(point) {
      const v = this._v.set(point.x || 0, Number.isFinite(point.y) ? point.y : 0, point.z || 0).project(this.camera);
      return { x: (v.x * .5 + .5) * this.width, y: (-.5 * v.y + .5) * this.height, visible: v.z > -1 && v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05 };
    }
    projectPlayer(id, height = 2.5) { const m = this.models.get(id); if (!m || !m.group.visible) return { x: 0, y: 0, visible: false }; return this.projectWorld({ x: m.group.position.x, y: height, z: m.group.position.z }); }
    resize() {
      this.width = Math.max(1, this.container.clientWidth || window.innerWidth); this.height = Math.max(1, this.container.clientHeight || window.innerHeight);
      this.renderer.setPixelRatio(this.graphics.pixelRatio(Math.min(window.devicePixelRatio || 1, 1.65), this.width, this.height));
      this.graphics.shadows(this.renderer, this.scene, true);
      if (this.crowd) for (const mesh of this.crowd.meshes) mesh.count = this.graphics.isLightweight() ? Math.min(this.crowd.spots, 2600) : this.crowd.spots;
      this.renderer.setSize(this.width, this.height); this.camera.aspect = this.width / this.height; this.camera.updateProjectionMatrix();
    }
    dispose() {
      this.stopGraphics?.();
      this.scene.traverse(object => { if (object.geometry) object.geometry.dispose(); const materials = Array.isArray(object.material) ? object.material : [object.material]; for (const material of materials) if (material) { if (material.map) material.map.dispose(); material.dispose(); } });
      this.renderer.dispose(); this.renderer.domElement.remove();
    }
  }
  BaseballRenderer.edgeRadius = edgeRadius;
  BaseballRenderer.ZONE_REGIONS = ZONE_REGIONS;
  window.BaseballRenderer = BaseballRenderer;
})();
