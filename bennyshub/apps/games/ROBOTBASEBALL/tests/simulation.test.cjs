'use strict';
// Robot Baseball simulation: Benny's Baseball's rules, the bases and the robots' running.
// Node only:  node --test bennyshub/apps/games/ROBOTBASEBALL/tests/simulation.test.cjs
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path');
const Sim = require(path.join(__dirname, '..', 'js', 'simulation.js'));
const { RULES, BASES } = Sim, { basePlan, raceToFirst, pitchProfile } = Sim.rules;
const seeded = seed => { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; };

// A sensible player for whole games: swings at strikes, takes balls, makes the likeliest throw.
function playGame(seed, mode = 'pick') {
  const rng = seeded(seed), bot = seeded(seed * 31 + 5), sim = new Sim({ battingMode: mode, pace: 1 }, () => {}, rng);
  for (let t = 0; sim.s.phase !== 'final' && t < 60 * 60 * 2; t += 1 / 30) {
    const s = sim.s;
    if (s.phase === 'atbat') { const o = s.options.map(x => x.value); sim.decide(o.includes('ready') ? 'ready' : !s.pitch.profile.strike ? 'take' : ['normal', 'power', 'bunt'][Math.floor(bot() * 3)]); }
    else if (s.phase === 'pitchcall') sim.decide((s.grid.find(c => c.edge) || s.grid[0]).zoneIndex);
    else if (s.phase === 'throw') sim.decide(s.options.filter(o => o.value !== 'hold').sort((a, b) => b.chance - a.chance)[0].value);
    else if (s.phase === 'result' || s.phase === 'announce') sim.proceed();
    else if (s.phase === 'swing') { const c = s.charge; if (c && !c.pressed && c.flight && c.progress > .3) sim.chargeStart(); if (c && c.pressed && !c.result && c.progress > .86) sim.chargeRelease(); }
    sim.step(1 / 30);
  }
  return sim;
}

test('the rules are Benny\'s Baseball\'s: three strikes, four balls, three outs, nine innings', () => {
  assert.deepEqual({ ...RULES }, { MAX_STRIKES: 3, MAX_BALLS: 4, MAX_OUTS: 3, INNINGS: 9 });
});

test('runners move as the play says', () => {
  const loaded = { first: 'a', second: 'b', third: 'c' };
  const walk = basePlan('Walk', loaded, 'batter', 0);
  assert.deepEqual(walk.scored, ['c']);
  assert.deepEqual(walk.after, { first: 'batter', second: 'a', third: 'b' });
  const single = basePlan('Single', { first: null, second: 'b', third: null }, 'batter', 0);
  assert.deepEqual(single.after, { first: 'batter', second: 'b', third: null }, 'only forced runners move on a single');
  const slam = basePlan('Home Run', loaded, 'batter', 0);
  assert.equal(slam.scored.length, 4);
  assert.deepEqual(slam.after, { first: null, second: null, third: null });
});

test('the race to first is out exactly when the throw beats the runner', () => {
  const rng = seeded(11);
  for (let i = 0; i < 200; i++) { const race = raceToFirst(rng); assert.equal(race.out, Math.max(race.ballAtBag, .12) < race.runnerTime); }
});

test('the strike zone is the plate\'s corners, knees to letters', () => {
  for (const loc of ['Middle', 'High Middle', 'Low Middle', 'Inside', 'Low Inside', 'High Inside', 'High Outside']) {
    const p = pitchProfile('Fastball', loc), at = Sim.plateCrossing(p.x, p.y);
    assert.ok(Math.abs(at.x) <= .22 + 1e-9 && at.y >= .75 - 1e-9 && at.y <= 1.35 + 1e-9, loc);
  }
});

test('runners stand on the bag and covers set up beside it', () => {
  const sim = new Sim({}, () => {}, seeded(3));
  for (const base of ['first', 'second', 'third']) {
    const b = BASES[base], stand = sim.standSpot(base), cover = sim.coverSpot(base);
    assert.ok(Math.hypot(stand.x - b.x, stand.z - b.z) < .2, base + ': the runner stands on the bag');
    const off = Math.hypot(cover.x - b.x, cover.z - b.z);
    assert.ok(off > .35 && off < .6, base + ': the cover is beside the bag, a foot on it');
  }
});

test('a timed run arrives on time, speeding up and braking like a robot', () => {
  const sim = new Sim({}, () => {}, seeded(4)), p = sim.s.players.find(q => q.team !== 'ump');
  p.x = 0; p.z = 0; p.v = 0;
  sim.goTimed(p, [{ x: 20, z: 0 }], 3.5);
  let t = 0, top = 0, first = null;
  while (p.path && t < 6) { sim._move(1 / 120); t += 1 / 120; top = Math.max(top, p.v); if (first === null) first = p.v; }
  assert.ok(Math.abs(t - 3.5) < .05, 'arrives at 3.5 s, got ' + t.toFixed(3));
  assert.ok(first < 1, 'starts from a standstill'); assert.ok(top <= 9 + 1e-9, 'never faster than a robot runs');
});

test('whole games play to a final, in both batting modes, and the line score adds up', () => {
  for (const [seed, mode] of [[101, 'pick'], [202, 'charge']]) {
    const sim = playGame(seed, mode), s = sim.s;
    assert.equal(s.phase, 'final', mode + ' game reaches the final');
    assert.ok(s.inning >= RULES.INNINGS);
    for (const side of ['away', 'home']) assert.equal(s.line[side].reduce((n, r) => n + (r || 0), 0), s.score[side], side + ' line score');
    assert.notEqual(s.score.away, s.score.home, 'no ties');
  }
});

test('Hold to Charge: the ball glows green for over 3 s and a release 1.2 s late still times well', () => {
  const sim = new Sim({ battingMode: 'charge', pace: 1 }, () => {}, seeded(9));
  for (let t = 0; sim.s.phase !== 'atbat' && t < 600; t += 1 / 30) {
    const s = sim.s;
    if (s.phase === 'pitchcall') sim.decide(s.grid[0].zoneIndex); else if (s.phase === 'throw') sim.decide(s.options[0].value); else if (['result', 'announce'].includes(s.phase)) sim.proceed();
    sim.step(1 / 30);
  }
  assert.equal(sim.s.phase, 'atbat', 'your at-bat comes round');
  sim.decide('ready');
  let t = 0, greenFrom = null, greenTo = null, perfectAt = null, late = null;
  for (; sim.s.charge && t < 15; t += 1 / 120) {
    const c = sim.s.charge;
    if (c.inZone) { if (greenFrom === null) greenFrom = t; greenTo = t; }
    if (perfectAt === null && c.progress >= Sim.TIMING.PERFECT) { perfectAt = t; sim.chargeStart(); }
    if (perfectAt !== null && late === null && t >= perfectAt + 1.2) { sim.chargeRelease(); late = c.result; }
    sim.step(1 / 120);
  }
  assert.ok(greenTo - greenFrom > 3, 'green for ' + (greenTo - greenFrom).toFixed(2) + ' s');
  assert.ok(greenTo - perfectAt > 1.2, 'still green ' + (greenTo - perfectAt).toFixed(2) + ' s after perfect');
  assert.ok(late && Math.abs(late.progress - Sim.TIMING.PERFECT) / Sim.TIMING.WINDOW <= .4, 'a release 1.2 s late times as a good swing');
});

test('a double or triple to your outfield stops for your throw, and the throw decides the play', () => {
  // [hit, runners on, throw, out?] → what the bases, outs and score must be afterwards.
  const cases = [['Double', {}, 'second', true], ['Double', {}, 'second', false], ['Triple', {}, 'third', true], ['Double', {}, 'hold', null],
    ['Double', { second: true }, 'home', true], ['Triple', { first: true }, 'home', false], ['Triple', { first: true, second: true }, 'third', true]];
  for (const [hit, on, throwTo, out] of cases) {
    const sim = new Sim({ battingMode: 'pick', playerIsAway: false }, () => {}, seeded(21));
    // The visitors bat first: their next pitch is this hit, with these runners on.
    sim._cpuPitch = function* () {
      yield* this._lineUp();
      const runners = this.s.players.filter(p => p.team === this.battingSide() && p.id !== this.s.batterId);
      for (const [base, i] of [['first', 0], ['second', 1], ['third', 2]]) if (on[base]) { const r = runners[i]; this.s.bases[base] = r.id; const spot = this.standSpot(base); r.x = spot.x; r.z = spot.z; r.path = null; }
      return yield* this._cpuOutcome(hit);
    };
    let t = 0;
    for (; sim.s.phase !== 'throw' && t < 60; t += 1 / 30) { if (['result', 'announce'].includes(sim.s.phase)) sim.proceed(); sim.step(1 / 30); }
    const where = hit + ' ' + JSON.stringify(on) + ' → ' + throwTo;
    assert.equal(sim.s.phase, 'throw', where + ': the outfielder fields it and you choose the throw');
    const values = sim.s.throwInfo.options.map(o => o.value);
    assert.ok(values.includes(hit === 'Triple' ? 'third' : 'second') && values.includes('hold'), where + ': ' + values);
    assert.equal(values.includes('home'), !!(on.second || on.first), where + ': home only with a runner coming round');
    const before = { ...sim.s.bases }, batter = sim.s.batterId, outs = sim.s.outs, runs = sim.s.score.away;
    const plan = Sim.rules.basePlan(hit, before, batter, outs);
    if (out !== null) sim.s.throwInfo.options.find(o => o.value === throwTo).chance = out ? 1 : 0;
    sim.decide(throwTo);
    for (t = 0; sim.s.phase !== 'result' && t < 30; t += 1 / 30) sim.step(1 / 30);
    assert.equal(sim.s.phase, 'result', where + ': the play ends');
    const s = sim.s, target = hit === 'Triple' ? 'third' : 'second';
    if (throwTo === target && out) {
      assert.equal(s.outs, outs + 1, where + ': the batter is out stretching');
      assert.ok(!Object.values(s.bases).includes(batter), where + ': and not on base');
      assert.equal(s.score.away, runs + plan.scored.length, where + ': runs ahead of him still score');
    } else if (throwTo === 'home' && out) {
      assert.equal(s.outs, outs + 1, where + ': the runner is out at the plate');
      assert.equal(s.score.away, runs + plan.scored.length - 1, where + ': his run does not count');
      assert.equal(s.bases[target], batter, where + ': the batter still has his base');
    } else {
      assert.equal(s.outs, outs, where + ': no out');
      assert.equal(s.bases[target], batter, where + ': the batter has his ' + target);
      assert.equal(s.score.away, runs + plan.scored.length, where + ': every run counts');
    }
    assert.equal(s.stats.away.hits, 1, where + ': it is still a hit');
  }
});

test('the umpire\'s warning after a second hit batter is the result\'s second line, nothing put over it', () => {
  const events = [], sim = new Sim({ battingMode: 'pick', playerIsAway: false }, e => events.push(e), seeded(31));
  sim._cpuPitch = function* () { yield* this._lineUp(); return yield* this._cpuOutcome('Hit By Pitch'); };
  let hbps = 0;
  for (let t = 0; hbps < 2 && t < 120; t += 1 / 30) {
    if (sim.s.phase === 'result' && events.some(e => e.type === 'hbp')) { hbps++; if (hbps === 2) break; events.length = 0; }
    if (['result', 'announce'].includes(sim.s.phase)) sim.proceed();
    sim.step(1 / 30);
  }
  assert.equal(hbps, 2, 'two hit batters');
  assert.equal(sim.s.result.title, 'HIT BY PITCH');
  assert.match(sim.s.result.detail, /umpire warns both teams/);
  assert.ok(events.some(e => e.type === 'warning' && /warns both teams/.test(e.text)), 'and it is still said');
});

test('a save between pitches restores the same game', () => {
  const rng = seeded(7), sim = new Sim({ battingMode: 'pick' }, () => {}, rng);
  for (let t = 0; !sim.canSave() && t < 120; t += 1 / 30) { if (['result', 'announce'].includes(sim.s.phase)) sim.proceed(); sim.step(1 / 30); }
  const snap = sim.snapshot();
  assert.ok(snap, 'a save is offered between pitches');
  const back = new Sim({}, () => {}, seeded(8));
  assert.equal(back.restore(JSON.parse(JSON.stringify(snap))), true);
  for (const k of ['inning', 'half', 'outs', 'balls', 'strikes']) assert.equal(back.s[k], snap[k], k);
  assert.equal(back.restore({ version: 1, inning: 0 }), false, 'a broken save is refused');
});

test('a Favorable pitch gets more strikes and gives up fewer hits than the same pitch without the badge', () => {
  const { cpuPitchOutcome } = Sim.rules, HITS = ['Single', 'Double', 'Triple', 'Home Run'];
  const rate = favored => {
    const rng = seeded(99), n = 20000; let strikes = 0, hits = 0;
    for (let i = 0; i < n; i++) { const o = cpuPitchOutcome({ pitch: 'Fastball', effectiveness: .8, risk: false, favored, missedSpot: false, samePitchCount: 1, location: 'Outside' }, rng, 1); if (o === 'Strike') strikes++; if (HITS.includes(o)) hits++; }
    return { strikes: strikes / n, hits: hits / n };
  };
  const plain = rate(false), fav = rate(true);
  assert.ok(fav.strikes > plain.strikes + .04, 'strikes ' + fav.strikes.toFixed(3) + ' vs ' + plain.strikes.toFixed(3));
  assert.ok(fav.hits < plain.hits * .9, 'hits ' + fav.hits.toFixed(3) + ' vs ' + plain.hits.toFixed(3));
  // Rookie leans the game the player's way; Pro keeps Benny's Baseball's odds with its push-back.
  assert.ok(Sim.ROOKIE.cpuHits < 1 && Sim.ROOKIE.outToHit > 0 && Sim.ROOKIE.doublePlay < Sim.PRO.doublePlay);
});

test('the third hit batter: the pitch hits him (never the catcher), the benches clear, and he takes first with no card after it', () => {
  const events = [], sim = new Sim({ battingMode: 'pick', pace: 1, playerIsAway: false }, e => events.push(e), seeded(21));
  let hit = false, knocked = 0, caught = false;
  for (let t = 0; t < 4000 && !hit; t += 1 / 30) {
    const s = sim.s;
    if (s.phase === 'pitchcall') { s.hbpEscalation = 2; s.riskyStreaks.player = 7; sim.decide(s.grid.find(c => c.risk).zoneIndex); }
    else if (s.phase === 'throw') sim.decide(s.options[0].value);
    else if (['result', 'announce'].includes(s.phase)) sim.proceed();
    else if (s.phase === 'atbat') sim.decide('normal');
    events.length = 0; sim.step(1 / 30);
    hit = events.some(e => e.type === 'hbp');
  }
  assert.ok(hit, 'a batter was hit');
  const batter = sim.batter(), catcher = sim.fielder('C'), bench = sim.benchSpot(batter.team, batter.slot);
  let gates = 0, followed = false, toBench = false;
  for (let t = 0; t < 60 && sim.s.phase !== 'pitchcall'; t += 1 / 30) {
    if (['result', 'announce'].includes(sim.s.phase)) { gates++; sim.proceed(); }
    sim.step(1 / 30);
    if (sim.s.ball.holder === catcher.id) caught = true;
    knocked = Math.max(knocked, sim.s.players.filter(p => p.knock).length);
    if (sim.s.cam.mode === 'runner' && sim.s.cam.runner === batter.id) followed = true;
    if (batter.path && batter.path.some(q => Math.hypot(q.x - bench.x, q.z - bench.z) < 2)) toBench = true;
  }
  assert.equal(caught, false, 'the catcher never has the pitch that hit him');
  assert.ok(knocked > 0, 'the brawl knocks some pieces off');
  assert.equal(sim.s.phase, 'pitchcall', 'straight on to the next pitch');
  assert.equal(gates, 0, 'no HIT BY PITCH card after it all');
  assert.equal(toBench, false, 'he never heads back to the dugout');
  assert.ok(followed, 'the camera goes with him to first');
  assert.equal(sim.s.bases.first, batter.id, 'he is on first');
  assert.ok(Math.hypot(batter.x - BASES.first.x, batter.z - BASES.first.z) < 1, 'and standing on it, not back at the plate');
  assert.ok(sim.s.players.every(p => !p.knock && !p.brawl), 'every piece is back on');
  assert.equal(sim.s.cam.mode, 'pitching', 'back to the pitching view');
});
