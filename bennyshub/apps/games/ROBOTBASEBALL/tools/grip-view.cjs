/**
 * Robot Baseball — the batter's hands on the bat, close up (dev only, Node; no browser).
 * Poses the batter through the real renderer at the stance, the load and contact and renders each from
 * the batting camera's side of him, from in front and from above, as one PNG sheet: for checking the
 * fists (renderer.js FIST) and the grip.
 *
 *   node tools/grip-view.cjs out.png
 */
'use strict';
const path = require('node:path'), fs = require('node:fs'), vm = require('node:vm');
const GAME = path.join(__dirname, '..'), OUT = path.resolve(process.argv[2] || 'grip-view.png');
const NR = require(path.join(GAME, '..', 'NARBEKART', 'tools', 'node_render.cjs'));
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
const T = THREE, Sim = BaseballSim, r = new window.BaseballRenderer({ clientWidth: 640, clientHeight: 360, appendChild() {} });
r.scene.fog = new T.Fog(r.scene.fog.color, 90, 420); r.scene.traverse(o => { if (o.isMesh && o.material && o.material.isShaderMaterial) o.visible = false; });
r.ball.visible = false; if (r.ballGlow) r.ballGlow.visible = false;
const p = { id: 'home-3', team: 'home', pos: '3B', number: 44, x: Sim.BOX.x, z: Sim.BOX.z, heading: Math.PI / 2, anim: 'stance', animAt: 0, path: null };
const model = r._athlete(p); r.models.set(p.id, model); r.scene.add(model.group); r._dress(model, p, { bases: {}, batterId: p.id }, 'home');
const s = { clock: 0, players: [p], ball: { visible: false }, bases: {}, batterId: p.id, pitch: { target: Sim.plateCrossing(0, 0) }, swing: null };
const dt = 1 / 60, tiles = [], cam = new T.PerspectiveCamera(22, 1, .05, 100);
const shots = [['stance', 1.2], ['load-normal', .5], ['swing-normal', .2]];
for (const [anim, until] of shots) {
  p.anim = anim; p.animAt = s.clock; if (/swing/.test(anim)) s.swing = { id: p.id, type: 'normal', target: s.pitch.target, miss: false };
  for (let t = 0; t < until; t += dt) { s.clock += dt; r.time = s.clock; r._pose(model, p, dt, s, p.id); }
  const g2 = model.batGrip; r.bat.visible = !!g2; if (g2) { r.bat.position.copy(g2.position); r.bat.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), g2.direction); }
  model.group.updateMatrixWorld(true);
  const hands = model.arms.map(a => a.userData.hand.getWorldPosition(new T.Vector3())), mid = hands[0].clone().add(hands[1]).multiplyScalar(.5);
  // From the batting camera's side (behind the catcher), from in front of him, from his left and above.
  for (const [ex, ey, ez] of [[.55, .35, 1.6], [1.3, .2, -.4], [-.2, .9, -1.2]]) {
    cam.position.set(mid.x + ex * .9, mid.y + ey * .9, mid.z + ez * .9); cam.lookAt(mid); cam.updateProjectionMatrix();
    const img = NR.render(T, r.scene, cam, 300, 300, { ss: 2, sky: ['#05102a', '#1d3a63', '#3d8fa8'] }); NR.text(img, 3, 3, anim, 1, [255, 255, 255], [0, 0, 0]); tiles.push(img);
  }
}
NR.writePNG(OUT, NR.sheet(tiles, 3)); console.log('wrote', OUT);
