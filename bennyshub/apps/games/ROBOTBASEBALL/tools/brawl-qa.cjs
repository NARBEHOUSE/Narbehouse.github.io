/**
 * Robot Baseball — the benches-clearing brawl, measured (dev only, Node; no browser).
 * Plays seeded games into a third hit batter and runs the brawl through the real simulation and rig:
 *   start     how soon the first punch lands after the benches clear
 *   punches   every punch at the instant it lands: knuckles against where it is aimed (the visor, the
 *             chest, a shoulder) and that the robot throwing it faces his man at punching distance
 *   air       anyone throwing a punch at nobody (his man not in front of him within reach)
 *   jaw       robots shouting at each other: squared up and close
 *   clip      limbs into their own robot (tools/rig-clip.cjs) and into the robot they fight
 *   hands     hands that miss where they are sent (punches, the shouting poses, a part held)
 *   pieces    a knocked-off part lying on the grass, nobody walking through it, the owner's hands on
 *             it, and no jump when it goes back on
 *   bumps     robots running into each other on the way in and back
 *   after     the hit batter (and anyone forced) on his bag, and back to the pitch
 *   length    from the benches clearing to the next pitch
 *
 *   node tools/brawl-qa.cjs [seeds=3,5,8,11,21] [--away] [--calm] [--runners]
 *   (--away: you are the visitors; --calm: reduced motion; --runners: men on first and third)
 */
'use strict';
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const GAME = process.env.GAME || path.join(__dirname, '..');
const NR = require(path.join(GAME, '..', 'NARBEKART', 'tools', 'node_render.cjs'));
const args = process.argv.slice(2), SEEDS = (args.find(a => !a.startsWith('--')) || '3,5,8,11,21').split(',').map(Number);
const AWAY = args.includes('--away'), CALM = args.includes('--calm'), RUNNERS = args.includes('--runners');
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
const T = THREE, Sim = BaseballSim, BRAWL = Sim.BRAWL, PI = Math.PI;
const rigClip = require(path.join(GAME, 'tools', 'rig-clip.cjs')), clip = rigClip.make(T);
const TEAMS = { away: { id: 'blue', name: 'Blueborgs', colorName: 'Blue', short: 'BLU', color: '#2b5cd9', accent: '#6b9bff' }, home: { id: 'red', name: 'Rustbots', colorName: 'Red', short: 'RST', color: '#d92b2b', accent: '#ff6b6b' } };
const seeded = seed => { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; };
const FPS = 60, dt = 1 / FPS;
const SCRAP = new Set(['jaw', 'brawl', 'reel', 'pickup', 'refit', 'dust']);
const stats = list => { const a = list.slice().sort((x, y) => x - y); return a.length ? { n: a.length, median: a[a.length >> 1], max: a[a.length - 1], min: a[0] } : { n: 0 }; };
const cm = v => (v * 100).toFixed(1) + ' cm';

// Into the third hit batter: the player pitches inside until it happens.
function intoBrawl(seed) {
  const renderer = new window.BaseballRenderer({ clientWidth: 640, clientHeight: 360, appendChild() {} });
  const events = [], sim = new Sim({ battingMode: 'pick', playerIsAway: AWAY, pace: 1, reducedMotion: CALM }, e => events.push(e), seeded(seed));
  const ro = { teams: TEAMS, playerSide: AWAY ? 'away' : 'home', reducedMotion: CALM };
  const frame = () => { sim.step(dt); renderer.render(sim.s, dt, ro); };
  const skip = () => { let n = 0; while (sim.s.phase !== 'pitchcall' && n++ < 40000) { const s = sim.s; if (s.phase === 'throw') sim.decide(s.options[0].value); else if (['result', 'announce'].includes(s.phase)) sim.proceed(); else if (s.phase === 'atbat') sim.decide('normal'); sim.step(1 / 30); } };
  for (let tries = 0; tries < 40; tries++) {
    skip();
    sim.s.hbpEscalation = 2; sim.s.riskyStreaks.player = 7; events.length = 0;
    // (With --runners, men on first and third: the walk forces the man on first along.)
    if (RUNNERS) { const side = sim.battingSide(), free = sim.s.players.filter(p => p.team === side && p.id !== sim.s.batterId && !p.path); for (const [base, p] of [['first', free[1]], ['third', free[3]]]) { sim.s.bases[base] = p.id; const at = sim.standSpot(base); p.x = at.x; p.z = at.z; } }
    const risky = sim.s.grid && sim.s.grid.find(c => c.risk); sim.decide(risky ? risky.zoneIndex : 0);
    for (let i = 0; i < 600; i++) { frame(); if (events.some(e => e.type === 'benches')) return { sim, renderer, events, frame }; if (['result', 'announce', 'pitchcall'].includes(sim.s.phase)) break; }
    while (['result', 'announce'].includes(sim.s.phase)) { sim.proceed(); sim.step(1 / 30); }
  }
  return null;
}

// The other robot's body, as rig-clip sizes it: chest (hexagonal shell), hips, head (when it is on).
function bodyGap(model, w) {
  model.group.updateMatrixWorld(true);
  const torso = model.arms[0].parent, chest = rigClip.chestGap(torso.worldToLocal(w.clone()));
  const hipsQ = model.body.worldToLocal(w.clone()), P = clip.PARTS.hips, d = [0, 1, 2].map(k => Math.abs(hipsQ.getComponent(k) - P.center[k]) - P.half[k]);
  const hips = Math.hypot(...d.map(v => Math.max(v, 0))) || Math.max(...d);
  const head = model.head.visible ? w.distanceTo(model.head.localToWorld(new T.Vector3(...clip.PARTS.head.center))) - clip.PARTS.head.radius : 9;
  const m = Math.min(chest, hips, head);
  return { gap: m, part: m === chest ? 'chest' : m === hips ? 'hips' : 'head' };
}
// A robot's limbs (hand, forearm, upper arm) against another robot's body, and against his limbs.
function limbsInto(model, other, skipHand = -1) {
  let worst = { gap: 9 };
  const consider = (g, r, what) => { const v = g.gap - r; if (v < worst.gap) worst = { gap: v, what: what + '/' + g.part }; };
  const bones = m => m.arms.map((arm, i) => arm.visible ? [arm.getWorldPosition(new T.Vector3()), arm.userData.lower.getWorldPosition(new T.Vector3()), arm.userData.hand.getWorldPosition(new T.Vector3()), arm.userData.hand.localToWorld(new T.Vector3(0, -.05, .01))] : null);
  const mine = bones(model), theirs = bones(other);
  mine.forEach((b, i) => {
    if (!b) return;
    const [sh, el, wr, hand] = b, side = i ? 'L' : 'R';
    for (let n = 0; n <= 8; n++) { consider(bodyGap(other, sh.clone().lerp(el, n / 8)), clip.R.upper, 'upper' + side); consider(bodyGap(other, el.clone().lerp(wr, n / 8)), clip.R.forearm, 'forearm' + side); }
    if (i !== skipHand) consider(bodyGap(other, hand), clip.R.hand, 'hand' + side);
    // Hands and forearms against his hands and forearms.
    theirs.forEach((o, j) => {
      if (!o || i === skipHand) return;
      for (let a = 0; a <= 6; a++) for (let c = 0; c <= 6; c++) { const d = el.clone().lerp(wr, a / 6).distanceTo(o[1].clone().lerp(o[2], c / 6)) - 2 * clip.R.forearm; if (d < worst.gap) worst = { gap: d, what: 'forearm' + side + '/his forearm' + (j ? 'L' : 'R') }; }
      const d = hand.distanceTo(o[3]) - 2 * clip.R.hand; if (d < worst.gap) worst = { gap: d, what: 'hand' + side + '/his hand' + (j ? 'L' : 'R') };
    });
  });
  return worst;
}

const R = { after: [], batter: null, bump: [], foeBy: {}, bigPunch: [], start: [], punch: [], punchAway: [], air: [], jawAngle: [], jawDist: [], fightDist: [], self: {}, foe: [], foeWhere: [], hands: {}, rest: [], grip: [], snap: [], walkOver: [], length: [], knocks: 0, pickups: 0, punches: 0, worstPunch: null, worstFoe: null, worstHand: {} };
const pushWorst = (bucket, key, gap, where) => { if (!bucket[key] || gap < bucket[key].gap) bucket[key] = { gap, where }; };
for (const seed of SEEDS) {
  const b = intoBrawl(seed);
  if (!b) { console.log('seed', seed, ': no third hit batter'); continue; }
  const { sim, renderer } = b, s = sim.s, t0 = sim.t, model = id => renderer.models.get(id);
  const done = new Set(), pieceAt = new Map(); R.batter = s.batterId;
  let first = null, n = 0;
  // (Through the brawl and on until the hit batter is on his bag and everyone is back.)
  while ((s.scuffle || ['benches', 'runner'].includes(s.cam.mode) && s.players.some(p => p.path)) && n++ < FPS * 40) {
    if (['result', 'announce'].includes(s.phase)) sim.proceed();
    const before = sim.t;
    b.frame();
    const now = sim.t;
    for (const p of s.players) {
      if (p.team === 'ump') continue;
      const m = model(p.id), br = p.brawl, foeP = br && s.players.find(q => q.id === br.foe), foe = foeP && model(foeP.id);
      // Punches landing this frame (the frame that crosses the moment it lands).
      if (br) for (const pu of br.punches) if (pu.by === p.id && pu.at > before && pu.at <= now && !done.has(pu)) {
        done.add(pu); R.punches++;
        if (first == null) first = pu.at - t0;
        const knuckles = m.arms[pu.hand].userData.hand.localToWorld(new T.Vector3(0, -.08, .012)), aim = renderer._punchSpot(foe, pu);
        const miss = knuckles.distanceTo(aim); if (pu.big) R.bigPunch.push(miss); else R.punch.push(miss);
        if (!pu.big && (!R.worstPunch || miss > R.worstPunch.miss)) R.worstPunch = { miss, where: 'seed ' + seed + ' ' + p.id + ' ' + pu.aim + ' hand ' + pu.hand + ' @' + (pu.at - t0).toFixed(2) };
        const d = Math.hypot(p.x - foeP.x, p.z - foeP.z), face = Math.abs(Math.atan2(Math.sin(Math.atan2(foeP.x - p.x, foeP.z - p.z) - m.heading), Math.cos(Math.atan2(foeP.x - p.x, foeP.z - p.z) - m.heading)));
        R.fightDist.push(d);
        if (d > BRAWL.GAP + .2 || face > .35 || p.anim !== 'brawl') R.air.push('seed ' + seed + ' ' + p.id + ' @' + (pu.at - t0).toFixed(2) + ' dist ' + d.toFixed(2) + ' facing off ' + face.toFixed(2) + ' anim ' + p.anim);
      }
      // Shouting at each other once both are there.
      if (p.anim === 'jaw' && br && br.met != null && foeP && !p.path) {
        const d = Math.hypot(p.x - foeP.x, p.z - foeP.z), face = Math.abs(Math.atan2(Math.sin(Math.atan2(foeP.x - p.x, foeP.z - p.z) - m.heading), Math.cos(Math.atan2(foeP.x - p.x, foeP.z - p.z) - m.heading)));
        if (now - br.met > .5) { R.jawAngle.push(face); R.jawDist.push(d); }
      }
      if (!SCRAP.has(p.anim)) continue;
      // Own body (no head checks once his head is off; nothing for an arm he has lost).
      const lostHead = !m.head.visible, lost = [0, 1].filter(i => !m.arms[i].visible);
      for (const [k, gap] of Object.entries(clip.clearance(m))) {
        if (lostHead && /head/.test(k)) continue;
        // (Just put back on, his hands are still on it as they let go: his own head, or the forearm he held.)
        if (m.letGo && (m.letGo.head ? /^(hand|forearm).*\/head$/.test(k) : k === 'forearms')) continue;
        if (lost.some(i => k.includes(i ? 'L/' : 'R/')) || (lost.length && k === 'forearms')) continue;
        pushWorst(R.self, p.anim + ' ' + k, gap, 'seed ' + seed + ' ' + p.id + ' @' + (now - t0).toFixed(2));
      }
      // Into the robot he is up against (a punch's own knuckles touching what they hit is the point).
      if (foe && ['jaw', 'brawl', 'reel'].includes(p.anim)) {
        const punching = br.punches.find(pu => pu.by === p.id && now >= pu.at - BRAWL.WIND && now <= pu.at + BRAWL.BACK);
        const hit = limbsInto(m, foe, punching ? punching.hand : -1);
        if (punching) { const kn = bodyGap(foe, m.arms[punching.hand].userData.hand.localToWorld(new T.Vector3(0, -.08, .012))); if (kn.gap < hit.gap) { hit.gap = kn.gap; hit.what = 'knuckles/' + kn.part; } }
        const gap = hit.gap;
        R.foe.push(gap);
        if (gap < -.02) { const key = p.anim + ' ' + hit.what; R.foeBy[key] = R.foeBy[key] || { n: 0, gap: 0 }; R.foeBy[key].n++; if (gap < R.foeBy[key].gap) { R.foeBy[key].gap = gap; R.foeBy[key].where = 'seed ' + seed + ' ' + p.id + ' vs ' + foeP.id + ' @' + (now - t0).toFixed(2) + (p.anim === 'jaw' ? ' foe ' + foeP.anim : ''); } }
        if (!R.worstFoe || gap < R.worstFoe.gap) R.worstFoe = { gap, where: 'seed ' + seed + ' ' + p.id + ' ' + p.anim + ' ' + hit.what + ' @' + (now - t0).toFixed(2) };
      }
      // Hands that do not get where they are sent (fully weighted ones).
      if (m.ik) m.ik.forEach((ik, i) => {
        if (!ik.free || ik.w < .98 || !m.arms[i].visible) return;
        const torso = m.arms[i].parent, at = m.arms[i].userData.hand.localToWorld(new T.Vector3(...(ik.contact || [0, 0, 0])));
        const miss = torso.worldToLocal(at).distanceTo(new T.Vector3(...ik.t));
        (R.hands[p.anim] = R.hands[p.anim] || []).push(miss); pushWorst(R.worstHand, p.anim, -miss, 'seed ' + seed + ' ' + p.id + ' hand ' + i + ' @' + (now - t0).toFixed(2));
      });
    }
    // Robots into each other's bodies (middles closer than two chests; his own man stands GAP off).
    for (let i = 0; i < s.players.length; i++) for (let j = i + 1; j < s.players.length; j++) {
      const p = s.players[i], q = s.players[j], d = Math.hypot(p.x - q.x, p.z - q.z);
      if (d < .55) R.bump.push('seed ' + seed + ' ' + p.id + ' & ' + q.id + ' ' + d.toFixed(2) + ' m @' + (now - t0).toFixed(2));
    }
    // The pieces: lying on the grass, nobody walking through them, the swap back on.
    for (const L of renderer.loose || []) {
      const owner = s.players.find(q => q.id === L.owner), k = owner && owner.knock;
      if (!k || L.done) continue;
      if (!pieceAt.has(L)) { pieceAt.set(L, { rested: false }); R.knocks++; }
      const info = pieceAt.get(L);
      if (now - k.at > k.fly + .4 && !['pickup', 'refit'].includes(owner.anim)) {
        L.piece.updateMatrixWorld(true);
        const box = new T.Box3(); L.piece.traverse(o => { if (!o.isMesh) return; for (let a = o; a && a !== L.piece.parent; a = a.parent) if (!a.visible) return; o.geometry.computeBoundingBox(); box.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld)); });
        if (!info.rested) { info.rested = true; R.rest.push(Math.abs(box.min.y)); }
        // Nobody's feet through it (its owner stands over it to pick it up).
        for (const q of s.players) { if (q.id === L.owner) continue; const qm = model(q.id); for (const leg of qm.legs) { const f = leg.userData.calf.userData.foot.getWorldPosition(new T.Vector3()); const c = box.clampPoint(f, new T.Vector3()); if (f.distanceTo(c) < .08) R.walkOver.push('seed ' + seed + ' ' + q.id + ' over ' + L.owner + "'s " + k.part + ' @' + (now - t0).toFixed(2)); } }
      }
      // His hands on it from the moment they close on it.
      if (['pickup', 'refit'].includes(owner.anim) && (owner.anim === 'refit' || now - owner.animAt >= BRAWL.GRAB)) {
        const om = model(owner.id); om.ik.forEach((ik, i) => { if (ik.free && ik.contact && om.arms[i].visible && ik.w > .9) { const at = om.arms[i].userData.hand.localToWorld(new T.Vector3(...ik.contact)); R.grip.push(om.arms[i].parent.worldToLocal(at).distanceTo(new T.Vector3(...ik.t))); } });
        info.last = { pos: L.piece.getWorldPosition(new T.Vector3()), q: L.piece.getWorldQuaternion(new T.Quaternion()) };
        if (!info.picked) { info.picked = true; R.pickups++; }
      }
    }
    // A part that has just gone back on: where it shows against where the copy was last drawn.
    for (const [L, info] of pieceAt) if (L.done && info.last && !info.snapped) {
      info.snapped = true; L.part.updateWorldMatrix(true, false);
      const pos = L.part.getWorldPosition(new T.Vector3()), q = L.part.getWorldQuaternion(new T.Quaternion());
      R.snap.push({ move: pos.distanceTo(info.last.pos), turn: 2 * Math.acos(Math.min(1, Math.abs(q.dot(info.last.q)))), where: 'seed ' + seed + ' ' + L.owner });
    }
  }
  // Then the play finishes: the hit batter (and anyone forced) on his bag, back to the pitch.
  for (let k = 0; k < FPS * 20 && !['pitchcall', 'atbat'].includes(s.phase); k++) { if (['result', 'announce'].includes(s.phase)) sim.proceed(); b.frame(); }
  const onBase = Object.entries(s.bases).filter(([, id]) => id).map(([k, id]) => k + ':' + id).join(' ');
  R.after.push('seed ' + seed + ': ' + s.phase + ', bases ' + (onBase || 'empty') + ', batter was ' + R.batter);
  R.start.push(first);
  R.length.push(sim.t - t0);
  console.log('seed ' + seed + ': first punch lands ' + (first == null ? 'never' : first.toFixed(2) + ' s') + ' after the benches clear, back to the pitch at ' + (sim.t - t0).toFixed(1) + ' s');
}
const st = (name, list, f = cm) => { const x = stats(list); console.log(name.padEnd(34) + (x.n ? 'n ' + x.n + '  median ' + f(x.median) + '  max ' + f(x.max) : 'n 0')); };
console.log('\npunches thrown ' + R.punches + ', parts knocked off ' + R.knocks + ', picked up ' + R.pickups);
st('first punch lands after (s)', R.start.filter(v => v != null), v => v.toFixed(2) + ' s');
st('knuckles to where it lands', R.punch); st('  the big ones', R.bigPunch); if (R.worstPunch) console.log('  worst: ' + R.worstPunch.where);
st('punch distance (middles)', R.fightDist, v => v.toFixed(2) + ' m');
console.log('punches at nobody'.padEnd(34) + R.air.length + (R.air.length ? '\n  ' + R.air.slice(0, 8).join('\n  ') : ''));
st('shouting: facing off his man', R.jawAngle, v => (v * 180 / PI).toFixed(1) + '°');
st('shouting: distance (middles)', R.jawDist, v => v.toFixed(2) + ' m');
console.log('limbs into the other robot > 2 cm'.padEnd(34) + (Object.keys(R.foeBy).length ? '(frames)' : 'none'));
for (const [k, v] of Object.entries(R.foeBy).sort((a, b) => a[1].gap - b[1].gap).slice(0, 12)) console.log('  ' + k.padEnd(36) + cm(v.gap).padStart(9) + '  x' + String(v.n).padEnd(5) + v.where);
const deep = Object.entries(R.self).filter(([, v]) => v.gap < -.02).sort((a, b) => a[1].gap - b[1].gap);
console.log('limbs into his own body > 2 cm'.padEnd(34) + (deep.length ? '' : 'none'));
for (const [k, v] of deep.slice(0, 14)) console.log('  ' + k.padEnd(30) + cm(v.gap).padStart(9) + '  ' + v.where);
for (const [anim, list] of Object.entries(R.hands)) st('hand off its target: ' + anim, list);
st('parts lying: lowest point off grass', R.rest);
const bumps = [...new Set(R.bump.map(w => w.replace(/ [0-9.]+ m @.*/, '')))];
console.log('robots into each other (< 0.55 m)'.padEnd(34) + R.bump.length + ' frames' + (R.bump.length ? '\n  ' + bumps.slice(0, 6).join('\n  ') + '\n  closest: ' + R.bump.slice().sort((a, b) => parseFloat(a.split(' ').slice(-3)[0]) - parseFloat(b.split(' ').slice(-3)[0]))[0] : ''));
console.log('robots walking through a part'.padEnd(34) + R.walkOver.length + (R.walkOver.length ? '\n  ' + [...new Set(R.walkOver.map(w => w.replace(/ @.*/, '')))].slice(0, 6).join('\n  ') : ''));
st('hands off the part they hold', R.grip);
st('part going back on: jump', R.snap.map(x => x.move)); st('part going back on: turn', R.snap.map(x => x.turn), v => (v * 180 / PI).toFixed(1) + '°');
st('benches clear to next pitch', R.length, v => v.toFixed(1) + ' s');
for (const line of R.after) console.log(line);
