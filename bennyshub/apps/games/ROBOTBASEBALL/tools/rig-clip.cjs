/**
 * Robot Baseball — self-clipping check for the robot rig (dev only, Node).
 * Measures how far each limb (and the bat) sinks into the robot's own body: hands, forearms and
 * upper arms against the chest, head and hips; the bat against all of those and the thighs. The
 * body parts are boxes and spheres sized from robots.js; limbs are capsules along the bones.
 * clearance() returns the smallest gap in metres per pair (negative = sunk into the body).
 */
'use strict';

// Sizes from robots.js (each in the frame of the group that carries it).
const PARTS = Object.freeze({
  chest: { center: [0, 1.42, 0], half: [.27, .25, .21] },   // inner torso group: core + chest armour + plates
  hips: { center: [0, 1.06, 0], half: [.22, .13, .16] },    // body group: hip frame and plates
  head: { center: [0, .04, -.01], radius: .21 }              // head group: skull and helmet
});
const R = Object.freeze({ hand: .075, forearm: .06, upper: .07, bat: .045, thigh: .1 });
// The chest as built (robots.js, inner torso frame): the six-sided armour shell extruded front to
// back (outline grown by its bevel), the number plate on its front and the core under it.
const HEX = [[-.205, -.25], [.205, -.25], [.3, .08], [.255, .235], [-.255, .235], [-.3, .08]].map(([x, y]) => [x, y + 1.425]);
const box = (q, c, h) => { const d = [Math.abs(q.x - c[0]) - h[0], Math.abs(q.y - c[1]) - h[1], Math.abs(q.z - c[2]) - h[2]]; const o = Math.hypot(Math.max(d[0], 0), Math.max(d[1], 0), Math.max(d[2], 0)); return o > 0 ? o : Math.max(...d); };
function chestGap(q) {
  let hex = -Infinity;
  for (let i = 0; i < 6; i++) { const [ax, ay] = HEX[i], [bx, by] = HEX[(i + 1) % 6], len = Math.hypot(bx - ax, by - ay); hex = Math.max(hex, ((q.x - ax) * (by - ay) - (q.y - ay) * (bx - ax)) / len); }
  hex -= .022;
  const dz = Math.abs(q.z) - .1725, armour = hex > 0 || dz > 0 ? Math.hypot(Math.max(hex, 0), Math.max(dz, 0)) : Math.max(hex, dz);
  return Math.min(armour, box(q, [0, 1.407, .194], [.22, .1775, .0175]), box(q, [0, 1.42, -.194], [.215, .1775, .016]), box(q, [0, 1.34, 0], [.2175, .205, .14]));
}

function make(T) {
  const v = () => new T.Vector3();
  // Signed distance from a world point to a box in a group's frame (negative inside).
  function boxGap(group, part, world) {
    const q = group.worldToLocal(world.clone());
    const d = [q.x - part.center[0], q.y - part.center[1], q.z - part.center[2]].map((n, i) => Math.abs(n) - part.half[i]);
    const out = Math.hypot(Math.max(d[0], 0), Math.max(d[1], 0), Math.max(d[2], 0));
    return out > 0 ? out : Math.max(d[0], d[1], d[2]);
  }
  function sphereGap(group, part, world) { const c = group.localToWorld(new T.Vector3(...part.center)); return world.distanceTo(c) - part.radius; }
  // A capsule (a, b, radius) against a body part: the closest of n samples along its axis.
  function capsule(a, b, radius, gapAt, from = 0, n = 14) {
    let best = Infinity;
    for (let i = 0; i <= n; i++) { const t = from + (1 - from) * i / n, p = a.clone().lerp(b, t); best = Math.min(best, gapAt(p) - radius); }
    return best;
  }
  return {
    PARTS, R,
    // Every limb-against-body gap for one posed robot model (and the bat when he holds it).
    clearance(model) {
      model.group.updateMatrixWorld(true);
      const torso = model.arms[0].parent, body = model.body, head = model.head;
      const chest = w => chestGap(torso.worldToLocal(w.clone())), hips = w => boxGap(body, PARTS.hips, w), skull = w => sphereGap(head, PARTS.head, w);
      const out = {};
      const put = (k, g) => { if (!(k in out) || g < out[k]) out[k] = g; };
      model.arms.forEach((arm, i) => {
        const side = i ? 'L' : 'R', shoulder = arm.getWorldPosition(v()), elbow = arm.userData.lower.getWorldPosition(v()), wrist = arm.userData.hand.getWorldPosition(v());
        const hand = arm.userData.hand.localToWorld(new T.Vector3(0, -.05, .01));
        put('hand' + side + '/chest', chest(hand) - R.hand); put('hand' + side + '/head', skull(hand) - R.hand); put('hand' + side + '/hips', hips(hand) - R.hand);
        put('forearm' + side + '/chest', capsule(elbow, wrist, R.forearm, chest)); put('forearm' + side + '/head', capsule(elbow, wrist, R.forearm, skull)); put('forearm' + side + '/hips', capsule(elbow, wrist, R.forearm, hips));
        // The upper arm starts at the shoulder joint outside the chest; only its outer part can sink in.
        put('upper' + side + '/chest', capsule(shoulder, elbow, R.upper, chest, .45)); put('upper' + side + '/head', capsule(shoulder, elbow, R.upper, skull));
      });
      // Forearms never pass through each other (two hands on a bat sit side by side, not inside).
      const fa = model.arms.map(arm => [arm.userData.lower.getWorldPosition(v()), arm.userData.hand.getWorldPosition(v())]);
      let cross = Infinity;
      // (Near the wrists two hands on one handle are meant to be close.)
      for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) { if (i > 6 && j > 6) continue; cross = Math.min(cross, fa[0][0].clone().lerp(fa[0][1], i / 10).distanceTo(fa[1][0].clone().lerp(fa[1][1], j / 10)) - 2 * R.forearm); }
      put('forearms', cross);
      if (model.batGrip) {
        const g = model.batGrip, knob = g.position.clone(), tip = g.position.clone().addScaledVector(g.direction, .89);
        // The handle is in his hands; the bat from just above the top hand to the tip must stay clear.
        put('bat/chest', capsule(knob, tip, R.bat, chest, .28)); put('bat/head', capsule(knob, tip, R.bat, skull, .2)); put('bat/hips', capsule(knob, tip, R.bat, hips, .28));
        model.legs.forEach((leg, i) => { const hip = leg.getWorldPosition(v()), knee = leg.userData.calf.getWorldPosition(v()); put('bat/thigh' + (i ? 'L' : 'R'), capsule(knob, tip, R.bat, w => { const ab = knee.clone().sub(hip), t = Math.max(0, Math.min(1, w.clone().sub(hip).dot(ab) / ab.lengthSq())); return w.distanceTo(hip.clone().addScaledVector(ab, t)) - R.thigh; }, .28)); });
      }
      return out;
    }
  };
}
module.exports = { make, chestGap };
