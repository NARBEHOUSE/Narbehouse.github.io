/**
 * Robot Baseball — how quickly outfielders get to the ball and get rid of it (dev only, Node).
 * Plays seeded games through the real simulation and robot rig and, for every hit an outfielder fields
 * (singles to your outfield, doubles and triples both ways), measures:
 *   - contact to glove, and how much of that he stood still waiting for the ball;
 *   - his speed while he runs to it;
 *   - glove to release (game time; the frozen throw choice does not count);
 *   - which way his body faces while you choose the throw and as he lets it go, against the line to
 *     the infield (the base he throws to; at the choice, home plate's side of him).
 *
 *   node tools/outfield-timing.cjs [games=3] [seed=7]
 */
'use strict';
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const NR = require(path.join(__dirname, '..', '..', 'NARBEKART', 'tools', 'node_render.cjs'));
const GAME = path.join(__dirname, '..');
const GAMES = Number(process.argv[2] || 3), SEED = Number(process.argv[3] || 7);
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
const Sim = BaseballSim, OUTFIELD = new Set(['LF', 'CF', 'RF']);
const TEAMS = { away: { id: 'blue', name: 'Blueborgs', colorName: 'Blue', short: 'BLU', color: '#2b5cd9', accent: '#6b9bff' }, home: { id: 'red', name: 'Rustbots', colorName: 'Red', short: 'RST', color: '#d92b2b', accent: '#ff6b6b' } };
const seeded = seed => { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; };
const angleTo = (heading, from, to) => { const d = Math.atan2(to.x - from.x, to.z - from.z) - heading; return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) * 180 / Math.PI; };
const stats = v => { const a = [...v].sort((x, y) => x - y); return a.length ? { n: a.length, median: a[Math.floor(a.length / 2)], p90: a[Math.min(a.length - 1, Math.floor(a.length * .9))], max: a[a.length - 1] } : { n: 0 }; };
const fmt = (o, d = 2) => o.n ? 'n ' + String(o.n).padStart(3) + '  median ' + o.median.toFixed(d).padStart(6) + '  p90 ' + o.p90.toFixed(d).padStart(6) + '  max ' + o.max.toFixed(d).padStart(6) : 'n   0';

const M = {}, push = (k, v) => (M[k] = M[k] || []).push(v);
for (let game = 0; game < GAMES; game++) {
  const renderer = new window.BaseballRenderer({ clientWidth: 640, clientHeight: 360, appendChild() {} });
  const events = [], rng = seeded(SEED + game * 101), bot = seeded(SEED * 31 + game);
  const sim = new Sim({ battingMode: 'pick', pace: 1 }, e => events.push(e), rng);
  const dt = 1 / 60, opts = { teams: TEAMS, playerSide: 'home' };
  let play = null;
  for (let frame = 0; sim.s.phase !== 'final' && frame < 400000; frame++) {
    const s = sim.s;
    if (s.phase === 'atbat') sim.decide(!s.pitch.profile.strike ? 'take' : bot() < .8 ? 'normal' : 'power');
    else if (s.phase === 'pitchcall') sim.decide((s.grid.find(c => c.edge) || s.grid[Math.floor(bot() * 5)]).zoneIndex);
    else if (s.phase === 'throw') {
      // The choice: how he faces while you choose (toward home plate's side, the infield).
      if (play && play.f && !play.choiceSeen) { play.choiceSeen = true; const m = renderer.models.get(play.f.id); if (m) push('facing the infield at the choice (deg)', angleTo(m.heading, play.f, { x: 0, z: -12 })); }
      const o = s.options.filter(x => x.value !== 'hold'); sim.decide(o.length ? o.sort((a, b) => b.chance - a.chance)[0].value : 'hold');
    } else if (['result', 'announce'].includes(s.phase)) sim.proceed();
    events.length = 0;
    const before = sim.t;
    sim.step(dt); renderer.render(sim.s, dt, opts);
    const ran = sim.t - before;
    for (const e of events) {
      if (e.type === 'contact' && ['Single', 'Double', 'Triple'].includes(e.outcome)) play = { outcome: e.outcome, t0: sim.t, still: {}, run: {}, f: null, gloveAt: null, last: null };
      if (play && e.type === 'glove' && play.gloveAt === null) {
        const holder = sim.s.players.find(p => p.id === sim.s.ball.holder);
        if (holder && OUTFIELD.has(holder.pos)) { play.f = holder; play.gloveAt = sim.t; const k = play.outcome === 'Single' ? 'single' : 'double/triple'; push('contact to glove, ' + k + ' (s)', play.gloveAt - play.t0); push('stood waiting, ' + k + ' (s)', play.still[holder.id] || 0); const run = play.run[holder.id] || []; if (run.length) push('running speed, ' + k + ' (m/s)', run.reduce((a, b) => a + b, 0) / run.length); }
        else play = null;
      }
      if (play && play.gloveAt !== null && e.type === 'throw' && !play.thrown) {
        play.thrown = true; push('glove to release (s)', sim.t - play.gloveAt - .28 + .28);
        const fl = sim.s.ball.flight, m = renderer.models.get(play.f.id);
        if (fl && m) push('facing the throw as he lets go (deg)', angleTo(m.heading, play.f, fl.to));
        play = null;
      }
    }
    // While the ball is loose, every outfielder: standing still, or running (the one who fields it counts).
    if (play && play.gloveAt === null && ran > 0) {
      for (const p of sim.s.players) {
        if (!OUTFIELD.has(p.pos) || p.team === sim.s.players.find(q => q.id === sim.s.batterId)?.team) continue;
        const was = (play.last || {})[p.id]; (play.last = play.last || {})[p.id] = { x: p.x, z: p.z };
        if (!was) continue;
        const v = Math.hypot(p.x - was.x, p.z - was.z) / ran;
        if (v < .3) play.still[p.id] = (play.still[p.id] || 0) + ran; else (play.run[p.id] = play.run[p.id] || []).push(v);
      }
    }
  }
}
for (const [k, v] of Object.entries(M)) console.log(k.padEnd(42) + fmt(stats(v)));
