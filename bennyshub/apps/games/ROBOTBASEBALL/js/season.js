/* ROBOTBASEBALL — seasons with Benny's Baseball's series rules and its nine color teams.
 * 16 regular games (every opponent twice). 10+ wins: best-of-3 quarterfinal, best-of-3
 * semifinal, best-of-5 championship. A perfect 16–0 goes straight to the championship series. */
(function (global) {
  'use strict';
  const STORAGE_KEY = 'robot-baseball-season-v1';
  // Benny's Baseball's nine teams (COLOR_OPTIONS) and colors, each with a robot team name like Robot
  // Football's (theirs where the colors match; White is the Chromebots). The id stays the color, so
  // saved seasons still load; colorName is said with the name when you choose. Accent trims the robots.
  const TEAMS = Object.freeze([
    { id: 'red', name: 'Rustbots', colorName: 'Red', short: 'RST', color: '#d92b2b', accent: '#ff6b6b' },
    { id: 'blue', name: 'Blueborgs', colorName: 'Blue', short: 'BLU', color: '#2b5cd9', accent: '#6b9bff' },
    { id: 'green', name: 'Greentrons', colorName: 'Green', short: 'GRN', color: '#14a02e', accent: '#5ce07a' },
    { id: 'yellow', name: 'Goldbots', colorName: 'Yellow', short: 'GLD', color: '#e6b800', accent: '#ffe066' },
    { id: 'purple', name: 'Violetrons', colorName: 'Purple', short: 'VIO', color: '#8822cc', accent: '#b266e0' },
    { id: 'orange', name: 'Copperbots', colorName: 'Orange', short: 'CPR', color: '#f26d1b', accent: '#ff9a5c' },
    { id: 'pink', name: 'Rosebots', colorName: 'Pink', short: 'ROS', color: '#f03090', accent: '#ff7ac0' },
    { id: 'white', name: 'Chromebots', colorName: 'White', short: 'CHR', color: '#e8e8e8', accent: '#b8c4cc' },
    { id: 'black', name: 'Carbonbots', colorName: 'Black', short: 'CRB', color: '#222222', accent: '#6b7880' }
  ].map(Object.freeze));
  const SERIES = Object.freeze({
    quarterfinal: { label: 'Quarterfinal', winsNeeded: 2, next: 'semifinal' },
    semifinal: { label: 'Semifinal', winsNeeded: 2, next: 'championship' },
    championship: { label: 'Championship', winsNeeded: 3, next: null }
  });
  const STAGES = Object.freeze(['quarterfinal', 'semifinal', 'championship']);
  const FINISHED = ['failed', 'done', 'champions'];
  const REGULAR_GAMES = 16, PLAYOFF_WINS = 10;
  let serial = 0;
  const teamFor = id => TEAMS.find(t => t.id === String(id || '').toLowerCase()) || null;
  const scoreOK = n => Number.isInteger(n) && n >= 0 && n <= 999;
  const clone = value => JSON.parse(JSON.stringify(value));
  const matchIdFor = d => d.seasonId + ':m' + (d.results.length + 1);
  // Moves the season on by one result. Drawing the next opponent is separate (it is random).
  function advance(d, win) {
    if (d.stage === 'regular') {
      d.gamesPlayed++;
      if (win) d.wins++; else d.losses++;
      if (d.gamesPlayed < REGULAR_GAMES) return 'next_game';
      if (d.wins >= REGULAR_GAMES) { d.stage = 'championship'; d.seriesWins = d.seriesLosses = 0; return 'perfect_to_championship'; }
      if (d.wins >= PLAYOFF_WINS) { d.stage = 'quarterfinal'; d.seriesWins = d.seriesLosses = 0; return 'made_playoffs'; }
      d.stage = 'failed'; d.active = false; return 'missed_playoffs';
    }
    const spec = SERIES[d.stage];
    if (win) d.seriesWins++; else d.seriesLosses++;
    if (d.seriesWins >= spec.winsNeeded) {
      if (!spec.next) { d.stage = 'champions'; d.active = false; return 'champions'; }
      d.stage = spec.next; d.seriesWins = d.seriesLosses = 0;
      return spec.next === 'championship' ? 'advanced_championship' : 'advanced_semifinal';
    }
    if (d.seriesLosses >= spec.winsNeeded) { d.stage = 'done'; d.active = false; return spec.next ? 'eliminated' : 'lost_championship'; }
    return 'series_next';
  }
  function messageFor(outcome) {
    return ({
      next_game: 'Result saved. Your next regular-season game is ready.',
      perfect_to_championship: 'Sixteen wins, no losses! You go straight to the best-of-five championship series.',
      made_playoffs: 'You made the playoffs! A best-of-three quarterfinal series is next.',
      missed_playoffs: 'Season complete. Ten wins are needed to reach the playoffs.',
      series_next: 'The series continues. The next game is ready.',
      advanced_semifinal: 'Quarterfinal series won! On to the best-of-three semifinal.',
      advanced_championship: 'Semifinal series won! On to the best-of-five championship.',
      champions: 'Champions! You won the championship series.',
      eliminated: 'Your playoff run is over. Your season results are saved.',
      lost_championship: 'The championship series is over. Your season results are saved.',
      invalid_result: 'This result could not be recorded.',
      stale_match: 'This game is not the current season matchup.'
    })[outcome] || '';
  }
  class BaseballSeason {
    constructor(options) {
      options = options || {};
      this.random = typeof options.random === 'function' ? options.random : Math.random;
      this.storage = null;
      try { this.storage = Object.prototype.hasOwnProperty.call(options, 'storage') ? options.storage : global.localStorage; } catch (_) {}
      this.data = null;
      this.load();
    }
    _rand() { const v = Number(this.random()); return Number.isFinite(v) ? Math.max(0, Math.min(.999999999, v)) : 0; }
    getTeam(id) { return teamFor(id); }
    isActive() { return !!(this.data && this.data.active); }
    isSeasonOver() { return !!(this.data && FINISHED.includes(this.data.stage)); }
    isInSeries() { return !!(this.data && SERIES[this.data.stage]); }
    currentOpponent() { return this.data ? teamFor(this.data.opponentId) : null; }
    seriesInfo() {
      const d = this.data, spec = d && SERIES[d.stage];
      if (!spec) return null;
      return { stage: d.stage, label: spec.label, wins: d.seriesWins, losses: d.seriesLosses, gameNumber: d.seriesWins + d.seriesLosses + 1, bestOf: spec.winsNeeded * 2 - 1, winsNeeded: spec.winsNeeded };
    }
    currentMatchupLabel() {
      const d = this.data;
      if (!d) return '';
      if (d.stage === 'regular') return 'Game ' + (d.gamesPlayed + 1) + ' of ' + REGULAR_GAMES;
      const s = this.seriesInfo();
      if (s) return s.label + ' · Game ' + s.gameNumber + ' (best of ' + s.bestOf + ')';
      return d.stage === 'champions' ? 'Season Champions' : 'Season Complete';
    }
    // Home or away for the next game: a coin flip, fixed for a whole playoff series.
    playerIsAway() { const d = this.data; if (!d) return this._rand() < .5; return SERIES[d.stage] ? !d.seriesPlayerHome : !!d.nextAway; }
    _buildSchedule(teamId) {
      const others = TEAMS.filter(t => t.id !== teamId).map(t => t.id), schedule = [];
      while (schedule.length < REGULAR_GAMES) {
        const group = others.slice();
        for (let i = group.length - 1; i > 0; i--) { const j = Math.floor(this._rand() * (i + 1)); [group[i], group[j]] = [group[j], group[i]]; }
        schedule.push.apply(schedule, group.slice(0, REGULAR_GAMES - schedule.length));
      }
      return schedule;
    }
    _setNextOpponent() {
      const d = this.data;
      if (d.stage === 'regular') { d.opponentId = d.schedule[d.gamesPlayed]; d.nextAway = this._rand() < .5; return; }
      if (!SERIES[d.stage] || d.seriesWins + d.seriesLosses > 0) return;
      // A new series draws an opponent not faced in an earlier series.
      const used = new Set([d.teamId].concat(d.results.filter(r => r.stage !== 'regular' && r.stage !== d.stage).map(r => r.opponentId)));
      let choices = TEAMS.filter(t => !used.has(t.id));
      if (!choices.length) choices = TEAMS.filter(t => t.id !== d.teamId);
      d.opponentId = choices[Math.floor(this._rand() * choices.length)].id;
      d.seriesPlayerHome = this._rand() < .5;
    }
    start(teamId) {
      const team = teamFor(teamId);
      if (!team) return false;
      const id = Date.now().toString(36) + '-' + Math.floor(this._rand() * 0xFFFFFFFF).toString(36) + '-' + (++serial).toString(36);
      this.data = { version: 1, seasonId: id, teamId: team.id, opponentId: null, wins: 0, losses: 0, gamesPlayed: 0, schedule: this._buildSchedule(team.id), results: [], stage: 'regular', seriesWins: 0, seriesLosses: 0, seriesPlayerHome: false, nextAway: false, active: true, matchId: null };
      this._setNextOpponent();
      this.data.matchId = matchIdFor(this.data);
      this.save();
      return this.data;
    }
    reset() { this.data = null; try { if (this.storage) this.storage.removeItem(STORAGE_KEY); } catch (_) {} }
    save() { try { if (!this.storage) return false; this.storage.setItem(STORAGE_KEY, JSON.stringify(this.data)); return true; } catch (_) { return false; } }
    load() {
      try {
        const raw = this.storage && this.storage.getItem(STORAGE_KEY);
        if (!raw) { this.data = null; return false; }
        if (raw.length > 1000000) throw new Error('Invalid season size');
        const candidate = JSON.parse(raw);
        if (!this._valid(candidate)) throw new Error('Invalid season');
        this.data = clone(candidate);
        return true;
      } catch (_) {
        this.data = null;
        try { if (this.storage) this.storage.removeItem(STORAGE_KEY); } catch (_) {}
        return false;
      }
    }
    recordResult(us, them, matchId) {
      const d = this.data, reply = (outcome, recorded, result) => ({ outcome, recorded: !!recorded, seasonOver: this.isSeasonOver(), message: messageFor(outcome), result: result ? clone(result) : null, series: this.seriesInfo() });
      if (!d || typeof matchId !== 'string') return reply('invalid_result');
      const existing = d.results.find(r => r.matchId === matchId);
      if (existing) return Object.assign(reply(existing.outcome, false, existing), { duplicate: true });
      if (!d.active || matchId !== d.matchId) return reply('stale_match');
      if (!scoreOK(us) || !scoreOK(them) || us === them) return reply('invalid_result');
      const result = { matchId, opponentId: d.opponentId, us, them, win: us > them, stage: d.stage };
      const outcome = advance(d, result.win);
      result.outcome = outcome;
      d.results.push(result);
      if (d.active) { this._setNextOpponent(); d.matchId = matchIdFor(d); } else d.matchId = null;
      this.save();
      return reply(outcome, true, result);
    }
    _valid(d) {
      if (!d || typeof d !== 'object' || d.version !== 1 || typeof d.seasonId !== 'string' || !/^[a-z0-9-]{3,80}$/.test(d.seasonId) ||
          !teamFor(d.teamId) || teamFor(d.teamId).id !== d.teamId || !Array.isArray(d.schedule) || d.schedule.length !== REGULAR_GAMES ||
          !d.schedule.every(id => teamFor(id) && teamFor(id).id === id && id !== d.teamId) || !Array.isArray(d.results) || d.results.length > 64 ||
          !['regular', ...STAGES, ...FINISHED].includes(d.stage) || typeof d.active !== 'boolean') return false;
      const replay = { seasonId: d.seasonId, results: [], wins: 0, losses: 0, gamesPlayed: 0, stage: 'regular', seriesWins: 0, seriesLosses: 0, active: true };
      const faced = new Map();
      for (const r of d.results) {
        if (!r || !replay.active || r.matchId !== matchIdFor(replay) || !scoreOK(r.us) || !scoreOK(r.them) || r.us === r.them || r.win !== r.us > r.them || r.stage !== replay.stage || !teamFor(r.opponentId) || r.opponentId === d.teamId) return false;
        if (replay.stage === 'regular' && r.opponentId !== d.schedule[replay.gamesPlayed]) return false;
        if (replay.stage !== 'regular') {
          const seen = faced.get(replay.stage);
          if (seen && seen !== r.opponentId) return false;
          if (!seen && [...faced.values()].includes(r.opponentId)) return false;
          faced.set(replay.stage, r.opponentId);
        }
        if (advance(replay, r.win) !== r.outcome) return false;
        replay.results.push(r);
      }
      for (const key of ['wins', 'losses', 'gamesPlayed', 'stage', 'seriesWins', 'seriesLosses', 'active']) if (d[key] !== replay[key]) return false;
      if (d.active) {
        if (d.matchId !== matchIdFor(replay) || !teamFor(d.opponentId) || d.opponentId === d.teamId) return false;
        if (d.stage === 'regular' && d.opponentId !== d.schedule[d.gamesPlayed]) return false;
        if (SERIES[d.stage] && faced.has(d.stage) && faced.get(d.stage) !== d.opponentId) return false;
      } else if (d.matchId !== null) return false;
      return true;
    }
  }
  BaseballSeason.TEAMS = TEAMS; BaseballSeason.SERIES = SERIES; BaseballSeason.STAGES = STAGES;
  BaseballSeason.REGULAR_GAMES = REGULAR_GAMES; BaseballSeason.STORAGE_KEY = STORAGE_KEY; BaseballSeason.getTeam = teamFor;
  global.BaseballSeason = BaseballSeason;
  if (typeof module !== 'undefined' && module.exports) module.exports = BaseballSeason;
})(typeof window !== 'undefined' ? window : globalThis);
