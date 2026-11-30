/* ROBOTBASEBALL — modular baseball robots. The body is Robot Football's plate-and-joint robot;
 * the head carries a cap or a batting helmet, the left hand a glove, the catcher and the
 * umpires their gear. Geometry is shared; only functional joints animate. */
(function () {
  'use strict';
  const T = window.THREE, PI = Math.PI;
  const geometryCache = new Map();

  // The bevels catch stadium lighting without textures or external model downloads.
  function plate(w, h, d, corner = .055) {
    const key = [w, h, d, corner].join('/');
    if (geometryCache.has(key)) return geometryCache.get(key);
    const b = Math.min(w, h, d) * .13, x = w / 2 - b, y = h / 2 - b;
    const c = Math.min(corner, x * .65, y * .65), s = new T.Shape();
    s.moveTo(-x + c, -y); s.lineTo(x - c, -y); s.lineTo(x, -y + c); s.lineTo(x, y - c);
    s.lineTo(x - c, y); s.lineTo(-x + c, y); s.lineTo(-x, y - c); s.lineTo(-x, -y + c); s.closePath();
    const g = new T.ExtrudeGeometry(s, { depth: d - b * 2, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 1, steps: 1, curveSegments: 1 });
    g.translate(0, 0, -d / 2 + b); geometryCache.set(key, g); return g;
  }
  function profile(points, d, bevel = .02) {
    const key = JSON.stringify([points, d, bevel]);
    if (geometryCache.has(key)) return geometryCache.get(key);
    const s = new T.Shape(); points.forEach((p, i) => i ? s.lineTo(p[0], p[1]) : s.moveTo(p[0], p[1])); s.closePath();
    const g = new T.ExtrudeGeometry(s, { depth: d - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, steps: 1, curveSegments: 1 });
    g.translate(0, 0, -d / 2 + bevel); geometryCache.set(key, g); return g;
  }
  function cached(key, make) { if (!geometryCache.has(key)) geometryCache.set(key, make()); return geometryCache.get(key); }

  function initialize(renderer) {
    const m = renderer.materials;
    if (m.robotGraphite) return;
    m.robotGraphite = new T.MeshStandardMaterial({ color: 0x192532, metalness: .54, roughness: .44 });
    m.robotTitanium = new T.MeshStandardMaterial({ color: 0x94aab6, metalness: .78, roughness: .29 });
    m.robotSole = new T.MeshStandardMaterial({ color: 0x090e16, metalness: .05, roughness: .87 });
    m.robotPorcelain = new T.MeshStandardMaterial({ color: 0xdce6e8, metalness: .34, roughness: .36 });
    m.robotVisor = new T.MeshStandardMaterial({ color: 0x061722, metalness: .65, roughness: .13 });
    m.leather = new T.MeshStandardMaterial({ color: 0x7a4422, metalness: .05, roughness: .7 });
    m.leatherDark = new T.MeshStandardMaterial({ color: 0x40220f, metalness: .05, roughness: .75 });
    m.robotGlow = new T.MeshStandardMaterial({ color: 0xa9eeff, emissive: 0x39b9e3, emissiveIntensity: 1.8, metalness: .25, roughness: .24 });
    // Visors, ear hubs and joint lights glow in each team's accent colour.
    m.homeGlow = m.robotGlow.clone(); m.awayGlow = m.robotGlow.clone(); m.umpGlow = m.robotGlow.clone();
    m.umpGlow.color.setHex(0xffc76b); m.umpGlow.emissive.setHex(0xff9a3c);
    m.umpPrimary = new T.MeshStandardMaterial({ color: 0x1d2a3b, metalness: .45, roughness: .42 });
    m.umpAccent = new T.MeshStandardMaterial({ color: 0x8fb6dd, metalness: .3, roughness: .4 });
    for (const name of ['homePrimary', 'homeAccent', 'awayPrimary', 'awayAccent']) { m[name].metalness = .38; m[name].roughness = .36; }
  }

  function create(renderer, p) {
    initialize(renderer);
    const m = renderer.materials, ump = p.team === 'ump', home = p.team === 'home';
    const primary = ump ? m.umpPrimary : home ? m.homePrimary : m.awayPrimary;
    const accent = ump ? m.umpAccent : home ? m.homeAccent : m.awayAccent;
    const armor = primary, secondary = ump ? m.robotGraphite : m.robotPorcelain, glow = ump ? m.umpGlow : home ? m.homeGlow : m.awayGlow;
    const group = new T.Group(), body = new T.Group(), upper = new T.Group(), torso = new T.Group();
    group.name = 'baseball-robot'; body.name = 'robot-body'; upper.name = 'upper-body-pivot';
    group.add(body); body.add(upper); upper.position.y = 1.1; upper.add(torso); torso.position.y = -1.1;
    const add = (g, mat, parent, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) => renderer.mesh(g, mat, parent, x, y, z, sx, sy, sz, true);
    const panel = (parent, mat, w, h, d, x, y, z, c = .04) => add(plate(w, h, d, c), mat, parent, x, y, z);
    const rodGeometry = cached('rod', () => new T.CylinderGeometry(1, 1, 1, 8));
    const rod = (parent, mat, r, h, x, y, z, axis) => { const mesh = add(rodGeometry, mat, parent, x, y, z, r, h, r); if (axis === 'x') mesh.rotation.z = PI / 2; if (axis === 'z') mesh.rotation.x = PI / 2; return mesh; };

    // Hips and chest: separate plates float over a graphite frame.
    panel(body, m.robotGraphite, .43, .24, .31, 0, 1.045, 0);
    panel(body, ump ? m.robotGraphite : primary, .39, .145, .29, 0, 1.055, .015);
    panel(body, m.robotTitanium, .44, .043, .305, 0, 1.135, 0, .015);
    panel(body, accent, .105, .046, .023, 0, 1.133, .169, .008);
    panel(torso, m.robotGraphite, .435, .41, .28, 0, 1.34, 0);
    const chest = profile([[-.205, -.25], [.205, -.25], [.3, .08], [.255, .235], [-.255, .235], [-.3, .08]], .345, .022);
    add(chest, armor, torso, 0, 1.425, 0);
    // The jersey number on chest and back keeps every robot readable at game distance.
    const numberMat = new T.MeshStandardMaterial({ map: renderer._numberTexture(p.number, p.team), transparent: true, roughness: .6, depthWrite: false });
    if (!ump) {
      panel(torso, secondary, .44, .355, .035, 0, 1.407, .194, .038);
      add(renderer.geometries.plane, numberMat, torso, 0, 1.412, .218, .43, .37, 1);
      panel(torso, secondary, .43, .355, .032, 0, 1.42, -.194, .032);
      const back = add(renderer.geometries.plane, numberMat, torso, 0, 1.423, -.215, .42, .37, 1); back.rotation.y = PI;
    } else {
      // The umpire bot's powder-blue chest panel and a dark protector plate.
      panel(torso, m.umpAccent, .44, .355, .035, 0, 1.407, .194, .038);
      panel(torso, m.robotGraphite, .36, .4, .05, 0, 1.38, .23, .05);
      for (let n = 0; n < 4; n++) panel(torso, m.robotTitanium, .3, .02, .02, 0, 1.24 + n * .085, .262, .006);
    }
    for (const side of [-1, 1]) {
      const collar = panel(torso, accent, .19, .043, .052, side * .151, 1.65, .169, .01); collar.rotation.z = side * .13;
      const rail = panel(torso, primary, .043, .275, .06, side * .253, 1.421, .164, .012); rail.rotation.z = -side * .13;
      for (let n = 0; n < 3; n++) panel(torso, m.robotTitanium, .075, .025, .033, side * .22, 1.24 + n * .047, -.164, .004);
      panel(torso, m.robotGraphite, .083, .15, .062, side * .23, 1.25, .08, .018);
    }
    rod(torso, m.robotTitanium, .078, .14, 0, 1.73, 0);
    rod(torso, m.robotGraphite, .105, .055, 0, 1.722, 0);

    // The head: a rounded robot skull with a glowing visor, then a cap or helmet on top.
    const head = new T.Group(); head.name = 'robot-head'; head.position.set(0, 1.905, 0); torso.add(head);
    const skull = profile([[-.17, -.12], [-.18, .05], [-.12, .15], [.12, .15], [.18, .05], [.17, -.12], [.11, -.16], [-.11, -.16]], .34, .03);
    add(skull, m.robotGraphite, head, 0, 0, 0);
    panel(head, m.robotVisor, .3, .085, .04, 0, .0, .17, .018);
    const glowLine = profile([[-.12, .007], [-.025, -.007], [.025, -.007], [.12, .007], [.112, .02], [.025, .006], [-.025, .006], [-.112, .02]], .01, .002);
    add(glowLine, glow, head, 0, -.004, .19);
    panel(head, m.robotTitanium, .16, .05, .05, 0, -.11, .14, .015);
    for (const side of [-1, 1]) { rod(head, m.robotTitanium, .055, .045, side * .19, -.01, -.01, 'x'); rod(head, accent, .03, .05, side * .195, -.01, -.01, 'x'); }

    // Cap: a dome crown, a front panel and a stiff brim.
    const cap = new T.Group(); cap.name = 'cap'; head.add(cap);
    const dome = cached('cap-dome', () => new T.SphereGeometry(.205, 16, 8, 0, PI * 2, 0, PI / 2));
    add(dome, primary, cap, 0, .075, -.005, 1, .82, 1.06);
    add(cached('cap-brim', () => { const s = new T.Shape(); s.absellipse(0, 0, .17, .15, 0, PI, false, 0); return new T.ExtrudeGeometry(s, { depth: .014, bevelEnabled: false }); }), ump ? m.robotGraphite : accent, cap, 0, .085, .17, 1, 1, 1).rotation.set(PI / 2 - .12, 0, 0);
    rod(cap, accent, .024, .02, 0, .245, -.005);
    if (!ump) panel(cap, accent, .09, .07, .02, 0, .13, .195, .008);
    // Batting helmet: glossy shell with one ear flap on the side facing the pitcher.
    const helmet = new T.Group(); helmet.name = 'batting-helmet'; helmet.visible = false; head.add(helmet);
    add(cached('helmet-shell', () => new T.SphereGeometry(.222, 16, 10, 0, PI * 2, 0, PI * .58)), primary, helmet, 0, .055, -.01, 1, .9, 1.08);
    add(cached('helmet-brim', () => { const s = new T.Shape(); s.absellipse(0, 0, .16, .07, 0, PI, false, 0); return new T.ExtrudeGeometry(s, { depth: .012, bevelEnabled: false }); }), primary, helmet, 0, .07, .2, 1, 1, 1).rotation.set(PI / 2 - .1, 0, 0);
    panel(helmet, primary, .05, .17, .2, .2, -.06, .0, .02);
    panel(helmet, accent, .06, .03, .2, .2, .03, .0, .01);
    // Catcher's and umpire's mask: a cage over the visor.
    const mask = new T.Group(); mask.name = 'mask'; mask.visible = ump; head.add(mask);
    for (const yy of [.06, -.02, -.1]) { const pts = [[-.17, yy, .08], [-.13, yy, .22], [0, yy, .25], [.13, yy, .22], [.17, yy, .08]].map(q => new T.Vector3(...q)); add(new T.TubeGeometry(new T.CatmullRomCurve3(pts), 12, .011, 5, false), m.robotTitanium, mask); }
    for (const x of [-.07, .07]) panel(mask, m.robotTitanium, .016, .2, .016, x, -.02, .245, .004);
    panel(mask, m.robotGraphite, .3, .05, .06, 0, .1, .2, .015);
    // Catcher's chest protector.
    const gear = new T.Group(); gear.name = 'catcher-gear'; gear.visible = false; torso.add(gear);
    panel(gear, accent, .42, .44, .06, 0, 1.36, .245, .06);
    for (let n = 0; n < 4; n++) panel(gear, primary, .36, .028, .02, 0, 1.22 + n * .09, .28, .006);

    const arms = [], legs = [];
    for (const side of [-1, 1]) {
      const arm = new T.Group(); arm.name = side < 0 ? 'right-shoulder' : 'left-shoulder'; arm.position.set(side * .39, 1.55, 0); torso.add(arm); arms.push(arm);
      arm.userData.upperLength = .34; arm.userData.lowerLength = .325;
      rod(arm, m.robotGraphite, .113, .155, 0, -.028, 0, 'x');
      rod(arm, m.robotTitanium, .064, .17, side * .031, -.039, 0, 'x');
      const pad = panel(arm, armor, .25, .17, .3, side * .022, .0, -.012, .06); pad.rotation.z = side * .11;
      panel(arm, accent, .23, .035, .29, side * .025, .045, -.007, .012);
      panel(arm, glow, .14, .012, .02, side * .03, .075, .14, .004);
      panel(arm, m.robotGraphite, .115, .22, .127, 0, -.204, 0, .025);
      panel(arm, secondary, .151, .173, .137, 0, -.184, .028, .03);
      rod(arm, m.robotGraphite, .075, .171, 0, -.34, 0, 'x');
      rod(arm, m.robotTitanium, .045, .178, 0, -.34, 0, 'x');
      rod(arm, accent, .026, .181, 0, -.34, 0, 'x');
      const lower = new T.Group(); lower.name = 'elbow'; lower.position.y = -.34; lower.rotation.x = -.4; arm.add(lower); arm.userData.lower = lower;
      panel(lower, m.robotGraphite, .105, .265, .101, 0, -.139, -.007, .022);
      const forearm = profile([[-.068, .098], [.068, .098], [.052, -.104], [-.052, -.104]], .134, .012);
      add(forearm, armor, lower, 0, -.127, .021);
      panel(lower, accent, .095, .032, .148, 0, -.066, .02, .01);
      rod(lower, m.robotTitanium, .047, .044, 0, -.277, 0);
      panel(lower, m.robotGraphite, .122, .043, .111, 0, -.293, 0, .013);
      // Wrist origin is the IK endpoint. Palm faces +Z and digits curl toward +Z.
      const hand = new T.Group(); hand.name = 'articulated-grip'; hand.position.set(0, -.325, 0); lower.add(hand); arm.userData.hand = hand;
      panel(hand, m.robotGraphite, .127, .111, .083, 0, -.012, .003, .025);
      panel(hand, secondary, .109, .069, .024, 0, .002, -.039, .02);
      const fingers = [];
      for (let n = 0; n < 3; n++) {
        const finger = new T.Group(); finger.position.set((n - 1) * .04, -.062, .008); hand.add(finger); fingers.push(finger);
        panel(finger, m.robotGraphite, .032, .063, .036, 0, -.022, .004, .009);
        // Its tip on a joint of its own, so the hand can close into a fist (unbent it sits as it always has).
        const tip = new T.Group(); tip.position.set(0, -.047, .004); finger.add(tip); finger.userData.tip = tip;
        panel(tip, m.robotGraphite, .03, .038, .035, 0, -.013, .016, .009);
      }
      const thumb = new T.Group(); thumb.position.set(-side * .068, .002, .021); thumb.rotation.z = -side * .48; hand.add(thumb);
      panel(thumb, m.robotGraphite, .039, .079, .041, 0, -.025, .009, .01);
      hand.userData.fingers = fingers; hand.userData.thumb = thumb; hand.userData.side = side;
      // The glove: a brown leather mitt on the left hand, palm forward.
      if (side > 0) {
        const glove = new T.Group(); glove.name = 'glove'; hand.add(glove); arm.userData.glove = glove;
        panel(glove, m.leather, .2, .2, .07, 0, -.07, .04, .05);
        for (let n = 0; n < 4; n++) panel(glove, m.leather, .045, .14, .06, -.065 + n * .044, -.2, .05, .02);
        panel(glove, m.leatherDark, .07, .11, .05, -.12, -.05, .07, .02);
        panel(glove, m.leatherDark, .17, .03, .075, 0, -.11, .085, .01);
      }
      const leg = new T.Group(); leg.name = side < 0 ? 'right-hip' : 'left-hip'; leg.position.set(side * .158, 1.04, 0); body.add(leg); legs.push(leg);
      rod(leg, m.robotGraphite, .1, .215, 0, -.031, 0, 'x');
      panel(leg, m.robotGraphite, .176, .342, .192, 0, -.202, -.016, .033);
      const thigh = profile([[-.107, .144], [.107, .144], [.085, -.139], [-.085, -.139]], .254, .018);
      add(thigh, ump ? m.robotGraphite : secondary, leg, 0, -.22, .027);
      panel(leg, primary, .052, .279, .2, side * .109, -.211, .008, .013);
      panel(leg, accent, .019, .224, .115, side * .141, -.203, .013, .006);
      rod(leg, m.robotTitanium, .047, .242, 0, -.433, 0, 'x');
      const calf = new T.Group(); calf.name = 'knee'; calf.position.y = -.44; leg.add(calf); leg.userData.calf = calf;
      panel(calf, m.robotGraphite, .153, .367, .142, 0, -.189, -.02, .025);
      panel(calf, armor, .19, .14, .125, 0, -.014, .093, .039);
      panel(calf, accent, .116, .025, .02, 0, -.005, .165, .008);
      panel(calf, glow, .05, .018, .012, 0, -.06, .168, .004);
      const shin = profile([[-.066, .124], [.066, .124], [.047, -.125], [-.047, -.125]], .09, .013);
      add(shin, armor, calf, 0, -.219, .074);
      rod(calf, m.robotGraphite, .064, .195, 0, -.397, 0, 'x');
      rod(calf, m.robotTitanium, .04, .201, 0, -.397, 0, 'x');
      // The foot hinges at the ankle, so it can stay flat on the ground through stances and strides.
      const foot = new T.Group(); foot.name = 'ankle'; foot.position.y = -.397; calf.add(foot); calf.userData.foot = foot;
      panel(foot, m.robotSole, .254, .142, .38, 0, -.088, .077, .043);
      panel(foot, primary, .229, .102, .237, 0, -.051, .115, .028);
      panel(foot, accent, .252, .025, .374, 0, -.152, .077, .008);
      // Shin guards for the catcher.
      const guard = panel(calf, accent, .2, .36, .07, 0, -.2, .13, .05); guard.visible = false; guard.name = 'shin-guard';
      calf.userData.guard = guard;
    }
    renderer._batchRigid(body, new Set([cap, helmet, mask, gear, ...arms.map(a => a.userData.glove).filter(Boolean), ...legs.map(l => l.userData.calf.userData.guard)]));
    const shadow = new T.Mesh(cached('shadow-plane', () => new T.PlaneGeometry(1.7, 1.7)), renderer.shadowMaterial); shadow.rotation.x = -PI / 2; shadow.position.y = .014; group.add(shadow);
    const model = { group, body, torso: upper, head, arms, legs, shadow, cap, helmet, mask, gear, guards: legs.map(l => l.userData.calf.userData.guard), glove: arms[1].userData.glove,
      number: p.number, team: p.team, numberMaterial: numberMat, lastX: p.x || 0, lastZ: p.z || 0, velocity: 0, stride: (p.number || 1) * .73, heading: p.heading || 0, look: 'cap' };
    group.position.set(p.x || 0, 0, p.z || 0); group.rotation.y = p.heading || 0;
    return model;
  }
  // Swap what a robot wears for its job right now: batting helmet, catcher's gear, glove.
  // Looks: 'cap' (fielder), 'catcher', 'helmet' (batter or runner), 'bench' (cap, no glove).
  function dress(model, look) {
    if (model.look === look) return;
    model.look = look;
    const ump = model.team === 'ump', catcher = look === 'catcher';
    model.cap.visible = ump || look !== 'helmet';
    model.helmet.visible = !ump && look === 'helmet';
    model.mask.visible = ump || catcher;
    model.gear.visible = !ump && catcher;
    for (const guard of model.guards) guard.visible = !ump && catcher;
    if (model.glove) model.glove.visible = !ump && (look === 'cap' || catcher);
  }
  window.BaseballRobotFactory = { create, dress };
})();
