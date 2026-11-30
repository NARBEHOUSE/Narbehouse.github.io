/**
 * Robot Baseball — motion QA without a browser (dev only).
 * Plays seeded games through the real simulation and the real robot rig (renderer.js poses with a
 * WebGL renderer that draws nothing) and measures every moment that has to look right:
 *   contact   the bat's sweet spot against the ball at the exact contact instant (misses must miss)
 *   catches   the glove pocket against the ball where each throw, pitch, grounder and fly ends
 *   releases  the hand against the ball where each pitch, throw and toss leaves the hand
 *   feet      planted feet sliding while robots move (foot speed / body speed), soles under ground
 *   ball      visible jumps in the drawn ball between frames
 *   warps     robots moving faster than any robot can
 *   ik        arms asked to reach further than they can (bat grip, glove reach)
 * With --sheets <dir> it also rasterises frame strips of the pitch, swing, catch, throw, run and
 * slide (NARBEKART/tools/node_render.cjs) for a visual check.
 *
 *   node tools/motion-qa.cjs [plays=120] [--seed 7] [--fps 30] [--sheets dir] [--json file]
 */
'use strict';
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const NR = require(path.join(__dirname, '..', '..', 'NARBEKART', 'tools', 'node_render.cjs'));
const GAME = path.join(__dirname, '..');
const args = process.argv.slice(2), flag = (name, fallback) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : fallback; };
const PLAYS = Number(args[0] && !args[0].startsWith('--') ? args[0] : 120), SEED = Number(flag('seed', 7)), FPS = Number(flag('fps', 30)), SHEETS = flag('sheets', null), JSON_OUT = flag('json', null);

function boot() {
  const g = globalThis;
  g.window = g; g.self = g; g.devicePixelRatio = 1; g.innerWidth = 640; g.innerHeight = 360;
  g.addEventListener = () => {}; g.removeEventListener = () => {};
  g.document = { createElement: t => (t === 'canvas' ? new NR.MiniCanvas() : { style: {}, appendChild() {}, setAttribute() {}, addEventListener() {} }), getElementById: () => null, addEventListener() {}, body: { appendChild() {} } };
  g.THREE = require(path.join(GAME, 'js/three.min.js'));
  class FakeGL { constructor() { this.domElement = { setAttribute() {}, remove() {} }; this.shadowMap = { enabled: false }; this.capabilities = { getMaxAnisotropy: () => 8 }; } setPixelRatio() {} setSize() {} render() {} dispose() {} }
  g.THREE.WebGLRenderer = FakeGL;
  g.NarbeGraphics = { openGame: () => ({ rendererOptions: o => o, pixelRatio: () => 1, isLightweight: () => true, shadows() {}, subscribe() { return () => {}; } }) };
  const warn = console.warn; console.warn = () => {};
  for (const f of ['simulation', 'robots', 'renderer']) vm.runInThisContext(fs.readFileSync(path.join(GAME, 'js', f + '.js'), 'utf8'), { filename: f + '.js' });
  console.warn = warn;
}
function seeded(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const TEAMS = { away: { id: 'blue', name: 'Blueborgs', colorName: 'Blue', short: 'BLU', color: '#2b5cd9', accent: '#6b9bff' }, home: { id: 'red', name: 'Rustbots', colorName: 'Red', short: 'RST', color: '#d92b2b', accent: '#ff6b6b' } };
const stats = list => { const a = list.slice().sort((x, y) => x - y), q = f => a.length ? a[Math.min(a.length - 1, Math.floor(f * a.length))] : NaN; return { n: a.length, median: q(.5), p95: q(.95), max: a.length ? a[a.length - 1] : NaN }; };
const fmt = o => o.n ? 'n ' + o.n + '  median ' + o.median.toFixed(3) + '  p95 ' + o.p95.toFixed(3) + '  max ' + o.max.toFixed(3) : 'n 0';

function main() {
  boot();
  const T = THREE, Sim = BaseballSim;
  const renderer = new window.BaseballRenderer({ clientWidth: 640, clientHeight: 360, appendChild() {} });
  if (process.env.QA_WRIST) renderer.debugGrip = true;
  renderer.scene.fog = new T.Fog(renderer.scene.fog.color, 90, 420);
  renderer.scene.traverse(o => { if (o.isMesh && o.material && o.material.isShaderMaterial) o.visible = false; });
  const rng = seeded(SEED), botRng = seeded(SEED * 31 + 5);
  const events = [];
  const sim = new Sim({ battingMode: 'pick', pace: 1 }, e => events.push(e), rng);
  const dt = 1 / FPS, opts = { teams: TEAMS, playerSide: 'home', cameraStyle: 'cinematic' };
  const M = { stand: [], contact: [], missGap: [], catches: {}, releases: {}, slip: {}, sole: [], jumps: [], warps: [], batIK: [], reachIK: [], knees: 0, elbows: 0, frames: 0, kneeBy: {}, elbowBy: {}, releaseLocal: {}, standFloat: [], floatBy: {}, contactBy: {}, batIKBy: {}, jointMax: { shoulder: {}, elbow: {}, wrist: {} }, wristSnaps: 0, snapBy: {}, wristLog: {}, traced: 0, facing: {} };
  const push = (bucket, key, v) => { (bucket[key] = bucket[key] || []).push(v); };
  const model = id => renderer.models.get(id);
  const sweetSpot = (id, bunt) => { const g = model(id).batGrip; return g ? g.position.clone().addScaledVector(g.direction, bunt ? .52 : .7) : new T.Vector3(0, -99, 0); };
  const batGap = (id, ball) => { const g = model(id).batGrip; if (!g) return 9; const a = g.position.clone().addScaledVector(g.direction, .3), b = g.position.clone().addScaledVector(g.direction, .89), ab = b.clone().sub(a), t = clamp01(ball.clone().sub(a).dot(ab) / ab.lengthSq()); return ball.distanceTo(a.addScaledVector(ab, t)); };
  const clamp01 = n => Math.max(0, Math.min(1, n));
  // Re-pose one robot at an exact moment (dt 0 changes nothing else), then measure.
  const poseAt = (p, clock) => renderer._pose(model(p.id), p, 0, Object.assign({}, sim.s, { clock }), sim.s.batterId);
  const handAt = (p, which) => renderer._handWorld(model(p.id), which);
  let lastBall = null, lastVisible = false, lastHolder = null, lastFlight = null, lastDone = false, prevFeet = new Map(), prevPos = new Map();
  let swingStart = null, sheetsTaken = {};
  const sheets = SHEETS ? setupSheets(renderer, sim) : null;
  // Limbs against their own robot's body, for every animation (tools/rig-clip.cjs).
  const clip = require(path.join(__dirname, 'rig-clip.cjs')).make(T), selfClip = {};
  const touchLog = new Map();
  if (process.env.QA_TOUCH) renderer.debugTouch = (m, info) => { const id = [...renderer.models].find(([, v]) => v === m)[0], p = sim.s.players.find(q => q.id === id); if (!touchLog.has(id)) touchLog.set(id, []); touchLog.get(id).push(Object.assign(info, { v: +(p.v || 0).toFixed(2), speed: +(p.speed || 0).toFixed(2), left: +sim.pathLength(p, p.path || []).toFixed(2), brake: p.brake, legs: (p.path || []).length, anim: p.anim })); };
  // Bags: a sole touches a base when it is planted on (or over) the bag's square.
  const BASES = Sim.BASES, BASE_LIST = ['home', 'first', 'second', 'third'];
  const bagGap = (base, q) => {
    const b = BASES[base], dx = q.x - b.x, dz = q.z - b.z;
    if (base === 'home') return Math.hypot(Math.max(0, Math.abs(dx) - .215), Math.max(0, Math.abs(dz) - .215));
    const u = (dx + dz) * Math.SQRT1_2, v = (dz - dx) * Math.SQRT1_2;
    return Math.hypot(Math.max(0, Math.abs(u) - .21), Math.max(0, Math.abs(v) - .21));
  };
  const nearestBase = q => { let best = null, d = Infinity; for (const base of BASE_LIST) { const e = Math.hypot(q.x - BASES[base].x, q.z - BASES[base].z); if (e < d) { d = e; best = base; } } return { base: best, d }; };
  const groundAt = (x, z) => { const r = Math.hypot(x - Sim.MOUND.x, z - Sim.MOUND.z); return r <= 2.1 ? .26 : r >= 2.9 ? 0 : .26 * (2.9 - r) / .8; };
  const B = { cover: {}, arrive: {}, pass: {}, tags: [], overlaps: [] }, visits = new Map(), soles = new Map(), overlapping = new Set();

  for (let frame = 0; sim.s.plays < PLAYS && sim.s.phase !== 'final' && frame < PLAYS * 4000; frame++) {
    const s = sim.s;
    // A sensible bot: swing at strikes, take balls, pick favorable pitches, make the likeliest throw.
    if (s.phase === 'atbat') { const o = s.options.map(x => x.value); sim.decide(o.includes('steal2') && botRng() < .15 ? 'steal2' : !s.pitch.profile.strike ? 'take' : ['normal', 'normal', 'power', 'bunt'][Math.floor(botRng() * 4)]); }
    else if (s.phase === 'pitchcall') sim.decide((s.grid.find(c => c.edge) || s.grid[Math.floor(botRng() * 5)]).zoneIndex);
    else if (s.phase === 'throw') { const o = s.options.filter(x => x.value !== 'hold'); sim.decide(botRng() < .1 ? 'hold' : o.sort((a, b) => b.chance - a.chance)[0].value); }
    else if (s.phase === 'result' || s.phase === 'announce') sim.proceed();
    events.length = 0;
    sim.step(dt);
    renderer.render(sim.s, dt, opts);
    M.frames++;
    // Shoulders, elbows and wrists, as rendered (before any re-posing below): no joint ever spins.
    // A wrist turning faster than 8 rad/s (15 degrees a frame at 30 fps) is counted; the fastest turn
    // of each joint is kept by animation.
    for (const p of sim.s.players) {
      const m = model(p.id); if (!m) continue;
      if (!m.group.visible) { m.qaJoints = null; continue; }
      m.arms.forEach((arm, i) => {
        const now = [arm.quaternion, arm.userData.lower.quaternion, arm.userData.hand.quaternion], was = m.qaJoints && m.qaJoints[i];
        if (was) ['shoulder', 'elbow', 'wrist'].forEach((joint, j) => {
          const turn = 2 * Math.acos(Math.min(1, Math.abs(was[j].dot(now[j])))) / dt, key = p.anim + (i ? '/L' : '/R'), top = M.jointMax[joint];
          if (!(turn <= (top[key] || 0))) top[key] = turn;
          if (process.env.QA_TRACE && p.pos === process.env.QA_TRACE && i === 1 && joint === 'elbow' && turn > 20) { const fl = sim.s.ball.flight, sw = sim.s.swing; console.log('trace', p.pos, p.anim, 'age ' + (sim.s.clock - (p.animAt || 0)).toFixed(2), 'elbow ' + turn.toFixed(1), 'reachW ' + (m.reachWeight || 0).toFixed(3), 'reachTo ' + (m.reachTo ? 'kept' : '-'), 'flight ' + (fl ? fl.kind + '/' + (fl.reach === p.id ? 'mine' : fl.reach) + '/left ' + (fl.t0 + fl.dur - sim.s.clock).toFixed(2) + (fl.done ? '/done' : '') : '-'), 'swing ' + (sw ? sw.type + (sw.miss ? ' miss' : ' hit') : '-'), 'phase ' + sim.s.phase); }
          if (process.env.QA_JOINT && turn > Number(process.env.QA_JOINT)) { const n = (M.wristLog[joint + key] = (M.wristLog[joint + key] || 0) + 1); if (n <= 4) console.log('joint', joint.padEnd(8), key.padEnd(16), (p.pos || p.role || '').padEnd(3), 'age ' + (sim.s.clock - (p.animAt || 0)).toFixed(2), 'turn ' + turn.toFixed(1), 'ikW ' + (m.ik || []).map(x => x.w.toFixed(2)).join('/'), 'reachW ' + (m.reachWeight || 0).toFixed(2), 'fade ' + (m.fade ? 'on' : '-'), 'drive ' + m.drive, 'holder ' + (sim.s.ball.holder === p.id ? 'me' : '-'), 'flight ' + (sim.s.ball.flight ? (sim.s.ball.flight.done ? 'done' : 'live') : '-'), 'prev ' + (m.prevAnimSeen || '-')); }
          if (joint !== 'wrist') return;
          if (turn > 8) { M.wristSnaps++; push(M.snapBy, key, +turn.toFixed(1)); }
          if (process.env.QA_WRIST && turn > Number(process.env.QA_WRIST)) { const n = (M.wristLog[key] = (M.wristLog[key] || 0) + 1); if (n <= 6) console.log('wrist', key.padEnd(16), (p.pos || p.role || '').padEnd(3), 'age ' + (sim.s.clock - (p.animAt || 0)).toFixed(2), 'turn ' + turn.toFixed(1), 'ikW ' + (m.ik || []).map(x => x.w.toFixed(2)).join('/'), 'reachW ' + (m.reachWeight || 0).toFixed(2), 'top ' + (m.topHand ?? '-'), 'holder ' + (sim.s.ball.holder === p.id ? 'me' : '-'), 'flight ' + (sim.s.ball.flight ? (sim.s.ball.flight.done ? 'done' : 'live') : '-'), 'phase ' + sim.s.phase, 'prev ' + (m.prevAnimSeen || '-'), 'grip ' + JSON.stringify((m.gripDebug || [])[i] || null)); }
        });
        (m.qaJoints = m.qaJoints || [])[i] = now.map(q => q.clone());
      });
    }
    const b = sim.s.ball, f = b.flight;
    // Swing starts and contact.
    for (const e of events) {
      if (e.type === 'swing') { const bp = sim.s.players.find(q => q.id === sim.s.batterId); swingStart = { id: bp.id, anim: bp.anim, at: bp.animAt, miss: !!(sim.s.swing && sim.s.swing.miss), target: sim.s.swing && sim.s.swing.target, measured: false }; }
      if (e.type === 'contact' && swingStart && !swingStart.measured) {
        swingStart.measured = true;
        const batter = Object.assign({}, sim.s.players.find(p => p.id === swingStart.id), { anim: swingStart.anim, animAt: swingStart.at });
        poseAt(batter, swingStart.at + .2);
        const t = swingStart.target, bunt = /bunt/.test(swingStart.anim), gap = batGap(batter.id, new T.Vector3(t.x, t.y, t.z)); push(M.contactBy, bunt ? 'bunt' : 'swing', gap); M.contact.push(gap);
        if (model(batter.id).batGrip) push(M.batIKBy, bunt ? 'bunt' : 'swing', model(batter.id).batGrip.error), M.batIK.push(model(batter.id).batGrip.error);
      }
    }
    if (swingStart && swingStart.miss && !swingStart.measured && sim.s.clock >= swingStart.at + .2) {
      swingStart.measured = true;
      const batter = Object.assign({}, sim.s.players.find(p => p.id === swingStart.id), { anim: swingStart.anim, animAt: swingStart.at }), t = swingStart.target;
      poseAt(batter, swingStart.at + .2); M.missGap.push(batGap(batter.id, new T.Vector3(t.x, t.y, t.z)));
    }
    // A catch: the glove pocket where the flight ended.
    // Only a real catch counts: the flight ending in his glove this frame, or a waiting ball picked up.
    if (b.holder && b.holder !== lastHolder && lastFlight && lastFlight.done && (!lastDone || lastFlight.reach === b.holder) && (lastFlight.catcher === b.holder || lastFlight.reach === b.holder)) {
      const p = sim.s.players.find(q => q.id === b.holder), m = model(b.holder);
      if (p && m && lastFlight.to && process.env.QA_CATCH && ['stretch', 'tag', 'catch'].includes(p.anim)) { const tq = m.arms[1].parent.worldToLocal(new T.Vector3(lastFlight.to.x, lastFlight.to.y, lastFlight.to.z)); const c = Math.cos(m.heading), sn = Math.sin(m.heading), dx = lastFlight.to.x - p.x, dz = lastFlight.to.z - p.z; console.log('catch target', p.anim, p.pos, 'chest frame', [tq.x, tq.y, tq.z].map(n => n.toFixed(2)).join(','), '| his spot frame', [dx * c - dz * sn, lastFlight.to.y, dx * sn + dz * c].map(n => n.toFixed(2)).join(','), 'lunge', (m.lunge || 0).toFixed(2), 'torso', m.torso.rotation.x.toFixed(2)); }
      if (p && m && lastFlight.to) { const pocket = handAt(p, 'glove'); push(M.catches, (p.anim || '?') + (p.pos === 'C' && p.team !== 'ump' ? '/C' : ''), pocket.distanceTo(new T.Vector3(lastFlight.to.x, lastFlight.to.y, lastFlight.to.z))); if (m.reachError != null) M.reachIK.push(m.reachError); }
      // He faces the ball he takes: the angle between the way his body faces and the ball (where he
      // takes it, or where it came from when it comes right into him).
      if (p && m && lastFlight.from) { const at = Math.hypot(lastFlight.to.x - p.x, lastFlight.to.z - p.z) > .3 ? lastFlight.to : lastFlight.from; if (Math.hypot(at.x - p.x, at.z - p.z) > .3) { const d = Math.atan2(at.x - p.x, at.z - p.z) - m.heading; push(M.facing, lastFlight.kind === 'ground' ? 'ground ball' : 'in the air', Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) * 180 / Math.PI); } }
      // A cover taking a force throw has a foot on the bag.
      const nb = p && nearestBase(p);
      if (p && lastFlight.catchAnim === 'stretch' && nb.d < 2.2 && soles.get(p.id)) {
        const gap = Math.min(...soles.get(p.id).filter(s => s.planted).map(s => bagGap(nb.base, s.at)).concat([9]));
        push(B.cover, lastFlight.catchAnim + '@' + nb.base, gap);
        if (gap > .02 && process.env.QA_DEBUG) {
          console.log('cover off bag', p.id, p.pos, p.anim, 'age', (sim.s.clock - p.animAt).toFixed(2), 'gap', gap.toFixed(2), 'dist to bag', nb.d.toFixed(2), 'footOn', JSON.stringify(p.footOn), 'mode', m.legMode, 'path', !!p.path, 'clock', sim.s.clock.toFixed(1));
          if (m.footOn) console.log('   model footOn index', m.footOn.index, 'local', m.footOn.local.x.toFixed(2), m.footOn.local.z.toFixed(2), 'lunge', (m.lunge || 0).toFixed(2), 'heading', m.heading.toFixed(2), 'p.heading', p.heading.toFixed(2));
          if (m.stand) m.stand.forEach((st, i) => { const l = m.group.worldToLocal(st.anchor.clone()); console.log('   foot', i, 'anchor local', l.x.toFixed(2), l.z.toFixed(2), 'step', st.step ? st.step.s.toFixed(2) : '-', 'sole', soles.get(p.id)[i].at.x.toFixed(2), soles.get(p.id)[i].at.z.toFixed(2), 'planted', soles.get(p.id)[i].planted); });
        }
      }
    }
    // A release: the hand where a new flight starts from a robot that held the ball.
    if (f && f !== lastFlight && lastHolder && !b.holder) {
      const p = sim.s.players.find(q => q.id === lastHolder);
      if (p && ['pitch', 'throw', 'toss'].includes(p.anim)) {
        const at = { pitch: 1.0, throw: .28, toss: .35 }[p.anim];
        poseAt(p, p.animAt + at);
        const hand = handAt(p, 'hand');
        push(M.releases, p.anim, hand.distanceTo(new T.Vector3(f.from.x, f.from.y, f.from.z)));
        // The hand in his own frame (from his spot, facing his heading), to calibrate the simulation.
        const m = model(p.id), c = Math.cos(m.heading), sn = Math.sin(m.heading), dx = hand.x - p.x, dz = hand.z - p.z;
        push(M.releaseLocal, p.anim, [dx * c - dz * sn, hand.y - m.group.position.y, dx * sn + dz * c]);
      }
    }
    // The drawn ball never jumps.
    const shown = renderer.ball.position.clone();
    if (lastBall && lastVisible && renderer.ball.visible) { const step = shown.distanceTo(lastBall); if (step > 55 * dt + .06) M.jumps.push({ step: +step.toFixed(2), clock: +sim.s.clock.toFixed(2), key: renderer._ballKey }); }
    lastBall = shown; lastVisible = renderer.ball.visible; lastHolder = b.holder; lastFlight = f; lastDone = !!(f && f.done);
    // Feet and warps.
    for (const p of sim.s.players) {
      const m = model(p.id); if (!m) continue;
      const pp = prevPos.get(p.id); prevPos.set(p.id, { x: p.x, z: p.z });
      if (pp) { const v = Math.hypot(p.x - pp.x, p.z - pp.z) / dt; if (v > 11) M.warps.push({ id: p.id, v: +v.toFixed(1), anim: p.anim }); }
      // The pinned point is the ankle (the leg IK's end): it must not move while the foot is planted.
      const feet = m.legs.map(leg => { const foot = leg.userData.calf.userData.foot, c = foot.localToWorld(new T.Vector3(0, 0, 0)); let low = Infinity; for (const q of [[-.12, -.1645, -.11], [.12, -.1645, -.11], [-.12, -.1645, .26], [.12, -.1645, .26]]) low = Math.min(low, foot.localToWorld(new T.Vector3(...q)).y); return { c, low }; });
      const ground = m.group.position.y, lowest = Math.min(feet[0].low, feet[1].low) - ground;
      if (p.anim !== 'slide' && !['celebrate', 'wall'].includes(p.anim)) M.sole.push(lowest);
      const prev = prevFeet.get(p.id), speed = m.velocity, locks = (m.locks || []).map(l => l && l.world);
      // A planted foot is one the gait has pinned to the ground (the same pin in both frames).
      if (prev && speed > 1 && p.anim !== 'slide') for (let i = 0; i < 2; i++) {
        if (locks[i] && locks[i] === prev.locks[i]) push(M.slip, speed > 4.5 ? 'run' : 'walk', Math.hypot(feet[i].c.x - prev.feet[i].c.x, feet[i].c.z - prev.feet[i].c.z) / dt / speed);
      }
      // A standing foot that is not stepping must not move at all.
      const anchors = m.legMode === 'stand' && m.stand ? m.stand.map(st => !st.step && st.anchor) : [null, null];
      if (prev && prev.anchors) for (let i = 0; i < 2; i++) if (anchors[i] && anchors[i] === prev.anchors[i]) M.stand.push(Math.hypot(feet[i].c.x - prev.feet[i].c.x, feet[i].c.z - prev.feet[i].c.z));
      // A standing foot that is not stepping is flat on the ground (not floating, not sunk).
      for (let i = 0; i < 2; i++) if (anchors[i] && !['slide', 'celebrate', 'wall'].includes(p.anim)) { const off = feet[i].low - groundAt(feet[i].c.x, feet[i].c.z); M.standFloat.push(Math.abs(off)); if (Math.abs(off) > .03) push(M.floatBy, p.anim, +off.toFixed(3)); }
      prevFeet.set(p.id, { feet, locks, anchors });
      if (M.frames % 2 === 0 && p.team !== 'ump') for (const [k, gap] of Object.entries(clip.clearance(m))) { const key = (p.anim || '?') + '  ' + k; if (!selfClip[key] || gap < selfClip[key].gap) selfClip[key] = { gap, clock: +sim.s.clock.toFixed(1), id: p.id };
        if (process.env.QA_SET && p.anim === 'set' && k === 'forearms' && gap < -.05) { const W = o => { const w = o.getWorldPosition(new T.Vector3()), l = m.arms[0].parent.worldToLocal(w); return [l.x, l.y, l.z].map(n => n.toFixed(2)).join(','); }; console.log('set clip', sim.s.clock.toFixed(2), 'age', (sim.s.clock - p.animAt).toFixed(2), 'holder', sim.s.ball.holder, 'reachW', (m.reachWeight || 0).toFixed(2), 'ikW', (m.ik || []).map(x => x.w.toFixed(2)).join('/'), 'R elbow', W(m.arms[0].userData.lower), 'R wrist', W(m.arms[0].userData.hand), 'L elbow', W(m.arms[1].userData.lower), 'L wrist', W(m.arms[1].userData.hand), 'heading', m.heading.toFixed(2), 'p.heading', p.heading.toFixed(2)); } }
      // Soles (the middle of each foot) and whether each is down on the ground.
      const sole = m.legs.map((leg, i) => { const at = leg.userData.calf.userData.foot.localToWorld(new T.Vector3(0, -.1645, .075)); return { at, planted: feet[i].low - ground < .03 || p.anim === 'slide' }; });
      soles.set(p.id, sole);
      // A runner's visit to a base: passing it, stopping on it or sliding into it.
      if (p.team === (sim.s.half === 'top' ? 'away' : 'home')) {
        const nb = nearestBase(p); let v = visits.get(p.id);
        // Leaving a base closes an open visit: he ran past it (or slid through it).
        if (v && (nb.base !== v.base || nb.d > 1.9)) {
          if (!v.closed) push(v.slid ? B.arrive : B.pass, v.slid ? 'slide-through@' + v.base : v.base, v.min);
          if (!v.closed && v.min > .02 && process.env.QA_DEBUG) { console.log('pass miss', p.id, v.base, 'gap', v.min.toFixed(3), 'touchdowns', JSON.stringify(v.downs)); if (touchLog.has(p.id)) console.log('   ' + touchLog.get(p.id).slice(-30).map(x => JSON.stringify(x)).join(String.fromCharCode(10) + '   ')); }
          touchLog.delete(p.id);
          visits.delete(p.id); v = null;
        }
        // (Only coming in to a base: a batter leaving the box is not a visit to home.)
        const toward = p.path && p.path.length && ((p.path[0].x - p.x) * (BASES[nb.base].x - p.x) + (p.path[0].z - p.z) * (BASES[nb.base].z - p.z)) > 0;
        if (!v && nb.d <= 1.3 && ['run', 'slide', 'trot'].includes(p.anim) && toward && !(nb.base === 'home' && p.id === sim.s.batterId)) { v = { base: nb.base, min: Infinity, slid: false, closed: false }; visits.set(p.id, v); }
        if (v && !v.closed) {
          v.min = Math.min(v.min, ...sole.filter(s => s.planted).map(s => bagGap(v.base, s.at)));
          // Where each foot came down near the bag (debugging the stride targeting).
          if (process.env.QA_DEBUG) { v.downs = v.downs || []; const locks = (m.locks || []).map(l => l && l.world); locks.forEach((w, i) => { if (w && w !== (v.lastLocks || [])[i]) v.downs.push({ foot: i, gap: +bagGap(v.base, w).toFixed(3), scale: +(m.strideScale || 1).toFixed(2), touch: (() => { const tt = renderer._touchAhead(p); return tt ? +tt.d.toFixed(2) + '/' + tt.lat.toFixed(2) : null; })() }); }); v.lastLocks = locks; }
          if (p.anim === 'slide') v.slid = true;
          if (!p.path && m.velocity < .3) {
            v.closed = true; push(B.arrive, (v.slid ? 'slide@' : 'stop@') + v.base, v.min);
            // A tag: the glove comes down on the runner's nearest shoe as he gets there (the gap from the
            // glove's pocket to the shoe, a box in the ankle's frame; 0 is touching). A runner who came in
            // standing up scored or held, and there was nothing to tag.
            const holder = sim.s.players.find(q => q.id === sim.s.ball.holder);
            if (holder && holder.anim === 'tag' && v.slid && nearestBase(holder).base === v.base) { const g = handAt(holder, 'glove'); const shoe = leg => { const q = leg.userData.calf.userData.foot.worldToLocal(g.clone()); return Math.hypot(Math.max(Math.abs(q.x) - .12, 0), Math.max(q.y, -.1645 - q.y, 0), Math.max(q.z - .26, -.11 - q.z, 0)); }; B.tags.push(Math.min(...m.legs.map(shoe))); }
          }
        }
      }
      for (const leg of m.legs) { const k = leg.userData.calf.rotation.x; if (k < -.05 || k > 2.5) { M.knees++; push(M.kneeBy, p.anim + (p.pos === 'C' ? '/C' : ''), +k.toFixed(2)); } }
      for (const arm of m.arms) { const e = 2 * Math.acos(Math.min(1, Math.abs(arm.userData.lower.quaternion.w))); if (e > 2.75) { M.elbows++; push(M.elbowBy, p.anim, +e.toFixed(2)); if (process.env.QA_ELBOW) console.log('elbow', p.id, p.anim, 'age', (sim.s.clock - p.animAt).toFixed(2), 'fold', e.toFixed(2), 'arm', arm === m.arms[0] ? 'R' : 'L', 'ikW', (m.ik || []).map(x => x.w.toFixed(2)).join('/'), 'prev anim', m.prevAnimSeen || '-'); } }
      m.prevAnimSeen = m.lastAnimSeen !== p.anim ? m.lastAnimSeen : m.prevAnimSeen; m.lastAnimSeen = p.anim;
    }
    // Bodies never pass through each other.
    const onField = sim.s.players.filter(q => model(q.id));
    for (let i = 0; i < onField.length; i++) for (let j = i + 1; j < onField.length; j++) {
      const a = onField[i], c = onField[j], d = Math.hypot(a.x - c.x, a.z - c.z), key = a.id + '|' + c.id, was = overlapping.has(key);
      if (d < .55 && !was) { overlapping.add(key); B.overlaps.push({ a: a.id + ':' + a.anim + (a.pos ? '/' + a.pos : ''), b: c.id + ':' + c.anim + (c.pos ? '/' + c.pos : ''), d: +d.toFixed(2), clock: +sim.s.clock.toFixed(1), phase: sim.s.phase, cam: sim.s.cam && sim.s.cam.mode }); if (process.env.QA_DEBUG) console.log('overlap', JSON.stringify(B.overlaps[B.overlaps.length - 1])); }
      else if (d >= .65 && was) overlapping.delete(key);
    }
    if (sheets) sheets.frame(events, sheetsTaken);
  }
  const report = {
    frames: M.frames, plays: sim.s.plays, inning: sim.s.inning,
    contact: stats(M.contact), missGap: stats(M.missGap), batIK: stats(M.batIK), reachIK: stats(M.reachIK),
    catches: Object.fromEntries(Object.entries(M.catches).map(([k, v]) => [k, stats(v)])),
    releases: Object.fromEntries(Object.entries(M.releases).map(([k, v]) => [k, stats(v)])),
    slip: Object.fromEntries(Object.entries(M.slip).map(([k, v]) => [k, stats(v)])),
    soleHeight: stats(M.sole.map(Math.abs)), jumps: M.jumps.length, warps: M.warps.length, knees: M.knees, elbows: M.elbows
  };
  console.log('frames ' + report.frames + '  plays ' + report.plays + '  inning ' + report.inning);
  console.log('contact  (ball to the bat, m)      ' + fmt(report.contact));
  console.log('misses   (ball to the bat, m)      ' + fmt(report.missGap));
  console.log('bat grip IK error (m)              ' + fmt(report.batIK));
  for (const k of Object.keys(M.contactBy)) console.log('  ' + k.padEnd(6) + ' contact ' + fmt(stats(M.contactBy[k])) + '   grip IK ' + fmt(stats(M.batIKBy[k] || [])));
  console.log('glove reach IK error (m)           ' + fmt(report.reachIK));
  for (const [k, v] of Object.entries(report.catches)) console.log('catch ' + k.padEnd(14) + ' pocket to ball   ' + fmt(v));
  for (const [k, v] of Object.entries(report.releases)) console.log('release ' + k.padEnd(12) + ' hand to ball     ' + fmt(v));
  for (const [k, v] of Object.entries(M.releaseLocal)) { const mean = [0, 1, 2].map(j => v.reduce((n, q) => n + q[j], 0) / v.length); console.log('release ' + k.padEnd(12) + ' hand in his frame (x, up, ahead) ' + mean.map(n => n.toFixed(3)).join(', ')); }
  for (const [k, v] of Object.entries(report.slip)) console.log('foot slip ' + k.padEnd(10) + ' / body speed     ' + fmt(v));
  console.log('standing feet drift per frame (m)  ' + fmt(stats(M.stand)));
  console.log('sole height off the ground (m)     ' + fmt(report.soleHeight));
  console.log('standing soles off the ground (m)  ' + fmt(stats(M.standFloat)) + (Object.keys(M.floatBy).length ? '  over 3 cm by animation ' + JSON.stringify(Object.fromEntries(Object.entries(M.floatBy).map(([k, v]) => [k, v.length + ' up to ' + Math.max(...v.map(Math.abs))]))) : ''));
  console.log('ball jumps ' + report.jumps + (M.jumps.length ? '  e.g. ' + JSON.stringify(M.jumps.slice(0, 4)) : ''));
  console.log('warps ' + report.warps + (M.warps.length ? '  e.g. ' + JSON.stringify(M.warps.slice(0, 4)) : ''));
  console.log('knees out of range ' + report.knees + '  elbows over-bent ' + report.elbows + (report.knees + report.elbows ? '  by animation ' + JSON.stringify(Object.fromEntries(Object.entries(M.kneeBy).map(([k, v]) => ['knee:' + k, v.length + ' up to ' + Math.max(...v.map(Math.abs))]).concat(Object.entries(M.elbowBy).map(([k, v]) => ['elbow:' + k, v.length + ' up to ' + Math.max(...v)])))) : ''));
  for (const joint of ['shoulder', 'elbow', 'wrist']) { const top = Object.entries(M.jointMax[joint]).sort((a, b) => b[1] - a[1]); console.log((joint + 's: fastest turn (rad/s)').padEnd(35) + top.slice(0, 6).map(([k, v]) => k + ' ' + v.toFixed(1)).join(', ')); }
  console.log('wrists turning over 8 rad/s: ' + M.wristSnaps + ' frames' + (process.env.QA_SNAPS && M.wristSnaps ? '  ' + JSON.stringify(Object.fromEntries(Object.entries(M.snapBy).map(([k, v]) => [k, v.length + ' up to ' + Math.max(...v)]))) : ''));
  // Catches by where the ball came from: 0 degrees is square to it; over 90 he took it with his back to it.
  for (const [k, v] of Object.entries(M.facing)) console.log(('facing the ball, ' + k + ' (deg)').padEnd(35) + fmt(stats(v)) + '   ' + v.filter(a => a > 90).length + ' taken facing away');
  // Bags: 0 means a planted sole is on the bag.
  const touched = list => list.filter(v => v <= .02).length + '/' + list.length + ' on the bag';
  for (const [k, v] of Object.entries(B.cover)) console.log('cover ' + k.padEnd(16) + ' sole to bag  ' + touched(v) + '   ' + fmt(stats(v)));
  for (const [k, v] of Object.entries(B.arrive)) console.log('runner ' + k.padEnd(15) + ' sole to bag  ' + touched(v) + '   ' + fmt(stats(v)));
  for (const [k, v] of Object.entries(B.pass)) console.log('runner passes ' + k.padEnd(8) + ' sole to bag  ' + touched(v) + '   ' + fmt(stats(v)));
  console.log('tags on a slide (glove to shoe, m)  ' + fmt(stats(B.tags)));
  console.log('bodies overlapping ' + B.overlaps.length + (B.overlaps.length ? '  e.g. ' + JSON.stringify(B.overlaps.slice(0, 6)) : ''));
  report.bags = { cover: B.cover, arrive: B.arrive, pass: B.pass, tags: B.tags, overlaps: B.overlaps };
  const sunk = Object.entries(selfClip).filter(([, v]) => v.gap < -.02).sort((a, b) => a[1].gap - b[1].gap);
  console.log('self-clipping deeper than 2 cm: ' + (sunk.length ? sunk.length + ' animation/limb pairs' : 'none'));
  for (const [k, v] of sunk.slice(0, 40)) console.log('  ' + k.padEnd(30) + (v.gap * 100).toFixed(1).padStart(6) + ' cm   ' + v.id + ' @' + v.clock);
  if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify(report, null, 2));
  if (sheets) sheets.finish();
}

/* ── Frame strips: each motion seen from the side, rasterised on the CPU ─────── */
function setupSheets(renderer, sim) {
  const T = THREE, W = 300, H = 220, dir = path.resolve(SHEETS);
  fs.mkdirSync(dir, { recursive: true });
  const jobs = {}, done = new Set();
  const cam = new T.PerspectiveCamera(40, W / H, .1, 600);
  function shoot(name, eye, look) {
    cam.position.set(eye.x, eye.y, eye.z); cam.lookAt(look.x, look.y, look.z); cam.aspect = W / H; cam.updateProjectionMatrix();
    return NR.render(T, renderer.scene, cam, W, H, { ss: 1, sky: ['#05102a', '#1d3a63', '#3d8fa8'] });
  }
  // A job watches one robot: it starts on an animation and grabs frames at the given ages.
  function start(name, p, ages, view) { if (done.has(name) || jobs[name]) return; jobs[name] = { p, anim: p.anim, ages: ages.slice(), view, tiles: [], t0: ['run', 'catcher'].includes(name) ? sim.s.clock : p.animAt }; }
  const side = (p, dist, h, lookH, ang = Math.PI / 2) => { const a = p.heading + ang; return { eye: { x: p.x + Math.sin(a) * dist, y: h, z: p.z + Math.cos(a) * dist }, look: { x: p.x, y: lookH, z: p.z } }; };
  return {
    frame(events) {
      const s = sim.s;
      for (const p of s.players) {
        if (p.anim === 'pitch') start('pitch', p, [0, .3, .5, .7, .85, 1.0, 1.15, 1.4, 1.8], () => side(p, 7, 1.6, 1.1, -Math.PI / 2));
        if (/^swing-(normal|power)/.test(p.anim)) start('swing', p, [0, .08, .14, .2, .26, .34, .5, .8], () => { const a = p.heading; return { eye: { x: p.x + Math.sin(a) * 4.2 + 1.2, y: 1.5, z: p.z + Math.cos(a) * 4.2 - 1.4 }, look: { x: p.x + .35, y: 1.1, z: p.z } }; });
        if (p.anim === 'throw') start('throw', p, [0, .08, .16, .22, .28, .36, .5, .7], () => side(p, 6, 1.5, 1.2));
        if (p.anim === 'field') start('field', p, [0, .1, .2, .35, .5, .7], () => side(p, 5, 1.3, .7));
        if (p.anim === 'slide') start('slide', p, [0, .08, .16, .24, .32, .45], () => side(p, 6, 1.2, .6));
        if (p.anim === 'stretch') start('stretch', p, [0, .15, .3, .5, .7], () => side(p, 5.5, 1.4, 1.0));
        if (p.anim === 'catch-high') start('flycatch', p, [0, .2, .4, .6, .8, 1.0], () => side(p, 7, 2.2, 1.6));
        if (p.anim === 'run' && renderer.models.get(p.id).velocity > 6) start('run', p, [0, .05, .1, .15, .2, .25, .3, .35], () => side(p, 7, 1.3, .9));
        if (p.anim === 'squat' && s.ball.flight && !s.ball.flight.done && s.ball.flight.reach === p.id && s.ball.flight.kind === 'pitch') start('catcher', p, [0, .2, .4, .6, .8, 1.0], () => ({ eye: { x: p.x + 3.5, y: 1.4, z: p.z - 1.8 }, look: { x: p.x, y: .9, z: p.z - .5 } }));
      }
      for (const [name, job] of Object.entries(jobs)) {
        const age = s.clock - job.t0;
        // A job that loses its animation before two frames is dropped and tried again later.
        if (job.p.anim !== job.anim && job.tiles.length < 2) { delete jobs[name]; continue; }
        while (job.ages.length && age >= job.ages[0] - 1e-6) {
          const v = job.view(), img = shoot(name, v.eye, v.look);
          NR.text(img, 4, 4, name + ' ' + age.toFixed(2) + 's', 1, [255, 255, 255], [0, 0, 0]);
          job.tiles.push(img); job.ages.shift();
        }
        if (!job.ages.length) { const file = path.join(dir, name + '.png'); NR.writePNG(file, NR.sheet(job.tiles, Math.min(5, job.tiles.length))); done.add(name); delete jobs[name]; console.log('sheet', file); }
      }
    },
    finish() { for (const [name, job] of Object.entries(jobs)) if (job.tiles.length) { const file = path.join(dir, name + '.png'); NR.writePNG(file, NR.sheet(job.tiles, Math.min(5, job.tiles.length))); console.log('sheet (partial)', file); } }
  };
}
main();
