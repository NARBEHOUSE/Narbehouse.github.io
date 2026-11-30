(async function () {
  'use strict';
  const hubGraphics = NarbeGraphics.openGame('robotbaseball');
  // Native scan preferences must be loaded before the first choice can be used.
  await Promise.all([hubGraphics.ready, window.NarbeScanManager.ready]);
  const $ = id => document.getElementById(id);
  const SAVE = 'robot-baseball-match-v1', SEASON_SAVE = 'robot-baseball-season-match-v1', PREFS = 'robot-baseball-settings-v1';
  const PACES = [0.85, 1, 1.25], PACE_NAMES = { 0.85: 'Relaxed', 1: 'Steady', 1.25: 'Full speed' };
  const motionQuery = matchMedia('(prefers-reduced-motion: reduce)');
  const defaults = { mode: 'basic', batting: 'pick', difficulty: 'rookie', pace: 0.85, camera: 'cinematic', reducedMotion: motionQuery.matches, contrast: false, largeText: false, sound: true, crowd: true, teamId: 'red' };
  function read(key) { try { return JSON.parse(localStorage.getItem(key)); } catch (_) { return null; } }
  function store(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) { toast('Storage unavailable. This session is still playable.'); } }
  const savedPrefs = read(PREFS) || {};
  const prefs = { ...defaults };
  for (const key of ['reducedMotion', 'contrast', 'largeText', 'sound', 'crowd']) if (typeof savedPrefs[key] === 'boolean') prefs[key] = savedPrefs[key];
  if (['basic', 'advanced'].includes(savedPrefs.mode)) prefs.mode = savedPrefs.mode;
  if (['pick', 'charge'].includes(savedPrefs.batting)) prefs.batting = savedPrefs.batting;
  if (['rookie', 'pro'].includes(savedPrefs.difficulty)) prefs.difficulty = savedPrefs.difficulty;
  if (PACES.includes(savedPrefs.pace)) prefs.pace = savedPrefs.pace;
  if (['cinematic', 'broadcast'].includes(savedPrefs.camera)) prefs.camera = savedPrefs.camera;
  if (BaseballSeason.getTeam(savedPrefs.teamId)) prefs.teamId = savedPrefs.teamId;
  // Basic keeps only Benny's Baseball's own settings. These play at fixed values there, and the
  // player's Advanced choices stay saved underneath. Gameplay reads effective(), never prefs.
  const BASIC = { difficulty: 'rookie', pace: 0.85, camera: 'cinematic', crowd: true, largeText: false };
  const basic = () => prefs.mode !== 'advanced';
  const effective = () => basic() ? { ...prefs, ...BASIC, reducedMotion: motionQuery.matches } : prefs;
  const Sim = window.BaseballSim, Teams = BaseballSeason.TEAMS;
  let sim, renderer, season, screen = 'main', returnScreen = 'main', items = [], focusIndex = -1, phaseSeen = '', epoch = 0;
  let lastTime = performance.now(), toastTimer, activeGame = false, menuHeading = '', inputLocks = new Set();
  let myTeam, rivalTeam, gameMode = 'quick', seasonMatchId = null, seasonOutcome = null, finalShown = false;
  let gateStarted = 0, gateMin = 0, chargeBeeps = 0, zoneChirpAt = 0, zoneSpoken = false, heard = {};
  const presses = new Map();
  const scan = window.NarbeScanManager, voice = window.NarbeVoiceManager, audio = window.BaseballAudio;
  const auto = () => !!scan?.getSettings().autoScan;
  const interval = () => scan?.getScanInterval() || 2000;
  const escape = text => String(text ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const teamsFor = s => s.playerIsAway ? { away: myTeam, home: rivalTeam } : { away: rivalTeam, home: myTeam };
  const sideTeam = side => teamsFor(sim.s)[side];
  const sentences = (...parts) => parts.filter(Boolean).map(p => String(p).trim()).filter(Boolean).map(p => p.charAt(0).toUpperCase() + p.slice(1)).map(p => /[.!?]$/.test(p) ? p : p + '.').join(' ');
  // Explanations play once per game; later scans use the short label (Benny's Baseball briefChoiceSpeech).
  const brief = (key, label, explanation) => { if (heard[key] || !explanation) return label; heard[key] = true; return sentences(label, explanation); };

  /* ── Speech lets every scene breathe ─────────────────────────────────── */
  // Scanning and choices speak at once and clear anything waiting; announcements queue behind the
  // line being spoken; and the next pitch waits until the speech has finished.
  let speechGuard = 0, speechQueue = [], holdStarted = 0, breathUntil = 0;
  const synth = () => window.speechSynthesis;
  const ttsOn = () => voice?.getSettings().ttsEnabled !== false && !!synth();
  const speechBusy = (now = performance.now()) => ttsOn() && (now < speechGuard || !!synth().speaking || !!synth().pending);
  function say(text) { $('live').textContent = text; voice?.speak(String(text).replace(/#\s?(\d)/g, 'number $1')); speechGuard = performance.now() + 350; }
  function speaking(text, polite) {
    if (!text) return;
    if (polite && (speechBusy() || speechQueue.length)) { speechQueue.push({ text, at: performance.now() }); speechQueue = speechQueue.slice(-4); return; }
    speechQueue = []; say(text);
  }
  function flushSpeech(now) { speechQueue = speechQueue.filter(line => now - line.at < 7000); if (speechQueue.length && !speechBusy(now)) say(speechQueue.shift().text); }
  // True once an outcome's speech is done and has had a short breath; never waits forever.
  function sceneReady(now) {
    if (!holdStarted) holdStarted = now;
    if (now - holdStarted > 9000) return true;
    if (speechBusy(now) || speechQueue.length) { breathUntil = now + 550; return false; }
    return now >= breathUntil;
  }
  function toast(text, tone = '') { clearTimeout(toastTimer); $('toast').textContent = text; $('toast').className = 'on' + (tone ? ' tone-' + tone : ''); toastTimer = setTimeout(() => $('toast').classList.remove('on'), 2400); }

  function preferencesChanged() {
    store(PREFS, prefs); const fx = effective();
    audio?.setEnabled(prefs.sound); audio?.setCrowd(fx.crowd);
    document.body.classList.toggle('reduced-motion', fx.reducedMotion); document.body.classList.toggle('large-text', fx.largeText); document.body.classList.toggle('contrast', prefs.contrast);
    if (sim) applyOptions();
  }
  function applyOptions() { const fx = effective(); sim.options.pace = fx.pace; sim.options.difficulty = fx.difficulty; sim.options.reducedMotion = !!fx.reducedMotion; sim.setBattingMode(prefs.batting); }
  function saveMatch() {
    if (!activeGame || !sim.canSave()) return;
    const data = sim.snapshot(); if (!data) return;
    store(gameMode === 'season' ? SEASON_SAVE : SAVE, { version: 1, sim: data, mode: gameMode, seasonMatchId, myTeamId: myTeam.id, rivalTeamId: rivalTeam.id });
  }
  function syncAudio() { if (!['main', 'game'].includes(screen) || document.hidden) audio?.pause(); else audio?.resume(); }
  function clearHeld() { choice?.cancelInput(); presses.clear(); inputLocks.clear(); }
  function changeContext() { choice?.sync(null); epoch++; for (const key of presses.keys()) inputLocks.add(key); presses.clear(); $('pause-button').classList.remove('focused'); }

  /* ── Scanning (the shared choice controller over DOM buttons) ────────── */
  let choice = null, paintingChoice = false;
  const choiceLabel = item => item.say ? item.say() : item.spokenName || [item.name, item.value, item.desc].filter(Boolean).join('. ');
  function syncChoices(container, fresh) {
    if (!choice) choice = NarbeChoiceScanAdapter.create({ holdThreshold: 3000, stateHost: document.body, speak: text => { speechQueue = []; $('live').textContent = text; return voice?.speak(text); },
      onHighlight(item) { paintingChoice = true; setFocus(item ? items.indexOf(item.source) : -1, false); paintingChoice = false; }, onSelect: () => activate(true) });
    let host = container.previousElementSibling;
    if (!host?.classList.contains('stationary-scan-status')) { host = document.createElement('div'); host.className = 'stationary-scan-status'; host.style.minBlockSize = '0'; container.before(host); }
    const seen = new Map(); const mapped = items.map(item => { const base = String(item.id || item.name), n = seen.get(base) || 0; seen.set(base, n + 1); return { id: base + ':' + n, label: () => choiceLabel(item), element: item.element, labelElement: item.element.querySelector('.name'), source: item }; });
    choice.sync({ key: screen + ':' + (screen === 'game' ? sim?.s.phase : '') + ':' + menuHeading + ':' + container.id, items: mapped, statusHost: host }, { fresh });
    choice.setInputHeld(presses.size > 0);
  }
  // Every menu opens with nothing highlighted; the first Space highlights the first item.
  function makeItems(list, container, initial = -1) {
    items = list; focusIndex = initial < 0 ? -1 : Math.min(initial, list.length - 1); container.replaceChildren(); container.classList.remove('team-grid');
    list.forEach((item, i) => {
      const button = item.reuse || document.createElement('button');
      if (!item.reuse) {
        button.className = 'menu-button'; button.type = 'button';
        button.innerHTML = '<span class="number">' + String(i + 1).padStart(2, '0') + '</span><span class="button-copy">' + (item.tag ? '<span class="tag"></span>' : '') + '<span class="name"></span><span class="desc"></span></span><span class="value"></span>';
        if (item.tag) button.querySelector('.tag').textContent = item.tag;
        if (item.kind) button.dataset.kind = item.kind;
        button.querySelector('.name').textContent = item.name; button.querySelector('.desc').textContent = item.desc || ''; button.querySelector('.value').textContent = item.value || '';
        button.setAttribute('aria-label', [item.name, item.value, item.desc].filter(Boolean).join('. '));
        // A click or tap goes straight into the option; the highlight is for switches.
        button.addEventListener('click', () => { audio?.unlock(); focusIndex = i; activateItem(item); });
        container.append(button);
      }
      item.element = button;
    });
    if (focusIndex >= 0) setFocus(focusIndex, false);
    syncChoices(container, initial < 0);
  }
  function setFocus(index, announce = true) {
    if (!items.length) return;
    if (choice?.active && !paintingChoice) { const it = choice.context.items[index]; if (it) { choice.align(it.id); if (announce) choice.announce(); } return; }
    focusIndex = index < 0 ? -1 : (index + items.length) % items.length;
    items.forEach((item, i) => { item.element.classList.toggle('focused', i === focusIndex); item.element.tabIndex = i === focusIndex ? 0 : -1; item.element.setAttribute('aria-current', i === focusIndex ? 'true' : 'false'); });
    const item = items[focusIndex];
    if (!item) { if (items.some(it => it.element === document.activeElement)) document.activeElement.blur(); return; }
    if (!item.element.classList.contains('field-choice')) item.element.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    if (screen === 'teams' && item.team) unitStatus(item.team);
    if (announce) { speaking(choiceLabel(item)); audio?.play('hover'); }
  }
  function advance(direction) { if (choice?.active) { choice.step(direction); return; } setFocus(focusIndex < 0 ? (direction > 0 ? 0 : items.length - 1) : focusIndex + direction); }
  function activate(fromChoice = false) {
    if (choice?.active && !fromChoice) { choice.select(); return; }
    const item = items[focusIndex]; if (!item) return;
    activateItem(item);
  }
  function activateItem(item) {
    audio?.play('select');
    speaking(item.confirm ? item.confirm() : item.name + (item.value ? '. ' + item.value : ''));
    const context = choice?.context?.key, id = choice?.getState()?.id;
    item.action();
    if (item.value !== undefined && choice?.active && choice.context.key === context && choice.getState().id === id) choice.announce();
  }
  function hidePlay() { $('action-panel').hidden = true; $('charge-panel').hidden = true; $('pitch-card').hidden = true; $('target-labels').replaceChildren(); $('ready-cue').hidden = true; }
  function overlay(kind, title, description, list, options = {}) {
    screen = kind; changeContext(); $('overlay').hidden = false; $('overlay').className = options.style ?? 'centered';
    $('menu-eyebrow').textContent = options.eyebrow || 'ROBOT BASEBALL / ROBO LEAGUE';
    $('menu-title').textContent = title; $('menu-description').textContent = description;
    $('menu-content').innerHTML = options.content || ''; $('menu-after').innerHTML = options.afterContent || ''; $('menu-note').textContent = options.note || '';
    $('menu-shell').scrollTop = 0;
    $('hero-copy').hidden = !['main', 'teams'].includes(kind); hidePlay();
    $('pause-button').hidden = true; $('scoreboard').hidden = !activeGame; $('situation').hidden = true;
    menuHeading = title; makeItems(list, $('menu-items'), options.focus ?? -1); updateHint(); syncAudio();
    speaking(sentences(title, options.speech ?? description), options.polite);
  }

  /* ── Menus ─────────────────────────────────────────────────────────── */
  function unitStatus(team = myTeam) {
    $('unit-status').innerHTML = '<span><i class="team-dot" style="--team-color:' + team.color + '"></i>TEAM</span><b>' + escape(team.name.toUpperCase()) + '</b><span>BATTING</span><b>' + (prefs.batting === 'pick' ? 'PICK A SWING' : 'HOLD TO CHARGE') + '</b><span>SWITCH LINK</span><b>' + (auto() ? 'ONE SWITCH' : 'TWO SWITCHES') + '</b>';
  }
  function seasonContinueLabel() {
    if (!season.isActive()) return 'Season results';
    return season.isInSeries() ? 'Continue playoffs' : 'Continue season';
  }
  function mainMenu() {
    activeGame = false; phaseSeen = ''; clearHeld(); finalShown = false;
    const list = [];
    if (season.data) list.push({ name: seasonContinueLabel(), desc: season.getTeam(season.data.teamId).name + ' · ' + season.currentMatchupLabel() + ' · ' + season.data.wins + '–' + season.data.losses, action: seasonDashboard });
    list.push({ name: 'New season', desc: '16 games, playoff series and a championship', action: newSeason });
    if (read(SAVE)) list.push({ name: 'Continue quick game', desc: 'Return to your saved game', action: () => resumeSaved(SAVE) });
    list.push({ name: 'Quick game', desc: 'Pick both teams. Play nine innings.', action: () => chooseTeam('quick') });
    list.push({ name: 'How to play', action: () => help('main') });
    list.push({ name: 'Settings', value: (basic() ? 'Basic' : 'Advanced') + ' · ' + (auto() ? 'One switch' : 'Two switches'), action: () => settings('main') });
    list.push({ name: 'Exit game', action: exitGame });
    overlay('main', 'Robot Baseball', 'Step up to the plate. Pick your swing, choose your pitch, and make the throw.', list, { style: '', eyebrow: 'RB-OS 1 / ROBO LEAGUE ONLINE', note: 'Nine robot teams · One or two switches · Your pace' });
    $('menu-title').innerHTML = 'ROBOT<br><em>BASEBALL</em>';
    unitStatus();
  }
  function newSeason() {
    if (season.data && season.isActive()) { overlay('confirm', 'START A NEW SEASON?', 'This replaces your current season and its saved game.', [{ name: 'Keep my season', action: seasonDashboard }, { name: 'Choose a new team', action: () => chooseTeam('season') }]); return; }
    chooseTeam('season');
  }
  function chooseTeam(mode, rival = false) {
    activeGame = false;
    const teams = Teams.filter(t => !rival || t.id !== myTeam.id);
    const list = teams.map(t => ({ name: t.name, desc: t.colorName + (rival ? ' · Rival' : ' · Your team'), team: t, id: t.id,
      action: () => {
        if (rival) {
          rivalTeam = t;
          if (read(SAVE)) overlay('confirm', 'NEW QUICK GAME?', 'This replaces your saved quick game. Your season is kept.', [{ name: 'Keep saved game', action: mainMenu }, { name: 'Play ball', action: () => startGame({ mode: 'quick', myTeamId: myTeam.id, rivalTeamId: t.id }) }]);
          else startGame({ mode: 'quick', myTeamId: myTeam.id, rivalTeamId: t.id });
        } else {
          prefs.teamId = t.id; myTeam = t; preferencesChanged();
          if (mode === 'season') { season.start(t.id); try { localStorage.removeItem(SEASON_SAVE); } catch (_) {} seasonDashboard(); }
          else chooseTeam(mode, true);
        }
      } }));
    list.push({ name: 'Back', action: rival ? () => chooseTeam(mode) : mainMenu });
    overlay('teams', rival ? 'PICK YOUR RIVAL.' : 'PICK YOUR TEAM.', rival ? 'Choose the robots across the diamond.' : 'Nine robot teams. Pick your colors.', list, { style: 'teams', eyebrow: mode === 'season' ? 'SEASON / TEAM SELECTION' : 'QUICK GAME / MATCHUP' });
    $('menu-items').classList.add('team-grid');
    list.forEach(item => { if (item.team) item.element.style.setProperty('--team-color', item.team.color); });
    $('hero-copy').hidden = true;
  }
  function seriesRoad() {
    const d = season.data;
    return '<ol class="season-road" aria-label="Road to the championship">' + BaseballSeason.STAGES.map(stage => {
      const spec = BaseballSeason.SERIES[stage], games = d.results.filter(r => r.stage === stage), w = games.filter(r => r.win).length, l = games.length - w;
      const current = season.isActive() && d.stage === stage, won = w >= spec.winsNeeded, lost = l >= spec.winsNeeded;
      const status = won ? 'WON ' + w + '–' + l : lost ? 'LOST ' + w + '–' + l : current ? 'SERIES ' + d.seriesWins + '–' + d.seriesLosses : d.wins === 16 && stage !== 'championship' ? 'BYE · 16–0' : season.isSeasonOver() ? 'NOT REACHED' : 'BEST OF ' + (spec.winsNeeded * 2 - 1);
      return '<li class="' + (current ? 'current' : won ? 'won' : '') + '"' + (current ? ' aria-current="step"' : '') + '><span>' + spec.label + '</span><b>' + status + '</b></li>';
    }).join('') + '</ol>';
  }
  function seasonDescription() {
    const d = season.data, s = season.seriesInfo();
    if (s) return s.label + ' series, game ' + s.gameNumber + ' of a best of ' + s.bestOf + '. The series is ' + s.wins + ' to ' + s.losses + '.';
    if (d.stage === 'champions') return 'Robo League champions! Your championship and every season result are saved.';
    if (d.stage === 'failed') return 'Regular season complete. You need at least 10 wins in 16 games to make the playoffs.';
    if (d.stage === 'done') return 'Your playoff run is over. Your regular-season record and postseason results are saved below.';
    return 'Win at least 10 of 16 games to make the playoffs. Go 16 and 0 to go straight to the championship series.';
  }
  function seasonDashboard() {
    if (!season.data) return newSeason();
    activeGame = false; const d = season.data; myTeam = season.getTeam(d.teamId); rivalTeam = season.currentOpponent() || Teams.find(t => t.id !== myTeam.id);
    const checkpoint = read(SEASON_SAVE), canResume = checkpoint?.seasonMatchId === d.matchId;
    const list = [];
    if (season.isActive()) list.push({ name: (canResume ? 'Resume ' : 'Play ') + (season.isInSeries() ? season.seriesInfo().label.toLowerCase() + ' game' : 'next game'), desc: season.currentMatchupLabel() + ' · vs ' + rivalTeam.name, action: () => canResume ? resumeSaved(SEASON_SAVE) : startGame({ mode: 'season', seasonMatchId: d.matchId, myTeamId: d.teamId, rivalTeamId: d.opponentId, playerIsAway: season.playerIsAway() }) });
    list.push({ name: 'Schedule & results', action: seasonSchedule });
    list.push({ name: 'Start a new season', action: () => season.isActive() ? newSeason() : chooseTeam('season') });
    list.push({ name: 'Main menu', action: mainMenu });
    overlay('season', season.currentMatchupLabel().toUpperCase(), seasonDescription(), list, {
      content: (d.stage !== 'regular' && d.stage !== 'failed' ? seriesRoad() : '') + '<div class="season-record"><div><b>' + d.wins + '</b><span>WINS</span></div><div><b>' + d.losses + '</b><span>LOSSES</span></div><div><b>' + d.gamesPlayed + '/16</b><span>REGULAR SEASON</span></div></div><div class="season-matchup"><div class="team-chip" style="--team-color:' + myTeam.color + '">' + escape(myTeam.name) + '</div><small>VS</small><div class="team-chip" style="--team-color:' + rivalTeam.color + '">' + escape(rivalTeam.name) + '</div></div>',
      eyebrow: myTeam.name.toUpperCase() + ' / SEASON HQ'
    });
  }
  function seasonSchedule() {
    const d = season.data, regular = d.results.filter(r => r.stage === 'regular'), spoken = [];
    const score = r => (r.win ? 'W ' : 'L ') + r.us + '–' + r.them;
    const rows = d.schedule.map((id, i) => {
      const result = regular[i], label = 'Game ' + (i + 1) + ' · ' + season.getTeam(id).name;
      const value = result ? score(result) : i === d.gamesPlayed && d.stage === 'regular' ? 'NEXT' : '—';
      spoken.push(label + '. ' + (result ? (result.win ? 'Won ' : 'Lost ') + result.us + ' to ' + result.them : value === 'NEXT' ? 'Next' : 'To come') + '.');
      return '<li><span>' + escape(label) + '</span><span class="schedule-score">' + value + '</span></li>';
    });
    d.results.filter(r => r.stage !== 'regular').forEach(r => {
      const label = BaseballSeason.SERIES[r.stage].label + ' · ' + season.getTeam(r.opponentId).name;
      spoken.push(label + '. ' + (r.win ? 'Won ' : 'Lost ') + r.us + ' to ' + r.them + '.');
      rows.push('<li><span>' + escape(label) + '</span><span class="schedule-score">' + score(r) + '</span></li>');
    });
    overlay('schedule', 'THE SEASON SO FAR', season.getTeam(d.teamId).name, [{ name: 'Read schedule aloud', action: () => speaking(spoken.join(' ')) }, { name: 'Back to season', action: seasonDashboard }], { content: '<ul class="schedule-list">' + rows.join('') + '</ul>' });
  }

  /* ── Starting, saving and leaving a game ─────────────────────────────── */
  function beginGame() { activeGame = true; screen = 'game'; phaseSeen = ''; finalShown = false; heard = {}; seasonOutcome = null; clearHeld(); $('overlay').hidden = true; renderPhase(); syncAudio(); }
  function startGame(config) {
    gameMode = config.mode === 'season' ? 'season' : 'quick'; seasonMatchId = config.seasonMatchId || null;
    myTeam = BaseballSeason.getTeam(config.myTeamId) || BaseballSeason.getTeam(prefs.teamId); rivalTeam = BaseballSeason.getTeam(config.rivalTeamId) || Teams.find(t => t.id !== myTeam.id);
    const fx = effective();
    sim.reset({ difficulty: fx.difficulty, pace: fx.pace, battingMode: prefs.batting, reducedMotion: !!fx.reducedMotion, playerIsAway: typeof config.playerIsAway === 'boolean' ? config.playerIsAway : undefined });
    beginGame();
  }
  function restartCurrent() { startGame({ mode: gameMode, seasonMatchId, myTeamId: myTeam.id, rivalTeamId: rivalTeam.id, playerIsAway: sim.s.playerIsAway }); }
  function resumeSaved(key) {
    try {
      const saved = read(key);
      if (!saved || saved.version !== 1 || !BaseballSeason.getTeam(saved.myTeamId) || !BaseballSeason.getTeam(saved.rivalTeamId)) throw Error('Invalid save');
      gameMode = saved.mode === 'season' ? 'season' : 'quick'; seasonMatchId = saved.seasonMatchId || null;
      if (gameMode === 'season' && seasonMatchId !== season.data?.matchId) throw Error('Old season game');
      myTeam = BaseballSeason.getTeam(saved.myTeamId); rivalTeam = BaseballSeason.getTeam(saved.rivalTeamId);
      if (sim.restore(saved.sim) === false) throw Error('Invalid save');
      applyOptions(); beginGame(); speaking(sentences('Resuming', myTeam.name + ' versus ' + rivalTeam.name, situation(sim.s)), true);
    } catch (_) { toast('This save could not be loaded. Start a new game.'); try { localStorage.removeItem(key); } catch (_) {} mainMenu(); }
  }
  function pause() {
    if (!activeGame || screen !== 'game' || sim.s.phase === 'final') return;
    clearHeld(); saveMatch();
    const row = {
      continue: { name: 'Continue', action: resume },
      help: { name: 'Help', desc: 'Say “I need help”', action: () => NarbeCommunicationSpeech.help(() => voice?.speak('I need help', { force: true }), 'I need help') },
      status: { name: 'Game status', desc: 'Hear the score, count and bases', action: () => speaking(situation(sim.s)) },
      restart: { name: 'Restart game', action: () => overlay('confirm', 'RESTART GAME?', 'The current game will start again from the first pitch.', [{ name: 'Keep playing', action: pauseMenu }, { name: 'Restart', action: restartCurrent }]) },
      settings: { name: 'Settings', action: () => settings('pause') }, howTo: { name: 'How to play', action: () => help('pause') },
      menu: { name: 'Main menu', action: () => { saveMatch(); mainMenu(); } }, exit: { name: 'Exit game', action: exitGame }
    };
    overlay('pause', 'TIME OUT', 'Take your time. Your game is paused.', (basic() ? ['continue', 'help', 'status', 'settings', 'menu'] : ['continue', 'help', 'status', 'restart', 'settings', 'howTo', 'menu', 'exit']).map(key => row[key]));
  }
  function pauseMenu() { screen = 'game'; pause(); }
  function resume() { screen = 'game'; clearHeld(); $('overlay').hidden = true; phaseSeen = ''; renderPhase(); syncAudio(); }
  function exitGame() { saveMatch(); audio?.pause(); clearHeld(); scan?.resetInputState?.(); window.parent.postMessage({ action: 'focusBackButton' }, '*'); if (window.parent === window) location.href = '../../../index.html'; }

  /* ── Settings and help ─────────────────────────────────────────────── */
  // Basic lists Benny's Baseball's own settings; Advanced adds difficulty, speed and camera.
  // Rows that wrap the hub's shared voice and scanning stay in both: a game opened outside the hub has no other way to reach them.
  hubGraphics.subscribe(() => { if (screen === 'settings') settings(returnScreen, items[focusIndex]?.name || ''); });
  function settings(from = returnScreen, focusName = '') {
    returnScreen = from;
    const again = name => settings(from, name), refresh = name => { preferencesChanged(); again(name); };
    const tts = voice?.getSettings().ttsEnabled !== false;
    const voiceName = voice?.getVoiceDisplayName?.(voice?.getCurrentVoice?.()) || 'System voice';
    const row = {
      graphics: { name: 'Graphics quality', value: hubGraphics.label().replace('Graphics quality: ', ''), action: () => { hubGraphics.cycle(); again('Graphics quality'); } },
      tts: { name: 'Text to speech', value: tts ? 'On' : 'Off', action: () => { voice?.toggleTTS(); again('Text to speech'); } },
      voice: { name: 'Voice', value: voiceName, action: () => { voice?.cycleVoice(); again('Voice'); } },
      batting: { name: 'Batting', value: prefs.batting === 'pick' ? 'Pick a Swing' : 'Hold to Charge', desc: prefs.batting === 'pick' ? 'Choose a swing without holding' : 'Hold Enter to charge, let go to swing', action: () => { prefs.batting = prefs.batting === 'pick' ? 'charge' : 'pick'; refresh('Batting'); } },
      difficulty: { name: 'Difficulty', value: prefs.difficulty === 'rookie' ? 'Rookie' : 'Pro', desc: prefs.difficulty === 'rookie' ? "Benny's Baseball odds" : 'Visitors hit harder; steals and throws are tougher', action: () => { prefs.difficulty = prefs.difficulty === 'rookie' ? 'pro' : 'rookie'; refresh('Difficulty'); } },
      pace: { name: 'Game speed', value: PACE_NAMES[prefs.pace], desc: 'How fast robots move. The Hold to Charge pitch never speeds up', action: () => { prefs.pace = PACES[(PACES.indexOf(prefs.pace) + 1) % PACES.length]; refresh('Game speed'); } },
      camera: { name: 'Camera style', value: prefs.camera === 'cinematic' ? 'Cinematic' : 'Broadcast', desc: prefs.camera === 'cinematic' ? 'The camera follows the ball off the bat' : 'A steady high view of live plays', action: () => { prefs.camera = prefs.camera === 'cinematic' ? 'broadcast' : 'cinematic'; refresh('Camera style'); } },
      motion: { name: 'Camera motion', value: prefs.reducedMotion ? 'Reduced' : 'Smooth', desc: 'Reduced cuts straight to each view, with no shake', action: () => { prefs.reducedMotion = !prefs.reducedMotion; refresh('Camera motion'); } },
      contrast: { name: 'Simple High Contrast', value: prefs.contrast ? 'On' : 'Off', desc: 'White on black menus, bold outlines and a brighter ball', action: () => { prefs.contrast = !prefs.contrast; refresh('Simple High Contrast'); } },
      largeText: { name: 'Large text', value: prefs.largeText ? 'On' : 'Off', desc: 'Bigger menus, scoreboard and field labels', action: () => { prefs.largeText = !prefs.largeText; refresh('Large text'); } },
      autoScan: { name: 'Auto scan', value: auto() ? 'On — One switch' : 'Off — Two switches', action: () => { scan?.toggleAutoScan(); again('Auto scan'); } },
      scanSpeed: { name: 'Scan speed', value: interval() / 1000 + ' seconds', action: () => { scan?.cycleScanSpeed(); again('Scan speed'); } },
      sound: { name: 'Sound effects', value: prefs.sound ? 'On' : 'Off', action: () => { prefs.sound = !prefs.sound; refresh('Sound effects'); } },
      crowd: { name: 'Stadium crowd', value: prefs.crowd ? 'On' : 'Off', action: () => { prefs.crowd = !prefs.crowd; refresh('Stadium crowd'); } },
      // Changing mode applies at once, mid-game too, and keeps focus on this row.
      mode: { name: 'Game mode', value: basic() ? 'Basic' : 'Advanced', desc: basic() ? 'The essentials. Advanced has every option' : 'Every option. Basic keeps only the essentials', action: () => { prefs.mode = basic() ? 'advanced' : 'basic'; refresh('Game mode'); } },
      reset: { name: 'Reset saved progress', action: () => overlay('confirm', 'RESET PROGRESS?', 'This removes your season and saved games. Your accessibility settings stay as they are.', [{ name: 'Keep progress', action: () => again() }, { name: 'Delete saved progress', action: () => { try { localStorage.removeItem(SAVE); localStorage.removeItem(SEASON_SAVE); } catch (_) {} season.reset(); activeGame = false; mainMenu(); toast('Saved progress removed.'); } }]) },
      back: { name: 'Back', action: () => from === 'pause' ? pauseMenu() : mainMenu() }
    };
    const list = (basic() ? ['graphics', 'tts', 'voice', 'batting', 'contrast', 'autoScan', 'scanSpeed', 'sound', 'mode', 'reset', 'back']
      : ['graphics', 'tts', 'voice', 'batting', 'difficulty', 'pace', 'camera', 'motion', 'contrast', 'largeText', 'autoScan', 'scanSpeed', 'sound', 'crowd', 'mode', 'reset', 'back']).map(key => row[key]);
    // Arriving opens with nothing highlighted; changing a row's value rebuilds the menu with focus kept on that row.
    overlay('settings', 'YOUR SETTINGS', 'Set the pace. Every option works with your switches.', list, { focus: focusName ? Math.max(0, list.findIndex(item => item.name === focusName)) : -1 });
  }
  function help(from) {
    const inBasic = basic();
    const steps = [
      ['01 / YOUR AT-BAT', prefs.batting === 'pick' ? 'The pitch is called first: its type, where it is going, and whether it is a favorable, neutral or difficult pitch. Then choose Normal swing, Power swing, Bunt or Take pitch, and your robot swings at that pitch. No holding and no timing. With a runner on base you can try to steal instead.'
        : 'Choose Ready to swing, hear the pitch, then hold Enter while it comes in: up to 2 seconds is a bunt, 2 to 4 a normal swing, 4 to 6 a power swing. Let go when the ball glows green. Keep holding to take the pitch.'],
      ['02 / YOUR PITCH', 'When the visitors bat, five pitches wait around the plate. Favorable pitches are safer. Risky pitches strike out more batters when they hit the spot, but give up big hits when they miss, and can hit the batter. Mix your pitches: the same pitch again and again gets hit harder.'],
      ['03 / MAKE THE THROW', 'When your robot fields a ground ball, time freezes. The arrow swings to each base you can throw to and says your chance. Choose a base to try for the out, or throw to the pitcher to end the play. A fielder standing at his own bag can take it there himself.'],
      ['04 / THE RULES', 'Nine innings, three outs, three strikes and four balls, exactly like Benny’s Baseball. A tie after nine goes to extra innings. Singles move only the runners who are forced.'],
      ['YOUR SEASON', 'Sixteen games against the other eight teams. Ten wins make the playoffs: a best-of-three quarterfinal, a best-of-three semifinal, then a best-of-five championship. Go 16 and 0 to go straight to the championship.'],
      ['YOUR PACE', 'Pause is the last choice in every at-bat, pitch and throw. Batting style is in Settings.' + (inBasic ? ' Advanced mode adds difficulty, game speed and camera options.' : '')]
    ];
    overlay('help', 'HOW TO PLAY', 'One or two switches. Real baseball decisions. Your pace.', [
      { name: 'Read instructions aloud', action: () => speaking(steps.map(([, text]) => text).join(' ')) },
      { name: 'Back', action: () => from === 'pause' ? pauseMenu() : mainMenu() }
    ], { content: steps.map(([title, text]) => '<div class="help-step"><b>' + title + '</b><p>' + text + '</p></div>').join('') });
  }

  /* ── The game: each decision opens its own 3D moment ────────────────── */
  function situation(s) {
    const b = s.board, ord = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth'][b.inning] || 'inning ' + b.inning;
    const mine = s.playerIsAway ? 'away' : 'home', theirs = mine === 'away' ? 'home' : 'away', lead = b.score[mine] - b.score[theirs];
    const score = lead === 0 ? 'Tied at ' + b.score.home : (lead > 0 ? 'You lead ' : 'You trail ') + Math.max(b.score.home, b.score.away) + ' to ' + Math.min(b.score.home, b.score.away);
    const runners = ['first', 'second', 'third'].filter(k => b.bases[k]);
    const bases = !runners.length ? 'Bases empty' : runners.length === 3 ? 'Bases loaded' : 'Runner' + (runners.length > 1 ? 's' : '') + ' on ' + runners.join(' and ');
    return sentences((b.half === 'top' ? 'Top' : 'Bottom') + ' of the ' + ord, (sim.playerBatting() ? 'You are batting' : 'You are pitching'), score, b.outs + (b.outs === 1 ? ' out' : ' outs'), bases, 'Count ' + b.balls + ' and ' + b.strikes);
  }
  function actionPanel(kicker, title, detail, list, speech) {
    changeContext(); $('action-panel').hidden = false;
    $('action-kicker').textContent = kicker; $('action-title').textContent = title; $('action-detail').textContent = detail;
    menuHeading = title + detail; makeItems(list, $('action-items'), -1); updateHint();
    speaking(speech, true);
  }
  function showPitchCard(pitch, kicker = 'THE PITCH') {
    const card = $('pitch-card'); card.hidden = false; card.dataset.tier = pitch.profile.tier;
    $('pitch-kicker').textContent = kicker; $('pitch-name').textContent = pitch.type.toUpperCase(); $('pitch-where').textContent = pitch.profile.display.toUpperCase(); $('pitch-tier').textContent = pitch.profile.spoken.toUpperCase();
  }
  const SWING_TEXT = {
    normal: { name: 'Normal swing', desc: 'Balanced contact and distance' }, power: { name: 'Power swing', desc: 'Swing for extra bases, more risk of a miss' },
    bunt: { name: 'Bunt', desc: 'A short bunt to advance runners' }, take: { name: 'Take pitch', desc: 'Let it pass for a ball or a called strike' },
    ready: { name: 'Ready to swing', desc: 'Hear the pitch, then hold Enter to charge' }
  };
  function atBatChoices() {
    const s = sim.s, pitch = s.pitch, pick = s.options.some(o => o.value !== 'ready' && SWING_TEXT[o.value]);
    if (pick) showPitchCard(pitch);
    const stealOdds = base => Math.round(((base === 2 ? .7 : .5) + (effective().difficulty === 'pro' ? Sim.PRO.stealAdj : 0)) * 100);
    const list = s.options.map(o => {
      const text = SWING_TEXT[o.value] || (o.value === 'steal2' ? { name: 'Steal 2nd', desc: stealOdds(2) + '% chance · no pitch', kind: 'steal' } : { name: 'Steal 3rd', desc: stealOdds(3) + '% chance · no pitch', kind: 'steal' });
      return { ...text, id: o.value, say: () => brief('swing:' + o.value, text.name, text.desc), confirm: () => text.name + '.', action: () => { saveMatch(); sim.decide(o.value); phaseSeen = ''; renderPhase(); } };
    });
    list.push({ name: 'Pause', id: 'pause', kind: 'pause', action: pause });
    const call = pitch.type + ', ' + pitch.profile.display;
    if (pick) actionPanel('YOUR AT-BAT · ' + pitch.profile.spoken.toUpperCase(), 'Choose your swing', call + '. ' + pitch.profile.spoken + '.', list, sentences(call, brief('swingPrompt', pitch.profile.spoken, 'Choose your swing, or take the pitch')));
    else actionPanel('YOUR AT-BAT', 'Batter up!', 'Ready to swing, then hold Enter to charge and let go to swing.', list, brief('batterUp', 'Batter up.', 'Choose Ready to swing. Then hold Enter while the pitch comes in, and let go to swing'));
  }
  function chargeControls() {
    changeContext(); items = []; choice?.sync(null);
    showPitchCard(sim.s.pitch, 'CHARGE YOUR SWING');
    $('charge-panel').hidden = false; chargeBeeps = 0; zoneSpoken = false; zoneChirpAt = 0;
    updateHint();
  }
  // Five pitches wait at the plate, each location a region of the strike zone tinted its badge's colour;
  // the highlighted one is named over the zone (zoneTitle).
  function pitchChoices() {
    const s = sim.s;
    changeContext(); $('target-labels').replaceChildren();
    const list = s.grid.map(cell => ({ id: 'zone' + cell.zoneIndex, name: cell.pitch, desc: cell.badge, tag: cell.zone, zone: cell.zoneIndex, badge: cell.badge.toLowerCase(),
      say: () => brief('pitch:' + cell.badge, cell.pitch + ', ' + cell.zone + '. ' + cell.badge.charAt(0) + cell.badge.slice(1).toLowerCase(), cell.description),
      confirm: () => cell.pitch + '.', action: () => { saveMatch(); sim.decide(cell.zoneIndex); phaseSeen = ''; renderPhase(); } }));
    fieldItems(list, 'zone-choice');
    list.forEach(item => { item.element.dataset.zone = s.grid[item.zone].zone; });
    speaking(brief('pitchPrompt', 'Choose your pitch.', 'Five pitches wait around the plate. Favorable is safer. Risky can strike him out, or give up a big hit'), true);
  }
  function chanceWord(chance) { return chance >= .8 ? 'Likely out' : chance >= .5 ? 'Good chance' : chance >= .3 ? 'Tough throw' : 'Long shot'; }
  function throwChoices() {
    const s = sim.s, info = s.throwInfo;
    changeContext(); $('target-labels').replaceChildren();
    const list = info.options.map(o => {
      const word = o.value === 'hold' ? 'Ends the play' : chanceWord(o.chance) + ' · ' + Math.round(o.chance * 100) + '%';
      return { id: 'throw-' + o.value, name: o.label, desc: word, base: o.value, kind: o.value === 'hold' ? 'hold' : 'base',
        say: () => brief('throw:' + (o.unassisted ? 'self' : o.value), o.label + '. ' + (o.value === 'hold' ? 'Ends the play' : chanceWord(o.chance)), o.hint),
        confirm: () => o.label + '.', action: () => { sim.decide(o.value); phaseSeen = ''; renderPhase(); } };
    });
    fieldItems(list, 'base-choice');
    speaking(brief('throwPrompt', 'Choose your throw.', 'Time is frozen. The arrow swings to each base you can throw to'), true);
  }
  function fieldItems(list, className) {
    // Pause is the on-screen Pause button, scanned last.
    $('pause-button').hidden = false;
    makeItems(list.concat({ name: 'Pause', id: 'pause', reuse: $('pause-button'), action: pause }), $('target-labels'), -1);
    list.forEach(item => { item.element.classList.add('field-choice', className); if (item.badge) item.element.dataset.badge = item.badge; if (item.kind) item.element.dataset.kind = item.kind; });
    updateHint();
  }
  function gate() {
    changeContext(); items = []; choice?.sync(null);
    const s = sim.s, r = s.result || { title: '', detail: '', tone: 'neutral' };
    gateStarted = performance.now(); holdStarted = 0;
    const big = /HOME RUN|GRAND|DOUBLE PLAY|TRIPLE|CAUGHT STEALING|BENCHES|SAFE AT|OUT AT|DOUBLE!|TRIPLE!/.test(r.title || '');
    gateMin = s.phase === 'announce' ? 1300 : big ? 1500 : 700;
    if (s.phase === 'announce') { const team = sideTeam(r.team || sim.battingSide()); banner(r.title, (team ? team.name + ' batting' : ''), 'neutral'); }
    else banner(r.title || 'PLAY', r.detail || '', r.tone || 'neutral');
    if (sim.playerBatting() && s.pitch && /BALL|STRIKE|FOUL/.test(r.title || '')) showPitchCard(s.pitch, 'LAST PITCH');
  }
  function finalScreen() {
    if (finalShown) return; finalShown = true;
    const s = sim.s, mine = s.playerIsAway ? 'away' : 'home', theirs = mine === 'away' ? 'home' : 'away', won = s.score[mine] > s.score[theirs];
    if (gameMode === 'season' && seasonMatchId && !seasonOutcome) seasonOutcome = season.recordResult(s.score[mine], s.score[theirs], seasonMatchId);
    try { localStorage.removeItem(gameMode === 'season' ? SEASON_SAVE : SAVE); } catch (_) {}
    const titles = { champions: 'CHAMPIONS!', made_playoffs: 'YOU MADE THE PLAYOFFS!', perfect_to_championship: 'STRAIGHT TO THE CHAMPIONSHIP!', advanced_semifinal: 'ON TO THE SEMIFINAL!', advanced_championship: 'CHAMPIONSHIP BOUND!' };
    const title = titles[seasonOutcome?.outcome] || (s.walkoff && s.score.home > s.score.away ? (mine === 'home' ? 'WALK-OFF WIN!' : 'WALKED OFF.') : won ? 'THAT’S A WIN!' : 'FINAL.');
    const t = teamsFor(s), line = t.away.name + ' ' + s.score.away + ', ' + t.home.name + ' ' + s.score.home;
    const stage = seasonOutcome?.result?.stage, games = stage && stage !== 'regular' ? season.data.results.filter(r => r.stage === stage) : null;
    const series = games ? ' ' + BaseballSeason.SERIES[stage].label + ' series ' + games.filter(r => r.win).length + ' to ' + games.filter(r => !r.win).length + '.' : '';
    overlay('game', title, line + '.' + series + (seasonOutcome?.message ? ' ' + seasonOutcome.message : ''), [
      { name: gameMode === 'season' ? seasonContinueLabel() : 'Play again', desc: gameMode === 'season' && season.isActive() ? season.currentMatchupLabel() + ' · vs ' + season.currentOpponent().name : '', action: gameMode === 'season' ? seasonDashboard : restartCurrent },
      { name: 'Main menu', action: mainMenu }, { name: 'Exit game', action: exitGame }
    ], { polite: true, content: '<div class="result-stats"><div><b>' + s.score.away + '</b><span>' + escape(t.away.short) + '</span></div><div><b>FINAL</b><span>' + (s.inning > 9 ? s.inning + ' INNINGS' : gameMode === 'season' ? escape(season.data ? season.currentMatchupLabel() : 'SEASON') : 'QUICK GAME') + '</span></div><div><b>' + s.score.home + '</b><span>' + escape(t.home.short) + '</span></div></div>' + lineScore(s), afterContent: statTable(s) });
    audio?.play(won ? 'win' : 'lose');
  }
  function lineScore(s) {
    const t = teamsFor(s), n = Math.max(9, s.inning);
    const head = '<tr><th></th>' + Array.from({ length: n }, (_, i) => '<th>' + (i + 1) + '</th>').join('') + '<th>R</th><th>H</th></tr>';
    const row = side => '<tr><td>' + escape(t[side].short) + '</td>' + Array.from({ length: n }, (_, i) => '<td>' + (s.line[side][i] ?? (side === 'home' && i === s.inning - 1 && s.half === 'top' ? 'X' : '')) + '</td>').join('') + '<td class="total">' + s.score[side] + '</td><td>' + s.stats[side].hits + '</td></tr>';
    return '<table class="linescore" aria-label="Line score">' + head + row('away') + row('home') + '</table>';
  }
  function statTable(s) {
    const t = teamsFor(s), r = (label, key) => '<tr><td>' + label + '</td><td>' + (s.stats.away[key] || 0) + '</td><td>' + (s.stats.home[key] || 0) + '</td></tr>';
    return '<table class="stat-table"><tr><th>BOX SCORE</th><th>' + escape(t.away.short) + '</th><th>' + escape(t.home.short) + '</th></tr>' + r('HITS', 'hits') + r('HOME RUNS', 'homers') + r('WALKS', 'walks') + r('STRIKEOUTS', 'strikeouts') + r('STOLEN BASES', 'steals') + '</table>';
  }
  function renderPhase() {
    if (!activeGame || screen !== 'game') return;
    const s = sim.s; phaseSeen = s.phase;
    $('overlay').hidden = s.phase !== 'final'; hidePlay(); $('scoreboard').hidden = false; $('situation').hidden = false; $('pause-button').hidden = s.phase === 'final';
    changeContext(); items = [];
    if (s.phase === 'atbat') { saveMatch(); atBatChoices(); }
    else if (s.phase === 'swing') chargeControls();
    else if (s.phase === 'pitchcall') { saveMatch(); pitchChoices(); }
    else if (s.phase === 'throw') throwChoices();
    else if (s.phase === 'announce' || s.phase === 'result') gate();
    else if (s.phase === 'final') finalScreen();
    else choice?.sync(null);
    updateHint(); syncAudio();
  }
  let benchesTimer = null;
  function banner(label, detail, tone) {
    const cue = $('ready-cue'); cue.hidden = false;
    const key = label + '|' + tone;
    $('ready-label').textContent = label; $('ready-detail').textContent = detail;
    if (key === banner.key) return;
    banner.key = key; cue.className = 'tone-' + tone; void cue.offsetWidth; cue.classList.add('pop');
  }

  /* ── What happens on the field: sounds, speech, sparks ───────────────── */
  function handleEvent(event) {
    if (!activeGame) return;
    const s = event.state, type = event.type;
    const sound = { swing: 'whoosh', glove: 'mitt', run: 'run', homerun: 'homer', hbp: 'powerdown', benches: 'scuffle', scuffle: 'scuffle', pow: 'break', refit: 'mitt', half: 'ready', slide: 'slide', steal: 'charge' }[type];
    if (sound) audio?.play(sound);
    if (type === 'contact') audio?.play(event.swing === 'bunt' ? 'bunt' : 'crack');
    // The fight's title goes up the moment the benches empty and comes down a few seconds later, so
    // the fight plays out with the picture clear (no HIT BY PITCH card follows it: that was said when
    // the pitch hit him).
    if (type === 'benches') { banner('BENCHES CLEAR!', '', 'neutral'); clearTimeout(benchesTimer); benchesTimer = setTimeout(() => { if (banner.key === 'BENCHES CLEAR!|neutral') { $('ready-cue').hidden = true; banner.key = ''; } }, 3000); }
    if (type === 'call') audio?.play({ out: 'out', safe: 'safe', strikeout: 'out', walk: 'ready' }[event.call] || 'hover');
    if (type === 'out' && event.big) audio?.play('break');
    renderer?.effect(type, event, s);
    // (Nothing is put up over the play's result: a pitch that drifts off its spot says nothing, and
    // the benches warning is the result's second line.)
    if (['decide', 'gate', 'pitchchoice', 'swingchoice'].includes(type)) return;
    if (type === 'playball') {
      const you = myTeam.name, them = rivalTeam.name, si = gameMode === 'season' ? season.seriesInfo() : null;
      let line = you + ' versus ' + them + '.';
      if (gameMode === 'season') line = (si ? si.label + ' series, game ' + si.gameNumber + ' of a best of ' + si.bestOf + '. The series is ' + si.wins + ' to ' + si.losses + '. ' : 'Season game ' + (season.data.gamesPlayed + 1) + ' of 16. ') + line;
      speaking(line + (s.playerIsAway ? ' You bat first.' : ' They bat first.'), true); return;
    }
    if (type === 'half') { const team = sideTeam(event.side); speaking(event.text + ' ' + (team ? team.name + ' batting.' : ''), true); return; }
    if (type === 'final') return;
    if (event.text) speaking(event.text, !['chargestart', 'chargetier', 'pitchcall'].includes(type));
  }

  /* ── Switch input ─────────────────────────────────────────────────── */
  function keyName(e) { return e.code === 'Space' ? 'Space' : ['Enter', 'NumpadEnter'].includes(e.code) ? 'Enter' : null; }
  const swinging = () => activeGame && screen === 'game' && sim?.s.phase === 'swing';
  window.addEventListener('keydown', e => {
    const key = keyName(e); if (!key) return; e.preventDefault(); if (e.repeat || presses.has(key) || inputLocks.has(key)) return;
    audio?.unlock(); presses.set(key, { start: performance.now(), epoch, reverse: false, nextReverse: 3000 });
    // Hold to Charge: Enter goes down and the swing starts charging.
    if (swinging()) { if (key === 'Enter' && sim.chargeStart()) presses.get(key).charging = true; return; }
    if (choice?.active) { if (key === 'Space' && choice.brakePress()) { presses.get(key).brake = true; return; } choice.setInputHeld(true); }
  });
  window.addEventListener('keyup', e => {
    const key = keyName(e); if (!key) return; e.preventDefault(); if (inputLocks.delete(key)) return;
    const press = presses.get(key); presses.delete(key);
    if (press?.charging) { sim.chargeRelease(); return; }
    if (press?.brake) { choice?.brakeRelease(); return; }
    if (choice?.active) choice.setInputHeld(presses.size > 0);
    if (!press || press.epoch !== epoch || swinging()) return;
    if (key === 'Space') { if (!press.reverse) advance(1); } else activate();
  });
  document.addEventListener('narbe-input-cancelled', e => { const key = keyName(e.detail || {}); if (key) presses.delete(key); choice?.cancelInput(); });
  $('pause-button').addEventListener('click', pause);
  $('swing-button').addEventListener('pointerdown', e => { if (!swinging()) return; e.preventDefault(); audio?.unlock(); try { $('swing-button').setPointerCapture(e.pointerId); } catch (_) {} sim.chargeStart(); });
  for (const name of ['pointerup', 'pointercancel']) $('swing-button').addEventListener(name, () => { if (swinging()) sim.chargeRelease(); });
  function loseFocus() { clearHeld(); if (activeGame && screen === 'game' && sim.s.phase !== 'final') pause(); audio?.pause(); }
  window.addEventListener('blur', loseFocus); document.addEventListener('visibilitychange', () => { if (document.hidden) loseFocus(); });
  window.addEventListener('pagehide', () => { saveMatch(); audio?.dispose(); });
  scan?.subscribe(() => { const selected = items[focusIndex]?.name || ''; clearHeld(); if (screen === 'settings') settings(returnScreen, selected); else updateHint(); });
  function updateInput() {
    // Press times come from performance.now(), so the hold is measured on the same clock.
    const now = performance.now(), space = presses.get('Space');
    if (space && !space.brake && items.length && !swinging() && now - space.start >= space.nextReverse) { space.reverse = true; space.nextReverse += interval(); advance(-1); }
  }
  function updateHint() {
    const mode = '<b id="access-mode">' + (auto() ? 'AUTO SCAN · ONE SWITCH' : 'TWO SWITCHES') + '</b>';
    let html = '<span><kbd>SPACE</kbd> Next · hold to scan back</span><span><kbd>ENTER</kbd> Choose</span>';
    if (activeGame && screen === 'game') {
      const phase = sim.s.phase;
      if (phase === 'swing') html = '<span><kbd>ENTER</kbd> Hold to charge · let go to swing</span><span>Keep holding to take the pitch</span>';
      else if (phase === 'play' || phase === 'intro') html = '<span>Watch the play</span><span>Pause comes back with the next choice</span>';
      else if (phase === 'result' || phase === 'announce') html = '<span>Next pitch in a moment</span>';
    }
    $('controls-hint').innerHTML = html + mode;
  }

  /* ── Every frame ──────────────────────────────────────────────────── */
  function updateHud() {
    const s = sim.s, b = s.board, t = teamsFor(s);
    $('away-name').textContent = t.away.name.toUpperCase(); $('home-name').textContent = t.home.name.toUpperCase();
    $('away-score').textContent = b.score.away; $('home-score').textContent = b.score.home;
    document.querySelector('#scoreboard .away').style.setProperty('--team', t.away.color); document.querySelector('#scoreboard .home').style.setProperty('--team', t.home.color);
    $('inning').textContent = (b.half === 'top' ? '▲ TOP ' : '▼ BOT ') + b.inning;
    const pips = (id, n) => $(id).querySelectorAll('i').forEach((pip, i) => pip.classList.toggle('on', i < n));
    pips('balls-pips', b.balls); pips('strikes-pips', b.strikes); pips('outs-pips', b.outs);
    for (const base of ['first', 'second', 'third']) $('base-' + base).classList.toggle('on', !!b.bases[base]);
    const labels = { atbat: ['BATTER’S EYE', sim.playerBatting() ? 'YOUR AT-BAT' : 'AT THE PLATE'], swing: ['BATTER’S EYE', 'HOLD · LET GO TO SWING'], pitchcall: ['MOUND CAM', 'CHOOSE YOUR PITCH'], throw: ['FIELD CAM · TIME FROZEN', 'MAKE THE THROW'], announce: ['BROADCAST', 'PLAY BALL'], result: ['BROADCAST', (s.result?.title || '').toUpperCase()], play: ['BALL CAM', sim.playerBatting() ? 'YOUR ROBOTS RUN' : 'YOUR DEFENSE'], final: ['BROADCAST', 'FINAL'] };
    const label = labels[s.phase] || labels.play; $('camera-label').textContent = label[0]; $('phase-label').textContent = label[1];
    if (s.phase === 'swing' && s.charge) {
      const c = s.charge, hold = c.pressed ? c.hold : 0;
      $('charge-fill').style.width = Math.min(100, hold / 6 * 100) + '%';
      document.querySelectorAll('#charge-meter .band').forEach(band => band.classList.toggle('lit', c.pressed && band.classList.contains(c.tier || 'bunt')));
      $('swing-button').classList.toggle('held', !!c.pressed); $('swing-button').classList.toggle('window', !!c.inZone);
      $('swing-label').textContent = c.pressed ? (c.tier || 'bunt').toUpperCase() + ' SWING' : 'HOLD TO SWING';
    }
  }
  // The pitch title over the zone: the highlighted location's pitch, badge and spot, or (nothing
  // highlighted yet) what the three colours mean.
  let zoneTitleKey = null;
  function zoneTitle(cell, at) {
    const title = $('zone-title'), key = cell ? cell.zoneIndex + cell.pitch : 'none';
    if (!at) { if (!title.hidden) title.hidden = true; zoneTitleKey = null; return; }
    title.hidden = false; title.style.left = at.x + 'px'; title.style.top = at.y + 'px';
    if (key === zoneTitleKey) return;
    zoneTitleKey = key; title.dataset.state = cell ? 'pitch' : 'legend'; title.dataset.badge = cell ? cell.badge.toLowerCase() : '';
    $('zone-kicker').textContent = cell ? 'YOUR PITCH' : 'CHOOSE YOUR PITCH';
    $('zone-pitch').textContent = cell ? cell.pitch.toUpperCase() : '';
    $('zone-badge').textContent = cell ? cell.badge : '';
    $('zone-where').textContent = cell ? cell.zone.toUpperCase() : '';
  }
  // Pin the field choices to where they are in 3D: a click target over each pitch location, throw
  // labels over the bases.
  function placeFieldChoices() {
    if (!activeGame || screen !== 'game') { zoneTitle(null, null); return; }
    const s = sim.s, w = innerWidth, h = innerHeight;
    if (s.phase === 'pitchcall' && s.grid) {
      // Each location's region of the strike zone is the choice: its click target covers the region's
      // rectangle (the middle one's sits on top of the corners').
      const regions = window.BaseballRenderer.ZONE_REGIONS;
      let focused = null;
      for (const item of items) {
        if (item.zone === undefined) continue;
        const cell = s.grid[item.zone], box = regions[cell.zone].box;
        const a = renderer.projectWorld({ x: box.x0, y: box.y1, z: 0 }), b = renderer.projectWorld({ x: box.x1, y: box.y0, z: 0 }), el = item.element;
        el.style.left = (a.x + b.x) / 2 + 'px'; el.style.top = (a.y + b.y) / 2 + 'px';
        el.style.width = Math.abs(b.x - a.x) + 'px'; el.style.height = Math.abs(b.y - a.y) + 'px';
        if (el.classList.contains('focused')) focused = cell;
      }
      const top = renderer.projectWorld({ x: 0, y: Sim.plateCrossing(0, -1).y + .12, z: 0 });
      zoneTitle(focused, { x: Math.max(130, Math.min(w - 130, top.x)), y: Math.max(200, top.y) });
      return;
    }
    zoneTitle(null, null);
    if (s.phase === 'throw' && s.throwInfo) {
      const placed = [];
      for (const item of items) {
        if (!item.base) continue;
        const option = s.throwInfo.options.find(o => o.value === item.base);
        const at = item.base === 'hold' ? s.players.find(p => p.id === option.coverId) : Sim.BASES[item.base];
        const p = renderer.projectWorld({ x: at.x, y: item.base === 'hold' ? 2.6 : 1.4, z: at.z }), el = item.element, bw = el.offsetWidth || 160, bh = el.offsetHeight || 64;
        let x = Math.max(bw / 2 + 10, Math.min(w - bw / 2 - 10, p.visible ? p.x : (p.x < w / 2 ? 10 : w - 10)));
        let y = Math.max(bh + 120, Math.min(h - 70, p.y - 10));
        for (let k = 0; k < 6 && placed.some(r => Math.abs(r.x - x) < (r.w + bw) / 2 + 8 && Math.abs(r.y - y) < bh + 6); k++) y -= bh + 8;
        el.style.left = x + 'px'; el.style.top = y + 'px'; placed.push({ x, y, w: bw });
      }
    }
  }
  function chargeFeedback(now) {
    const c = sim.s.charge; if (sim.s.phase !== 'swing' || !c) return;
    // Benny's Baseball's rising beeps at 25, 50, 75 and 100 percent of the six-second charge.
    if (c.pressed) { const step = Math.min(4, Math.floor(c.hold / 1.5)); while (chargeBeeps < step) { chargeBeeps++; audio?.play('tier' + chargeBeeps); } }
    if (c.inZone) {
      if (!zoneSpoken) { zoneSpoken = true; speaking(sim.s.pitch.profile.spoken); }
      if (now - zoneChirpAt > 380) { zoneChirpAt = now; audio?.play('zone-' + sim.s.pitch.profile.tier); }
    }
  }
  function focusInfo() {
    const item = items[focusIndex];
    if (!item) return {};
    if (item.zone !== undefined) return { kind: 'zone', value: item.zone };
    if (item.base) return { kind: 'throw', value: item.base };
    if (item.id === 'steal2' || item.id === 'steal3') return { kind: 'steal', value: item.id === 'steal2' ? 'second' : 'third' };
    return {};
  }
  function frame(now) {
    hubGraphics.frame(now);
    const dt = Math.min(.05, Math.max(0, (now - lastTime) / 1000)); lastTime = now;
    updateInput(); flushSpeech(now);
    const playing = activeGame && screen === 'game' && !document.hidden;
    if (playing) {
      sim.step(dt);
      if (sim.s.phase !== phaseSeen) renderPhase();
      const phase = sim.s.phase;
      if ((phase === 'announce' || phase === 'result') && now - gateStarted >= gateMin && sceneReady(now)) { sim.proceed(); if (sim.s.phase !== phaseSeen) renderPhase(); }
      chargeFeedback(now);
    }
    const fx = effective(), phase = sim.s.phase;
    const lift = playing ? (phase === 'atbat' ? 70 : phase === 'swing' ? 84 : 0) : 0;
    renderer.render(sim.s, activeGame && screen !== 'game' ? 0 : dt, { menu: !activeGame, playerSide: activeGame && sim.s.playerIsAway ? 'away' : 'home', teams: activeGame ? teamsFor(sim.s) : { away: rivalTeam || Teams[1], home: myTeam }, reducedMotion: fx.reducedMotion, cameraStyle: fx.camera, contrast: prefs.contrast, focus: focusInfo(), lift });
    placeFieldChoices();
    document.body.classList.toggle('in-game', activeGame && screen === 'game'); document.body.classList.toggle('menu-open', !$('overlay').hidden);
    if (activeGame) updateHud();
    requestAnimationFrame(frame);
  }
  try {
    audio?.init(); season = new BaseballSeason(); myTeam = BaseballSeason.getTeam(prefs.teamId); rivalTeam = Teams.find(t => t.id !== myTeam.id);
    preferencesChanged(); motionQuery.addEventListener?.('change', preferencesChanged);
    sim = new Sim({ difficulty: effective().difficulty, pace: effective().pace, battingMode: prefs.batting, reducedMotion: !!effective().reducedMotion }, handleEvent);
    renderer = new BaseballRenderer($('stadium'));
    window.addEventListener('resize', () => renderer.resize());
    // Exposes state for local diagnostics without coupling the game to test tools.
    window.RobotBaseball = { get sim() { return sim; }, renderer, prefs, season, pause, resume, startGame, get screen() { return screen; }, get items() { return items; }, get focusIndex() { return focusIndex; } };
    $('loading').hidden = true; mainMenu(); requestAnimationFrame(frame);
  } catch (error) {
    console.error('Robot Baseball startup failed', error); $('loading').hidden = true;
    overlay('error', 'THE BALLPARK COULDN’T OPEN', '3D graphics are unavailable. Try enabling hardware acceleration and reopening the game.', [{ name: 'Try again', action: () => location.reload() }, { name: 'Exit game', action: exitGame }]);
    requestAnimationFrame(function errorFrame() { updateInput(); requestAnimationFrame(errorFrame); });
  }
})();
