'use strict';
// Robot Baseball seasons: Benny's Baseball's nine teams, 16 games, best-of-3/3/5 playoffs.
// Node only:  node --test bennyshub/apps/games/ROBOTBASEBALL/tests/season.test.cjs
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path');
const Season = require(path.join(__dirname, '..', 'js', 'season.js'));
const memory = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m }; };
const seeded = seed => { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; };

test('the nine Benny\'s Baseball teams, names and colors', () => {
  assert.deepEqual(Season.TEAMS.map(t => t.id), ['red', 'blue', 'green', 'yellow', 'purple', 'orange', 'pink', 'white', 'black']);
  for (const t of Season.TEAMS) assert.match(t.color, /^#[0-9a-f]{6}$/i);
  // Each its own robot team name and short name (like Robot Football's), with its color still said.
  const names = Season.TEAMS.map(t => t.name), shorts = Season.TEAMS.map(t => t.short);
  assert.equal(new Set(names).size, 9, 'unique names'); assert.equal(new Set(shorts).size, 9, 'unique short names');
  for (const t of Season.TEAMS) { assert.equal(t.colorName.toLowerCase(), t.id); assert.notEqual(t.name.toLowerCase(), t.id, t.id + ' has a robot name'); assert.match(t.short, /^[A-Z]{3}$/); }
});

test('16 regular games against every other team twice', () => {
  const season = new Season({ storage: memory(), random: seeded(1) }), d = season.start('red');
  assert.equal(d.schedule.length, 16);
  for (const id of Season.TEAMS.map(t => t.id).filter(id => id !== 'red')) assert.equal(d.schedule.filter(x => x === id).length, 2, id);
});

test('ten wins reach the playoffs; the series are best of 3, 3 and 5', () => {
  const season = new Season({ storage: memory(), random: seeded(2) }); season.start('blue');
  const play = win => season.recordResult(win ? 5 : 1, win ? 1 : 5, season.data.matchId).outcome;
  for (let g = 0; g < 16; g++) play(g < 10);
  assert.equal(season.data.stage, 'quarterfinal');
  play(true); assert.equal(play(true), 'advanced_semifinal');
  play(false); play(true); assert.equal(play(true), 'advanced_championship');
  play(true); play(true); play(false); assert.equal(play(true), 'champions');
  assert.equal(season.isSeasonOver(), true);
});

test('a perfect 16-0 goes straight to the championship; nine wins miss the playoffs', () => {
  const a = new Season({ storage: memory(), random: seeded(3) }); a.start('green');
  for (let g = 0; g < 16; g++) a.recordResult(3, 0, a.data.matchId);
  assert.equal(a.data.stage, 'championship');
  const b = new Season({ storage: memory(), random: seeded(4) }); b.start('green');
  for (let g = 0; g < 16; g++) b.recordResult(g < 9 ? 3 : 0, g < 9 ? 0 : 3, b.data.matchId);
  assert.equal(b.data.stage, 'failed');
});

test('a result counts once, only for the current game, and never a tie', () => {
  const season = new Season({ storage: memory(), random: seeded(5) }); season.start('pink');
  const id = season.data.matchId;
  assert.equal(season.recordResult(2, 2, id).outcome, 'invalid_result');
  assert.equal(season.recordResult(4, 2, 'old-game').outcome, 'stale_match');
  assert.equal(season.recordResult(4, 2, id).recorded, true);
  assert.equal(season.recordResult(4, 2, id).duplicate, true);
  assert.equal(season.data.wins, 1);
});

test('saved seasons reload, and a tampered save is thrown away', () => {
  const store = memory(), season = new Season({ storage: store, random: seeded(6) }); season.start('black');
  season.recordResult(6, 3, season.data.matchId);
  const again = new Season({ storage: store });
  assert.equal(again.data.wins, 1);
  const saved = JSON.parse(store.getItem(Season.STORAGE_KEY)); saved.wins = 15; store.setItem(Season.STORAGE_KEY, JSON.stringify(saved));
  const bad = new Season({ storage: store });
  assert.equal(bad.data, null);
});
