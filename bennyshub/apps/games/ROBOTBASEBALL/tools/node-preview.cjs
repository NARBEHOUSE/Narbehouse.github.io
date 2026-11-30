/**
 * Robot Baseball — CPU preview renders without a browser (dev only).
 * Browsers and software WebGL are off-limits on the development PC, so this renders the game's
 * REAL scene graph in Node with NARBE Racer's rasteriser (NARBEKART/tools/node_render.cjs).
 * It boots simulation.js, robots.js and renderer.js, drives a seeded game to each moment and
 * writes PNGs. Approximations: flat lighting, no shadows or sky shader, canvas text skipped.
 *
 *   node tools/node-preview.cjs [outDir] [--w 640 --h 360] [--ss 1] [--shots menu,wide,...] [--clean]
 *
 * The hub tile (images/games/robotbaseball.png) is the `contact` shot: your hit from the batting
 * camera, a couple of frames after the bat meets the ball. Every frame of that at-bat is posed, so
 * the camera and arms carry their real history. --contact-frames picks the frames after contact
 * (60 fps, default 2; a list like 0,2,4 writes one PNG each):
 *   node tools/node-preview.cjs <dir> --shots contact --clean --w 1120 --h 754 --ss 2
 */
'use strict';
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const NR = require(path.join(__dirname, '..', '..', 'NARBEKART', 'tools', 'node_render.cjs'));
const GAME = path.join(__dirname, '..');
const args = process.argv.slice(2), flag = (name, fallback) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : fallback; };
const OUT = args[0] && !args[0].startsWith('--') ? path.resolve(args[0]) : path.join(GAME, 'tools', 'preview');
const W = Number(flag('w', 640)), H = Number(flag('h', 360)), SS = Number(flag('ss', 1));

// The shared rasteriser ignores canvas clip(). The field paint needs it (the infield dirt is a circle
// clipped to the wedge between the foul lines; without it foul ground near home paints as dirt), so
// this tool adds it to its own canvases: clip() rasterises the path into a mask that gates every pixel
// until the matching restore().
function supportClip() {
  const C = NR.MiniCanvas.prototype, X = Object.getPrototypeOf(new NR.MiniCanvas().getContext());
  if (X.clip.withMask) return;
  const blend = C._blend, save = X.save, restore = X.restore;
  C._blend = function (x, y, c, alpha, comp) { if (this._clip && !this._clip[y * this._w + x]) return; return blend.call(this, x, y, c, alpha, comp); };
  X.save = function () { save.call(this); (this.clips = this.clips || []).push(this.canvas._clip || null); };
  X.restore = function () { restore.call(this); if (this.clips && this.clips.length) this.canvas._clip = this.clips.pop(); };
  X.clip = function () {
    const cv = this.cv(), w = cv.width, h = cv.height, was = cv._clip || null, area = new NR.MiniCanvas();
    area.width = w; area.height = h; area._ensure();
    area._fillPolys(this.polys().filter(p => p.length >= 3), [255, 255, 255, 1], 1, 'source-over');
    const mask = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) mask[i] = area._buf[i * 4 + 3] > 127 && (!was || was[i]) ? 1 : 0;
    cv._clip = mask;
  };
  X.clip.withMask = true;
}
supportClip();

function boot() {
  const g = globalThis;
  g.window = g; g.self = g; g.devicePixelRatio = 1; g.innerWidth = W; g.innerHeight = H;
  g.addEventListener = () => {}; g.removeEventListener = () => {};
  g.document = { createElement: t => (t === 'canvas' ? new NR.MiniCanvas() : { style: {}, appendChild() {}, setAttribute() {}, addEventListener() {} }), getElementById: () => null, addEventListener() {}, body: { appendChild() {} } };
  g.THREE = require(path.join(GAME, 'js/three.min.js'));
  class FakeGL { constructor() { this.domElement = { setAttribute() {}, remove() {} }; this.shadowMap = { enabled: false }; this.capabilities = { getMaxAnisotropy: () => 8 }; } setPixelRatio() {} setSize() {} render() {} dispose() {} }
  try { g.THREE.WebGLRenderer = FakeGL; } catch (_) { g.THREE = Object.assign({}, g.THREE, { WebGLRenderer: FakeGL }); }
  g.NarbeGraphics = { openGame: () => ({ rendererOptions: o => o, pixelRatio: () => 1, isLightweight: () => false, shadows() {}, subscribe() { return () => {}; } }) };
  const warn = console.warn; console.warn = () => {};
  for (const f of ['simulation', 'robots', 'renderer']) vm.runInThisContext(fs.readFileSync(path.join(GAME, 'js', f + '.js'), 'utf8'), { filename: f + '.js' });
  console.warn = warn;
}
const TEAMS = { away: { id: 'blue', name: 'Blueborgs', colorName: 'Blue', short: 'BLU', color: '#2b5cd9', accent: '#6b9bff' }, home: { id: 'red', name: 'Rustbots', colorName: 'Red', short: 'RST', color: '#d92b2b', accent: '#ff6b6b' } };
function seeded(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

function main() {
  boot();
  fs.mkdirSync(OUT, { recursive: true });
  const renderer = new window.BaseballRenderer({ clientWidth: W, clientHeight: H, appendChild() {} });
  // The rasteriser knows linear fog only and paints its own sky gradient.
  renderer.scene.fog = new THREE.Fog(renderer.scene.fog.color, 90, 420);
  renderer.scene.traverse(o => { if (o.isMesh && o.material && o.material.isShaderMaterial) o.visible = false; });
  const want = (flag('shots', '') || '').split(',').filter(Boolean);
  const shot = (name, s, options = {}, dt = 1) => {
    if (want.length && !want.includes(name)) return;
    // Settle the eased camera and poses with a few frames, then rasterise.
    for (let i = 0; i < 40; i++) renderer.render(s, dt / 40, { teams: TEAMS, ...options });
    const img = NR.render(THREE, renderer.scene, renderer.camera, W, H, { ss: SS, sky: ['#05102a', '#1d3a63', '#3d8fa8'] });
    if (!args.includes('--clean')) NR.text(img, 6, 6, name.toUpperCase(), 2, [255, 255, 255], [0, 0, 0]);
    const file = path.join(OUT, name + '.png'); NR.writePNG(file, img); console.log('wrote', file);
    return img;
  };
  const events = [];
  const sim = new BaseballSim({ battingMode: 'pick', playerIsAway: false }, e => events.push(e.type), seeded(5));
  shot('menu', sim.s, { menu: true });
  const until = (fn, max = 120) => { for (let t = 0; t < max && !fn(); t += 1 / 30) { const s = sim.s; if (['result', 'announce'].includes(s.phase)) sim.proceed(); sim.step(1 / 30); } };
  until(() => sim.s.phase === 'announce');
  shot('wide', sim.s);
  sim.proceed();
  // Visitors bat first (you are home): your pitching view.
  until(() => sim.s.phase === 'pitchcall');
  shot('pitching', sim.s, { focus: { kind: 'zone', value: sim.s.grid[0].zoneIndex } });
  // Keep pitching until a ground ball reaches you: the throw choice.
  let guard = 0;
  while (sim.s.phase !== 'throw' && guard++ < 40000) {
    const s = sim.s;
    if (s.phase === 'pitchcall') sim.decide(s.grid.find(c => !c.risk).zoneIndex);
    else if (['result', 'announce'].includes(s.phase)) sim.proceed();
    else if (s.phase === 'atbat') sim.decide(s.options[0].value);
    sim.step(1 / 30);
  }
  if (sim.s.phase === 'throw') shot('throw-choice', sim.s, { focus: { kind: 'throw', value: sim.s.throwInfo.options[0].value } });
  // Your at-bat.
  guard = 0;
  while (sim.s.phase !== 'atbat' && guard++ < 20000) {
    const s = sim.s;
    if (s.phase === 'pitchcall') sim.decide(s.grid[0].zoneIndex);
    else if (s.phase === 'throw') sim.decide(s.options[0].value);
    else if (['result', 'announce'].includes(s.phase)) sim.proceed();
    sim.step(1 / 30);
  }
  shot('batting', sim.s);
  sim.decide('normal');
  until(() => sim.s.batterId && sim.s.players.find(p => p.id === sim.s.batterId).anim === 'swing-normal', 10);
  for (let i = 0; i < 6; i++) sim.step(1 / 30);
  shot('swing', sim.s, {}, .2);
  until(() => sim.s.cam.mode === 'ball' || sim.s.phase === 'result', 6);
  for (let i = 0; i < 20; i++) sim.step(1 / 30);
  shot('ball-follow', sim.s, {}, .5);
  sim.s.cam = { mode: 'swap' }; shot('aerial', sim.s);
  // The hub tile: your hit, posed frame by frame through the whole at-bat as the game would.
  if (want.length && !want.includes('contact')) return;
  const frames = String(flag('contact-frames', '2')).split(',').map(Number), last = Math.max(...frames);
  for (let tries = 0; tries < 80; tries++) {
    guard = 0;
    while (sim.s.phase !== 'atbat' && guard++ < 40000) {
      const s = sim.s;
      if (s.phase === 'pitchcall') sim.decide(s.grid[0].zoneIndex);
      else if (s.phase === 'throw') sim.decide(s.options[0].value);
      else if (['result', 'announce'].includes(s.phase)) sim.proceed();
      sim.step(1 / 30);
    }
    if (sim.s.phase !== 'atbat') break;
    events.length = 0; renderer.hasRendered = false; sim.decide('power');
    let hit = -1;
    for (let f = 0; f < 900; f++) {
      sim.step(1 / 60); renderer.render(sim.s, 1 / 60, { teams: TEAMS, playerSide: 'home' });
      if (hit < 0 && events.includes('contact')) hit = f;
      if (hit >= 0 && frames.includes(f - hit)) {
        const name = frames.length > 1 ? 'contact+' + (f - hit) : 'contact';
        const img = NR.render(THREE, renderer.scene, renderer.camera, W, H, { ss: SS, sky: ['#05102a', '#1d3a63', '#3d8fa8'] });
        if (!args.includes('--clean')) NR.text(img, 6, 6, name.toUpperCase(), 2, [255, 255, 255], [0, 0, 0]);
        const file = path.join(OUT, name + '.png'); NR.writePNG(file, img); console.log('wrote', file, '(pitch ' + (tries + 1) + ')');
      }
      if (hit >= 0 && f - hit >= last) return;
      if (hit < 0 && ['result', 'announce'].includes(sim.s.phase)) break; // a miss: try the next pitch
    }
  }
  console.log('no hit for the contact shot');
}
main();
