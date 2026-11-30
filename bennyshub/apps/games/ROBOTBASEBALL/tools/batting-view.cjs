/**
 * Robot Baseball — the batting camera's framing, checked without a browser (dev only, Node).
 * Drives a seeded Hold to Charge game to your at-bat through the real simulation and renderer, poses
 * the view at the at-bat choice, mid-pitch and in the green window (with the game's lift above the
 * panels, ui.js: 70 px at the choice, 84 px while swinging, at 720p), and checks where things land
 * on screen (0..1 across, 0..1 down) against the panels drawn over the picture (css/stadium.css):
 *   - the strike zone sits in the middle, its bottom above the choice panel / swing button;
 *   - the pitcher's release is high and central, clear of the scoreboard and the pitch card;
 *   - the catcher's and umpire's heads stay out of the zone; the batter stands left of it.
 *
 *   node tools/batting-view.cjs [--out dir]      (--out also writes the three views as PNGs)
 */
'use strict';
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const NR = require(path.join(__dirname, '..', '..', 'NARBEKART', 'tools', 'node_render.cjs'));
const GAME = path.join(__dirname, '..');
const args = process.argv.slice(2), outAt = args.indexOf('--out'), OUT = outAt >= 0 ? path.resolve(args[outAt + 1]) : null;
const W = 960, H = 540, lift = px => px * H / 720;
const g = globalThis;
g.window = g; g.self = g; g.devicePixelRatio = 1; g.innerWidth = W; g.innerHeight = H; g.addEventListener = () => {}; g.removeEventListener = () => {};
g.document = { createElement: t => (t === 'canvas' ? new NR.MiniCanvas() : { style: {}, appendChild() {}, setAttribute() {}, addEventListener() {} }), getElementById: () => null, addEventListener() {}, body: { appendChild() {} } };
g.THREE = require(path.join(GAME, 'js/three.min.js'));
class FakeGL { constructor() { this.domElement = { setAttribute() {}, remove() {} }; this.shadowMap = { enabled: false }; this.capabilities = { getMaxAnisotropy: () => 8 }; } setPixelRatio() {} setSize() {} render() {} dispose() {} }
g.THREE.WebGLRenderer = FakeGL;
g.NarbeGraphics = { openGame: () => ({ rendererOptions: o => o, pixelRatio: () => 1, isLightweight: () => false, shadows() {}, subscribe() { return () => {}; } }) };
const warn = console.warn; console.warn = () => {};
for (const f of ['simulation', 'robots', 'renderer']) vm.runInThisContext(fs.readFileSync(path.join(GAME, 'js', f + '.js'), 'utf8'), { filename: f + '.js' });
console.warn = warn;
const T = THREE;
const TEAMS = { away: { id: 'blue', name: 'Blueborgs', colorName: 'Blue', short: 'BLU', color: '#2b5cd9', accent: '#6b9bff' }, home: { id: 'red', name: 'Rustbots', colorName: 'Red', short: 'RST', color: '#d92b2b', accent: '#ff6b6b' } };
const seeded = seed => { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; };
const renderer = new window.BaseballRenderer({ clientWidth: W, clientHeight: H, appendChild() {} });
renderer.scene.fog = new T.Fog(renderer.scene.fog.color, 90, 420);
renderer.scene.traverse(o => { if (o.isMesh && o.material && o.material.isShaderMaterial) o.visible = false; });
const sim = new BaseballSim({ battingMode: 'charge', playerIsAway: false, pace: 1 }, () => {}, seeded(5));
const screen = v => { const n = v.clone().project(renderer.camera); return { x: (n.x + 1) / 2, y: (1 - n.y) / 2 }; };
const head = id => renderer.models.get(id).head.getWorldPosition(new T.Vector3()).add(new T.Vector3(0, .12, 0));
const failures = [];
const check = (ok, what) => { if (!ok) failures.push(what); };
const f2 = n => n.toFixed(2);

function view(name, liftPx, panelTop) {
  renderer.hasRendered = false; // the camera snaps to its spot
  for (let i = 0; i < 30; i++) renderer.render(sim.s, 1 / 60, { teams: TEAMS, playerSide: 'home', lift: liftPx });
  const s = sim.s, field = s.half === 'top' ? 'home' : 'away';
  const pitcher = s.players.find(p => p.pos === 'P' && p.team === field), catcher = s.players.find(p => p.pos === 'C' && p.team === field);
  const zone = [screen(new T.Vector3(-.22, 1.35, 0)), screen(new T.Vector3(.22, .75, 0))];
  const box = { x0: Math.min(zone[0].x, zone[1].x), x1: Math.max(zone[0].x, zone[1].x), y0: Math.min(zone[0].y, zone[1].y), y1: Math.max(zone[0].y, zone[1].y) };
  const release = screen(head(pitcher.id).add(new T.Vector3(0, -.3, .9))), batter = screen(head(s.batterId));
  const inZone = q => q.x > box.x0 - .01 && q.x < box.x1 + .01 && q.y > box.y0 - .01 && q.y < box.y1 + .01;
  const heads = { catcher: screen(head(catcher.id)), umpire: screen(head('ump-plate')) };
  console.log(name.padEnd(7) + 'zone ' + f2(box.x0) + '-' + f2(box.x1) + ' across, ' + f2(box.y0) + '-' + f2(box.y1) + ' down   release ' + f2(release.x) + ',' + f2(release.y) + '   batter ' + f2(batter.x) + ',' + f2(batter.y) + '   catcher ' + f2(heads.catcher.x) + ',' + f2(heads.catcher.y) + '   umpire ' + f2(heads.umpire.x) + ',' + f2(heads.umpire.y));
  check((box.x0 + box.x1) / 2 > .44 && (box.x0 + box.x1) / 2 < .58, name + ': the zone is centred');
  check(box.y1 < panelTop - .01, name + ': the bottom of the zone is above the panel (' + f2(box.y1) + ' vs ' + f2(panelTop) + ')');
  check(release.y > .1 && release.y < .35 && Math.abs(release.x - .5) < .1, name + ': the release is high and central, clear of the scoreboard and pitch card');
  check(batter.x < box.x0 && batter.y > .15, name + ': the batter stands left of the zone, his head in view');
  for (const [who, q] of Object.entries(heads)) check(!inZone(q), name + ': the ' + who + "'s head is out of the zone");
  if (OUT) {
    const img = NR.render(T, renderer.scene, renderer.camera, W, H, { ss: 1, sky: ['#05102a', '#1d3a63', '#3d8fa8'] });
    // The panels over the picture, darkened: the hint bar, and the choice panel or swing button.
    const shade = (x0, x1, y0, y1) => { for (let y = Math.round(y0 * H); y < Math.round(y1 * H); y++) for (let x = Math.round(x0 * W); x < Math.round(x1 * W); x += 2) { const i = (y * W + x) * 3; img.data[i] *= .4; img.data[i + 1] *= .4; img.data[i + 2] *= .4; } };
    shade(0, 1, 1 - 58 / 720, 1);
    if (name === 'at-bat') shade(.117, .883, panelTop, 1 - 78 / 720); else shade(.297, .703, panelTop, 1 - 76 / 720);
    NR.text(img, 6, 6, name.toUpperCase(), 2, [255, 255, 255], [0, 0, 0]);
    fs.mkdirSync(OUT, { recursive: true }); const file = path.join(OUT, 'batting-' + name + '.png'); NR.writePNG(file, img); console.log('        wrote ' + file);
  }
}

const until = (fn, max) => { for (let t = 0; t < max && !fn(); t += 1 / 30) { const s = sim.s; if (s.phase === 'pitchcall') sim.decide(s.grid[0].zoneIndex); else if (s.phase === 'throw') sim.decide(s.options[0].value); else if (['result', 'announce'].includes(s.phase)) sim.proceed(); sim.step(1 / 30); } };
until(() => sim.s.phase === 'atbat' && sim.s.half === 'bottom', 4000);
if (sim.s.phase !== 'atbat') { console.log('never reached your at-bat'); process.exit(1); }
for (let i = 0; i < 45; i++) sim.step(1 / 30); // the catcher sets up while you choose
// At the choice the action panel stands 78-218 px up; while swinging the swing button 76-190 px.
view('at-bat', lift(70), 1 - 218 / 720);
sim.decide('ready');
until(() => sim.s.charge && sim.s.charge.flight && sim.s.charge.progress >= .45, 30);
view('pitch', lift(84), 1 - 190 / 720);
until(() => sim.s.charge && sim.s.charge.progress >= .88, 30);
view('green', lift(84), 1 - 190 / 720);
for (const f of failures) console.log('FAIL ' + f);
console.log(failures.length ? failures.length + ' framing checks failed' : 'batting view framed: zone centred and clear, pitch in view');
process.exit(failures.length ? 1 : 0);
