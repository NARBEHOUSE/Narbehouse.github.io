/**
 * Robot Baseball — every animation's limbs against the robot's own body (dev only, Node).
 * Poses one robot on flat ground through each animation's timeline (moving him for the running
 * ones) and reports the worst limb-to-body gap per animation (tools/rig-clip.cjs; negative = a limb
 * sinking into him). The batter has his own sweep: tools/batter-clip.cjs.
 *
 *   node tools/pose-clip.cjs [anim ...]
 */
'use strict';
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const NR = require(path.join(__dirname, '..', '..', 'NARBEKART', 'tools', 'node_render.cjs'));
const GAME = path.join(__dirname, '..');
const g = globalThis;
g.window = g; g.self = g; g.devicePixelRatio = 1; g.innerWidth = 640; g.innerHeight = 360; g.addEventListener = () => {}; g.removeEventListener = () => {};
g.document = { createElement: t => (t === 'canvas' ? new NR.MiniCanvas() : { style: {}, appendChild() {}, setAttribute() {}, addEventListener() {} }), getElementById: () => null, addEventListener() {}, body: { appendChild() {} } };
g.THREE = require(path.join(GAME, 'js/three.min.js'));
class FakeGL { constructor() { this.domElement = { setAttribute() {}, remove() {} }; this.shadowMap = { enabled: false }; this.capabilities = { getMaxAnisotropy: () => 8 }; } setPixelRatio() {} setSize() {} render() {} dispose() {} }
g.THREE.WebGLRenderer = FakeGL;
g.NarbeGraphics = { openGame: () => ({ rendererOptions: o => o, pixelRatio: () => 1, isLightweight: () => true, shadows() {}, subscribe() { return () => {}; } }) };
const warn = console.warn; console.warn = () => {};
for (const f of ['simulation', 'robots', 'renderer']) vm.runInThisContext(fs.readFileSync(path.join(GAME, 'js', f + '.js'), 'utf8'), { filename: f + '.js' });
console.warn = warn;
const T = THREE, clip = require('./rig-clip.cjs').make(T);
const r = new window.BaseballRenderer({ clientWidth: 640, clientHeight: 360, appendChild() {} });

// [animation, seconds, speed (m/s) he moves at, who, extra] (extra 'ball': the tag with the ball in his
// glove, going down to a shoe half a metre in front of him)
const ANIMS = [
  ['idle', 1.5, 0], ['ready', 1.5, 0], ['set', 1.5, 0, 'P'], ['squat', 1.5, 0, 'C'], ['crouch', 1.5, 0, 'U'], ['field', 1.2, 0], ['gather', 1.2, 0],
  ['catch', 1.2, 0], ['catch-high', 1.2, 0], ['stretch', 1.2, 0], ['tag', 1.2, 0], ['tag', 1.2, 0, null, 'ball'], ['pitch', 2.4, 0, 'P'], ['throw', 1.3, 0], ['toss', 1.3, 0],
  ['slide', 1.2, 6], ['safe-pose', 1.2, 0], ['celebrate', 1.5, 0], ['wall', 1.5, 0], ['hbp', 1.5, 0], ['dust', 1.5, 0],
  ['jaw', 3, 0], ['brawl', 1.5, 0], ['strike-sign', 1.2, 0, 'U'], ['out-sign', 1.2, 0, 'U'], ['safe-sign', 1.2, 0, 'U'], ['foul-sign', 1.2, 0, 'U'],
  ['run', 2.5, 7.4], ['run', 2.5, 4], ['idle', 2.5, 2.6], ['trot', 2.5, 5.4], ['ready', 2.5, 9]
];
const only = process.argv.slice(2);
const results = [];
for (const [anim, seconds, speed, who, extra] of ANIMS) {
  if (only.length && !only.includes(anim)) continue;
  const p = { id: 'probe-' + anim + speed + (extra || ''), team: who === 'U' ? 'ump' : 'home', pos: who === 'P' ? 'P' : who === 'C' ? 'C' : 'SS', number: 9, x: 0, z: 0, heading: 0, anim, animAt: 0, path: null };
  const model = r._athlete(p); r.models.set(p.id, model); r.scene.add(model.group);
  window.BaseballRobotFactory.dress(model, who === 'C' ? 'catcher' : 'cap');
  const s = { clock: 0, players: [p], ball: { visible: false }, bases: {}, batterId: null };
  if (extra === 'ball') { s.ball = { visible: true, holder: p.id, hand: 'glove', flight: null }; p.tagAt = { x: 0, y: .25, z: .5 }; }
  // A second of standing first so every pose starts from where it would in a game.
  p.anim = speed ? 'run' : 'ready';
  for (let t = 0; t < .6; t += 1 / 60) { s.clock += 1 / 60; r.time = s.clock; p.z += speed / 60; r._pose(model, p, 1 / 60, s, null); }
  p.anim = anim; p.animAt = s.clock;
  const worst = {};
  for (let t = 0; t < seconds; t += 1 / 60) {
    s.clock += 1 / 60; r.time = s.clock; p.z += speed / 60;
    r._pose(model, p, 1 / 60, s, null);
    for (const [k, gap] of Object.entries(clip.clearance(model))) if (!worst[k] || gap < worst[k].gap) worst[k] = { gap, age: t };
    // Elbows and knees bend only so far (an elbow folded flat reads as broken).
    model.arms.forEach((arm, i) => { const e = 2 * Math.acos(Math.min(1, Math.abs(arm.userData.lower.quaternion.w))), k = 'elbow' + (i ? 'L' : 'R') + ' fold', gap = (2.6 - e) / 2; if (!worst[k] || gap < worst[k].gap) worst[k] = { gap, age: t }; });
  }
  r.scene.remove(model.group); r.models.delete(p.id);
  for (const [k, w] of Object.entries(worst)) results.push({ anim: anim + (speed ? ' @' + speed : '') + (extra ? ' +' + extra : ''), limb: k, gap: w.gap, age: w.age });
}
const bad = results.filter(x => x.gap < -.02).sort((a, b) => a.gap - b.gap);
for (const x of bad) console.log(('CLIPS ' + x.anim).padEnd(24) + x.limb.padEnd(18) + (x.gap * 100).toFixed(1).padStart(6) + ' cm   @' + x.age.toFixed(2));
console.log(bad.length ? bad.length + ' animation/limb pairs sink into the body' : 'no clipping beyond 2 cm in any animation');
