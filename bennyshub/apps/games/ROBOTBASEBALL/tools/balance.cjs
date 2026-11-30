/**
 * Robot Baseball — who has the edge, measured (dev only, Node; simulation only, no rendering).
 * Plays whole seeded games of you against the computer through the real simulation and reports your
 * win rate, the runs each side scores, and what your pitch choices bring by their badge (Favorable,
 * Neutral, Risky): strikes, balls, hits and outs per pitch.
 *
 * Your choices follow a player policy:
 *   sensible  favourable pitches when offered (else neutral); swings Normal at strikes, takes balls;
 *             throws to the likeliest out (the hint a player sees first)
 *   casual    any pitch, whatever its badge; swings Normal or Power at everything; throws to the
 *             first base offered
 *   random    every choice at random (a player still learning the game)
 *
 *   node tools/balance.cjs [games=200] [sensible|random] [rookie|pro] [seed=1]
 */
'use strict';
const path = require('node:path');
global.window = global;
require(path.join(__dirname, '..', 'js', 'simulation.js'));
const Sim = global.BaseballSim;
const GAMES = Number(process.argv[2] || 200), POLICY = process.argv[3] || 'sensible', LEVEL = process.argv[4] || 'rookie', SEED = Number(process.argv[5] || 1);
const seeded = seed => { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; };

let wins = 0, runsFor = 0, runsAgainst = 0, played = 0;
const badge = {}, count = (b, k) => { (badge[b] = badge[b] || { pitches: 0 })[k] = (badge[b][k] || 0) + 1; };
for (let game = 0; game < GAMES; game++) {
  const bot = seeded(SEED * 7919 + game * 31 + 1);
  let lastBadge = null;
  const sim = new Sim({ battingMode: 'pick', pace: 1, playerIsAway: game % 2 === 0, difficulty: LEVEL }, e => {
    if (e.type === 'pitchchoice' && lastBadge) count(lastBadge, 'pitches');
  }, seeded(SEED * 104729 + game));
  const pick = list => list[Math.floor(bot() * list.length)];
  let guard = 0;
  while (sim.s.phase !== 'final' && guard++ < 600000) {
    const s = sim.s;
    if (s.phase === 'atbat') {
      const opts = s.options.map(o => o.value);
      if (POLICY === 'random') sim.decide(pick(opts));
      else if (POLICY === 'casual') sim.decide(pick(['normal', 'normal', 'power']));
      else sim.decide(s.pitch.profile.strike ? 'normal' : 'take');
    } else if (s.phase === 'pitchcall') {
      const cell = POLICY !== 'sensible' ? pick(s.grid) : (s.grid.find(c => c.edge) || s.grid.find(c => !c.risk) || s.grid[0]);
      lastBadge = cell.badge; sim.decide(cell.zoneIndex);
    } else if (s.phase === 'throw') {
      const o = s.options;
      sim.decide(POLICY === 'random' ? pick(o).value : POLICY === 'casual' ? o[0].value : (o.filter(x => x.value !== 'hold').sort((a, b) => b.chance - a.chance)[0] || o[0]).value);
    } else if (['result', 'announce'].includes(s.phase)) sim.proceed();
    // What each of your pitches brought, by its badge.
    if (s.cpuPitch && !s.cpuPitch.counted && lastBadge) { s.cpuPitch.counted = true; count(lastBadge, s.cpuPitch.outcome); }
    sim.step(1 / 20);
  }
  if (sim.s.phase !== 'final') continue;
  played++;
  const mine = sim.s.playerIsAway ? 'away' : 'home', theirs = mine === 'away' ? 'home' : 'away';
  runsFor += sim.s.score[mine]; runsAgainst += sim.s.score[theirs];
  if (sim.s.score[mine] > sim.s.score[theirs]) wins++;
}
console.log(POLICY + ' player, ' + LEVEL + ': ' + played + ' games, you win ' + (100 * wins / Math.max(1, played)).toFixed(1) + '%, runs per game ' + (runsFor / played).toFixed(2) + ' for, ' + (runsAgainst / played).toFixed(2) + ' against');
const groups = { strike: ['Strike'], ball: ['Ball', 'Hit By Pitch'], foul: ['Foul'], hit: ['Single', 'Double', 'Triple', 'Home Run'], out: ['Ground Out', 'Pop Fly Out'] };
for (const [b, c] of Object.entries(badge)) {
  const n = Object.entries(c).filter(([k]) => k !== 'pitches').reduce((a, [, v]) => a + v, 0) || 1;
  console.log('  your ' + b.padEnd(9) + ' pitches n ' + String(n).padStart(5) + '  ' + Object.entries(groups).map(([k, list]) => k + ' ' + (100 * list.reduce((a, o) => a + (c[o] || 0), 0) / n).toFixed(1) + '%').join('  '));
}
