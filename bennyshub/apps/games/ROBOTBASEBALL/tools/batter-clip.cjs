/**
 * Robot Baseball — the batter's arms and bat against his own body (dev only, Node, no browser).
 * Poses the real batter rig (renderer.js) through the stance, the load, every swing (normal, power,
 * bunt; hits and misses) at nine pitch locations, the follow-through and the settle, and reports
 * the worst limb-to-body gap for each (tools/rig-clip.cjs; negative = sinking into himself).
 * With --sheets <dir> it also rasterises the swing from three sides for a visual check.
 *
 *   node tools/batter-clip.cjs [--sheets dir]
 */
'use strict';
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const NR = require(path.join(__dirname, '..', '..', 'NARBEKART', 'tools', 'node_render.cjs'));
const GAME = path.join(__dirname, '..');
const args = process.argv.slice(2), flag = (name, fallback) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : fallback; };
const SHEETS = flag('sheets', null);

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

const T = THREE, Sim = BaseballSim, clip = require('./rig-clip.cjs').make(T);
const r = new window.BaseballRenderer({ clientWidth: 640, clientHeight: 360, appendChild() {} });
const p = { id: 'home-3', team: 'home', pos: '3B', number: 44, x: Sim.BOX.x, z: Sim.BOX.z, heading: Math.PI / 2, anim: 'stance', animAt: 0, path: null };
const model = r._athlete(p); r.models.set(p.id, model); r.scene.add(model.group);
r._dress(model, p, { bases: {}, batterId: p.id, scuffle: null }, 'home');
const dt = 1 / 60;
const worst = {}, note = (phase, gaps, where) => { for (const [k, gap] of Object.entries(gaps)) { const key = phase + '  ' + k; if (!worst[key] || gap < worst[key].gap) worst[key] = { gap, where }; } };

function run(label, target, kind, miss, frames) {
  const s = { clock: 0, players: [p], ball: { visible: false }, bases: {}, batterId: p.id, pitch: { target, type: 'Fastball', location: 'Middle' }, swing: null };
  model.swingRef = null; model.swingPlan = null; model.feet = null; model.prev = null; model.ik = null; model.batFrom = null; model.batBlend = null; model.lastBatAnim = null;
  const step = (anim, seconds, phase, onFrame) => {
    p.anim = anim; p.animAt = s.clock;
    for (let t = 0; t < seconds; t += dt) {
      s.clock += dt; r.time = s.clock; r._pose(model, p, dt, s, p.id);
      const age = s.clock - p.animAt, part = typeof phase === 'function' ? phase(age) : phase;
      const gaps = clip.clearance(model); note(part, gaps, label + ' @' + age.toFixed(2));
      if (process.env.TRACE && label === process.env.TRACE && /swing/.test(anim) && age < .5) console.log('trace', age.toFixed(3), 'forearms', (gaps.forearms * 100).toFixed(1), 'upperL', (gaps['upperL/chest'] * 100).toFixed(1), 'upperR', (gaps['upperR/chest'] * 100).toFixed(1), 'twist', model.torso.rotation.y.toFixed(2), 'topHand', (model.batGripTop ?? 1));
      if (onFrame) onFrame(age);
    }
  };
  step('stance', 1.6, 'stance');
  const plan = () => { const c = model.swingPlan && model.swingPlan.chest; if (c && process.env.PLAN) console.log('plan', label.padEnd(22), c.fallback ? 'FALLBACK' : '        ', 'hands', c.H.map(n => n.toFixed(2)).join(','), 'ball', c.ball.map(n => n.toFixed(2)).join(','), 'yaw', c.yaw.toFixed(2), 'elev', c.elev.toFixed(2), 'reach', (c.dist || 0).toFixed(2)); };
  if (kind === 'bunt') { step('load-bunt', .6, 'bunt load'); s.swing = { id: p.id, type: 'bunt', target, miss }; step('swing-bunt', .8, 'bunt', frames); plan(); return; }
  step(kind === 'power' ? 'load-power' : 'load-normal', .5, 'load');
  s.swing = { id: p.id, type: kind, target, miss };
  step('swing-' + kind, 2.4, age => age < .17 ? 'swing (to contact)' : age < .24 ? 'contact' : age < .6 ? 'follow-through' : age < 1.4 ? 'finish' : 'settle', frames);
  plan();
}

const spots = [];
for (const y of [-1, 0, 1]) for (const x of [-1, 0, 1]) spots.push({ x, y, name: (y < 0 ? 'high' : y > 0 ? 'low' : 'mid') + '-' + (x < 0 ? 'in' : x > 0 ? 'out' : 'mid') });
for (const kind of ['normal', 'power', 'bunt']) for (const spot of spots) for (const miss of [false, true]) run(kind + ' ' + spot.name + (miss ? ' miss' : ''), Sim.plateCrossing(spot.x, spot.y), kind, miss);

// The report: the worst gap for each phase and limb (negative = clipping into his own body).
const rows = Object.entries(worst).sort((a, b) => a[1].gap - b[1].gap);
let bad = 0;
for (const [key, w] of rows) { if (w.gap < 0) bad++; if (w.gap < .03) console.log((w.gap < 0 ? 'CLIPS ' : 'close ') + key.padEnd(34) + (w.gap * 100).toFixed(1).padStart(6) + ' cm   ' + w.where); }
console.log(bad ? bad + ' limb/phase pairs sink into the body' : 'no clipping: every limb and the bat stay clear of his body');

if (SHEETS) {
  // Strips of the normal swing at a middle pitch, from the pitcher, from the side and from behind.
  r.scene.fog = new T.Fog(r.scene.fog.color, 90, 420); r.scene.traverse(o => { if (o.isMesh && o.material && o.material.isShaderMaterial) o.visible = false; });
  const dir = path.resolve(SHEETS); fs.mkdirSync(dir, { recursive: true });
  const cam = new T.PerspectiveCamera(36, 1, .05, 300), W = 220, H = 260;
  // His bat goes in his hands (render() does this in the game); the ball is put away.
  r.ball.visible = false; if (r.ballGlow) r.ballGlow.visible = false; if (r.ballShadow) r.ballShadow.visible = false;
  const placeBat = () => { const g = model.batGrip; r.bat.visible = !!g; if (g) { r.bat.position.copy(g.position); r.bat.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), g.direction); } };
  // From the pitcher (his front-left), from the plate (his front), from behind (the catcher) and from above.
  const views = { pitcher: [p.x + 1.6, 1.55, p.z - 3.2], front: [p.x + 3.3, 1.35, p.z + .15], behind: [p.x - .6, 1.7, p.z + 3.3], above: [p.x + .25, 4.4, p.z + .05] };
  for (const kind of ['normal', 'bunt']) {
    const tiles = { pitcher: [], front: [], behind: [], above: [] }, ages = kind === 'bunt' ? [0, .1, .2, .4] : [0, .06, .12, .17, .2, .26, .34, .5, .9, 1.6, 2.2];
    let next = 0;
    const grab = age => {
      while (next < ages.length && age >= ages[next] - 1e-6) {
        placeBat();
        for (const [name, eye] of Object.entries(views)) { cam.position.set(...eye); cam.lookAt(p.x + .2, name === 'above' ? 1.0 : 1.2, p.z); cam.updateProjectionMatrix(); const img = NR.render(T, r.scene, cam, W, H, { ss: 1, sky: ['#05102a', '#1d3a63', '#3d8fa8'] }); NR.text(img, 3, 3, kind + ' ' + ages[next].toFixed(2), 1, [255, 255, 255], [0, 0, 0]); tiles[name].push(img); }
        next++;
      }
    };
    // The stance and load first (one frame each), then the swing.
    run('sheet', Sim.plateCrossing(0, 0), kind, false, grab);
    for (const [name, list] of Object.entries(tiles)) { const file = path.join(dir, 'batter-' + kind + '-' + name + '.png'); NR.writePNG(file, NR.sheet(list, Math.min(6, list.length))); console.log('sheet', file); }
  }
  // The stance and load on their own.
  const s = { clock: 0, players: [p], ball: { visible: false }, bases: {}, batterId: p.id, pitch: { target: Sim.plateCrossing(0, 0) }, swing: null };
  const still = [];
  for (const [anim, secs] of [['stance', 1.2], ['load-normal', .5], ['load-power', .5], ['load-bunt', .6]]) {
    p.anim = anim; p.animAt = s.clock; model.prev = null;
    for (let t = 0; t < secs; t += dt) { s.clock += dt; r.time = s.clock; r._pose(model, p, dt, s, p.id); }
    placeBat();
    for (const [name, eye] of Object.entries(views)) { cam.position.set(...eye); cam.lookAt(p.x + .2, name === 'above' ? 1.0 : 1.2, p.z); cam.updateProjectionMatrix(); const img = NR.render(T, r.scene, cam, W, H, { ss: 1, sky: ['#05102a', '#1d3a63', '#3d8fa8'] }); NR.text(img, 3, 3, anim + ' ' + name, 1, [255, 255, 255], [0, 0, 0]); still.push(img); }
  }
  const file = path.join(dir, 'batter-stances.png'); NR.writePNG(file, NR.sheet(still, 4)); console.log('sheet', file);
}
