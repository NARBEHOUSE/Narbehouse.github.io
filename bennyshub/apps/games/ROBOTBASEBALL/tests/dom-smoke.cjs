'use strict';
/* Robot Baseball — games played through the real page, headless, by switch presses.
 * (Harness from NARBE Space Explorer's tests/dom-smoke.cjs.)
 *
 * Loads index.html in jsdom (a Node DOM: no browser, no rendering, no GPU — safe on this PC) with
 * the hub's real shared scanner, voice manager, graphics manager and input guard and the real
 * three.js scene graph. Only speech, canvas 2D, media and the WebGL renderer are faked, and the
 * frame clock runs fast (50 ms of game per frame). A driver presses Space and Enter like a switch
 * interface: main menu > Quick game > team > rival > a game, answering every at-bat, pitch and
 * throw (and once: Pause > Settings > Batting > Back > Continue). Hold to Charge games hold Enter
 * through the pitch. Any script error fails the run, and so does a menu that opens highlighted or
 * a highlight painted on something that is not on screen.
 *
 * jsdom is not a hub dependency:  JSDOM=<dir>/node_modules/jsdom node tests/dom-smoke.cjs [plays] [charge]
 */
const path = require('path'), fs = require('fs');
const jsdom = require(process.env.JSDOM || 'jsdom');
const { JSDOM, VirtualConsole } = jsdom;
const GAME = path.join(__dirname, '..');
const HUB = path.join(GAME, '..', '..', '..');
const ORIGIN = 'http://hub.local/';
const PLAYS = Number(process.argv[2] || 40), CHARGE = process.argv[3] === 'charge';

// three.js reads window.THREE; hand it back with a WebGLRenderer that draws nothing (jsdom has no WebGL).
const FAKE_RENDERER = `
;(function () {
  function Fake() { this.domElement = document.createElement('canvas'); this.shadowMap = { enabled: false, type: 0 }; this.capabilities = { getMaxAnisotropy: function () { return 8; } }; this.renders = 0; }
  Fake.prototype.render = function (scene, camera) { this.renders++; scene.updateMatrixWorld(); camera.updateMatrixWorld(); };
  ['setPixelRatio', 'setSize', 'dispose', 'setClearColor', 'clear'].forEach(function (k) { Fake.prototype[k] = function () {}; });
  THREE.WebGLRenderer = Fake;
})();`;
class HubFiles extends jsdom.ResourceLoader {
  fetch(url) {
    if (!url.startsWith(ORIGIN)) return Promise.resolve(Buffer.from(''));
    const rel = decodeURIComponent(url.slice(ORIGIN.length).split('?')[0]);
    const p = new Promise((resolve, reject) => fs.readFile(path.join(HUB, rel), (err, buf) => {
      if (err) return reject(err);
      if (/ROBOTBASEBALL\/js\/three\.min\.js$/.test(rel)) buf = Buffer.concat([buf, Buffer.from(FAKE_RENDERER)]);
      resolve(buf);
    }));
    p.abort = () => {};
    return p;
  }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
function fakeContext() {
  const grad = { addColorStop() {} };
  const target = { canvas: null, createLinearGradient: () => grad, createRadialGradient: () => grad, createPattern: () => ({ setTransform() {} }), getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(Math.max(1, w * h * 4)), width: w, height: h }), measureText: t => ({ width: String(t).length * 8 }) };
  return new Proxy(target, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
}
function stub(w, errors) {
  w.addEventListener('error', e => errors.push('window error: ' + (e.error && e.error.stack || e.message)));
  w.addEventListener('unhandledrejection', e => errors.push('unhandled rejection: ' + (e.reason && e.reason.stack || e.reason)));
  let current = null; w.spoken = [];
  w.SpeechSynthesisUtterance = function (text) { this.text = text; };
  w.speechSynthesis = {
    speaking: false, pending: false, getVoices: () => [{ name: 'Fake English', lang: 'en-US', default: true }],
    speak(u) { this.speaking = true; current = u; w.spoken.push({ text: u.text }); setTimeout(() => { if (current === u) u.onstart && u.onstart(); }, 2); setTimeout(() => { if (current !== u) return; current = null; this.speaking = false; u.onend && u.onend(); }, 4 + String(u.text).length / 4); },
    cancel() { const u = current; current = null; this.speaking = false; if (u && u.onerror) u.onerror({ error: 'interrupted' }); },
    addEventListener() {}, removeEventListener() {}
  };
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  w.HTMLMediaElement.prototype.play = function () { return Promise.resolve(); };
  w.HTMLMediaElement.prototype.pause = function () {};
  w.HTMLMediaElement.prototype.load = function () {};
  w.Element.prototype.animate = function () { return { finished: Promise.resolve(), cancel() {}, finish() {} }; };
  w.Element.prototype.scrollIntoView = function () {};
  w.HTMLCanvasElement.prototype.getContext = function () { const c = fakeContext(); c.canvas = this; return c; };
  // A fast frame clock: every frame is 50 ms of game time.
  let virtual = 0;
  w.requestAnimationFrame = fn => setTimeout(() => { if (!w.document) return; virtual += 50; fn(virtual); }, 3);
  w.cancelAnimationFrame = id => clearTimeout(id);
}

async function run() {
  const errors = [], warns = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => { if (!/Not implemented: (navigation|window\.scrollTo|HTMLCanvasElement)|Could not load/.test(e.message)) errors.push('jsdom: ' + e.message); });
  vc.on('error', (...a) => errors.push('console.error: ' + a.map(x => x && x.stack || String(x)).join(' ')));
  vc.on('warn', (...a) => { const m = a.map(String).join(' '); if (!/deprecated with r150|not loaded/.test(m)) warns.push(m); });
  const dom = new JSDOM(fs.readFileSync(path.join(GAME, 'index.html'), 'utf8'), {
    url: ORIGIN + 'apps/games/ROBOTBASEBALL/index.html', runScripts: 'dangerously', resources: new HubFiles(), pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.localStorage.setItem('narbe-scan-settings', JSON.stringify({ autoScan: false, scanInterval: 1000, scanSpeedIndex: 0 }));
      w.localStorage.setItem('robot-baseball-settings-v1', JSON.stringify({ batting: CHARGE ? 'charge' : 'pick' }));
      stub(w, errors);
    }
  });
  const w = dom.window, RB = () => w.RobotBaseball;
  for (let i = 0; i < 400 && !(RB() && RB().screen === 'main'); i++) await sleep(50);
  const fail = msg => { throw new Error(msg + '\n  screen ' + (RB() && RB().screen) + ' phase ' + (RB() && RB().sim.s.phase) + '\n  last spoken: ' + JSON.stringify(w.spoken.slice(-6).map(x => x.text)) + '\n  errors:\n' + errors.join('\n')); };
  if (!RB() || RB().screen !== 'main') fail('never reached the main menu');
  const ev = (type, code) => new w.KeyboardEvent(type, { code, key: code === 'Space' ? ' ' : 'Enter', bubbles: true, cancelable: true });
  async function press(code, hold = 30) { w.document.body.dispatchEvent(ev('keydown', code)); await sleep(hold); w.document.body.dispatchEvent(ev('keyup', code)); await sleep(240); }
  const highlighted = () => { const r = RB(); return r.items[r.focusIndex] || null; };
  function onScreen(node) { for (let p = node; p && p !== w.document.body; p = p.parentElement) if (p.hidden) return false; return !!node && node.isConnected; }
  function checkHighlight() { const it = highlighted(); if (it && !onScreen(it.element)) fail('the highlight (' + it.name + ') is painted on something not on screen'); for (const item of RB().items) if (!onScreen(item.element)) fail('the choice ' + item.name + ' is not on screen'); }
  async function choose(match) {
    if (highlighted()) fail('a menu opened with ' + highlighted().name + ' highlighted');
    for (let k = 0; k < 30; k++) { await press('Space'); checkHighlight(); const it = highlighted(); if (it && match(it)) { await press('Enter'); return it.name; } }
    fail('could not reach a matching choice; items: ' + RB().items.map(i => i.name).join(', '));
  }
  async function until(fn, ms, what) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return; await sleep(20); } fail('timed out waiting for ' + what); }
  await until(() => w.spoken.some(s => /Robot Baseball/.test(s.text)), 4000, 'the menu title to be spoken');
  await choose(it => it.name === 'Quick game');
  await until(() => RB().screen === 'teams', 3000, 'team selection');
  await choose(it => it.name === 'Rustbots');
  await until(() => RB().screen === 'teams' && RB().items.length === 9, 3000, 'rival selection');
  await choose(it => it.name === 'Blueborgs');
  await until(() => RB().screen === 'game', 3000, 'the game');
  const sim = () => RB().sim;
  const counts = { atbat: 0, pitchcall: 0, throw: 0, swing: 0, paused: 0 };
  let lastPlays = -1, stuckSince = Date.now(), paused = false;
  while (sim().s.plays < PLAYS && sim().s.phase !== 'final') {
    const phase = sim().s.phase, screen = RB().screen;
    if (screen === 'game' && ['atbat', 'pitchcall', 'throw'].includes(phase) && RB().items.length) {
      await sleep(40);
      if (!paused && phase === 'atbat' && counts.atbat >= 2) {
        // Once: Pause from the at-bat, change the batting style in Settings, then Continue.
        await choose(it => it.name === 'Pause'); await until(() => RB().screen === 'pause', 3000, 'the pause menu');
        await choose(it => it.name === 'Settings'); await until(() => RB().screen === 'settings', 3000, 'settings');
        const before = RB().prefs.batting; await choose(it => it.name === 'Batting');
        if (RB().prefs.batting === before) fail('Batting did not change');
        if (!highlighted() || highlighted().name !== 'Batting') fail('Settings lost its place after a change');
        for (let k = 0; k < 30 && highlighted().name !== 'Back'; k++) await press('Space');
        await press('Enter'); await until(() => RB().screen === 'pause', 3000, 'back to pause');
        await choose(it => it.name === 'Continue'); await until(() => RB().screen === 'game', 3000, 'the game again');
        paused = true; counts.paused++; continue;
      }
      counts[phase]++;
      if (phase === 'pitchcall' && counts.pitchcall % 3 === 1) {
        // The pitch title: the colour legend until a location is highlighted, then that location's own
        // pitch and badge; each location's click target sits over its block at the plate.
        const title = w.document.getElementById('zone-title');
        await sleep(120);
        if (highlighted()) fail('the pitch choice opened with ' + highlighted().name + ' highlighted');
        if (title.hidden || title.dataset.state !== 'legend') fail('the pitch title should show the colour legend before a pitch is highlighted');
        await press('Space'); await sleep(120);
        const it = highlighted(), cell = it && sim().s.grid && sim().s.grid[it.zone];
        if (!cell) fail('Space did not highlight a pitch location');
        if (title.hidden || title.dataset.state !== 'pitch' || w.document.getElementById('zone-pitch').textContent !== cell.pitch.toUpperCase() || w.document.getElementById('zone-badge').textContent !== cell.badge) fail('the pitch title does not name the highlighted ' + cell.pitch + ' (' + cell.badge + ')');
        if (!(parseFloat(it.element.style.width) > 4 && parseFloat(it.element.style.height) > 4)) fail('the ' + cell.zone + ' click target is not laid over its block');
        await press('Enter');
        continue;
      }
      await choose(it => it.name !== 'Pause' && it.name !== 'Steal 2nd' && it.name !== 'Steal 3rd' && it.name !== 'Take pitch' || counts[phase] % 7 === 0 && it.name !== 'Pause');
    } else if (screen === 'game' && phase === 'swing') {
      counts.swing++;
      w.document.body.dispatchEvent(ev('keydown', 'Enter'));
      await until(() => sim().s.phase !== 'swing' || sim().s.charge && sim().s.charge.progress > .86, 20000, 'the pitch to reach the window');
      w.document.body.dispatchEvent(ev('keyup', 'Enter')); await sleep(80);
    } else await sleep(15);
    if (sim().s.plays !== lastPlays) { lastPlays = sim().s.plays; stuckSince = Date.now(); }
    if (Date.now() - stuckSince > 60000) fail('no play finished for a minute');
    if (errors.length) fail('script errors');
  }
  const s = sim().s;
  console.log((CHARGE ? 'charge' : 'pick') + ': ' + s.plays + ' plays, inning ' + s.inning + ' ' + s.half + ', score ' + s.score.away + '-' + s.score.home + ', choices ' + JSON.stringify(counts) + ', spoken ' + w.spoken.length + ', renders ' + RB().renderer.renderer.renders);
  if (warns.length) console.log('warnings:\n' + warns.slice(0, 10).join('\n'));
  if (errors.length) fail('script errors');
  w.close();
}
// (A failure ends the run: the page's timers would otherwise keep Node waiting.)
run().then(() => console.log('dom-smoke passed'), e => { console.error(e.message); process.exit(1); });
