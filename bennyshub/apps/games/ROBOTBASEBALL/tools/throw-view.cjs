/**
 * Robot Baseball — the pitch and the throw, frame by frame (dev only, Node; no browser).
 * Poses one robot through the real renderer's 'pitch' (or 'throw') animation on flat ground, facing +Z
 * (toward home, as on the mound), and renders each frame from behind him (the pitching camera's side),
 * from his throwing-arm side, from in front (the batter's view) and from above, as one PNG sheet. It also
 * prints the throwing hand and elbow in his body's frame (x: + glove side / − throwing side, y: up,
 * z: + toward the target) so an arm path can be checked by numbers as well as by eye.
 *
 *   node tools/throw-view.cjs out.png [pitch|throw] [ages, e.g. .84,.93,1.0] [tile px, default 200]
 */
'use strict';
const path = require('node:path'), fs = require('node:fs'), vm = require('node:vm');
const GAME = path.join(__dirname, '..'), OUT = path.resolve(process.argv[2] || 'throw-view.png'), ANIM = process.argv[3] || 'pitch';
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
const T = THREE, r = new window.BaseballRenderer({ clientWidth: 640, clientHeight: 360, appendChild() {} });
r.scene.fog = new T.Fog(r.scene.fog.color, 90, 420); r.scene.traverse(o => { if (o.isMesh && o.material && o.material.isShaderMaterial) o.visible = false; });
// Out in left-center field grass, clear of the mound, the bags and the chalk.
const X0 = -20, Z0 = -60;
const p = { id: 'away-1', team: 'away', pos: ANIM === 'pitch' ? 'P' : 'SS', number: 21, x: X0, z: Z0, heading: 0, anim: 'ready', animAt: 0, path: null };
const model = r._athlete(p); r.models.set(p.id, model); r.scene.add(model.group); r._dress(model, p, { bases: {}, batterId: null }, 'away');
const s = { clock: 0, players: [p], ball: { visible: false }, bases: {}, batterId: null };
const dt = 1 / 60;
const step = () => { s.clock += dt; r.time = s.clock; r._pose(model, p, dt, s, null); };
for (let t = 0; t < .6; t += dt) step();
p.anim = ANIM; p.animAt = s.clock;
const ages = process.argv[4] ? process.argv[4].split(',').map(Number) : ANIM === 'pitch' ? [.42, .52, .62, .7, .78, .86, .93, 1.0, 1.08, 1.18, 1.3, 1.6] : [0, .05, .1, .14, .18, .23, .28, .34, .42, .55];
const views = [['behind', [0, 1.7, -5.2]], ['arm side', [-5.2, 1.6, .3]], ['front', [0, 1.6, 5.2]], ['above', [0, 6.5, .01]]];
const TILE = Number(process.argv[5] || 200), cam = new T.PerspectiveCamera(32, 1, .05, 200), tiles = [], local = new T.Vector3();
const inBody = v => { local.copy(v); model.group.worldToLocal(local); return local; };
const f2 = n => (n >= 0 ? ' ' : '') + n.toFixed(2);
console.log('age    hand (x, y, z) in his frame       elbow (x, y, z)        hand speed m/s');
let lastHand = null, age = 0;
for (const at of ages) {
  while (age < at - 1e-6) { step(); age += dt; const h = inBody(model.arms[0].userData.hand.getWorldPosition(new T.Vector3())).clone(); if (lastHand) lastHand.speed = h.distanceTo(lastHand.at) / dt; lastHand = { at: h, speed: lastHand ? lastHand.speed : 0 }; }
  const hand = inBody(model.arms[0].userData.hand.getWorldPosition(new T.Vector3())).clone();
  const elbow = inBody(model.arms[0].userData.lower.getWorldPosition(new T.Vector3())).clone();
  console.log(at.toFixed(2).padEnd(7) + '(' + f2(hand.x) + ',' + f2(hand.y) + ',' + f2(hand.z) + ')' + '         (' + f2(elbow.x) + ',' + f2(elbow.y) + ',' + f2(elbow.z) + ')        ' + (lastHand ? lastHand.speed.toFixed(1) : ''));
  for (const [name, [x, y, z]] of views) {
    cam.position.set(X0 + x, y, Z0 + z); cam.up.set(0, name === 'above' ? 0 : 1, name === 'above' ? 1 : 0); cam.lookAt(X0, name === 'above' ? 0 : 1.25, Z0);
    const img = NR.render(T, r.scene, cam, TILE, TILE, { ss: 2, sky: ['#05102a', '#1d3a63', '#3d8fa8'] });
    NR.text(img, 4, 4, at.toFixed(2) + ' ' + name.toUpperCase(), 1, [255, 255, 255], [0, 0, 0]);
    tiles.push(img);
  }
}
// One row per view, frames left to right.
const byView = [];
for (let v = 0; v < views.length; v++) for (let i = 0; i < ages.length; i++) byView.push(tiles[i * views.length + v]);
NR.writePNG(OUT, NR.sheet(byView, ages.length));
console.log('wrote', OUT);
