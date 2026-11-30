/* ROBOTBASEBALL — Benny's Baseball rules, played out by robots.
 * DOM-free: the rules, the game flow, every robot's position and the ball. The UI steps it
 * with real time and answers its decisions; the renderer only draws what is here.
 * Every rule and table below is ported from BENNYSBASEBALL2 (constants.js, game.js,
 * fielding.js). Distances that decide odds are measured in Benny's Baseball's own pixel
 * space (toPx), so the 3D field never changes an outcome. */
(function (global) {
  'use strict';
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
  const lerp = (a, b, t) => a + (b - a) * t;
  const dPx = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const d3 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

  const RULES = Object.freeze({ MAX_STRIKES: 3, MAX_BALLS: 4, MAX_OUTS: 3, INNINGS: 9 });
  // Hold to Charge (seconds): 0–2 bunt, 2–4 normal, 4–6 power. The deliberately slow pitch covers
  // the first 78% of the way in CHARGE_FAST seconds, then crawls through the green contact window
  // (progress .78–.98) to the plate in CHARGE_CRAWL. Benny's Baseball crawls 2.6 s; this crawl is a
  // little longer, so the green lasts 3.1 s instead of 2.4 s. Release timing is scored along the path
  // with Benny's Baseball's window (1.6 s of its 7.5 s pitch), so each second off perfect costs less.
  const CHARGE_FAST = 4.875, CHARGE_CRAWL = 3.4;
  const TIMING = Object.freeze({ BUNT_MAX: 2, POWER_MIN: 4, POWER_MAX: 6, CHARGE_FAST, CHARGE_CRAWL, CHARGE_PITCH: CHARGE_FAST + CHARGE_CRAWL, WINDOW: 1.6 / 7.5, GREEN_LO: .78, GREEN_HI: .98, PERFECT: .9 });
  // Benny's Baseball seconds become this many play seconds, so robots move at believable speeds.
  // Every time inside a race scales together, so no race changes its winner.
  const TS = 2.2;
  // Benny's Baseball pixels per meter (the 2D diamond is squashed vertically).
  const PX = Object.freeze({ x: 8.505, z: 6.29 });
  const toPx = p => ({ x: 500 + p.x * PX.x, y: 520 + p.z * PX.z });
  const fromPx = p => ({ x: (p.x - 500) / PX.x, z: (p.y - 520) / PX.z });
  const BASE_PX = Object.freeze({ home: { x: 500, y: 520 }, first: { x: 665, y: 398 }, second: { x: 500, y: 276 }, third: { x: 335, y: 398 } });
  const BASES = Object.freeze({ home: { x: 0, z: 0 }, first: fromPx(BASE_PX.first), second: fromPx(BASE_PX.second), third: fromPx(BASE_PX.third) });
  const BASE_ORDER = ['home', 'first', 'second', 'third', 'home'];
  const FIELDER_PX = Object.freeze({ P: { x: 500, y: 424 }, C: { x: 500, y: 556 }, '1B': { x: 650, y: 370 }, '2B': { x: 582, y: 300 }, SS: { x: 418, y: 300 }, '3B': { x: 320, y: 370 }, LF: { x: 260, y: 200 }, CF: { x: 500, y: 145 }, RF: { x: 740, y: 200 } });
  const POSITIONS = ['P', 'C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF'];
  // Where the ball is when it leaves the bat, in Benny's Baseball's space.
  const CONTACT_PX = Object.freeze({ x: 492, y: 500 });
  const BOX_PX = Object.freeze({ x: 460, y: 514 });
  const MOUND = Object.freeze({ x: 0, z: -15.9 });
  const BOX = Object.freeze({ x: -1.0, z: .1 });
  const CONTACT = Object.freeze({ x: -.12, y: 1.02, z: -.25 });
  const CATCHER_GLOVE = Object.freeze({ x: 0, y: .82, z: 1.05 });
  const FENCE = Object.freeze({ line: 82, center: 98 });
  const fenceAt = angle => lerp(FENCE.center, FENCE.line, Math.min(1, Math.abs(angle) / (Math.PI / 4)) ** 1.6);
  // The mound is a raised cone (renderer.js draws the same); everywhere else is flat.
  const groundY = (x, z) => { const r = Math.hypot(x - MOUND.x, z - MOUND.z); return r <= 2.1 ? .26 : r >= 2.9 ? 0 : .26 * (2.9 - r) / .8; };

  // Play-time speeds, meters per second. Fielders chasing a ball and covers going to a bag sprint
  // (play-testers found outfielders "take forever"); runners run at a ballplayer's sprint.
  const SPEED = Object.freeze({ RUN: 7.9, FIELD: 8.6, JOG: 5.2, TROT: 5.4, WALK: 2.6, WALK_UP: 4.4, SWAP: 10.5, COVER: 7.2, TAKE_BASE: 6.2 });
  const WINDUP = 1.0, SWING_LEAD = .2, PICK_PITCH = 1.25;
  // A pitch that hits the batter: nobody reaches for it (the catcher stays set where it was called).
  const HBP_FLIGHT = Object.freeze({ reach: null, glove: null, hbp: true });
  // How fast and how slowly a robot can believably run when a throw sets his timing.
  const MAX_RUN = 9, MIN_RUN = 2.6;
  // The batter finishes his swing before he drops the bat and runs.
  const TAKEOFF = .42;
  // The race to first holds two sprite-animation beats in Benny's Baseball; these are their estimated lengths.
  const RACE = Object.freeze({ GATHER: .30, WINDUP: .25, TAKEOFF: .43, COVER: .12 });
  // Robots speed up and slow down like athletes (m/s²). A slide sheds speed over its last stretch.
  const ACCEL = 12, BRAKE = 11, SLIDE = Object.freeze({ DIST: 2.4, END: .45 });
  // How close two robots' middles come before the one on the move steps around the other.
  const SPACE = .64;
  // Measured from the robot rig (tools/motion-qa.cjs): in a full slide his lead sole is this far
  // ahead of his body.
  const SLIDE_REACH = .95;
  // The brawl when the benches clear (renderer.js poses it from these): two robots square up GAP apart,
  // middle to middle; a punch winds up WIND before it lands and is pulled back over BACK; a knocked-off
  // part flies for FLY. Picking it up, the hands close on it GRAB into 'pickup' and he is standing with
  // it at LIFT; putting it back, it clicks on FIT into 'refit' and he is done at REFIT. Fights are laid
  // out SLOTS apart within RING of the middle of the scrap.
  const BRAWL = Object.freeze({ GAP: .95, WIND: .17, BACK: .26, FLY: .85, GRAB: .55, LIFT: 1.1, FIT: .85, REFIT: 1.4, SLOTS: 2.9, RING: 5.4 });
  // Time to cover L metres at top speed v from v0, accelerating at acc; a stopping path also brakes
  // (brk) and a slide spends its last stretch slowing down.
  function travelTime(L, v, v0 = 0, brake = true, slide = false, acc = ACCEL, brk = BRAKE) {
    v = Math.max(.1, v); const s0 = Math.min(v0, v);
    let t = (v - s0) * (v - s0) / (2 * acc * v) + L / v;
    if (brake) t += v / (2 * brk);
    if (slide) t += (Math.log(1 / SLIDE.END) / (1 - SLIDE.END) - 1) * Math.min(L, SLIDE.DIST) / v;
    return t;
  }
  // The fastest a run of L metres can usefully go before it must brake again.
  const peakSpeed = (L, v0, brake, acc, brk) => brake ? Math.sqrt((L + v0 * v0 / (2 * acc)) / (1 / (2 * acc) + 1 / (2 * brk))) : Infinity;
  // The gentlest run that arrives in `seconds`: the slowest top speed at normal accelerations, or,
  // when even the cap is too slow, the cap with a sharper start and stop.
  function runPlan(L, seconds, v0, brake, slide, cap) {
    const fits = (acc, brk) => { const top = Math.max(.1, Math.min(cap, peakSpeed(L, v0, brake, acc, brk))); return { top, ok: travelTime(L, top, v0, brake, slide, acc, brk) <= seconds }; };
    let acc = ACCEL, brk = BRAKE, f = fits(acc, brk);
    if (!f.ok) {
      let lo = 1, hi = 3.5;
      if (!fits(ACCEL * hi, BRAKE * hi).ok) lo = hi;
      else for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (fits(ACCEL * mid, BRAKE * mid).ok) hi = mid; else lo = mid; }
      acc = ACCEL * hi; brk = BRAKE * hi; f = fits(acc, brk);
      if (!f.ok) return { v: f.top, acc, brk };
    }
    let lo = .1, hi = f.top;
    for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (travelTime(L, mid, v0, brake, slide, acc, brk) > seconds) lo = mid; else hi = mid; }
    return { v: hi, acc, brk };
  }
  // The bags: squares 0.42 m across with their sides along the base paths. A runner comes into each
  // along the path from the base before it.
  const PREV_BASE = Object.freeze({ first: 'home', second: 'first', third: 'second', home: 'third' });
  const unit = (x, z) => { const d = Math.hypot(x, z) || 1; return { x: x / d, z: z / d }; };
  // Whether two stretches of running (on the ground) cross.
  const segmentsCross = (a, b, c, d) => {
    const side = (p, q, r) => (q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x);
    return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
  };
  const intoBase = base => unit(BASES[base].x - BASES[PREV_BASE[base]].x, BASES[base].z - BASES[PREV_BASE[base]].z);
  // Rookie (the default, and Basic) leans the game the player's way. With Benny's Baseball's odds the
  // computer had the edge (a sensible player won 40% of games, tools/balance.cjs): its hitters find
  // fewer holes here, the player's swings a few more, and fewer double and triple plays come off the
  // player's grounders. Pro plays Benny's Baseball's odds with a little push-back on top.
  const ROOKIE = Object.freeze({ swingMiss: -.03, cpuHits: .82, outToHit: .08, doublePlay: .4, triplePlay: .2, throwAdj: .03, stealAdj: 0 });
  const PRO = Object.freeze({ swingMiss: .04, cpuHits: 1.2, outToHit: 0, doublePlay: .5, triplePlay: .5, throwAdj: -.05, stealAdj: -.1 });
  // A Favorable pitch (the badge on a pitch you choose) gets more strikes and gives up fewer hits; in
  // Benny's Baseball its small effectiveness bonus barely beat a Neutral one.
  const FAVORED = Object.freeze({ strike: 1.2, hits: .8 });

  /* ── Pitches and swings (constants.js) ─────────────────────────────────── */
  const PITCH_TYPES = Object.freeze(['Fastball', 'Curveball', 'Slider', 'Knuckleball', 'Changeup']);
  const BATTING_LOCATIONS = Object.freeze(['Middle', 'High Middle', 'Low Middle', 'Inside', 'Low Inside', 'High Inside', 'High Outside', 'Low Outside', 'Outside', 'Wide Inside']);
  const LOCATION_XY = Object.freeze({ Middle: [0, 0, .85], 'High Middle': [0, -.8, .54], 'Low Middle': [0, .65, .70], Inside: [-.75, 0, .66], 'Low Inside': [-.65, .65, .80], 'High Inside': [-.75, -.8, .36], 'High Outside': [.75, -.8, .33], 'Low Outside': [1.25, .9, .12], Outside: [1.25, 0, .18], 'Wide Inside': [-1.25, .2, .15] });
  const ZONES = Object.freeze(['High Inside', 'High Outside', 'Low Outside', 'Low Inside', 'Center']);
  const ZONE_XY = Object.freeze({ 'High Inside': [-.62, -.62], 'High Outside': [.62, -.62], 'Low Outside': [.62, .62], 'Low Inside': [-.62, .62], Center: [0, 0] });
  // A pitch location (x: inside−/outside+, y: high−/low+) as a point crossing the plate. The zone's
  // edges (±1) are the plate's corners and the robots' knees to the letters on their chests.
  // Inside is toward the right-handed batter, who stands on the third-base side.
  const plateCrossing = (x, y) => ({ x: x * .22, y: 1.05 - y * .3, z: 0 });
  function pitchProfile(pitch, location) {
    const [x, y, base] = LOCATION_XY[location] || LOCATION_XY.Middle;
    const ease = clamp(base + ({ Fastball: .10, Changeup: -.08, Curveball: -.15, Slider: -.16, Knuckleball: -.22 }[pitch] || 0), .05, .98);
    const tier = ease >= .74 ? 'favorable' : ease >= .43 ? 'neutral' : 'difficult';
    const spoken = { favorable: 'Favorable pitch', neutral: 'Neutral pitch', difficult: 'Difficult pitch' }[tier];
    const display = location.replace('Middle', 'Center').replace('Outside', 'Away');
    return { pitch, location, x, y, ease, tier, spoken, display, strike: Math.abs(x) <= 1 && Math.abs(y) <= 1 };
  }
  function swingFit(swing, profile) {
    const { pitch, location, strike } = profile;
    let fit;
    if (swing === 'power') fit = .46 + (pitch === 'Fastball' ? .18 : 0) + (location === 'Middle' ? .18 : location === 'Low Inside' ? .26 : location === 'Inside' ? .14 : 0) - (['Curveball', 'Slider', 'Knuckleball'].includes(pitch) ? .12 : 0);
    else if (swing === 'bunt') fit = .72 - (location.startsWith('High') ? .24 : 0) + (location === 'Low Middle' ? .08 : 0) - (pitch === 'Fastball' ? .03 : 0);
    else fit = .78 + (location === 'High Middle' ? .12 : location === 'Middle' ? .05 : 0);
    return clamp(fit * (strike ? 1 : .35), .05, .98);
  }
  function swingQuality(swing, pitch, location, rng = Math.random, missBonus = 0) {
    const profile = pitchProfile(pitch, location), fit = swingFit(swing, profile);
    const miss = ({ bunt: .03, normal: .04, power: .10 }[swing] || .04) + (1 - profile.ease) * .22 + (1 - fit) * .22 + missBonus;
    return rng() < miss ? 1.6 : Math.max(0, (1 - profile.ease) * .70 + (1 - fit) * .60 - .12) + rng() * .50;
  }
  // processInteractiveSwingOutcome and its three tables (game.js), verbatim.
  function swingOutcome(swingType, timingScore, inZone, location, rng = Math.random) {
    const t = Math.abs(timingScore);
    if (t > 1.5) return 'Strike';
    if (swingType === 'bunt') {
      const r = rng();
      if (t > .8) return r < .5 ? 'Strike' : r < .85 ? 'Foul' : 'Ground Out';
      if (!inZone) return r < .5 ? 'Strike' : r < .9 ? 'Foul' : 'Ground Out';
      if (t <= .3) return r < .30 ? 'Single' : r < .65 ? 'Ground Out' : 'Foul';
      return r < .25 ? 'Single' : r < .60 ? 'Ground Out' : 'Foul';
    }
    const power = swingType === 'power' ? .9 : .5;
    if (t > .8) {
      const r = rng();
      if (inZone) return r < .6 ? 'Foul' : r < .85 ? 'Ground Out' : 'Single';
      return r < .3 ? 'Foul' : 'Strike';
    }
    let hit = 0, strike = 0;
    if (t > .4) {
      const r = rng();
      if (!inZone) return r < .7 ? 'Foul' : 'Strike';
      if (location === 'Inside') { if (swingType === 'power') hit = .08; else strike = .05; }
      if (power >= .8) {
        if (r < .32 + hit) return 'Pop Fly Out';
        if (r < .45 + hit) return 'Single';
        if (r < .52) return 'Double';
        if (r < .67 - strike) return 'Foul';
        return 'Ground Out';
      }
      if (r < .16 + hit) return 'Single';
      if (r < .40 - strike) return 'Ground Out';
      if (r < .62) return 'Foul';
      if (r < .90) return 'Pop Fly Out';
      return 'Double';
    }
    const r = rng();
    if (!inZone) return r < .55 ? 'Foul' : r < .72 ? 'Single' : 'Ground Out';
    if (location === 'Inside') { if (swingType === 'power') hit = .08; else strike = .05; } else if (location === 'Middle') hit = .03;
    if (power >= .9) {
      if (r < .04 + hit) return 'Home Run';
      if (r < .08 + hit) return 'Triple';
      if (r < .16) return 'Double';
      if (r < .28 - strike) return 'Single';
      if (r < .62) return 'Pop Fly Out';
      return 'Foul';
    }
    if (power >= .4) {
      if (r < .005) return 'Home Run';
      if (r < .02) return 'Triple';
      if (r < .09 + hit) return 'Double';
      if (r < .28 + hit - strike) return 'Single';
      if (r < .68) return 'Ground Out';
      return 'Pop Fly Out';
    }
    return 'Foul';
  }
  // CPU-batting outcome weights (constants.js PITCH_PROBABILITIES, ported verbatim from v1).
  const PITCH_PROBABILITIES = Object.freeze({
    Fastball: { strike: 48, ball: 20, foul: 12, outcomes: { Single: 8, Double: 7, Triple: 5, 'Home Run': 1, 'Pop Fly Out': 10, 'Ground Out': 14 } },
    Curveball: { strike: 38, ball: 24, foul: 16, outcomes: { Single: 10, Double: 10, Triple: 5, 'Home Run': 0, 'Pop Fly Out': 8, 'Ground Out': 17 } },
    Slider: { strike: 34, ball: 24, foul: 14, outcomes: { Single: 11, Double: 8, Triple: 3, 'Home Run': 0, 'Pop Fly Out': 12, 'Ground Out': 16 } },
    Knuckleball: { strike: 30, ball: 32, foul: 10, outcomes: { Single: 15, Double: 6, Triple: 2, 'Home Run': 0, 'Pop Fly Out': 15, 'Ground Out': 12 } },
    Changeup: { strike: 34, ball: 20, foul: 16, outcomes: { Single: 12, Double: 9, Triple: 4, 'Home Run': 1, 'Pop Fly Out': 14, 'Ground Out': 13 } }
  });
  function weightedChoice(weights, rng = Math.random) {
    const total = Object.values(weights).reduce((a, b) => a + b, 0);
    let r = rng() * total;
    for (const [key, weight] of Object.entries(weights)) { r -= weight; if (r <= 0) return key; }
    return Object.keys(weights)[0];
  }
  // computeCpuPitchOutcome: effectiveness, command risk, repetition and location.
  function cpuPitchOutcome(c, rng = Math.random, hitScale = 1) {
    const probs = PITCH_PROBABILITIES[c.pitch] || PITCH_PROBABILITIES.Fastball;
    let strike = probs.strike, ball = probs.ball, foul = probs.foul;
    const hits = { ...probs.outcomes };
    const mod = ((c.effectiveness || .5) - .5) * .3;
    strike *= 1 + mod;
    for (const key of Object.keys(hits)) hits[key] *= 1 - mod;
    if (c.favored) { strike *= FAVORED.strike; for (const key of ['Single', 'Double', 'Triple', 'Home Run']) hits[key] *= FAVORED.hits; }
    if (c.risk) {
      // Hit the spot: extra swing-and-miss. Miss it: a hittable hanger.
      strike *= c.missedSpot ? .55 : 1.55;
      ball *= c.missedSpot ? 1.2 : 1;
      for (const key of ['Single', 'Double', 'Triple', 'Home Run']) hits[key] *= c.missedSpot ? (key === 'Single' ? 1.6 : 2.8) : .60;
    }
    if (c.samePitchCount > 2) {
      const penalty = (c.samePitchCount - 2) * 5;
      strike = Math.max(20, strike - penalty);
      const boost = penalty / Object.keys(hits).length;
      for (const key of Object.keys(hits)) if (key !== 'Home Run') hits[key] += boost;
    }
    if (c.location === 'Middle') { strike += ball; ball = 0; }
    else if (c.location === 'Inside') { strike += ball * .5; ball *= .5; }
    if (hitScale !== 1) for (const key of ['Single', 'Double', 'Triple', 'Home Run']) hits[key] *= hitScale;
    const foulTotal = strike + ball + foul, hitTotal = Object.values(hits).reduce((a, b) => a + b, 0);
    const r = rng() * (foulTotal + hitTotal);
    if (r < strike) return 'Strike';
    if (r < strike + ball) return 'Ball';
    if (r < foulTotal) return 'Foul';
    return weightedChoice(hits, rng);
  }
  // New hand per pitch: every type appears once; two are aggressive gambles.
  function pitchChoices(rng = Math.random) {
    const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    const pitches = shuffle([...PITCH_TYPES]), order = shuffle([0, 1, 2, 3, 4]);
    const favored = 1 + Math.floor(rng() * 3);
    return ZONES.map((zone, i) => {
      const rank = order.indexOf(i), risk = rank < 2, edge = !risk && rank < 2 + favored;
      return { pitch: pitches[i], zone, zoneIndex: i, risk, edge, effectiveness: edge ? .80 : risk ? .58 : .52,
        badge: risk ? 'RISKY' : edge ? 'FAVORABLE' : 'NEUTRAL',
        description: risk ? 'More strikeout chance if located; harder hits if missed.' : edge ? 'Favorable matchup; solid control.' : 'Balanced matchup; solid control.' };
    });
  }
  // Each consecutive Risky pitch doubles the hit-batter chance, up to 80%.
  const hitBatterChance = (risky, streak, inside) => risky ? Math.min(.80, .035 * Math.pow(2, Math.max(0, streak - 1))) : inside ? .008 : 0;

  /* ── Fielding and throws (fielding.js) ─────────────────────────────────── */
  const FIELDER_RATINGS = Object.freeze({ P: 2, C: 3, '1B': 2, '2B': 3, '3B': 4, SS: 4, LF: 3, CF: 3, RF: 4 });
  // (stretch: an outfielder's throw to catch a batter stretching a double or triple; Robot Baseball's
  // own, since Benny's Baseball plays those hits out without a throw.)
  const THROW_TUNING = Object.freeze({ BASE_CHANCE: { force: .90, dpRelay: .62, tagLead: .45, cutdown: .33, stretch: .25 }, ARM_BONUS_PER_POINT: .06, DIST_FREE: 250, DIST_PENALTY_PER_PX: .0004, RUNNER_SPEED_ADJ: .05, MIN: .05, MAX: .95, THROW_SPEED_BASE: .45, THROW_SPEED_PER_ARM: .06 });
  const FIELDER_NAMES = Object.freeze({ P: 'the pitcher', C: 'the catcher', '1B': 'the first baseman', '2B': 'the second baseman', SS: 'the shortstop', '3B': 'the third baseman', LF: 'the left fielder', CF: 'the center fielder', RF: 'the right fielder' });
  const BASE_NAMES = Object.freeze({ first: 'first base', second: 'second base', third: 'third base', home: 'home plate' });
  const BASE_SHORT = Object.freeze({ first: 'first', second: 'second', third: 'third', home: 'home' });
  function throwChance(fielderPos, fromPx, base, context, adjust = 0) {
    const arm = FIELDER_RATINGS[fielderPos] || 3, dist = dPx(fromPx, BASE_PX[base]);
    let chance = THROW_TUNING.BASE_CHANCE[context] != null ? THROW_TUNING.BASE_CHANCE[context] : .5;
    chance += (arm - 3) * THROW_TUNING.ARM_BONUS_PER_POINT;
    chance -= Math.max(0, dist - THROW_TUNING.DIST_FREE) * THROW_TUNING.DIST_PENALTY_PER_PX;
    return clamp(chance + adjust, THROW_TUNING.MIN, THROW_TUNING.MAX);
  }
  // Benny's Baseball throw flight time (seconds, its own time) for a distance in its pixels.
  const throwSeconds = (fielderPos, distPx) => Math.max(220, distPx / (THROW_TUNING.THROW_SPEED_BASE + (FIELDER_RATINGS[fielderPos] || 3) * THROW_TUNING.THROW_SPEED_PER_ARM)) / 1000;
  // Unassisted: he takes it to the bag himself (resolveGroundThrow).
  const unassistedChance = (distPx, adjust = 0) => clamp(THROW_TUNING.BASE_CHANCE.force + .03 - Math.max(0, distPx - 120) * .0008 + adjust, THROW_TUNING.MIN, THROW_TUNING.MAX);
  const UNASSISTED = Object.freeze({ first: ['1B'], second: ['2B', 'SS'], third: ['3B'], home: ['C'] });
  // Throws are only offered where a runner is actually FORCED to advance.
  function groundballThrowOptions(bases, outs) {
    const opts = [{ value: 'first', label: 'Throw to 1st', context: 'force', hint: 'Try to beat the batter to first base' }];
    if (bases.first) opts.push({ value: 'second', label: 'Throw to 2nd', context: 'force', dpChance: outs < 2, hint: outs < 2 ? 'Try for a force out at second, then a double play' : 'Try for a force out' });
    if (bases.first && bases.second) opts.push({ value: 'third', label: 'Throw to 3rd', context: 'force', hint: 'Try for a force out' });
    if (bases.first && bases.second && bases.third) opts.push({ value: 'home', label: 'Throw Home', context: 'force', hint: 'Try for a force out at home to prevent the run' });
    opts.push({ value: 'hold', label: 'Throw to the Pitcher', hint: 'End the play without attempting an out' });
    return opts;
  }
  function coveringFielder(base, throwerPos) {
    if (base === 'second') return throwerPos === '2B' ? 'SS' : '2B';
    const primary = { first: '1B', third: '3B', home: 'C' }, backup = { first: 'P', third: 'SS', home: 'P' };
    return primary[base] === throwerPos ? (backup[base] || 'P') : primary[base];
  }
  // Keep fair grounders inside the home-to-base rays of the chalk (game.js fairGroundSpot).
  function fairGroundSpot(spot) {
    const home = BASE_PX.home, y = Math.min(spot.y, home.y), depth = home.y - y;
    const left = home.x + depth * (BASE_PX.third.x - home.x) / (home.y - BASE_PX.third.y);
    const right = home.x + depth * (BASE_PX.first.x - home.x) / (home.y - BASE_PX.first.y);
    const inset = Math.min(18, (right - left) / 2);
    return { x: clamp(spot.x, left + inset, right - inset), y };
  }
  // Bases empty, a ground out or a non-power single is a real race to first (playGrounderToFirst).
  // Every time here is Benny's Baseball seconds; the 3D play stretches them all by TS together.
  function raceToFirst(rng = Math.random) {
    const pos = ['SS', '2B', '3B', 'P'][Math.floor(rng() * 4)], home = FIELDER_PX[pos];
    const spot = fairGroundSpot({ x: home.x + (rng() - .5) * 62, y: home.y + 28 + rng() * 38 });
    const reaction = .14 + rng() * .22;
    const ballTime = dPx(CONTACT_PX, spot) / (115 + rng() * 75);
    const runnerSpeed = (88 + rng() * 12) * 1.5;
    const runnerTime = RACE.TAKEOFF + dPx(BOX_PX, BASE_PX.first) / runnerSpeed;
    // Defenders jog at 86 px/s ×1.5, capped at 130 px/s by Benny's Baseball's defender rule.
    const fielderTime = reaction + dPx(home, spot) / Math.min(130, 86 * 1.5);
    const gather = Math.max(ballTime, fielderTime);
    const cover = { x: BASE_PX.first.x - 12, y: BASE_PX.first.y - 13 };
    const throwTime = dPx(spot, cover) / (220 + (FIELDER_RATINGS[pos] || 3) * 20);
    const ballAtBag = gather + RACE.GATHER + RACE.WINDUP + throwTime;
    return { pos, spot, reaction, ballTime, runnerTime, fielderTime, gather, throwTime, ballAtBag, out: Math.max(ballAtBag, RACE.COVER) < runnerTime };
  }

  /* ── Bases (updateBases and the play closures), tracking each runner ───── */
  // Plans return the bases after a play without touching the game; runners are robot ids.
  function basePlan(kind, before, batterId, outsAfter) {
    const b = { ...before }, scored = [], M = RULES.MAX_OUTS, live = outsAfter < M;
    const run = id => { if (id) scored.push(id); };
    switch (kind) {
      case 'Single': case 'Walk':
        // Only forced runners move: a continuous chain from first.
        if (b.first) { if (b.second) { if (b.third) run(b.third); b.third = b.second; } b.second = b.first; }
        b.first = batterId; break;
      case 'Double': run(b.third); run(b.second); b.third = b.first; b.first = null; b.second = batterId; break;
      case 'Triple': run(b.third); run(b.second); run(b.first); b.first = b.second = null; b.third = batterId; break;
      case 'Home Run': run(b.third); run(b.second); run(b.first); run(batterId); b.first = b.second = b.third = null; break;
      // Your ground out with a runner on first and no double play: the batter is out, runners move up.
      case 'groundAdvance': if (b.second) { if (b.third && live) run(b.third); b.third = b.second; } b.second = b.first; b.first = null; break;
      case 'doublePlay': if (b.second) { if (b.third && live) run(b.third); b.third = b.second; } b.second = null; b.first = null; break;
      case 'triplePlay': b.first = b.second = b.third = null; break;
      // Your throws (applyThrowOut).
      case 'outAtFirst': if (b.first) { if (b.second) { if (b.third && live) run(b.third); b.third = b.second; } b.second = b.first; b.first = null; } break;
      case 'outAtSecond': b.first = null; if (b.second) { if (b.third && live) run(b.third); b.third = b.second; } b.second = null; b.first = batterId; break;
      case 'outAtSecondEnd': b.first = null; break;
      case 'doublePlayRelay': b.first = null; if (b.second) { if (b.third && live) run(b.third); b.third = b.second; } b.second = null; break;
      case 'relaySafe': b.first = null; if (b.second) { if (b.third) run(b.third); b.third = b.second; } b.second = null; b.first = batterId; break;
      case 'outAtThird': if (b.third && live) run(b.third); b.third = null; b.second = null; if (b.first) b.second = b.first; b.first = batterId; break;
      case 'outAtHome': b.third = null; if (b.second && b.first) { b.third = b.second; b.second = null; } if (b.first) b.second = b.first; b.first = batterId; break;
      case 'none': break;
      default: throw new Error('Unknown base plan ' + kind);
    }
    const dest = {}, where = id => ['first', 'second', 'third'].find(k => b[k] === id);
    for (const base of ['first', 'second', 'third']) {
      const id = before[base]; if (!id) continue;
      const now = where(id);
      dest[id] = now ? (now === base ? 'stay' : now) : scored.includes(id) ? 'home' : 'out';
    }
    if (batterId && kind !== 'none' && dest[batterId] === undefined) dest[batterId] = where(batterId) || (scored.includes(batterId) ? 'home' : 'out');
    return { kind, before: { ...before }, after: b, scored, dest, batterId };
  }

  const W = seconds => ({ wait: seconds });
  const U = (until, max = 20) => ({ until, max });
  const stat = () => ({ runs: 0, hits: 0, homers: 0, walks: 0, strikeouts: 0, steals: 0 });

  class BaseballSim {
    constructor(options = {}, onEvent = () => {}, rng = Math.random) {
      this.onEvent = typeof onEvent === 'function' ? onEvent : () => {};
      this.rng = typeof rng === 'function' ? rng : Math.random;
      this.options = { difficulty: 'rookie', pace: 1, battingMode: 'pick', reducedMotion: false };
      this.reset(options);
    }
    get pro() { return this.options.difficulty === 'pro'; }
    get edge() { return this.pro ? PRO : ROOKIE; }
    reset(options = {}) {
      for (const key of ['difficulty', 'pace', 'battingMode', 'reducedMotion']) if (options[key] !== undefined) this.options[key] = options[key];
      const playerIsAway = typeof options.playerIsAway === 'boolean' ? options.playerIsAway : this.rng() < .5;
      this.t = 0; this.timers = []; this.waiting = null; this.resume = undefined;
      this.s = {
        phase: 'intro', inning: 1, half: 'top', outs: 0, balls: 0, strikes: 0,
        score: { away: 0, home: 0 }, bases: { first: null, second: null, third: null },
        playerIsAway, order: { away: 0, home: 0 }, firstPitch: true, gameOver: false,
        samePitchCount: 0, lastPitchType: null, hbpEscalation: 0, riskyStreaks: { player: 0, cpu: 0 },
        line: { away: [0], home: [] }, stats: { away: stat(), home: stat() }, plays: 0,
        players: [], ball: { x: 0, y: 1.2, z: MOUND.z, visible: false, holder: null, hand: 'glove', flight: null },
        cam: { mode: 'wide' }, options: [], pitch: null, grid: null, throwInfo: null, charge: null,
        result: null, realTime: false, frozen: false, batterId: null, droppedBat: null, board: null, scuffle: null, clock: 0
      };
      this._roster(); this._dugoutStart();
      this.task = this._director(false);
      this.syncBoard();
    }
    emit(type, text = '', data = {}) { try { this.onEvent({ type, text, state: this.s, ...data }); } catch (error) { if (global.console) console.error(error); } }

    /* ── Who is where ───────────────────────────────────────────────────── */
    _roster() {
      const numbers = { away: [3, 11, 24, 8, 35, 17, 6, 42, 29], home: [7, 19, 2, 44, 13, 31, 22, 5, 16] };
      const slotPos = ['CF', 'SS', '1B', '3B', 'LF', '2B', 'RF', 'C', 'P'];
      for (const side of ['away', 'home']) for (let i = 0; i < 9; i++) this.s.players.push(this._actor({ id: side + '-' + i, team: side, slot: i, number: numbers[side][i], pos: slotPos[i] }));
      this.s.players.push(this._actor({ id: 'ump-plate', team: 'ump', role: 'UP', number: 0 }), this._actor({ id: 'ump-base', team: 'ump', role: 'UB', number: 0 }));
    }
    _actor(p) { return Object.assign({ x: 0, y: 0, z: 0, heading: 0, anim: 'idle', animAt: 0, path: null, speed: 0, onArrive: null, slideAt: null }, p); }
    byId(id) { return this.s.players.find(p => p.id === id) || null; }
    battingSide() { return this.s.half === 'top' ? 'away' : 'home'; }
    fieldingSide() { return this.s.half === 'top' ? 'home' : 'away'; }
    playerSide() { return this.s.playerIsAway ? 'away' : 'home'; }
    playerBatting() { return this.battingSide() === this.playerSide(); }
    fielder(pos) { const side = this.fieldingSide(); return this.s.players.find(p => p.team === side && p.pos === pos) || null; }
    robot(side, slot) { return this.byId(side + '-' + slot); }
    batter() { return this.byId(this.s.batterId); }
    fieldHome(pos) { if (pos === 'C') return { x: 0, z: 1.25 }; if (pos === 'P') return { x: 0, z: MOUND.z + .35 }; return fromPx(FIELDER_PX[pos]); }
    // The player's dugout is on the third-base side, the visitors' on the first-base side, as in Benny's Baseball.
    dugoutSign(side) { return side === this.playerSide() ? -1 : 1; }
    foulSide(sign, along, off) { return { x: sign * .7071 * along + sign * .7071 * off, z: -.7071 * along + .7071 * off }; }
    benchSpot(side, slot) { return this.foulSide(this.dugoutSign(side), 3.6 + slot * 1.45, 16.4); }
    deckSpot(side) { return this.foulSide(this.dugoutSign(side), 2.6, 7.6); }
    // A runner stands on the bag (just short of its middle, feet either side of it).
    standSpot(base) { const b = BASES[base], a = intoBase(base); return { x: b.x - a.x * .12, z: b.z - a.z * .12 }; }
    // A cover sets up beside the bag, clear of the runner's lane: inside the line at first, past the
    // bag at second and third, behind the plate on the first-base side at home.
    coverSpot(base, away = base === 'first' ? .46 : .42) {
      const b = BASES[base], o = base === 'first' ? unit(-1, -1) : intoBase(base);
      return { x: b.x + o.x * away, z: b.z + o.z * away };
    }
    // Covering a base before any throw: beside the bag on the infield side, out of the runners' way.
    // He steps onto the bag when a throw comes.
    waitSpot(base) {
      if (base === 'home') return { x: 0, z: 1.25 };
      const b = BASES[base], o = unit(MOUND.x - b.x, MOUND.z - b.z);
      return { x: b.x + o.x * 1.5, z: b.z + o.z * 1.5 };
    }
    // With the ball in a fielder's glove, the men covering the forced bases step onto them.
    _coversToBags(holder) {
      const b = this.s.bases, forced = ['first']; if (b.first) forced.push('second'); if (b.first && b.second) forced.push('third'); if (b.first && b.second && b.third) forced.push('home');
      for (const base of forced) { if (base === 'home') continue; const c = this.coverFor(base, holder.pos); if (c && c !== holder) this._toBag(c, base, SPEED.COVER, holder); }
    }
    // Whoever is already at (or on his way to) the bag takes a throw there; otherwise the usual man.
    coverFor(base, throwerPos) {
      const bag = BASES[base], side = this.fieldingSide();
      const there = this.s.players.find(p => p.team === side && p.pos !== throwerPos && d3(p.path && p.path.length ? p.path[p.path.length - 1] : p, bag) < 2);
      return there || this.fielder(coveringFielder(base, throwerPos));
    }
    // Taking a relay with the runner already in: a step further off the bag, out of his way.
    relaySpot(base) { return this.coverSpot(base, .95); }
    // The half of the bag a cover keeps his foot on: the half nearest him.
    bagFoot(base, p) { const b = BASES[base], o = unit(p.x - b.x, p.z - b.z); return { x: b.x + o.x * .1, z: b.z + o.z * .1 }; }
    // Where a sliding runner's body stops: his lead foot reaches the near half of the bag.
    slideSpot(base, runner) { const b = BASES[base], a = unit(b.x - runner.x, b.z - runner.z), k = SLIDE_REACH + .08; return { x: b.x - a.x * k, z: b.z - a.z * k }; }
    // Where a tag goes down: on the runner's lead foot where his slide ends, just short of the middle
    // of the bag (slideSpot puts his hips SLIDE_REACH + .08 out), at the height of his shoe. With the
    // runner's id the glove goes onto his foot itself as it comes in (renderer.js _tagTarget).
    tagPoint(base, from, runnerId = null) { const b = BASES[base], a = unit(b.x - from.x, b.z - from.z); return { x: b.x - a.x * .08, y: .12, z: b.z - a.z * .08, runner: runnerId }; }
    // A cover runs to his spot beside the bag and puts a foot on it.
    _toBag(p, base, speed, face, foot = true) {
      if (!p) return;
      const spot = foot ? this.coverSpot(base) : this.relaySpot(base), set = q => { this.face(q, face || BASES.home); q.footOn = foot ? this.bagFoot(base, q) : null; };
      if (d3(p, spot) > .3) this.go(p, spot, speed, set); else { p.path = null; set(p); }
    }
    // Running through first: a foot on the bag at `seconds`, then on down the line into foul ground.
    _runThrough(p, seconds) {
      if (!p) return;
      const b = BASES.first, a = intoBase('first'), out = unit(1, 1);
      const touch = { x: b.x + out.x * .2, z: b.z + out.z * .2, touch: 'first' }, past = { x: b.x + a.x * 4.4 + out.x * 1.1, z: b.z + a.z * 4.4 + out.z * 1.1 };
      p.slideAt = null; this.act(p, 'run');
      this.goTimed(p, [touch], seconds, q => this.go(q, past, Math.max(q.v || 0, 2), null), { brake: false, cap: 10 });
    }
    // After a slide: a runner who is safe gets up onto the bag; a scorer heads for the dugout.
    _slideDone(p, base) {
      // (An out is called the moment he gets there and sends him off before this.) A fielder on
      // the bag steps off it first.
      const lying = () => !p.path && ['slide', 'safe-pose'].includes(p.anim), spot = this.standSpot(base);
      this.later(.8, () => {
        if (!lying() || base === 'home') return;
        for (const f of this.s.players) if (f.team === this.fieldingSide() && !f.path && d3(f, spot) < 1.2) { const home = this.fieldHome(f.pos), o = unit(home.x - f.x, home.z - f.z); this.go(f, { x: f.x + o.x * 1.7, z: f.z + o.z * 1.7 }, SPEED.WALK, q => this.face(q, BASES.home)); }
      });
      this.later(1.25, () => {
        if (!lying()) return;
        if (base === 'home') { this.toDugout(p, SPEED.JOG); return; }
        this.act(p, 'idle'); this.go(p, spot, 1.7, q => this.face(q, { x: 0, z: -20 }));
      });
    }
    // The plate umpire works over the catcher's right shoulder, out of the batting camera's line.
    umpireSpot(id) { return id === 'ump-plate' ? { x: 1.0, z: 2.5 } : { x: 22.6, z: -17.6 }; }
    face(p, point) { if (p && point) p.heading = Math.atan2(point.x - p.x, point.z - p.z); }
    act(p, anim) { if (p) { p.anim = anim; p.animAt = this.t; if (anim !== 'tag') p.tagAt = null; } }
    arrived(p) { return !p || !p.path || !p.path.length; }
    go(p, to, speed, onArrive, opts) { return this.goPath(p, [to], speed, onArrive, opts); }
    // A path of points (a point marked `touch` is a bag he must step on). He speeds up to `speed`
    // and, unless told otherwise, brakes to a stop at the end.
    goPath(p, points, speed, onArrive, opts = {}) {
      if (!p) return;
      p.strafe = false; p.footOn = null; p.tagAt = null;
      p.path = points.filter(Boolean).map(q => (q.touch ? { x: q.x, z: q.z, touch: q.touch } : { x: q.x, z: q.z })); p.speed = Math.max(.1, speed); p.onArrive = onArrive || null;
      p.brake = opts.brake !== false; p.acc = opts.acc || ACCEL; p.brk = opts.brk || BRAKE;
      if (!p.path.length) { p.path = null; if (onArrive) onArrive(p); }
    }
    pathLength(p, points) { let n = 0, from = p; for (const q of points) { n += d3(from, q); from = q; } return n; }
    // Arrive exactly `seconds` from now along the given points (choreographed races), as gently as
    // the time allows.
    goTimed(p, points, seconds, onArrive, opts = {}) {
      if (!p) return;
      const list = Array.isArray(points) ? points : [points], brake = opts.brake !== false;
      const plan = runPlan(this.pathLength(p, list), Math.max(.05, seconds), p.v || 0, brake, !!p.slideAt && !brake, opts.cap || MAX_RUN);
      this.goPath(p, list, plan.v, onArrive, { brake, acc: plan.acc, brk: plan.brk });
    }
    // Run to `to` at `speed`, or faster when that would miss the deadline.
    goBy(p, to, speed, deadline, onArrive) {
      if (!p) return;
      if (travelTime(d3(p, to), Math.min(speed, peakSpeed(d3(p, to), p.v || 0, true, ACCEL, BRAKE)), p.v || 0) <= deadline) this.go(p, to, speed, onArrive);
      else this.goTimed(p, [to], deadline, onArrive);
    }
    // Seconds until he finishes his path.
    eta(p) { return p && p.path ? travelTime(this.pathLength(p, p.path), Math.min(p.speed, peakSpeed(this.pathLength(p, p.path), p.v || 0, p.brake !== false, p.acc || ACCEL, p.brk || BRAKE)), p.v || 0, p.brake !== false, !!p.slideAt && p.brake === false, p.acc || ACCEL, p.brk || BRAKE) : 0; }
    // The quickest he can cover L metres from where he is, at most `cap` m/s.
    quickest(p, L, brake = true, cap = MAX_RUN) { const v0 = p ? p.v || 0 : 0; return travelTime(L, Math.min(cap, peakSpeed(L, v0, brake, ACCEL, BRAKE)), v0, brake); }
    // A sideways shuffle that keeps the robot facing where he faces.
    strafe(p, to, speed) { if (!p) return; this.go(p, to, speed); p.strafe = true; }
    // The catcher sets up on the pitch's location, so the ball comes to his glove side.
    // He sets up behind the target, square to the pitcher.
    _catcherSetup(to) { const c = this.fielder('C'); if (c) { this.face(c, { x: 0, z: -20 }); this.strafe(c, { x: clamp(to.x + .3, -.1, .6), z: 1.25 }, .75); } }
    later(delay, fn) { this.timers.push({ at: this.t + Math.max(0, delay), fn }); }
    toDugout(p, speed = SPEED.JOG) { if (!p || p.team === 'ump') return; this.act(p, 'idle'); this.go(p, this.benchSpot(p.team, p.slot), speed, q => this.face(q, { x: 0, z: -20 })); }
    allSet() { return this.s.players.every(p => this.arrived(p)); }

    _dugoutStart() {
      for (const p of this.s.players) {
        const spot = p.team === 'ump' ? this.umpireSpot(p.id) : this.benchSpot(p.team, p.slot);
        p.x = spot.x; p.z = spot.z; this.face(p, { x: 0, z: -20 });
      }
    }
    // Place everyone for a restored game; nobody walks in from nowhere mid-play.
    _placeAll() {
      const s = this.s, bat = this.battingSide();
      for (const p of s.players) {
        let spot;
        if (p.team === 'ump') spot = this.umpireSpot(p.id);
        else if (p.team !== bat) spot = this.fieldHome(p.pos);
        else spot = this.benchSpot(p.team, p.slot);
        p.x = spot.x; p.z = spot.z; p.path = null; p.brawl = null; p.knock = null; this.act(p, p.team === bat || p.team === 'ump' ? 'idle' : 'ready');
      }
      for (const base of ['first', 'second', 'third']) { const p = this.byId(s.bases[base]); if (p) { const spot = this.standSpot(base); p.x = spot.x; p.z = spot.z; } }
      const batter = this._currentBatter(); s.batterId = batter.id; batter.x = BOX.x; batter.z = BOX.z; batter.heading = Math.PI / 2; this.act(batter, 'stance');
      const deck = this._onDeck(); if (deck) { const spot = this.deckSpot(deck.team); deck.x = spot.x; deck.z = spot.z; }
      for (const p of s.players) if (p.team !== bat && p.team !== 'ump') this.face(p, p.pos === 'C' ? { x: 0, z: -20 } : { x: 0, z: 0 });
      s.ball.holder = this.fielder('P').id; s.ball.visible = true;
    }
    _currentBatter() {
      const s = this.s, side = this.battingSide(), onBase = new Set(Object.values(s.bases));
      for (let k = 0; k < 9; k++) { const p = this.robot(side, (s.order[side] + k) % 9); if (!onBase.has(p.id)) { s.order[side] = p.slot; return p; } }
      return this.robot(side, s.order[side]);
    }
    _onDeck() {
      const s = this.s, side = this.battingSide(), onBase = new Set(Object.values(s.bases));
      for (let k = 1; k < 9; k++) { const p = this.robot(side, (s.order[side] + k) % 9); if (!onBase.has(p.id) && p.id !== s.batterId) return p; }
      return null;
    }

    /* ── The clock ─────────────────────────────────────────────────────── */
    step(dt) {
      if (!Number.isFinite(dt) || dt <= 0) return;
      dt = Math.min(dt, .1);
      const s = this.s;
      // Time stands still while a throw is being chosen: runners stay frozen mid-stride.
      if (!s.frozen) {
        const scaled = s.realTime ? dt : dt * clamp(Number(this.options.pace) || 1, .3, 2);
        this.t += scaled; s.clock = this.t;
        this._move(scaled); this._ballStep(); this._chargeStep();
        const due = this.timers.filter(timer => timer.at <= this.t);
        if (due.length) { this.timers = this.timers.filter(timer => timer.at > this.t); for (const timer of due) timer.fn(); }
      }
      this._run();
    }
    _move(dt) {
      for (const p of this.s.players) {
        if (p.path && p.path.length) {
          // Up to speed (or down to it), braking into the end of a stopping path; a slide sheds its
          // speed as it goes.
          const left = this.pathLength(p, p.path), was = p.v || 0, acc = p.acc || ACCEL, brk = p.brk || BRAKE;
          let v = was > p.speed ? Math.max(p.speed, was - brk * dt) : Math.min(p.speed, was + acc * dt);
          if (p.brake !== false) v = Math.min(v, Math.max(.6, Math.sqrt(2 * brk * left)));
          if (p.anim === 'slide' && p.slideV) v = p.slideV * (SLIDE.END + (1 - SLIDE.END) * Math.min(1, left / p.slideFrom));
          p.v = v;
        } else p.v = 0;
        let budget = (p.v || 0) * dt;
        if (budget > 0) budget = this._steer(p, budget);
        while (p.path && p.path.length && budget > 0) {
          const goal = p.path[0], dx = goal.x - p.x, dz = goal.z - p.z, d = Math.hypot(dx, dz);
          if (d > 1e-4 && !p.strafe) p.heading = Math.atan2(dx, dz);
          if (p.slideAt && p.anim !== 'slide' && p.path.length === 1 && d < SLIDE.DIST) { this.act(p, 'slide'); p.slideV = p.v; p.slideFrom = Math.max(.1, d); this.emit('slide', '', { id: p.id }); }
          if (d <= budget) { p.x = goal.x; p.z = goal.z; budget -= d; p.path.shift(); }
          else { p.x += dx / d * budget; p.z += dz / d * budget; budget = 0; }
        }
        if (p.path && !p.path.length) {
          const slid = p.anim === 'slide' ? p.slideAt : null;
          // (His speed carries into a path that follows straight on, like running through first.)
          p.path = null; p.slideAt = null; p.strafe = false; p.slideV = 0;
          const done = p.onArrive; p.onArrive = null; if (done) done(p);
          if (slid) this._slideDone(p, slid);
        }
      }
    }
    // Personal space: a robot on the move looks a moment ahead and steers around anyone he would
    // otherwise walk into (both of them give way). His last stride into his spot is left alone, and
    // a slide never swerves. Returns what is left of this frame's stride for the path itself.
    _steer(p, budget) {
      if (p.anim === 'slide' || !p.path || !p.path.length || this.pathLength(p, p.path) < .45) return budget;
      const goal = p.path[0], gx = goal.x - p.x, gz = goal.z - p.z, gd = Math.hypot(gx, gz);
      if (gd < 1e-3) return budget;
      // (He looks ahead only as far as his next turn: beyond it he is not heading that way.)
      const ux = gx / gd, uz = gz / gd, lx = uz, lz = -ux, v = p.v || 0, horizon = Math.min(.8, gd / Math.max(v, .5));
      let steer = 0;
      for (const o of this.s.players) {
        if (o === p) continue;
        const rx = o.x - p.x, rz = o.z - p.z; if (rx * rx + rz * rz > 25) continue;
        let ovx = 0, ovz = 0;
        if (o.path && o.path.length && o.v) { const og = o.path[0], ox = og.x - o.x, oz = og.z - o.z, od = Math.hypot(ox, oz) || 1; ovx = ox / od * o.v; ovz = oz / od * o.v; }
        // When they will be closest in the next moment, and how close.
        const wx = ovx - ux * v, wz = ovz - uz * v, w2 = wx * wx + wz * wz;
        const t = w2 > 1e-6 ? clamp(-(rx * wx + rz * wz) / w2, 0, horizon) : 0;
        const cx = rx + wx * t, cz = rz + wz * t, close = Math.hypot(cx, cz);
        if (close < SPACE) {
          // Pass on the side he is on now (when their paths cross, the meeting point says nothing);
          // two robots dead in line split by name, so they never pick the same way.
          let side = (close > .2 ? cx * lx + cz * lz : rx * lx + rz * lz);
          if (Math.abs(side) < .05) side = p.id < o.id ? 1 : -1;
          steer += (side > 0 ? -1 : 1) * (SPACE - close) / SPACE * (1.2 - t / Math.max(horizon, .1) * .8);
        }
      }
      if (!steer) return budget;
      const lat = clamp(steer * 1.6, -1, 1) * budget * .75;
      p.x += lx * lat; p.z += lz * lat;
      return Math.sqrt(Math.max(0, budget * budget - lat * lat));
    }
    fly(from, to, dur, height = 0, kind = 'arc', extra = {}) {
      const b = this.s.ball;
      const flight = Object.assign({ from: { x: from.x, y: from.y, z: from.z }, to: { x: to.x, y: to.y, z: to.z }, t0: this.t, dur: Math.max(.04, dur), height, kind, done: false }, extra);
      b.flight = flight; b.holder = null; b.visible = true; b.u = 0; b.x = from.x; b.y = from.y; b.z = from.z;
      return flight;
    }
    _ballPath(f, u) {
      const e = f.ease ? f.ease(u) : u, x = lerp(f.from.x, f.to.x, e), z = lerp(f.from.z, f.to.z, e);
      let y = lerp(f.from.y, f.to.y, e);
      if (f.kind === 'arc') y += f.height * 4 * e * (1 - e);
      else if (f.kind === 'ground') y = f.to.y + (f.from.y - f.to.y) * Math.pow(Math.max(0, 1 - e * 4), 2) + f.height * Math.abs(Math.sin(Math.PI * 3 * e)) * Math.pow(1 - e, 1.4);
      else if (f.kind === 'pitch') {
        // Per-pitch movement bends the path and returns it to the target (Benny's Baseball pitchOffset).
        const bend = Math.sin(Math.PI * e); let dx = 0, dy = 0;
        if (f.pitchType === 'Curveball') { dx = Math.sin(e * Math.PI) * .42; dy = -Math.sin(e * Math.PI * .5) * .32; }
        else if (f.pitchType === 'Slider') dx = e > .7 ? (e - .7) * 1.4 : 0;
        else if (f.pitchType === 'Knuckleball') { dx = Math.sin(e * Math.PI * 6) * .13; dy = Math.cos(e * Math.PI * 4) * .1; }
        else if (f.pitchType === 'Changeup') dy = e > .8 ? -(e - .8) * 1.3 : 0;
        return { x: x + dx * bend, y: y + .22 * bend + dy * bend, z };
      }
      return { x, y: Math.max(.08, y), z };
    }
    _ballStep() {
      const b = this.s.ball;
      if (b.holder) { const h = this.byId(b.holder); if (h) { b.x = h.x; b.z = h.z; b.y = 1.25; } b.visible = true; return; }
      const f = b.flight; if (!f) return;
      const u = clamp((this.t - f.t0) / f.dur, 0, 1), p = this._ballPath(f, u);
      b.x = p.x; b.y = p.y; b.z = p.z; b.u = u;
      if (u >= 1 && !f.done) {
        f.done = true;
        if (f.hide) b.visible = false;
        if (f.catcher) { b.holder = f.catcher; b.hand = 'glove'; const c = this.byId(f.catcher); if (c && f.catchAnim !== false) this.act(c, f.catchAnim || 'catch'); this.emit('glove'); }
      }
    }
    ballPos() { const b = this.s.ball; return { x: b.x, y: b.y, z: b.z }; }
    // A point in a robot's own frame (+Z ahead, -X his throwing side), in the field.
    localPoint(p, x, y, z) { const c = Math.cos(p.heading), s = Math.sin(p.heading); return { x: p.x + c * x + s * z, y, z: p.z - s * x + c * z }; }
    // Where his throwing hand lets go of a throw, and of a soft toss: measured from the robot rig
    // (tools/motion-qa.cjs), above the ground he stands on (the mound is raised).
    handPoint(p) { return this.localPoint(p, -.528, groundY(p.x, p.z) + 1.657, .759); }
    tossPoint(p) { return this.localPoint(p, -.133, groundY(p.x, p.z) + 1.004, .62); }
    glovePoint(p, height = 1.25) { return this.localPoint(p, .16, height, .45); }
    // Where a fielder standing at `at`, facing `toward`, will hold his glove: ahead and on his glove side.
    gloveTarget(at, toward, height = 1.3, ahead = .5, side = .16) {
      let dx = toward.x - at.x, dz = toward.z - at.z; const d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d;
      return { x: at.x + dx * ahead + dz * side, y: height, z: at.z + dz * ahead - dx * side };
    }
    // Where a crouched fielder gloves a ball on the ground.
    groundGlove(spot) { return this.gloveTarget(spot, CONTACT, .36, .62, .26); }
    // The catcher frames the pitch: it carries on through the zone into his mitt.
    catcherCatchPoint() { return this.catchPointFor(this.s.ball); }
    // Where the catcher takes a pitch crossing the plate at `at`: pitches carry it (flight.glove) so
    // his glove waits there instead of stretching for the plate.
    catchPointFor(at) { return { x: clamp(at.x, -.45, .45) * .85, y: clamp(at.y - .06, .55, 1.6), z: .78 }; }
    // Measured from the robot rig (tools/motion-qa.cjs): his hand at the release, standing on the mound.
    releasePoint(pitcher) { return this.localPoint(pitcher, -.478, groundY(pitcher.x, pitcher.z) + 1.47, .866); }

    /* ── The director runs the whole game as one coroutine ─────────────── */
    _run() {
      for (let guard = 0; guard < 80 && this.task; guard++) {
        const w = this.waiting;
        if (w) {
          if (w.decide || w.gate) return;
          if (w.wait !== undefined && this.t < w.end) return;
          if (w.until && !w.until() && this.t < w.end) return;
        }
        let r;
        try { r = this.task.next(this.resume); }
        catch (error) { if (global.console) console.error('Robot Baseball play recovered', error); this._recover(); return; }
        this.resume = undefined;
        if (r.done) { this.task = null; this.waiting = null; return; }
        const v = r.value || { wait: 0 };
        this.waiting = v;
        if (v.wait !== undefined) v.end = this.t + Math.max(0, v.wait);
        else if (v.until) v.end = this.t + (v.max ?? 20);
        if (v.decide) { this.s.phase = v.decide; this.s.options = v.options || []; this.emit('decide', '', { kind: v.decide }); return; }
        if (v.gate) { this.s.phase = v.gate; this.emit('gate', '', { kind: v.gate }); return; }
      }
    }
    // A broken play never strands the game: tidy up and carry on from the next pitch.
    _recover() {
      const s = this.s; s.frozen = false; s.realTime = false; s.charge = null; s.scuffle = null; this.timers = [];
      if (s.outs >= RULES.MAX_OUTS) { s.outs = 0; s.bases = { first: null, second: null, third: null }; s.balls = s.strikes = 0; if (s.half === 'top') s.half = 'bottom'; else { s.inning++; s.half = 'top'; } s.firstPitch = true; }
      this._placeAll(); this.syncBoard(); this.waiting = null; this.task = this._director(true);
    }
    decide(value) {
      const w = this.waiting;
      if (!w || !w.decide || !(w.options || []).some(o => o.value === value)) return false;
      this.waiting = null; this.resume = value; this.s.phase = 'play'; this.s.options = [];
      this._run(); return true;
    }
    proceed() { const w = this.waiting; if (!w || !w.gate) return false; this.waiting = null; this.s.phase = 'play'; this._run(); return true; }
    // Changing the batting style mid at-bat redraws the open choice.
    setBattingMode(mode) {
      this.options.battingMode = mode === 'charge' ? 'charge' : 'pick';
      if (this.s.phase === 'atbat' && this.waiting?.decide === 'atbat') { this.waiting.options = this.s.options = this._atBatOptions(); this.emit('decide', '', { kind: 'atbat' }); }
    }
    syncBoard() { const s = this.s; s.board = { inning: s.inning, half: s.half, outs: Math.min(RULES.MAX_OUTS, s.outs), balls: s.balls, strikes: s.strikes, score: { ...s.score }, bases: { first: !!s.bases.first, second: !!s.bases.second, third: !!s.bases.third } }; }
    result(title, detail, goodForBatter, tone) {
      const mine = this.playerBatting() === !!goodForBatter;
      this.s.result = { title, detail: detail || '', tone: tone || (goodForBatter === null ? 'neutral' : mine ? 'good' : 'alert') };
    }
    // An umpire's call, said aloud and signalled on the field.
    call(kind, text, title, goodForBatter = null, base = null) {
      const ump = this.byId(base && base !== 'home' ? 'ump-base' : 'ump-plate');
      this.act(ump, { strike: 'strike-sign', strikeout: 'strike-sign', out: 'out-sign', safe: 'safe-sign', ball: 'idle', walk: 'idle', foul: 'foul-sign' }[kind] || 'idle');
      if (kind === 'out') this.s.board.outs = Math.min(RULES.MAX_OUTS, this.s.board.outs + 1);
      if (['strike', 'strikeout', 'ball', 'walk', 'foul'].includes(kind)) this.syncBoard();
      this.result(title, '', goodForBatter);
      this.emit('call', text, { call: kind, base });
    }

    *_director(restored) {
      const s = this.s;
      if (!restored) yield* this._pregame();
      while (!s.gameOver) {
        if (s.firstPitch) yield* this._halfIntro(restored);
        restored = false;
        if (s.outs >= RULES.MAX_OUTS) { yield* this._endHalfInning(); continue; }
        const label = this.playerBatting() ? yield* this._playerPitch() : yield* this._cpuPitch();
        s.plays++;
        yield* this._finishPlay(label);
      }
      yield* this._finale();
    }
    *_pregame() {
      const s = this.s, field = this.fieldingSide(), bat = this.battingSide();
      s.cam = { mode: 'swap' };
      for (const p of s.players) if (p.team === field) this.go(p, this.fieldHome(p.pos), SPEED.SWAP, q => { this.face(q, q.pos === 'C' ? { x: 0, z: -20 } : { x: 0, z: 0 }); this.act(q, 'ready'); });
      const batter = this._currentBatter(); s.batterId = batter.id;
      this.go(batter, BOX, SPEED.JOG, q => { q.heading = Math.PI / 2; this.act(q, 'stance'); });
      const deck = this._onDeck(); if (deck) this.go(deck, this.deckSpot(bat), SPEED.JOG, q => this.face(q, { x: 0, z: 0 }));
      this.emit('playball', 'Play ball!');
      yield U(() => this.allSet(), 14);
      s.ball.holder = this.fielder('P').id; s.ball.visible = true;
    }
    *_halfIntro(restored) {
      const s = this.s; s.firstPitch = false;
      const ordinal = ['', 'First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth', 'Eleventh', 'Twelfth', 'Thirteenth', 'Fourteenth', 'Fifteenth'][s.inning] || 'inning ' + s.inning;
      if (!s.line[this.battingSide()][s.inning - 1]) s.line[this.battingSide()][s.inning - 1] = 0;
      s.cam = { mode: 'wide' }; this.syncBoard();
      s.result = { title: (s.half === 'top' ? 'TOP ' : 'BOTTOM ') + 'OF THE ' + ordinal.toUpperCase(), detail: '', tone: 'neutral', team: this.battingSide() };
      this.emit('half', (restored ? 'Resuming. ' : '') + (s.half === 'top' ? 'Top' : 'Bottom') + ' of the ' + ordinal + '.', { side: this.battingSide() });
      yield { gate: 'announce' };
    }
    *_endHalfInning() {
      const s = this.s;
      this.emit('side', 'That retires the side.');
      s.outs = 0; s.bases = { first: null, second: null, third: null }; s.balls = 0; s.strikes = 0;
      if (s.half === 'top') {
        // Home team ahead after the visitors bat in the 9th or later: game over.
        if (s.inning >= RULES.INNINGS && s.score.home > s.score.away) { s.gameOver = true; return; }
        s.half = 'bottom';
      } else {
        if (s.inning >= RULES.INNINGS) {
          if (s.score.away !== s.score.home) { s.gameOver = true; return; }
          if (s.inning === RULES.INNINGS) this.emit('extra', 'The game is tied. We go to extra innings!');
        }
        s.inning++; s.half = 'top';
      }
      s.firstPitch = true; this.syncBoard();
      s.ball.holder = null; s.ball.flight = null; s.ball.visible = false;
      yield* this._swapSides();
    }
    // The teams visibly trade places: fielders run in, the new defense runs out.
    *_swapSides() {
      const s = this.s, field = this.fieldingSide(), bat = this.battingSide();
      s.cam = { mode: 'swap' }; s.droppedBat = null;
      // The last play's leftovers (a runner put out sent to the dugout a moment later) must not pull
      // anyone off his way to his new place.
      this.timers = [];
      for (const p of s.players) {
        if (p.team === field) this.go(p, this.fieldHome(p.pos), SPEED.SWAP, q => { this.face(q, q.pos === 'C' ? { x: 0, z: -20 } : { x: 0, z: 0 }); this.act(q, 'ready'); });
        else if (p.team === bat) { this.act(p, 'idle'); this.go(p, this.benchSpot(p.team, p.slot), SPEED.SWAP, q => this.face(q, { x: 0, z: -20 })); }
        else if (p.team === 'ump') this.go(p, this.umpireSpot(p.id), SPEED.JOG);
      }
      const batter = this._currentBatter(); s.batterId = batter.id;
      this.go(batter, BOX, SPEED.SWAP * .8, q => { q.heading = Math.PI / 2; this.act(q, 'stance'); });
      const deck = this._onDeck(); if (deck) this.go(deck, this.deckSpot(bat), SPEED.SWAP * .8, q => this.face(q, { x: 0, z: 0 }));
      yield U(() => this.allSet(), 14);
      s.ball.holder = this.fielder('P').id; s.ball.visible = true;
    }
    // Before every pitch: batter in the box, the ball back with the pitcher, the defense set.
    *_lineUp() {
      const s = this.s, batter = this._currentBatter();
      s.batterId = batter.id;
      if (d3(batter, BOX) > .05 || batter.path) this.go(batter, BOX, SPEED.WALK_UP, q => { q.heading = Math.PI / 2; this.act(q, 'stance'); });
      else { batter.heading = Math.PI / 2; this.act(batter, 'stance'); }
      const deck = this._onDeck(); if (deck && d3(deck, this.deckSpot(deck.team)) > .1 && !deck.path) this.go(deck, this.deckSpot(deck.team), SPEED.WALK, q => this.face(q, { x: 0, z: 0 }));
      const pitcher = this.fielder('P');
      yield U(() => this.arrived(batter) && this.arrived(pitcher) && (s.ball.holder === pitcher.id || !s.ball.flight || s.ball.flight.done && !s.ball.flight.catcher), 10);
      if (s.ball.holder !== pitcher.id) { s.ball.holder = pitcher.id; s.ball.visible = true; }
      const field = this.fieldingSide();
      yield U(() => s.players.every(p => p.team !== field || this.arrived(p)), 5);
      this.act(pitcher, 'set'); this.face(pitcher, { x: 0, z: 0 });
      this.act(this.fielder('C'), 'squat'); this.act(this.byId('ump-plate'), 'crouch');
      for (const pos of ['1B', '2B', 'SS', '3B', 'LF', 'CF', 'RF']) this.act(this.fielder(pos), 'ready');
      s.droppedBat = null; s.swing = null;
    }
    *_finishPlay(label) {
      const s = this.s;
      this.syncBoard();
      if (s.inning >= RULES.INNINGS && s.half === 'bottom' && s.score.home > s.score.away) {
        // Walk-off: the home team takes the lead in the bottom of the 9th or later.
        s.gameOver = true; s.walkoff = true;
        yield { gate: 'result' };
        return;
      }
      const terminal = !['Ball', 'Strike', 'Foul', 'Steal', 'Caught Stealing'].includes(label);
      if (terminal) {
        const side = this.battingSide(), prev = this.batter();
        if (prev && !Object.values(s.bases).includes(prev.id) && prev.team === side && !prev.path) this.toDugout(prev, SPEED.WALK);
        s.order[side] = (s.order[side] + 1) % 9; s.batterId = null;
      }
      this._returnToPositions(terminal && s.outs < RULES.MAX_OUTS);
      // (After the benches clear the play's title is not put up again.)
      if (this.noResultGate) { this.noResultGate = false; s.result = null; return; }
      yield { gate: 'result' };
    }
    _returnToPositions(nextBatter) {
      const s = this.s, field = this.fieldingSide(), pitcher = this.fielder('P'), b = s.ball;
      for (const p of s.players) {
        if (p.team === field && !p.path) {
          const home = this.fieldHome(p.pos);
          if (p.pos === 'C' && d3(p, home) > .05 && d3(p, home) < 1.5) this.strafe(p, home, 1.1);
          else if (d3(p, home) > .3) this.go(p, home, SPEED.JOG, q => { this.face(q, q.pos === 'C' ? { x: 0, z: -20 } : { x: 0, z: 0 }); this.act(q, 'ready'); });
          else this.act(p, 'ready');
        }
        if (p.team === 'ump' && !p.path) this.go(p, this.umpireSpot(p.id), SPEED.WALK);
      }
      for (const base of ['first', 'second', 'third']) { const p = this.byId(s.bases[base]); if (p && !p.path) { const spot = this.standSpot(base); if (d3(p, spot) > .1) this.go(p, spot, SPEED.WALK, q => this.face(q, { x: 0, z: -20 })); this.act(p, 'idle'); } }
      // The ball goes back to the pitcher; a dead ball is simply replaced.
      if (b.holder && b.holder !== pitcher.id) this.later(.7, () => this._tossBack(this.byId(b.holder)));
      else if (!b.holder && (!b.flight || b.flight.done)) { b.holder = pitcher.id; b.visible = true; }
      if (nextBatter) {
        const next = this._currentBatter(); s.batterId = next.id;
        this.later(.5, () => this.go(next, BOX, SPEED.WALK_UP, q => { q.heading = Math.PI / 2; this.act(q, 'stance'); }));
        const deck = this._onDeck(); if (deck) this.later(.9, () => this.go(deck, this.deckSpot(deck.team), SPEED.WALK, q => this.face(q, { x: 0, z: 0 })));
      }
    }
    // A soft toss back to the pitcher. The tosser stops to throw; the pitcher catches it where he
    // will be standing, as he gets there.
    _tossBack(holder) {
      const s = this.s, b = s.ball, pitcher = this.fielder('P');
      if (!holder || b.holder !== holder.id || holder === pitcher || s.gameOver) return;
      // (A sidestep stays a sidestep when he takes it up again: walked forward, the catcher would end up
      // squatting with his back to the pitcher.)
      const resume = holder.path ? { path: holder.path.slice(), speed: holder.speed, onArrive: holder.onArrive, strafe: holder.strafe } : null;
      holder.path = null;
      const spot = pitcher.path ? pitcher.path[pitcher.path.length - 1] : { x: pitcher.x, z: pitcher.z };
      const eta = this.eta(pitcher);
      this.face(holder, spot); this.act(holder, 'toss');
      const done = pitcher.onArrive;
      if (pitcher.path) pitcher.onArrive = q => { if (done) done(q); this.face(q, holder); };
      else this.face(pitcher, holder);
      this.later(.35, () => {
        if (b.holder !== holder.id) return;
        const dur = Math.max(.6, d3(holder, spot) / 22, eta - .35 + .15);
        this.fly(this.tossPoint(holder), this.gloveTarget(spot, holder, 1.35, .45), dur, 1.2, 'arc', { catcher: pitcher.id, reach: pitcher.id, catchAnim: 'idle' });
        if (resume) this.later(.3, () => { if (!holder.path) { this.goPath(holder, resume.path, resume.speed, resume.onArrive); holder.strafe = !!resume.strafe; } });
      });
    }
    *_finale() {
      const s = this.s, playerScore = s.score[this.playerSide()], cpuScore = s.score[this.playerSide() === 'away' ? 'home' : 'away'];
      const winner = s.score.home > s.score.away ? 'home' : 'away';
      s.cam = { mode: 'final' };
      for (const p of s.players) if (p.team === winner) this.act(p, 'celebrate');
      this.syncBoard();
      s.phase = 'final'; s.won = playerScore > cpuScore;
      this.emit('final', s.won ? 'You win!' : 'Final.', { won: s.won });
    }

    /* ── Your at-bat ───────────────────────────────────────────────────── */
    _atBatOptions() {
      const s = this.s, list = this.options.battingMode === 'charge' ? [{ value: 'ready' }] : [{ value: 'normal' }, { value: 'power' }, { value: 'bunt' }, { value: 'take' }];
      if (s.bases.first && !s.bases.second) list.push({ value: 'steal2' });
      if (s.bases.second && !s.bases.third) list.push({ value: 'steal3' });
      return list;
    }
    *_playerPitch() {
      const s = this.s;
      yield* this._lineUp();
      // The visitors pick their pitch in secret; it is called before you choose.
      const type = PITCH_TYPES[Math.floor(this.rng() * PITCH_TYPES.length)];
      const location = BATTING_LOCATIONS[Math.floor(this.rng() * BATTING_LOCATIONS.length)];
      const profile = pitchProfile(type, location);
      s.pitch = { type, location, profile, hbp: profile.x < -1 && this.rng() < .08, target: plateCrossing(profile.x, profile.y) };
      s.cam = { mode: 'batting' };
      // The catcher sets his target as the pitch is called, so the zone is clear while you choose.
      this._catcherSetup(s.pitch.target);
      const choice = yield { decide: 'atbat', options: this._atBatOptions() };
      if (choice === 'steal2') return yield* this._steal('second');
      if (choice === 'steal3') return yield* this._steal('third');
      if (choice === 'ready') return yield* this._chargeAtBat();
      return yield* this._pickAtBat(choice);
    }
    // (setupAt: where the catcher sets up, the called spot, when the pitch goes somewhere else.)
    *_deliver(to, dur, pitchType, extra = {}, setupAt = to) {
      const pitcher = this.fielder('P');
      this._catcherSetup(setupAt);
      this.act(pitcher, 'pitch'); this.emit('windup');
      yield W(WINDUP);
      const flight = this.fly(this.releasePoint(pitcher), to, dur, 0, 'pitch', Object.assign({ pitchType, reach: this.fielder('C').id, glove: this.catchPointFor(to) }, extra));
      this.emit('pitch', '', { pitchType });
      return flight;
    }
    *_pickAtBat(choice) {
      const s = this.s, pitch = s.pitch, batter = this.batter();
      const quality = choice === 'take' ? 0 : swingQuality(choice, pitch.type, pitch.location, this.rng, this.edge.swingMiss);
      this.emit('swingchoice', choice === 'take' ? 'Taking the pitch.' : { normal: 'Normal', power: 'Power', bunt: 'Bunt' }[choice] + ' swing.', { swing: choice });
      this.act(batter, choice === 'take' ? 'stance' : 'load-' + choice);
      yield W(.45);
      // A pitch that hits him goes straight at him; it never reaches the catcher.
      const hits = choice === 'take' && pitch.hbp;
      const flight = yield* this._deliver(hits ? this.hbpPoint(batter) : pitch.target, PICK_PITCH, pitch.type, hits ? HBP_FLIGHT : {}, pitch.target);
      if (choice !== 'take') {
        yield W(PICK_PITCH - SWING_LEAD);
        const outcome = this._swingOutcome(choice, quality, .9);
        s.swing = { id: batter.id, type: choice, target: pitch.target, miss: outcome === 'Strike' };
        this.act(batter, 'swing-' + choice); this.emit('swing', '', { swing: choice });
        yield U(() => flight.done, 1);
        return yield* this._swingResult(choice, outcome);
      }
      yield U(() => flight.done, PICK_PITCH + 1);
      if (pitch.hbp) return yield* this._hitByPitch();
      yield* this._catcherCatch();
      return yield* this._noSwing();
    }
    *_chargeAtBat() {
      const s = this.s, pitch = s.pitch, batter = this.batter();
      s.realTime = true;
      s.charge = { pressed: false, pressAt: 0, hold: 0, tier: null, flight: null, progress: 0, inZone: false, result: null };
      this.emit('pitchcall', pitch.type + ', ' + pitch.profile.display + '!');
      s.phase = 'swing';
      this.act(batter, 'stance');
      const pitcher = this.fielder('P');
      this._catcherSetup(pitch.target);
      this.act(pitcher, 'pitch'); this.emit('windup');
      yield W(WINDUP);
      // Fast out of the hand, then a crawl through the contact window (progress .78–.98).
      const split = TIMING.CHARGE_FAST / TIMING.CHARGE_PITCH, lo = TIMING.GREEN_LO;
      const ease = u => u < split ? u / split * lo : lo + (u - split) / (1 - split) * (1 - lo);
      // (A pitch that will hit him, unless he swings at it, goes straight at him, not to the catcher.)
      const flight = this.fly(this.releasePoint(pitcher), pitch.hbp ? this.hbpPoint(batter) : pitch.target, TIMING.CHARGE_PITCH, 0, 'pitch', Object.assign({ pitchType: pitch.type, ease, reach: this.fielder('C').id, glove: this.catchPointFor(pitch.target) }, pitch.hbp ? HBP_FLIGHT : {}));
      s.charge.flight = flight; this.emit('pitch', '', { pitchType: pitch.type });
      yield U(() => !!s.charge.result || flight.done, TIMING.CHARGE_PITCH + 1);
      const c = s.charge;
      if (c.result) {
        // The swing meets the delivered pitch where it was going; the swing type never moves the ball.
        const outcome = this._swingOutcome(c.result.type, c.result.timing, c.result.progress);
        s.swing = { id: batter.id, type: c.result.type, target: pitch.target, miss: outcome === 'Strike' };
        this.act(batter, 'swing-' + c.result.type); this.emit('swing', '', { swing: c.result.type });
        if (!flight.done) this.fly(this.ballPos(), pitch.target, SWING_LEAD, 0, 'line', { reach: this.fielder('C').id, glove: this.catchPointFor(pitch.target) });
        yield W(SWING_LEAD);
        s.realTime = false; s.charge = null; s.phase = 'play';
        return yield* this._swingResult(c.result.type, outcome);
      }
      // Still charging when the ball arrived: no swing.
      if (c.pressed) this.emit('chargestop');
      s.realTime = false; s.charge = null; s.phase = 'play'; this.act(batter, 'stance');
      if (pitch.hbp) return yield* this._hitByPitch();
      yield* this._catcherCatch();
      return yield* this._noSwing();
    }
    // Hold began (Enter, Space with one switch, or a pointer).
    chargeStart() {
      const c = this.s.charge;
      if (this.s.phase !== 'swing' || !c || c.pressed || c.result) return false;
      c.pressed = true; c.pressAt = this.t; c.tier = 'bunt';
      this.act(this.batter(), 'load-bunt'); this.emit('chargestart', 'Bunt');
      return true;
    }
    _chargeStep() {
      const c = this.s.charge; if (!c) return;
      if (c.flight && !c.result) { const u = clamp((this.t - c.flight.t0) / c.flight.dur, 0, 1); c.progress = c.flight.ease(u); c.inZone = c.progress >= TIMING.GREEN_LO && c.progress <= TIMING.GREEN_HI; }
      if (!c.pressed || c.result) return;
      c.hold = this.t - c.pressAt;
      const tier = c.hold < TIMING.BUNT_MAX ? 'bunt' : c.hold < TIMING.POWER_MIN ? 'normal' : 'power';
      if (tier !== c.tier) { c.tier = tier; this.act(this.batter(), 'load-' + tier); this.emit('chargetier', tier === 'normal' ? 'Normal swing' : 'Power swing', { tier }); }
    }
    // Hold released: hold time picks the swing, the release moment against the pitch is the timing.
    chargeRelease() {
      const s = this.s, c = s.charge;
      if (s.phase !== 'swing' || !c || !c.pressed || c.result) return false;
      const hold = this.t - c.pressAt;
      const type = hold < TIMING.BUNT_MAX ? 'bunt' : hold < TIMING.POWER_MIN ? 'normal' : 'power';
      const progress = c.flight ? c.progress : 0;
      const timing = Math.max(Math.abs((progress - TIMING.PERFECT) / TIMING.WINDOW), swingQuality(type, s.pitch.type, s.pitch.location, this.rng, this.edge.swingMiss));
      c.result = { type, timing, progress, hold };
      return true;
    }
    *_catcherCatch() {
      const s = this.s, catcher = this.fielder('C');
      // He takes the pitch in his crouch and stays down with it.
      const f = this.fly(this.ballPos(), this.catcherCatchPoint(), .16, 0, 'line', { catcher: catcher.id, catchAnim: false });
      yield U(() => f.done, 1);
    }
    *_noSwing() {
      const s = this.s;
      if (!s.pitch.profile.strike) {
        s.balls++;
        if (s.balls >= RULES.MAX_BALLS) { s.balls = 0; s.strikes = 0; return yield* this._walk('Ball four. Walk.'); }
        this.call('ball', 'Ball. ' + s.balls + ' and ' + s.strikes + '.', 'BALL', true);
        yield W(.5); return 'Ball';
      }
      s.strikes++;
      if (s.strikes >= RULES.MAX_STRIKES) {
        s.outs++; s.balls = 0; s.strikes = 0; this.s.stats[this.battingSide()].strikeouts++;
        this.call('strikeout', 'Strike three!', 'STRIKE THREE', false);
        yield W(1.1); return 'Strike Out';
      }
      this.call('strike', 'Strike. ' + s.balls + ' and ' + s.strikes + '.', 'STRIKE', false);
      yield W(.6); return 'Strike';
    }
    // The swing's result is decided as the swing starts (so the bat can be seen to hit or miss);
    // the rules and odds are Benny's Baseball's processInteractiveSwingOutcome.
    _swingOutcome(type, timing, progress) {
      const s = this.s, inZone = progress >= .75 && progress <= 1;
      const loc = s.pitch.location.includes('Inside') ? 'Inside' : s.pitch.location === 'Middle' ? 'Middle' : 'Outside';
      const outcome = swingOutcome(type, timing, inZone, loc, this.rng);
      // (Rookie: now and then a ball hit at a fielder finds a hole instead.)
      return (outcome === 'Ground Out' || outcome === 'Pop Fly Out') && this.edge.outToHit && this.rng() < this.edge.outToHit ? 'Single' : outcome;
    }
    *_swingResult(type, outcome) {
      if (outcome !== 'Strike') this.emit('contact', '', { outcome, big: outcome === 'Home Run', swing: type });
      return yield* this._playerOutcome(outcome, type);
    }
    // Count, outs and bases for your swing (processBattingOutcome), then the robots play it out.
    *_playerOutcome(outcome, swingType) {
      const s = this.s;
      if (!s.bases.first && !s.bases.second && !s.bases.third && (outcome === 'Ground Out' || (outcome === 'Single' && swingType !== 'power'))) return yield* this._raceToFirst(swingType);
      let terminal = ['Single', 'Double', 'Triple', 'Home Run'].includes(outcome), label = outcome, kind = null;
      if (outcome === 'Strike') { s.strikes++; if (s.strikes >= RULES.MAX_STRIKES) { label = 'Strike Out'; s.outs++; terminal = true; } }
      else if (outcome === 'Foul') { if (s.strikes < 2) s.strikes++; }
      else if (outcome === 'Pop Fly Out') { s.outs++; terminal = true; }
      else if (outcome === 'Ground Out') {
        terminal = true;
        if (s.outs === 2) s.outs++;
        else if (s.outs === 0 && s.bases.first && s.bases.second && this.rng() < this.edge.triplePlay) { label = 'Triple Play'; s.outs = 3; kind = 'triplePlay'; }
        else if (s.outs <= 1 && s.bases.first) { if (this.rng() < this.edge.doublePlay) { label = 'Double Play'; s.outs += 2; kind = 'doublePlay'; } else { s.outs++; kind = 'groundAdvance'; } }
        else s.outs++;
      } else if (terminal) kind = outcome;
      if (terminal || label === 'Strike Out') { s.balls = 0; s.strikes = 0; }
      const plan = basePlan(kind || 'none', s.bases, s.batterId, s.outs);
      yield* this._contactPlay(label, plan, swingType);
      this._apply(plan);
      return label;
    }
    _apply(plan) {
      const s = this.s, side = this.battingSide(), runs = plan.scored.length;
      s.bases = { ...plan.after };
      if (runs) { s.score[side] += runs; s.stats[side].runs += runs; s.line[side][s.inning - 1] = (s.line[side][s.inning - 1] || 0) + runs; }
      this.syncBoard();
    }

    /* ── Plays you watch: the visitors' defense ────────────────────────── */
    *_contactPlay(label, plan, swingType) {
      const s = this.s, side = this.battingSide();
      if (['Single', 'Double', 'Triple', 'Home Run'].includes(label)) s.stats[side].hits++;
      if (label === 'Strike' || label === 'Strike Out') {
        yield* this._catcherCatch();
        if (label === 'Strike Out') { s.stats[side].strikeouts++; this.call('strikeout', 'Strike three!', 'STRIKE THREE', false); yield W(1.1); }
        else { this.call('strike', 'Strike. ' + s.balls + ' and ' + s.strikes + '.', 'STRIKE', false); yield W(.6); }
        return;
      }
      if (label === 'Foul') { yield* this._foulBall(); return; }
      if (label === 'Home Run') { yield* this._homeRun(plan); return; }
      if (label === 'Pop Fly Out') { yield* this._popFly(this._pick(['CF', 'LF', 'RF', 'SS', '2B']), false); return; }
      if (['Ground Out', 'Double Play', 'Triple Play'].includes(label)) { yield* this._groundOutChain(label, plan, swingType); return; }
      if (label === 'Single') { yield* this._infieldSingle(plan, swingType); return; }
      yield* this._gapHit(label, plan);
    }
    _pick(list) { return list[Math.floor(this.rng() * list.length)]; }
    _between(a, b) { return a + Math.floor(this.rng() * (b - a + 1)); }
    // On contact the batter drops the bat; forced runners break and hold partway while the ball is fielded.
    _contactRunners() {
      const s = this.s, b = s.bases, batter = this.batter(), legs = [[batter, BOX, 'first', true]];
      if (b.first) legs.push([this.byId(b.first), BASES.first, 'second', true]);
      if (b.first && b.second) legs.push([this.byId(b.second), BASES.second, 'third', true]);
      if (b.first && b.second && b.third) legs.push([this.byId(b.third), BASES.third, 'home', true]);
      for (const [p, from, to] of legs) {
        if (!p) continue;
        const target = BASES[to], hold = { x: lerp(from.x, target.x, .42), z: lerp(from.z, target.z, .42) };
        if (p === batter) this.later(TAKEOFF, () => { if (/^(swing|load|stance)/.test(p.anim)) { this._dropBat(); if (!p.path) this.go(p, hold, SPEED.RUN); } });
        else { this.act(p, 'run'); this.go(p, hold, SPEED.RUN); }
      }
    }
    _dropBat() { const s = this.s, batter = this.batter(); if (batter && !s.droppedBat) s.droppedBat = { x: batter.x + .5, z: batter.z + .3, heading: .6 + this.rng() }; if (batter) this.act(batter, 'run'); }
    _forcedRunner(base, before) { return { first: this.s.batterId, second: before.first, third: before.second, home: before.third }[base] || null; }
    _cover(throwerPos, bases) {
      const targets = ['first']; if (bases.first) targets.push('second'); if (bases.first && bases.second) targets.push('third'); if (bases.first && bases.second && bases.third) targets.push('home');
      const used = new Set([throwerPos]);
      for (const base of targets) {
        const pos = coveringFielder(base, throwerPos); if (used.has(pos)) continue; used.add(pos);
        const p = this.fielder(pos); if (p) { this.act(p, 'ready'); this.go(p, this.waitSpot(base), SPEED.COVER, q => this.face(q, { x: 0, z: -18 })); }
      }
    }
    // A ground ball to `spot`; the fielder gets there and gloves it.
    *_grounder(f, spot, seconds, height = .9) {
      const s = this.s;
      s.cam = { mode: 'ball' };
      const flight = this.fly(this.ballPos(), this.groundGlove(spot), seconds, height, 'ground', { reach: f.id });
      this.act(f, 'ready'); this.goBy(f, spot, SPEED.FIELD, Math.max(.3, seconds - .5), q => this.face(q, CONTACT));
      yield* this._glove(f, flight, seconds + 6);
      this._coversToBags(f);
      // He closes the glove in the crouch, then comes up out of it with the ball, ready to throw.
      yield W(.12);
      this.act(f, 'gather');
      yield W(.18);
    }
    // He gets down for a ball on the ground before it reaches him, and gloves it once he is set.
    // (He has to be there: a fielder still reacting has no path yet, and a short grounder is already
    // within half a second of him.)
    *_glove(f, flight, max = 8, settle = .28) {
      const s = this.s; let down = null;
      yield U(() => {
        // Once there he squares up to where he will take it (a ball rolling away from him he chases down
        // and takes facing the way it went), never the way he happened to run.
        const there = this.arrived(f) && d3(f, flight.to) < 2;
        if (there && down === null) this.face(f, d3(f, flight.to) > .3 ? flight.to : flight.from);
        if (down === null && there && flight.t0 + flight.dur - this.t < .5) { this.act(f, 'field'); down = this.t; }
        return flight.done && down !== null && this.t - down >= settle;
      }, max);
      if (down === null) this.act(f, 'field');
      s.ball.holder = f.id; s.ball.hand = 'glove'; this.emit('glove');
    }
    // A throw from a fielder to whoever covers `base`. The runner's arrival is set against the ball's.
    // (via: bags a runner still has to touch on his way; carry: rather than stand and wait for a runner
    // who cannot beat the throw, the thrower carries the ball in a few strides.)
    *_throwRace({ thrower, base, cover, seconds, runnerId, out, via = [], carry = false }) {
      const s = this.s, bag = this.coverSpot(base), catchAnim = base === 'home' ? 'tag' : 'stretch';
      s.cam = { mode: 'throw', base, from: thrower.id };
      // The cover man runs to the bag at a robot's speed; the throw waits until he will be there.
      if (cover && d3(cover, bag) > .3) {
        this.goTimed(cover, [bag], Math.max(this.quickest(cover, d3(cover, bag)), Math.min(d3(cover, bag) / SPEED.COVER + .5, (.28 + seconds) * .8)), q => { this.face(q, thrower); if (catchAnim === 'stretch') q.footOn = this.bagFoot(base, q); });
        // (The ball goes now: a cover still on his way gets a softer throw, there just after he has his
        // foot on the bag.)
        seconds = Math.max(seconds, this.eta(cover) - .28 + .4);
      } else if (cover) { this.face(cover, thrower); if (catchAnim === 'stretch') cover.footOn = cover.footOn || this.bagFoot(base, cover); }
      // The runner's arrival is set against the ball's, within the speeds a robot can run: when he
      // cannot beat it flat out, the throw is softer and the thrower double-clutches. At first he
      // runs through the bag; elsewhere he slides into it.
      // (He comes into the bag from the last one he touches on the way.)
      const runner = this.byId(runnerId), from = via.length ? via[via.length - 1] : runner, through = base === 'first', stand = through ? BASES.first : runner ? this.slideSpot(base, from) : null;
      let delay = 0;
      if (runner) {
        const route = via.concat([stand]), dist = this.pathLength(runner, route), want = .28 + seconds + (out ? .45 : -.32), fastest = through ? this.quickest(runner, dist, false, 10) : this.quickest(runner, dist, false) * 1.08;
        let runTime = Math.max(.35, want);
        if (out) runTime = Math.max(runTime, fastest);
        if (!out && runTime < fastest) {
          runTime = fastest;
          const extra = runTime - want, slower = Math.min(extra, seconds * .6);
          seconds += slower; delay = extra - slower;
        }
        this.act(runner, 'run');
        if (out && !via.length && dist / runTime < MIN_RUN && dist > 1.6) {
          // Out by a mile: he pulls up short of the bag as the ball beats him there.
          const k = Math.max(0, (dist - 1.4) / dist), short = { x: lerp(runner.x, stand.x, k), z: lerp(runner.z, stand.z, k) };
          this.goTimed(runner, [short], Math.max(this.quickest(runner, d3(runner, short)), Math.min(runTime, d3(runner, short) / MIN_RUN)));
        } else if (through) this._runThrough(runner, runTime);
        else { runner.slideAt = base; this.goTimed(runner, route, runTime, null, { brake: false }); }
      }
      if (delay > 0) {
        this.face(thrower, bag);
        const k = carry ? Math.min(.3, delay * SPEED.JOG * .7 / Math.max(1, d3(thrower, bag))) : 0;
        if (k > .02) {
          this.act(thrower, 'run'); this.goTimed(thrower, [{ x: lerp(thrower.x, bag.x, k), z: lerp(thrower.z, bag.z, k) }], delay, q => this.face(q, bag));
          yield W(delay); yield U(() => !thrower.path, .5); this.face(thrower, bag);
        } else yield W(delay);
      }
      if (cover) this.later(.28 + seconds * .45, () => { this.face(cover, thrower); this.act(cover, catchAnim); if (catchAnim === 'tag' && runner) cover.tagAt = this.tagPoint(base, via.length ? from : runner, runner.id); });
      this.face(thrower, bag); this.act(thrower, 'throw'); s.ball.hand = 'hand';
      yield W(.28);
      const to = catchAnim === 'stretch' ? this.gloveTarget(bag, thrower, 1.15, 1.0, .22) : this.gloveTarget(bag, thrower, 1.0, .75, .18);
      this.fly(this.handPoint(thrower), to, seconds, Math.min(2.4, .25 + seconds * .9), 'arc', { catcher: cover ? cover.id : null, reach: cover ? cover.id : null, catchAnim });
      this.emit('throw', '', { base });
      yield U(() => s.ball.flight?.done, seconds + 1);
      // A tag: he turns to the runner's foot coming into the bag.
      if (cover && catchAnim === 'tag' && cover.tagAt) this.face(cover, cover.tagAt);
      // A force is out the moment the ball beats him, so that call does not wait for him; a tag waits
      // for his slide into it, and a safe call for him getting there.
      if (runner && (!out || catchAnim === 'tag')) yield U(() => this.arrived(runner), 2.5); else yield W(.12);
    }
    *_groundOutChain(label, plan, swingType) {
      const s = this.s, before = plan.before;
      const pos = swingType === 'bunt' ? this._pick(['P', '3B', '1B']) : this._pick(['SS', '2B', '3B', '1B']);
      const spotPx = fairGroundSpot({ x: lerp(CONTACT_PX.x, FIELDER_PX[pos].x, swingType === 'bunt' ? .45 : .72), y: lerp(CONTACT_PX.y, FIELDER_PX[pos].y, swingType === 'bunt' ? .45 : .72) });
      const f = this.fielder(pos);
      this._contactRunners(); this._cover(pos, before);
      yield* this._grounder(f, fromPx(spotPx), .52 * TS, swingType === 'bunt' ? .25 : 1);
      const seq = label === 'Triple Play' ? ['third', 'second', 'first'] : label === 'Double Play' ? ['second', 'first'] : ['first'];
      let thrower = f, throwerPos = pos, from = spotPx;
      for (const base of seq) {
        const cover = this.coverFor(base, throwerPos), coverPos = cover ? cover.pos : coveringFielder(base, throwerPos);
        const runnerId = this._forcedRunner(base, before);
        yield* this._throwRace({ thrower, base, cover, seconds: throwSeconds(throwerPos, dPx(from, BASE_PX[base])) * TS, runnerId, out: true });
        this.call('out', '', 'OUT AT ' + BASE_SHORT[base].toUpperCase(), false, base);
        this.emit('out', '', { base });
        const runner = this.byId(runnerId); if (runner) this.later(.6, () => this.toDugout(runner));
        yield W(.35);
        thrower = cover; throwerPos = coverPos; from = BASE_PX[base];
      }
      const title = label === 'Triple Play' ? 'TRIPLE PLAY!' : label === 'Double Play' ? 'DOUBLE PLAY!' : 'OUT AT FIRST';
      this.result(title, '', false);
      this.emit('outcome', label === 'Ground Out' ? 'Ground out.' : label + '!', { outcome: label, big: label !== 'Ground Out' });
      yield* this._runPlan(plan, { skip: seq.map(base => this._forcedRunner(base, before)) });
    }
    *_infieldSingle(plan, swingType) {
      const s = this.s, before = plan.before;
      const pos = weightedChoice({ SS: 30, '2B': 28, '3B': 22, '1B': 20 }, this.rng), fp = FIELDER_PX[pos];
      const spotPx = fairGroundSpot({ x: lerp(CONTACT_PX.x, fp.x, .9) + this._between(-10, 10), y: lerp(CONTACT_PX.y, fp.y, .9) + this._between(-6, 6) });
      const f = this.fielder(pos);
      this._contactRunners(); this._cover(pos, before);
      yield* this._grounder(f, fromPx(spotPx), .62 * TS, 1.1);
      const target = before.first ? 'second' : 'first';
      const cover = this.coverFor(target, pos);
      yield* this._throwRace({ thrower: f, base: target, cover, seconds: throwSeconds(pos, dPx(spotPx, BASE_PX[target])) * TS, runnerId: this._forcedRunner(target, before), out: false });
      this.call('safe', '', 'SINGLE', true, target);
      this.emit('outcome', 'Single.', { outcome: 'Single' });
      yield* this._runPlan(plan, {});
    }
    // Bases empty: the batter races the throw to first (playGrounderToFirst).
    *_raceToFirst(swingType) {
      const s = this.s, race = raceToFirst(this.rng), batter = this.batter(), f = this.fielder(race.pos), first = this.fielder('1B');
      const spot = fromPx(race.spot), cover = this.coverSpot('first'), raceStart = this.t;
      s.cam = { mode: 'ball' };
      const ball = this.fly(this.ballPos(), this.groundGlove(spot), race.ballTime * TS, swingType === 'bunt' ? .2 : .9, 'ground', { reach: f.id });
      this.goTimed(first, cover, Math.max(RACE.COVER * TS, d3(first, cover) / SPEED.COVER), q => { this.face(q, f); this.act(q, 'ready'); q.footOn = this.bagFoot('first', q); });
      this.act(f, 'ready');
      this.later(race.reaction * TS, () => this.goTimed(f, spot, (race.fielderTime - race.reaction) * TS, q => this.face(q, CONTACT)));
      this.later(RACE.TAKEOFF * TS * .55, () => this._dropBat());
      this.later(RACE.TAKEOFF * TS, () => this._runThrough(batter, (race.runnerTime - RACE.TAKEOFF) * TS));
      yield* this._glove(f, ball, 12, .24);
      yield W(.12);
      this.act(f, 'gather');
      this.face(f, cover);
      // The throw leaves exactly when Benny's Baseball's race says it does (gather, gather beat, windup).
      yield U(() => this.t >= raceStart + (race.gather + RACE.GATHER + RACE.WINDUP) * TS - .28, 10);
      this.act(f, 'throw'); s.ball.hand = 'hand';
      yield W(.28);
      s.cam = { mode: 'throw', base: 'first', from: f.id };
      this.face(first, f); this.act(first, 'stretch'); first.footOn = first.footOn || this.bagFoot('first', first);
      const throwFlight = this.fly(this.handPoint(f), this.gloveTarget(cover, f, 1.15, 1.0, .22), race.throwTime * TS, Math.min(2.4, .3 + race.throwTime * TS * .7), 'arc', { catcher: first.id, reach: first.id, catchAnim: 'stretch' });
      this.emit('throw', '', { base: 'first' });
      yield U(() => throwFlight.done, 6);
      s.balls = 0; s.strikes = 0;
      if (race.out) {
        s.outs++; this.call('out', 'Out at first.', 'OUT AT FIRST', false, 'first'); this.emit('out', '', { base: 'first' });
        yield U(() => this.arrived(batter), 4);
        this.later(.5, () => this.toDugout(batter));
        yield W(.8);
        this.s.race = race; return 'Ground Out';
      }
      yield U(() => this.arrived(batter), 4);
      const plan = basePlan('Single', s.bases, s.batterId, s.outs);
      s.stats[this.battingSide()].hits++;
      this.call('safe', 'Safe at first. Single.', 'SAFE AT FIRST', true, 'first');
      this._apply(plan); this.s.race = race;
      yield W(.8);
      return 'Single';
    }
    *_popFly(pos, fieldingIsPlayer) {
      const s = this.s, f = this.fielder(pos), home = FIELDER_PX[pos];
      const angle = this.rng() * Math.PI * 2, distance = this._between(32, 58);
      const spotPx = { x: clamp(home.x + Math.cos(angle) * distance, 55, 945), y: clamp(home.y + Math.sin(angle) * distance, 110, 435) };
      const travel = dPx(home, spotPx), spot = fromPx(spotPx);
      const seconds = Math.max(1.7, travel / 85 + .85) * TS * .9;
      s.cam = { mode: 'ball', high: true };
      const flight = this.fly(this.ballPos(), this.gloveTarget(spot, CONTACT, 2.0, .3, .2), seconds, 26, 'arc', { reach: f.id });
      this.emit('fly', '');
      this.act(f, 'run'); this.goTimed(f, spot, Math.min(seconds * .8, Math.max(.4, d3(f, spot) / SPEED.FIELD)), q => { this.face(q, CONTACT); this.act(q, 'catch-high'); });
      yield U(() => flight.done, seconds + 2);
      s.ball.holder = f.id; s.ball.hand = 'glove'; this.act(f, 'catch-high'); this.emit('glove');
      this.call('out', fieldingIsPlayer ? 'Pop fly. Out!' : 'Pop Fly Out', 'CAUGHT!', false);
      this.emit('catch', '', { fielder: pos });
      yield W(1.3);
    }
    *_foulBall() {
      const s = this.s, side = this.rng() < .5 ? -1 : 1;
      s.cam = { mode: 'ball' };
      const land = { x: side * (15 + this.rng() * 13), y: 3.5, z: 2 + this.rng() * 11 };
      const flight = this.fly(this.ballPos(), land, 1.9, 8 + this.rng() * 7, 'arc', { hide: true });
      yield U(() => flight.done, 3);
      this.call('foul', this.playerBatting() ? 'Foul.' : 'Foul ball.', 'FOUL BALL', null);
      yield W(.5);
    }
    *_homeRun(plan) {
      const s = this.s, angle = (this.rng() * 2 - 1) * .62, distance = fenceAt(angle) + 16;
      const land = { x: Math.sin(angle) * distance, y: 9, z: -Math.cos(angle) * distance };
      s.cam = { mode: 'ball', high: true };
      const flight = this.fly(this.ballPos(), land, 3.6, 34, 'arc', { hide: true });
      this.emit('fly', '', { big: true });
      const cf = this.fielder(Math.abs(angle) < .25 ? 'CF' : angle < 0 ? 'LF' : 'RF');
      if (cf) this.go(cf, { x: Math.sin(angle) * (fenceAt(angle) - 2.5), z: -Math.cos(angle) * (fenceAt(angle) - 2.5) }, SPEED.FIELD, q => { this.face(q, land); this.act(q, 'wall'); });
      const fence = fenceAt(angle) / distance;
      yield U(() => (s.ball.u || 0) >= Math.min(.97, fence), 5);
      const grand = plan.scored.length === 4;
      s.stats[this.battingSide()].homers++;
      this.result(grand ? 'GRAND SLAM!' : 'HOME RUN!', '', true, this.playerBatting() ? 'score' : 'alert');
      this.emit('homerun', grand ? 'Grand Slam!' : this.playerBatting() ? 'Home run!' : 'Home run.', { grand });
      yield W(1.4);
      s.cam = { mode: 'trot' };
      this._dropBat(); this.act(this.batter(), 'trot');
      yield* this._runPlan(plan, { speed: SPEED.TROT, max: 30 });
    }
    // A double or triple into the gap: it lands between two outfielders and deeper than both, and rolls
    // on toward the wall, quick off the bounce and slowing. The nearer one sprints to where it stops
    // and picks it up the moment he gets there (the roll lasts as long as his run: nobody stands and
    // waits for a ball), coming up turned to the infield. The shortstop (a double, to the left side)
    // or second baseman (a triple, to the right side) runs out on the line to the bag for the relay.
    *_gapChase(outcome, plan) {
      const s = this.s, triple = outcome === 'Triple', target = triple ? 'third' : 'second';
      const land = fromPx(triple ? { x: this._between(600, 690), y: this._between(88, 130) } : { x: this._between(335, 425), y: this._between(96, 138) });
      const angle = Math.atan2(land.x, -land.z), out = Math.hypot(land.x, land.z);
      const far = Math.min(fenceAt(angle) - (triple ? 1.7 : 3.4), out + (triple ? 20 : 11) + this.rng() * 6);
      const rest = { x: Math.sin(angle) * far, z: -Math.cos(angle) * far };
      const pos = ['LF', 'CF', 'RF'].reduce((a, b) => (d3(this.fielder(b), rest) < d3(this.fielder(a), rest) ? b : a)), f = this.fielder(pos);
      s.cam = { mode: 'ball' };
      const liner = this.fly(this.ballPos(), { x: land.x, y: .2, z: land.z }, clamp(Math.hypot(land.x - CONTACT.x, land.z - CONTACT.z) / 34, 1.6, 2.2), 6, 'arc');
      this.emit('fly', '');
      const relayPos = triple ? '2B' : 'SS', relay = this.fielder(relayPos), cover = this.fielder(coveringFielder(target, relayPos));
      // He fields it from the side he comes in on, facing it, a step to its right so his glove is on it.
      const stop = this.gloveTarget(rest, f, 0, .62, .26);
      this.act(f, 'run'); this.go(f, { x: stop.x, z: stop.z }, SPEED.FIELD, q => this.face(q, rest));
      // The relay man lines up between the ball and the bag, at the edge of the outfield grass.
      const bag = BASES[target], line = Math.hypot(stop.x - bag.x, stop.z - bag.z), k = Math.min(24, line * .42) / line;
      const relaySpot = { x: lerp(bag.x, stop.x, k), z: lerp(bag.z, stop.z, k) };
      if (relay) { this.act(relay, 'run'); this.go(relay, relaySpot, SPEED.FIELD, q => { this.face(q, f); this.act(q, 'ready'); }); }
      this._toBag(cover, target, SPEED.COVER, relaySpot, false);
      // Everyone runs (the batter after his follow-through); he heads for his extra base.
      yield W(TAKEOFF);
      this._dropBat();
      const runs = this._runPlan(plan, { max: 24 }), running = runs.next();
      const landsIn = Math.max(0, liner.t0 + liner.dur - this.t), reach = this.eta(f), rollLen = Math.hypot(rest.x - land.x, rest.z - land.z);
      // There a moment before him (if he is still well off it, it waits for him at the wall), never
      // dribbling slower than 6 m/s on average.
      const roll = clamp(reach - landsIn - .08, rollLen / 18, Math.max(rollLen / 18, rollLen / 6));
      yield U(() => liner.done, 3);
      const rolling = this.fly(this.ballPos(), { x: rest.x, y: .36, z: rest.z }, roll, .5, 'ground', { reach: f.id, ease: u => 1 - (1 - u) * (1 - u) });
      yield* this._glove(f, rolling, 8, .12);
      // Up with it, turning to the infield in the same motion (all the way round before you choose).
      yield W(.04); this.face(f, relay ? relaySpot : bag); yield W(.08); this.act(f, 'gather'); yield W(.24);
      return { f, pos, cover, target, triple, runs, running, relay, relaySpot };
    }
    // The outfielder hits the relay man, who turns to the bag with it.
    *_toRelay(f, pos, relay) {
      const s = this.s;
      s.cam = { mode: 'wide-follow' };
      if (relay.path) { const done = relay.onArrive; relay.onArrive = q => { if (done) done(q); this.face(q, f); }; } else { this.face(relay, f); this.act(relay, 'ready'); }
      this.face(f, relay); this.act(f, 'throw'); s.ball.hand = 'hand';
      yield W(.28);
      const at = relay.path && relay.path.length ? relay.path[relay.path.length - 1] : relay, secs = Math.max(throwSeconds(pos, dPx(toPx(f), toPx(at))) * TS, this.eta(relay) - .28 + .2);
      this.later(secs * .45, () => this.act(relay, 'catch'));
      this.fly(this.handPoint(f), this.gloveTarget(at, f, 1.3, .5), secs, Math.min(2.2, .3 + secs * .8), 'arc', { catcher: relay.id, reach: relay.id, catchAnim: 'catch' });
      this.emit('throw', '', { base: null });
      yield U(() => s.ball.flight?.done, secs + 1);
      yield W(.1);
    }
    // Doubles and triples go into the gap; an outfielder runs it down and hits the relay man, who throws
    // to the bag as the batter slides in or, the batter well clear, holds it and runs it in.
    *_gapHit(label, plan) {
      const s = this.s, chase = yield* this._gapChase(label, plan), { f: chaser, pos: chaserPos, cover, target, runs, relay } = chase;
      let running = chase.running;
      const batter = this.byId(plan.batterId);
      let thrower = chaser, throwerPos = chaserPos;
      if (relay) { yield* this._toRelay(chaser, chaserPos, relay); thrower = relay; throwerPos = relay.pos; }
      const thrown = throwSeconds(throwerPos, dPx(toPx(thrower), BASE_PX[target])) * TS, eta = batter ? this.eta(batter) : 0;
      if (relay && eta > thrown * 1.8 + .28 + .7) {
        // Well clear: he holds it, running it in a few strides as the batter pulls in.
        const bag = BASES[target];
        this.face(relay, bag); this.act(relay, 'run');
        this.go(relay, { x: lerp(relay.x, bag.x, .3), z: lerp(relay.z, bag.z, .3) }, SPEED.JOG, q => { this.act(q, 'idle'); this.face(q, bag); });
        s.cam = { mode: 'wide' };
      } else {
        // He throws as soon as he has it, the batter getting there just ahead of it.
        this.face(thrower, BASES[target]); this.act(thrower, 'throw'); s.ball.hand = 'hand'; s.cam = { mode: 'throw', base: target, from: thrower.id };
        yield W(.28);
        const seconds = clamp((batter ? this.eta(batter) : 0) + .25, thrown, thrown * 1.8);
        if (cover) { this.face(cover, thrower); this.later(seconds * .5, () => this.act(cover, 'catch')); }
        this.fly(this.handPoint(thrower), this.gloveTarget(cover ? { x: cover.path ? cover.path[cover.path.length - 1].x : cover.x, z: cover.path ? cover.path[cover.path.length - 1].z : cover.z } : this.relaySpot(target), thrower, 1.3, .5), seconds, Math.min(3, .3 + seconds), 'arc', { catcher: cover ? cover.id : null, reach: cover ? cover.id : null, catchAnim: 'catch' });
        this.emit('throw', '', { base: target });
      }
      while (!running.done) { yield running.value; running = runs.next(); }
      yield U(() => !s.ball.flight || s.ball.flight.done, 4);
      this.call('safe', '', label.toUpperCase() + '!', true, target);
      this.emit('outcome', label + '!', { outcome: label, big: true });
      yield W(.6);
    }
    // Every runner goes where the play sends him; scorers cross the plate and head to the dugout.
    *_runPlan(plan, opts = {}) {
      // (plan.crossed: who has crossed the plate so far; a play can mark a runner thrown out on the way
      // with plan.dest[id] = 'out', and he stops holding the play up.)
      const s = this.s, speed = opts.speed || SPEED.RUN, index = { first: 1, second: 2, third: 3 }, moving = [], crossed = plan.crossed = new Set();
      const entries = [];
      for (const base of ['third', 'second', 'first']) if (plan.before[base]) entries.push([plan.before[base], index[base]]);
      if (plan.batterId && !entries.some(e => e[0] === plan.batterId)) entries.push([plan.batterId, 0]);
      for (const [id, from] of entries) {
        if ((opts.skip || []).includes(id)) continue;
        const p = this.byId(id), dest = plan.dest[id];
        if (!p || !dest || dest === 'stay') continue;
        if (dest === 'out') { if (!p.path) this.toDugout(p); continue; }
        const to = dest === 'home' ? 4 : index[dest], points = [];
        for (let i = from + 1; i <= to; i++) {
          const base = BASE_ORDER[i], b = BASES[base];
          if (i === 4) { const a = intoBase('home'); points.push({ x: b.x, z: b.z, touch: 'home' }, { x: b.x + a.x * 1.6, z: b.z + a.z * 1.6 }); }
          else if (i === to) points.push(this.standSpot(base));
          else {
            // Rounding a base: he swings out a little before it, steps on the bag and cuts for the next.
            const a = intoBase(base), out = base === 'first' ? unit(1, 1) : base === 'second' ? unit(1, -1) : unit(-1, -1);
            points.push({ x: b.x - a.x * 3.2 + out.x * .8, z: b.z - a.z * 3.2 + out.z * .8 }, { x: b.x, z: b.z, touch: base });
          }
        }
        if (!points.length) continue;
        if (speed !== SPEED.TROT) this.act(p, 'run');
        const scoring = dest === 'home';
        this.goPath(p, points, speed, q => {
          if (scoring) { crossed.add(q.id); s.board.score[q.team] = (s.board.score[q.team] || 0) + 1; this.emit('run', '', { id: q.id }); this.act(q, 'celebrate'); this.later(.9, () => this.toDugout(q, SPEED.JOG)); }
          else { this.act(q, 'idle'); this.face(q, { x: 0, z: -20 }); }
        });
        moving.push(p);
      }
      yield U(() => moving.every(p => crossed.has(p.id) || plan.dest[p.id] === 'out' || plan.dest[p.id] !== 'home' && this.arrived(p)), opts.max || 14);
    }
    *_walk(text) {
      const s = this.s, plan = basePlan('Walk', s.bases, s.batterId, s.outs);
      s.stats[this.battingSide()].walks++;
      this.call('walk', text, 'WALK', true);
      this._dropBat();
      s.cam = this._takeBaseCam();
      yield* this._runPlan(plan, { speed: SPEED.TAKE_BASE });
      this._apply(plan);
      return 'Walk';
    }
    // Where a pitch that hits the batter strikes him: his front, the plate side of him.
    hbpPoint(batter) { return { x: batter.x + .27, y: 1.12, z: batter.z - .02 }; }
    *_hitByPitch() {
      const s = this.s, batter = this.batter(), pitch = s.ball.flight && s.ball.flight.hbp ? s.ball.flight : null;
      const body = pitch ? { ...pitch.to } : this.hbpPoint(batter);
      // (The pitch was thrown at him and has hit him; anything else gets to him first.)
      if (!pitch) { this.fly(this.ballPos(), body, .14, 0, 'line'); yield W(.15); }
      this.fly(body, { x: batter.x + 2.5, y: .1, z: batter.z + 3 }, .8, .8, 'arc', { hide: true });
      s.balls = 0; s.strikes = 0; this.act(batter, 'hbp');
      s.hbpEscalation++;
      this.result('HIT BY PITCH', 'Take first base', true);
      this.emit('hbp', 'Hit by pitch. Take first base.');
      yield W(1.3);
      const plan = basePlan('Walk', s.bases, s.batterId, s.outs);
      this._dropBat();
      // The third: the fight. When it is over the hit batter (and anyone forced along) takes his base,
      // the camera with him, and the game goes straight back to the pitch: HIT BY PITCH was said when
      // it hit him, so no card for it comes up after it all. Otherwise the camera goes with him down
      // the line.
      if (s.hbpEscalation >= 3) { yield* this._benchesClear(plan); this.noResultGate = true; }
      else {
        if (s.hbpEscalation === 2) { this.result('HIT BY PITCH', 'Take first base. The umpire warns both teams', true); this.emit('warning', 'The umpire warns both teams.'); }
        s.cam = this._takeBaseCam();
      }
      yield* this._runPlan(plan, { speed: SPEED.TAKE_BASE });
      this._apply(plan);
      return 'Hit By Pitch';
    }
    // A walk or a hit batter: the camera goes with him down the line to first (renderer.js 'runner').
    _takeBaseCam() { return { mode: 'runner', base: 'first', from: 'home', runner: this.s.batterId }; }
    // The third hit batter: both benches empty and it turns into a robot brawl. Everyone squares up to
    // one robot from the other side, paired by who can get to whom soonest: the hit batter and the
    // catcher go at it right there by the plate, the rest where they meet in front of it, laid out far
    // enough apart that no two fights run into each other. The first to meet start swinging at once;
    // the others come in shouting, hands up and nose to nose, and most of those start swinging too.
    // Nobody throws a punch until his man is in front of him, and every punch lands on him (renderer.js
    // aims it at his visor, his chest or, for the big one, his shoulder). The big one knocks a head or
    // an arm clean off: it flies to a spot clear of everyone and lies there. When it is over, each robot
    // who lost something walks over to it, picks it up and puts it back on, while everyone else dusts
    // off and heads back to his place. Then the hit batter, and anyone forced along, takes his new bag
    // (plan, run by _hitByPitch) with the camera going along, and the game goes back to the pitch.
    // With reduced motion nobody swings and nothing comes off: they only shout.
    *_benchesClear(plan) {
      const s = this.s, actors = s.players.filter(p => p.team !== 'ump'), calm = !!this.options.reducedMotion;
      const settle = anim => (['idle', 'ready', 'squat', 'crouch', 'set'].includes(anim) ? anim : 'idle');
      const back = new Map(actors.map(p => {
        const dest = plan && plan.dest[p.id], to = dest && !['stay', 'out'].includes(dest) ? (dest === 'home' ? { x: -1.4, z: -1.4 } : this.standSpot(dest)) : null;
        // (Whoever the walk moves on takes his base after the fight, with the camera: until then he stays.)
        return [p.id, to ? { base: true } : { x: p.x, z: p.z, heading: p.heading, anim: settle(p.anim) }];
      }));
      const start = this.t, pairs = this._brawlPairs(actors);
      s.cam = { mode: 'benches' };
      s.scuffle = { at: start, repair: null, spots: pairs.map(q => ({ x: q.c.x, z: q.c.z })) };
      this.emit('benches', 'Benches clear!');
      // (The plate umpire backs off out of it, clear of the view of the fight by the plate; he goes back
      // to his place before the next pitch.)
      const ump = this.byId('ump-plate'); if (ump) { this.act(ump, 'idle'); this.go(ump, { x: -this.dugoutSign(this.battingSide()) * 3.2, z: 3.4 }, SPEED.WALK, q => this.face(q, pairs[0].c)); }
      // (The bench empties in a stream, the nearer robots first, rather than all at once in a crowd.)
      const bench = actors.filter(p => p.team === this.battingSide() && d3(p, this.benchSpot(p.team, p.slot)) < 1).sort((p, q) => d3(p, s.scuffle.spots[0]) - d3(q, s.scuffle.spots[0]));
      for (const pair of pairs) {
        Object.assign(pair, { punches: [], met: null, fightAt: null, fighting: false, over: false, next: 0, big: null, hand: {} });
        for (const [p, spot, foe, role, other] of [[pair.a, pair.sa, pair.b, 0, pair.sb], [pair.b, pair.sb, pair.a, 1, pair.sa]]) {
          p.brawl = { foe: foe.id, role, punches: pair.punches, met: null, there: false }; p.knock = null;
          const run = () => { this.act(p, 'run'); this.goPath(p, this._brawlPath(p, spot, other), SPEED.SWAP, q => { q.brawl.there = true; this.face(q, foe); this.act(q, 'jaw'); }); };
          const wait = Math.max(0, bench.indexOf(p)) * .12;
          if (wait) { this.act(p, 'idle'); this.later(wait, run); } else run();
        }
      }
      let end = null, knocks = 0, din = start;
      // Every moment of the fight: who has met whom, who starts swinging, and the next punches.
      const fight = () => {
        const now = this.t;
        for (const pair of pairs) {
          const { a, b } = pair;
          // (Whoever gets there first keeps squared up to the other as he comes in.)
          for (const [p, foe] of [[a, b], [b, a]]) if (p.brawl.there && this.arrived(p) && p.anim === 'jaw') this.face(p, foe);
          if (pair.met == null && a.brawl.there && b.brawl.there && this.arrived(a) && this.arrived(b)) {
            pair.met = a.brawl.met = b.brawl.met = now;
            // (The first to meet go straight at it; most who come later shout first, then swing, and the
            // last ones in, from the outfield, only get to shout.)
            pair.fightAt = calm ? null : now - start < 2.4 ? now : now - start < 4.8 && this.rng() < .75 ? now + .6 + this.rng() * 1.0 : null;
          }
          if (pair.fightAt != null && !pair.fighting && !pair.over && now >= pair.fightAt && (end == null || now < end - 1)) {
            pair.fighting = true; this.face(a, b); this.face(b, a); this.act(a, 'brawl'); this.act(b, 'brawl');
            pair.next = now + .3; pair.turn = this.rng() < .5 ? a : b;
            if (knocks < 4 && this.rng() < .75) { pair.big = now + .9 + this.rng() * .9; knocks++; }
          }
          // (A punch is written down as he starts to wind up, so the renderer can draw all of it.)
          while (pair.fighting && now >= pair.next - BRAWL.WIND - .05) {
            if (end != null && pair.next > end - .4) { pair.fighting = false; break; }
            this._punch(pair, end);
          }
        }
        // (The sound of the fight, every so often while anyone is swinging.)
        if (now >= din && pairs.some(q => q.fighting)) { din = now + .8; this.emit('scuffle'); }
        if (end == null && (pairs.every(q => q.met != null) || now - start > 8)) end = Math.min(start + 9, Math.max(start + 5.5, now + 1.7));
        return end != null && now >= end;
      };
      yield U(fight, 14);
      // It is over. Whoever lost something goes and gets it; everyone else dusts off and heads back.
      s.scuffle.repair = this.t;
      for (const pair of pairs) { pair.fighting = false; pair.over = true; }
      const knocked = actors.filter(p => p.knock), done = new Set();
      for (const p of actors) if (!p.knock) this.act(p, 'dust');
      if (knocked.length) this.emit('pieces', 'Time to pick up the pieces.');
      for (const p of knocked) {
        const k = p.knock, spot = this._pickupSpot(p, k);
        this.act(p, 'idle');
        this.go(p, spot, SPEED.WALK, q => {
          this.face(q, spot.face); this.act(q, 'pickup'); k.grab = this.t + BRAWL.GRAB;
          this.later(BRAWL.LIFT, () => {
            this.act(q, 'refit'); k.fit = this.t + BRAWL.FIT;
            // (A moment after it clicks on in the renderer, so the copy has gone.)
            this.later(BRAWL.FIT + .1, () => { if (q.knock === k) q.knock = null; this.emit('refit', '', { id: q.id }); });
            this.later(BRAWL.REFIT, () => { done.add(q); this._brawlHome(q, back.get(q.id)); });
          });
        });
      }
      yield W(.8);
      // (The furthest from home set off first and the rest follow in a stream.)
      const far = p => { const to = back.get(p.id); return to && !to.base ? d3(p, to) : 0; };
      actors.filter(p => !knocked.includes(p)).sort((p, q) => far(q) - far(p)).forEach((p, k) => this.later(Math.min(1.2, k * .08), () => this._brawlHome(p, back.get(p.id))));
      yield U(() => done.size === knocked.length, 14);
      // Everything is back on: the camera goes with the hit batter as he takes his base (_hitByPitch
      // runs the walk), while the rest are still on their way back.
      this.emit('dustoff', 'Dust off. Back to baseball.');
      for (const p of actors) { p.knock = null; p.brawl = null; }
      s.scuffle = null;
      s.cam = this._takeBaseCam();
    }
    // Who squares up to whom, and where. The hit batter and the catcher go at it by the plate; then,
    // in the order they can get to the scrap, each robot takes on the next one from the other side, at
    // the free spot in front of the plate (on a grid of spots far enough apart that two fights never
    // touch) where the later of the two gets soonest. They face each other GAP apart across it.
    _brawlPairs(actors) {
      const bat = this.battingSide(), batter = this.batter(), catcher = this.fielder('C'), gap = BRAWL.GAP, step = BRAWL.SLOTS;
      const mid = { x: this.dugoutSign(bat) * 2.2, z: -5.4 }, near = p => d3(p, mid);
      const B = actors.filter(p => p.team === bat && p !== batter).sort((p, q) => near(p) - near(q));
      const F = actors.filter(p => p.team !== bat && p !== catcher).sort((p, q) => near(p) - near(q));
      const pair = (a, b, c) => { const u = unit(b.x - a.x, b.z - a.z); return { a, b, c: { x: c.x, z: c.z }, sa: { x: c.x - u.x * gap / 2, z: c.z - u.z * gap / 2 }, sb: { x: c.x + u.x * gap / 2, z: c.z + u.z * gap / 2 } }; };
      const pairs = [];
      if (batter && catcher) pairs.push(pair(batter, catcher, { x: (batter.x + catcher.x) / 2, z: (batter.z + catcher.z) / 2 }));
      const slots = [];
      for (let row = -3; row <= 3; row++) for (let col = -3; col <= 3; col++) {
        const x = mid.x + (col + (row & 1) * .5) * step, z = mid.z + row * step * .866;
        if (Math.hypot(x - mid.x, z - mid.z) <= BRAWL.RING) slots.push({ x, z });
      }
      for (let i = 0; i < Math.min(B.length, F.length); i++) {
        const a = B[i], b = F[i];
        let best = null, soonest = Infinity;
        for (const c of slots) {
          if (pairs.some(q => d3(q.c, c) < step - .2)) continue;
          const later = Math.max(d3(a, c), d3(b, c));
          if (later < soonest) { soonest = later; best = c; }
        }
        pairs.push(pair(a, b, best || { x: mid.x + (i - 4) * step, z: mid.z + 2 * step }));
      }
      // Nobody's way in crosses anybody else's: where two would, they swap whom they take on (and so
      // where they go). Each swap shortens the two runs, so this settles.
      const legs = (p, spot, other) => { const path = this._brawlPath(p, spot, other); return path.map((q, k) => [k ? path[k - 1] : p, q]); };
      const crosses = (P, Q) => P.some(([a1, a2]) => Q.some(([b1, b2]) => segmentsCross(a1, a2, b1, b2)));
      for (let round = 0, swapped = true; swapped && round < 40; round++) {
        swapped = false;
        for (const key of ['a', 'b']) for (let i = 1; i < pairs.length; i++) for (let j = i + 1; j < pairs.length; j++) {
          const P = pairs[i], Q = pairs[j], me = q => (key === 'a' ? [q.a, q.sa, q.sb] : [q.b, q.sb, q.sa]);
          if (!crosses(legs(...me(P)), legs(...me(Q)))) continue;
          const swap = key === 'a' ? [pair(Q.a, P.b, P.c), pair(P.a, Q.b, Q.c)] : [pair(P.a, Q.b, P.c), pair(Q.a, P.b, Q.c)];
          const before = d3(me(P)[0], me(P)[1]) + d3(me(Q)[0], me(Q)[1]), after = d3(...me(swap[0]).slice(0, 2)) + d3(...me(swap[1]).slice(0, 2));
          if (after >= before - .01) continue;
          pairs[i] = swap[0]; pairs[j] = swap[1]; swapped = true;
        }
      }
      return pairs;
    }
    // His way in to his spot, facing his man across it: from further off the last stretch comes in head
    // on (from a point behind his spot), going round the side if he starts on his man's side of it.
    _brawlPath(p, spot, other) {
      if (d3(p, spot) <= 2.2) return [spot];
      const u = unit(spot.x - other.x, spot.z - other.z), back = (p.x - spot.x) * u.x + (p.z - spot.z) * u.z;
      if (back > -.3) return [{ x: spot.x + u.x * 1.3, z: spot.z + u.z * 1.3 }, spot];
      const n = { x: -u.z, z: u.x }, s = (p.x - spot.x) * n.x + (p.z - spot.z) * n.z >= 0 ? 1 : -1;
      return [{ x: spot.x + n.x * s * 1.5 + u.x * .7, z: spot.z + n.z * s * 1.5 + u.z * .7 }, spot];
    }
    // One punch of a fight, landing at pair.next. Mostly they trade, now and then one throws two in a
    // row, left and right in turn (never with an arm he has lost). The pair's
    // big one knocks off a head or an arm (a right hand lands on the other's left shoulder), unless the
    // fight is too near its end for the piece to land and him to reel before it is over.
    _punch(pair, end) {
      const by = pair.turn, to = by === pair.a ? pair.b : pair.a, at = pair.next;
      const has = i => !(by.knock && by.knock.part === (i ? 'armL' : 'armR'));
      let hand = pair.hand[by.id] === 0 ? 1 : 0; if (!has(hand)) hand = 1 - hand;
      // (The left, his lead hand, jabs to the body under the other's high right; the right goes over the
      // other's low left to the head.)
      const punch = { by: by.id, to: to.id, hand, at, aim: hand === 0 ? 'head' : 'body' };
      if (pair.big != null && at >= pair.big) {
        if (end == null || at <= end - 1.4) {
          const part = this._pick(['head', 'head', 'armL', 'armR']);
          punch.big = part; punch.aim = part;
          // (A head comes off to his right, over the other's low lead hand.)
          const want = part === 'armR' ? 1 : 0; if (has(want)) punch.hand = want;
          pair.over = true; pair.fighting = false;
          this.later(at - this.t, () => this._knock(to, by, part));
        }
        pair.big = null;
      }
      pair.hand[by.id] = punch.hand;
      pair.punches.push(punch);
      // (The next one starts winding up only once this one is pulled back, so their arms never cross.)
      pair.turn = this.rng() < .72 ? to : by;
      pair.next = at + BRAWL.BACK + BRAWL.WIND + .04 + this.rng() * .24;
    }
    // The big punch lands and the part comes off. It flies away from the puncher to a spot clear of
    // everyone and of the other pieces (its `land`: a head's middle, an arm's forearm, where his hands
    // will close on it), lying turned to `yaw`; and he reels back a step, then goes back to shouting.
    _knock(victim, puncher, part) {
      if (!this.s.scuffle || this.s.scuffle.repair != null || victim.knock) return;
      const u = unit(victim.x - puncher.x, victim.z - puncher.z), others = this.s.players.filter(p => p !== victim);
      const lying = this.s.players.filter(p => p.knock).map(p => p.knock.land);
      let land = null, best = null, bestGap = -1;
      for (const turn of [0, .5, -.5, 1, -1, 1.5, -1.5]) for (const d of [2.2, 1.8, 2.7]) {
        const c = Math.cos(turn), sn = Math.sin(turn), spot = { x: victim.x + (u.x * c - u.z * sn) * d, z: victim.z + (u.x * sn + u.z * c) * d };
        const gap = Math.min(9, ...others.map(p => Math.min(d3(p, spot), p.path && p.path.length ? d3(p.path[p.path.length - 1], spot) : 9)), ...lying.map(q => d3(q, spot)));
        if (gap > bestGap) { bestGap = gap; best = spot; }
        if (!land && gap >= 1.25) land = spot;
      }
      // (A head lands facing on away from him, so he comes up behind it and lifts it the way it goes on.)
      const spot = land || best, away = Math.atan2(spot.x - victim.x, spot.z - victim.z);
      victim.knock = { part, at: this.t, from: puncher.id, land: spot, yaw: part === 'head' ? away + (this.rng() - .5) * .6 : this.rng() * Math.PI * 2, fly: BRAWL.FLY, grab: null, fit: null };
      this.emit('pow', '', { id: victim.id, part });
      // (He reels a beat after the punch lands, so the part leaves from where the punch met it.)
      this.later(.05, () => { this.act(victim, 'reel'); this.strafe(victim, { x: victim.x + u.x * .45, z: victim.z + u.z * .45 }, 1.2); });
      this.later(.95, () => { if (victim.anim === 'reel') this.act(victim, 'jaw'); });
      this.later(.4, () => { if (puncher.anim === 'brawl') this.act(puncher, 'jaw'); });
    }
    // Where he stands to pick up what he lost, and which way he faces (`face`, a point ahead of him). A
    // head is lifted by its two sides from behind it, the way it goes back on. An arm is taken by its
    // forearm with the hand he has left, from beside it on the side nearer him, the forearm in front of
    // that hand's shoulder (so the arm reaches straight down for it, never across his chest).
    _pickupSpot(p, k) {
      const R = .55, f = { x: Math.sin(k.yaw), z: Math.cos(k.yaw) };
      if (k.part === 'head') return { x: k.land.x - f.x * R, z: k.land.z - f.z * R, face: { x: k.land.x + f.x, z: k.land.z + f.z } };
      const n = d3(p, { x: k.land.x + f.z, z: k.land.z - f.x }) <= d3(p, { x: k.land.x - f.z, z: k.land.z + f.x }) ? { x: -f.z, z: f.x } : { x: f.z, z: -f.x };
      // (n is the way he faces; his left is (n.z, -n.x). The hand he has left is the right if his left arm is gone.)
      const side = k.part === 'armL' ? -1 : 1, off = .22 * side;
      const spot = { x: k.land.x - n.x * R - n.z * off, z: k.land.z - n.z * R + n.x * off };
      return Object.assign(spot, { face: { x: spot.x + n.x, z: spot.z + n.z } });
    }
    // After the brawl: back to where the play leaves him, and set (a short way at a jog, a long way at a
    // run, so nobody takes much over two seconds).
    _brawlHome(p, to) {
      this.act(p, 'idle');
      if (!to || to.base) return;
      this.go(p, to, clamp(d3(p, to) / 2, SPEED.JOG, SPEED.SWAP), q => { q.heading = to.heading; this.act(q, to.anim); });
    }
    // A steal instead of a pitch: a pitch-out to the catcher, who fires to the bag (processStealAttempt).
    *_steal(target) {
      const s = this.s, from = target === 'second' ? 'first' : 'second';
      let success = this.rng() < (target === 'second' ? .7 : .5) + this.edge.stealAdj;
      const runner = this.byId(s.bases[from]), pitcher = this.fielder('P'), catcher = this.fielder('C');
      const coverPos = coveringFielder(target, 'C'), cover = this.fielder(coverPos);
      this.emit('steal', "He's stealing " + target + '!', { base: target });
      // The camera rides beside him to the bag (renderer.js 'steal').
      s.cam = { mode: 'steal', base: target, from, runner: runner ? runner.id : null };
      this.act(pitcher, 'pitch');
      this.go(cover, this.coverSpot(target), SPEED.COVER, q => this.face(q, BASES.home));
      const stealFrom = runner ? { x: runner.x, z: runner.z } : BASES[from];
      // Benny's Baseball: the catcher's throw lands at 250 ms + windup + 620 ms; safe beats it by 200 ms.
      const throwSecs = .62 * TS, ballArrive = WINDUP + .55 + .12 + .3 + throwSecs;
      const runnerArrive = success ? Math.max(1.2, ballArrive - .2 * TS) : ballArrive + .26 * TS;
      if (runner) { this.act(runner, 'run'); runner.slideAt = target; this.goTimed(runner, [this.slideSpot(target, runner)], runnerArrive, null, { brake: false }); }
      yield W(WINDUP);
      this.fly(this.releasePoint(pitcher), { x: -.12, y: 1.08, z: .8 }, .55, .2, 'line', { catcher: catcher.id, reach: catcher.id, catchAnim: false });
      this.act(this.batter(), 'stance');
      yield U(() => s.ball.holder === catcher.id, 1.5);
      yield W(.12);
      this.act(catcher, 'throw'); s.ball.hand = 'hand';
      yield W(.3);
      const bag = this.coverSpot(target);
      this.face(cover, catcher); this.later(throwSecs * .5, () => { this.face(cover, catcher); this.act(cover, 'tag'); cover.tagAt = this.tagPoint(target, stealFrom, runner ? runner.id : null); });
      this.fly(this.handPoint(catcher), this.gloveTarget(bag, catcher, 1.0, .75, .18), throwSecs, 1.6, 'arc', { catcher: cover.id, reach: cover.id, catchAnim: 'tag' });
      this.emit('throw', '', { base: target });
      yield U(() => s.ball.flight?.done, throwSecs + 1);
      if (cover.tagAt) this.face(cover, cover.tagAt);
      if (runner && this.arrived(runner) && !success) success = true;
      yield U(() => this.arrived(runner), 3);
      if (success) {
        s.bases[target] = s.bases[from]; s.bases[from] = null; s.stats[this.battingSide()].steals++;
        this.call('safe', 'Safe!', 'SAFE!', true, target); this.syncBoard();
        if (runner) this.act(runner, 'safe-pose');
      } else {
        s.bases[from] = null; s.outs++;
        this.call('out', 'Caught stealing!', 'CAUGHT STEALING', false, target);
        if (runner) this.later(.6, () => this.toDugout(runner));
      }
      yield W(1.2);
      return success ? 'Steal' : 'Caught Stealing';
    }

    /* ── The visitors' at-bat: you pitch and field ─────────────────────── */
    *_cpuPitch() {
      const s = this.s;
      yield* this._lineUp();
      s.cam = { mode: 'pitching' };
      // The same five choices stay through a pause.
      if (!s.grid) s.grid = pitchChoices(this.rng);
      const pick = yield { decide: 'pitchcall', options: s.grid.map(cell => ({ value: cell.zoneIndex })) };
      const cell = s.grid[pick]; s.grid = null;
      // Where the pitch actually goes (getPitchOutcome): risky pitches hit their spot 60%, others 86%.
      const controlled = this.rng() < (cell.risk ? .60 : .86), zone = controlled ? cell.zone : 'Center';
      const location = zone.includes('Inside') ? 'Inside' : zone.includes('Outside') ? 'Outside' : 'Middle';
      if (s.lastPitchType === cell.pitch) s.samePitchCount++; else s.samePitchCount = 1;
      s.lastPitchType = cell.pitch;
      s.riskyStreaks.player = cell.risk ? (s.riskyStreaks.player || 0) + 1 : 0;
      if (!cell.risk) s.hbpEscalation = 0;
      const hbp = this.rng() < hitBatterChance(cell.risk, s.riskyStreaks.player, location === 'Inside');
      const outcome = hbp ? 'Hit By Pitch' : cpuPitchOutcome({ pitch: cell.pitch, effectiveness: cell.effectiveness, risk: cell.risk, favored: cell.edge, missedSpot: !controlled, samePitchCount: s.samePitchCount, location }, this.rng, this.edge.cpuHits);
      const [zx, zy] = ZONE_XY[zone];
      s.cpuPitch = { pitch: cell.pitch, zone, aimed: cell.zone, drifted: !controlled, outcome };
      this.emit('pitchchoice', cell.pitch + '.', { pitch: cell.pitch, zone: cell.zone });
      const dur = ({ Fastball: .6, Changeup: .9, Curveball: .8, Slider: .7, Knuckleball: 1.0 }[cell.pitch] || .7) * 1.7;
      const batter = this.batter(), swings = outcome !== 'Ball' && outcome !== 'Hit By Pitch';
      const hitsHim = outcome === 'Hit By Pitch', flight = yield* this._deliver(hitsHim ? this.hbpPoint(batter) : plateCrossing(zx, zy), dur, cell.pitch, hitsHim ? HBP_FLIGHT : {}, plateCrossing(zx, zy));
      if (swings) { yield W(Math.max(0, dur - SWING_LEAD)); s.swing = { id: batter.id, type: 'normal', target: plateCrossing(zx, zy), miss: outcome === 'Strike' }; this.act(batter, 'swing-normal'); this.emit('swing', '', { swing: 'normal' }); }
      yield U(() => flight.done, dur + 1);
      if (!controlled) this.emit('drift', '');
      return yield* this._cpuOutcome(outcome);
    }
    *_cpuOutcome(outcome) {
      const s = this.s, side = this.battingSide();
      if (outcome === 'Hit By Pitch') return yield* this._hitByPitch();
      if (outcome === 'Strike') {
        yield* this._catcherCatch();
        s.strikes++;
        if (s.strikes >= RULES.MAX_STRIKES) { s.outs++; s.balls = 0; s.strikes = 0; s.stats[side].strikeouts++; this.call('strikeout', 'Strike out!', 'STRIKEOUT!', false); yield W(1.1); return 'Strike Out'; }
        this.call('strike', 'Strike. ' + s.balls + ' and ' + s.strikes + '.', 'STRIKE', false); yield W(.6); return 'Strike';
      }
      if (outcome === 'Ball') {
        yield* this._catcherCatch();
        s.balls++;
        if (s.balls >= RULES.MAX_BALLS) { s.balls = 0; s.strikes = 0; return yield* this._walk('Ball four. Walk.'); }
        this.call('ball', 'Ball. ' + s.balls + ' and ' + s.strikes + '.', 'BALL', true); yield W(.5); return 'Ball';
      }
      this.emit('contact', '', { outcome, big: outcome === 'Home Run' });
      if (outcome === 'Foul') { if (s.strikes < 2) s.strikes++; yield* this._foulBall(); return 'Foul'; }
      if (outcome === 'Pop Fly Out') { s.outs++; s.balls = 0; s.strikes = 0; yield* this._popFly(this._pick(['CF', 'LF', 'RF', 'SS', '2B']), true); return 'Pop Fly Out'; }
      s.balls = 0; s.strikes = 0;
      if (outcome === 'Ground Out') return yield* this._yourGroundBall();
      if (outcome === 'Single') return yield* this._yourOutfieldSingle();
      if (outcome === 'Double' || outcome === 'Triple') return yield* this._yourGapHit(outcome);
      const plan = basePlan(outcome, s.bases, s.batterId, s.outs);
      s.stats[side].hits++;
      if (outcome === 'Home Run') yield* this._homeRun(plan);
      else yield* this._gapHit(outcome, plan);
      this._apply(plan);
      return outcome;
    }
    // ★ A ground ball to your defense: time freezes and you choose the throw.
    *_yourGroundBall() {
      const s = this.s, before = { ...s.bases };
      const pos = weightedChoice({ SS: 26, '2B': 24, '3B': 20, '1B': 18, P: 12 }, this.rng), fp = FIELDER_PX[pos];
      const spotPx = fairGroundSpot({ x: lerp(BASE_PX.home.x, fp.x, .70) + this._between(-14, 14), y: lerp(BASE_PX.home.y, fp.y, .70) + this._between(-8, 8) });
      const f = this.fielder(pos);
      this._contactRunners(); this._cover(pos, before);
      yield* this._grounder(f, fromPx(spotPx), .54 * TS, 1);
      this.emit('fielded', 'Ground ball to ' + FIELDER_NAMES[pos] + '!', { fielder: pos });
      return yield* this._throwChoice(pos, spotPx, false, before);
    }
    *_yourOutfieldSingle() {
      const s = this.s, before = { ...s.bases };
      const pos = this._pick(['LF', 'CF', 'RF']), fp = FIELDER_PX[pos];
      const spotPx = fairGroundSpot({ x: fp.x + this._between(-30, 30), y: fp.y + this._between(20, 60) });
      const f = this.fielder(pos), spot = fromPx(spotPx);
      this._contactRunners(); this._cover(pos, before);
      s.cam = { mode: 'ball' };
      const bounce = { x: lerp(CONTACT.x, spot.x, .62), y: .15, z: lerp(CONTACT.z, spot.z, .62) };
      const liner = this.fly(this.ballPos(), bounce, .75, 2.4, 'arc');
      // He charges it: he meets the ball on its way out to him, at the first point he can reach in
      // time, rather than waiting back on his spot for it.
      const rollTime = .55 * TS, along = t => ({ x: lerp(bounce.x, spot.x, t / rollTime), z: lerp(bounce.z, spot.z, t / rollTime) });
      let meetIn = rollTime;
      for (let k = 8; k <= 40; k++) { const t = rollTime * k / 40; if (.12 + this.quickest(f, d3(f, along(t)), true, SPEED.FIELD) <= .75 + t - .06) { meetIn = t; break; } }
      const meet = along(meetIn), meetPx = toPx(meet);
      this.act(f, 'run'); this.goBy(f, meet, SPEED.FIELD, .75 + meetIn - .06, q => this.face(q, CONTACT));
      yield U(() => liner.done, 2);
      const roll = this.fly(this.ballPos(), this.groundGlove(meet), meetIn, .7, 'ground', { reach: f.id });
      yield* this._glove(f, roll, 8, .12);
      this._coversToBags(f);
      // Up with it, already turning to the infield.
      yield W(.04); this.face(f, MOUND); yield W(.08); this.act(f, 'gather');
      yield W(.24);
      this.emit('fielded', 'Ball fielded. Choose your throw.', { fielder: pos });
      return yield* this._throwChoice(pos, meetPx, true, before);
    }
    // ★ A double or triple to your outfield: he runs it down in the gap, time freezes as he gathers it,
    // and you choose the throw. (Benny's Baseball plays these hits out on its own; here you get the same
    // choice as on a single.) Try to catch the batter stretching, cut down a run at the plate, or end
    // the play with a throw to the pitcher. The hit still counts as a hit.
    *_yourGapHit(outcome) {
      const s = this.s, side = this.battingSide(), before = { ...s.bases }, plan = basePlan(outcome, s.bases, s.batterId, s.outs);
      const triple = outcome === 'Triple', target = triple ? 'third' : 'second', adjust = this.edge.throwAdj;
      s.stats[side].hits++;
      // The same gap and chase as a hit you watch: time freezes once he has it.
      const chase = yield* this._gapChase(outcome, plan), { f, pos, cover, runs, relay } = chase, catcher = this.fielder('C'), pitcher = this.fielder('P');
      let running = chase.running;
      // The throws he has: the batter's extra base, home when a runner is coming round from second or
      // first (one from third is long gone), or in to the pitcher.
      const spotPx = toPx(f), trailing = plan.scored.filter(id => id !== before.third).pop() || null;
      const options = [{ value: target, label: 'Throw to ' + (triple ? '3rd' : '2nd'), short: triple ? '3RD' : '2ND', context: 'stretch', hint: 'Try to catch the batter stretching it', chance: throwChance(pos, spotPx, target, 'stretch', adjust), coverId: cover.id }];
      if (trailing) options.push({ value: 'home', label: 'Throw Home', short: 'HOME', context: 'cutdown', hint: 'Try to cut down the run at the plate', chance: throwChance(pos, spotPx, 'home', 'cutdown', adjust), coverId: catcher.id });
      options.push({ value: 'hold', label: 'Throw to the Pitcher', short: 'PITCHER', hint: 'End the play without attempting an out', coverId: pitcher.id });
      this.emit('fielded', 'Ball fielded. Choose your throw.', { fielder: pos });
      s.throwInfo = { fielderId: f.id, pos, options, outfield: true, aim: null };
      s.cam = { mode: 'fielder', id: f.id };
      s.frozen = true;
      const value = yield { decide: 'throw', options };
      s.frozen = false;
      s.throwInfo.choice = value;
      const opt = options.find(o => o.value === value) || options[options.length - 1];
      let label = outcome, called = false;
      if (opt.value === 'hold') {
        // A long throw in to the pitcher (where he is headed, there by the time it arrives); the runners
        // take their bases.
        const dest = pitcher.path && pitcher.path.length ? pitcher.path[pitcher.path.length - 1] : pitcher, spot = { x: dest.x, z: dest.z };
        const seconds = Math.max(throwSeconds(pos, dPx(spotPx, toPx(spot))) * TS, this.eta(pitcher) - .28 + .15);
        s.cam = { mode: 'wide' };
        const done = pitcher.onArrive;
        if (pitcher.path) pitcher.onArrive = q => { if (done) done(q); this.face(q, f); }; else this.face(pitcher, f);
        this.face(f, spot); this.act(f, 'throw'); s.ball.hand = 'hand';
        yield W(.28);
        this.fly(this.handPoint(f), this.gloveTarget(spot, f, 1.3, .5), seconds, Math.min(3, .3 + seconds), 'arc', { catcher: pitcher.id, reach: pitcher.id, catchAnim: 'catch' });
        this.emit('throw', '', { base: null });
      } else {
        const base = opt.value, home = base === 'home', runnerId = home ? trailing : plan.batterId, runner = this.byId(runnerId), out = this.rng() < opt.chance;
        this.emit('throwto', 'Throw to ' + BASE_NAMES[base] + '!', { base });
        // Home is one long throw; a bag goes through the relay man, who turns and fires it in.
        let thrower = f, throwerPos = pos, from = spotPx;
        if (!home && relay) { yield* this._toRelay(f, pos, relay); thrower = relay; throwerPos = relay.pos; from = toPx(relay); }
        yield* this._throwRace({ thrower, base, cover: home ? catcher : cover, seconds: throwSeconds(throwerPos, dPx(from, BASE_PX[base])) * TS, runnerId, out, via: this._routeTo(runner, base), carry: true });
        called = true;
        if (out) {
          s.outs++;
          plan.dest[runnerId] = 'out';
          if (home) plan.scored = plan.scored.filter(id => id !== runnerId); else plan.after[target] = null;
          // A third out ends it: only runs already across the plate count.
          if (s.outs >= RULES.MAX_OUTS) plan.scored = plan.scored.filter(id => plan.crossed.has(id));
          this.call('out', 'Out at ' + BASE_NAMES[base] + '!', home ? 'OUT AT HOME!' : 'OUT AT ' + (triple ? '3RD' : '2ND') + '!', false, base);
          this.emit('out', '', { base, mine: true, big: true });
          if (runner) this.later(.7, () => this.toDugout(runner));
          label = home ? outcome : 'Thrown Out';
        } else {
          this.call('safe', 'Safe at ' + BASE_NAMES[base] + '. ' + outcome + '!', 'SAFE!', true, base);
          if (home && runner) {
            // (His run, as _runPlan scores one.)
            plan.crossed.add(runnerId); s.board.score[runner.team] = (s.board.score[runner.team] || 0) + 1;
            this.emit('run', '', { id: runnerId }); this.act(runner, 'celebrate'); this.later(.9, () => this.toDugout(runner, SPEED.JOG));
          } else if (runner) this.act(runner, 'safe-pose');
          this.result(outcome.toUpperCase() + '!', 'Safe at ' + BASE_NAMES[base], true);
        }
      }
      while (!running.done) { yield running.value; running = runs.next(); }
      if (opt.value === 'hold') yield U(() => s.ball.flight?.done, 4);
      if (!called) { this.call('safe', '', outcome.toUpperCase() + '!', true, target); this.emit('outcome', outcome + '!', { outcome, big: true }); }
      this._apply(plan);
      yield W(.6);
      return label;
    }
    // What is left of a runner's route on his way to `base`: the bags he still has to touch.
    _routeTo(runner, base) {
      const path = (runner && runner.path) || [], end = base === 'home' ? path.findIndex(pt => pt.touch === 'home') : path.length - 1;
      return path.slice(0, Math.max(0, end)).map(pt => ({ ...pt }));
    }
    _throwOptions(pos, spotPx, outfield, before) {
      const s = this.s, adjust = this.edge.throwAdj;
      return groundballThrowOptions(before, s.outs).map(o => {
        if (o.value === 'hold') return { ...o, short: 'PITCHER', coverId: this.fielder('P').id };
        const option = outfield ? { ...o, context: 'cutdown', dpChance: false, hint: 'Try to beat the runner with a long throw' } : { ...o };
        const unassisted = !outfield && (UNASSISTED[o.value] || []).includes(pos);
        const distance = dPx(spotPx, BASE_PX[o.value]);
        option.short = { first: '1ST', second: '2ND', third: '3RD', home: 'HOME' }[o.value];
        if (unassisted) Object.assign(option, { unassisted: true, label: 'Take it to ' + BASE_NAMES[o.value], hint: 'Race the runner to the bag yourself', chance: unassistedChance(distance, adjust), coverId: this.fielder(pos).id });
        else Object.assign(option, { chance: throwChance(pos, spotPx, o.value, option.context, adjust), coverId: (this.coverFor(o.value, pos) || {}).id });
        return option;
      });
    }
    *_throwChoice(pos, spotPx, outfield, before) {
      const s = this.s, f = this.fielder(pos);
      const options = this._throwOptions(pos, spotPx, outfield, before);
      s.throwInfo = { fielderId: f.id, pos, options, outfield, aim: null };
      s.cam = { mode: 'fielder', id: f.id };
      s.frozen = true;
      const value = yield { decide: 'throw', options };
      s.frozen = false;
      const option = options.find(o => o.value === value);
      s.throwInfo.choice = value;
      return yield* this._resolveThrow(pos, spotPx, option, before);
    }
    *_resolveThrow(pos, spotPx, opt, before) {
      const s = this.s, f = this.fielder(pos);
      if (opt.value === 'hold') {
        // End the play: the batter is safe, forced runners move up.
        const plan = basePlan('Single', s.bases, s.batterId, s.outs), pitcher = this.fielder('P');
        if (f !== pitcher) this._tossBack(f);
        s.stats[this.battingSide()].hits++;
        s.cam = { mode: 'wide' };
        yield* this._runPlan(plan, { speed: SPEED.RUN });
        this.result('SINGLE', 'The play stands', true);
        this.emit('outcome', 'Single.', { outcome: 'Single' });
        this._apply(plan);
        return 'Single';
      }
      const base = opt.value, runnerId = this._forcedRunner(base, before), runner = this.byId(runnerId);
      let out;
      if (opt.unassisted) {
        // He races the runner to the bag with the ball in his glove.
        out = this.rng() < opt.chance;
        const bag = this.coverSpot(base), runSecs = Math.max(.42, dPx(spotPx, BASE_PX[base]) / .22 * 1.5 / 1000) * TS;
        this.emit('unassisted', 'Taking it to ' + BASE_NAMES[base] + '!', { base });
        s.cam = { mode: 'throw', base, from: f.id };
        for (const p of s.players) { const end = p.path && p.path.length ? p.path[p.path.length - 1] : p; if (p !== f && p.team === this.fieldingSide() && (d3(p, bag) < 1.4 || d3(end, bag) < 1.4)) this.go(p, this.fieldHome(p.pos), SPEED.JOG); }
        let fielderSecs = Math.max(runSecs, this.quickest(f, d3(f, bag)));
        if (runner) {
          const through = base === 'first', goal = through ? BASES.first : this.slideSpot(base, runner), dist = d3(runner, goal);
          let runnerSecs = out ? fielderSecs + .28 * TS : Math.max(.4, fielderSecs - .22 * TS);
          runnerSecs = Math.max(runnerSecs, through ? this.quickest(runner, dist, false, 10) : this.quickest(runner, dist, false) * 1.08);
          // He cannot beat the fielder flat out: the fielder takes it there a little slower.
          if (!out) fielderSecs = Math.max(fielderSecs, runnerSecs + .22 * TS);
          this.act(runner, 'run');
          if (through) this._runThrough(runner, runnerSecs);
          else { runner.slideAt = base; this.goTimed(runner, [goal], runnerSecs, null, { brake: false }); }
        }
        this.act(f, 'run'); this.goTimed(f, bag, fielderSecs, q => { q.footOn = this.bagFoot(base, q); if (runner) this.face(q, runner); });
        yield U(() => this.arrived(f), fielderSecs + 2);
        this.act(f, 'catch'); this.emit('glove');
        // (Out the moment he steps on the bag ahead of the runner; safe once the runner gets there.)
        if (!out) yield U(() => this.arrived(runner), 3); else yield W(.12);
      } else {
        out = this.rng() < opt.chance;
        this.emit('throwto', 'Throw to ' + BASE_NAMES[base] + '!', { base });
        const cover = this.coverFor(base, pos);
        yield* this._throwRace({ thrower: f, base, cover, seconds: throwSeconds(pos, dPx(spotPx, BASE_PX[base])) * TS, runnerId, out });
      }
      if (out) return yield* this._throwOut(base, opt, before, pos);
      this.call('safe', 'Safe at ' + BASE_NAMES[base] + '!', 'SAFE!', true, base);
      if (runner) this.act(runner, 'safe-pose');
      const plan = basePlan('Single', s.bases, s.batterId, s.outs);
      s.stats[this.battingSide()].hits++;
      yield* this._runPlan(plan, { skip: [runnerId] });
      this._apply(plan);
      yield W(.6);
      return 'Single';
    }
    // A successful throw (applyThrowOut): the out, and a double-play relay when there is one.
    *_throwOut(base, opt, before, fielderPos) {
      const s = this.s, runnerId = this._forcedRunner(base, before), runner = this.byId(runnerId);
      s.outs++;
      if (runner) this.later(.7, () => this.toDugout(runner));
      if (base === 'first') {
        this.call('out', 'Out at first!', 'OUT!', false, base); this.emit('out', '', { base, mine: true });
        const plan = basePlan('outAtFirst', s.bases, s.batterId, s.outs);
        yield* this._runPlan(plan, { skip: [runnerId] }); this._apply(plan); yield W(.6);
        return 'Ground Out';
      }
      if (base === 'second') {
        const allowRelay = opt.dpChance !== false;
        if (!allowRelay || s.outs >= RULES.MAX_OUTS) {
          this.call('out', 'Out at second!', 'OUT AT 2ND', false, base); this.emit('out', '', { base, mine: true });
          const plan = basePlan(s.outs >= RULES.MAX_OUTS ? 'outAtSecondEnd' : 'outAtSecond', s.bases, s.batterId, s.outs);
          yield* this._runPlan(plan, { skip: [runnerId] }); this._apply(plan); yield W(.6);
          return 'Ground Out';
        }
        this.call('out', 'Out at second!', 'OUT AT 2ND', false, base); this.emit('out', '', { base, mine: true });
        // Whoever has it at the bag turns the pivot: the cover man, or the fielder who took it there himself.
        const pivot = this.byId(s.ball.holder) || this.fielder(coveringFielder('second', fielderPos)), pivotPos = pivot.pos;
        const relayChance = throwChance(pivotPos, BASE_PX.second, 'first', 'dpRelay', this.edge.throwAdj), relayOut = this.rng() < relayChance;
        yield W(.3);
        yield* this._throwRace({ thrower: pivot, base: 'first', cover: this.coverFor('first', pivotPos), seconds: throwSeconds(pivotPos, dPx(BASE_PX.second, BASE_PX.first)) * TS, runnerId: s.batterId, out: relayOut });
        if (relayOut) {
          s.outs++;
          this.call('out', 'Double play!', 'DOUBLE PLAY!', false, 'first'); this.emit('out', '', { base: 'first', mine: true, big: true });
          const batter = this.batter(); if (batter) this.later(.7, () => this.toDugout(batter));
          const plan = basePlan('doublePlayRelay', s.bases, s.batterId, s.outs);
          yield* this._runPlan(plan, { skip: [runnerId, s.batterId] }); this._apply(plan); yield W(.8);
          return 'Double Play';
        }
        this.call('safe', 'Safe at first. ' + s.outs + (s.outs === 1 ? ' out.' : ' outs.'), 'OUT AT 2ND', false, 'first');
        const plan = basePlan('relaySafe', s.bases, s.batterId, s.outs);
        yield* this._runPlan(plan, { skip: [runnerId] }); this._apply(plan); yield W(.6);
        return 'Ground Out';
      }
      const kind = base === 'third' ? 'outAtThird' : 'outAtHome';
      this.call('out', base === 'third' ? 'Out at third!' : 'Out at home!', base === 'third' ? 'OUT AT 3RD!' : 'OUT AT HOME!', false, base);
      this.emit('out', '', { base, mine: true, big: base === 'home' });
      const plan = basePlan(kind, s.bases, s.batterId, s.outs);
      yield* this._runPlan(plan, { skip: [runnerId] }); this._apply(plan); yield W(.6);
      return 'Ground Out';
    }

    /* ── Saving between pitches ────────────────────────────────────────── */
    // Only between pitches (an open at-bat or pitch choice); a play in motion is never saved.
    canSave() { return ['atbat', 'pitchcall'].includes(this.s.phase) && !this.s.gameOver; }
    snapshot() {
      if (!this.canSave()) return null;
      const s = this.s;
      return { version: 1, inning: s.inning, half: s.half, outs: s.outs, balls: s.balls, strikes: s.strikes, score: { ...s.score }, bases: { ...s.bases }, playerIsAway: s.playerIsAway, order: { ...s.order }, samePitchCount: s.samePitchCount, lastPitchType: s.lastPitchType, hbpEscalation: s.hbpEscalation, riskyStreaks: { ...s.riskyStreaks }, line: { away: [...s.line.away], home: [...s.line.home] }, stats: JSON.parse(JSON.stringify(s.stats)), plays: s.plays };
    }
    restore(data) {
      const ok = n => Number.isInteger(n) && n >= 0, validBase = id => id === null || /^(away|home)-[0-8]$/.test(String(id));
      if (!data || data.version !== 1 || !ok(data.inning) || data.inning < 1 || !['top', 'bottom'].includes(data.half) || !ok(data.outs) || data.outs >= RULES.MAX_OUTS || !ok(data.balls) || data.balls >= RULES.MAX_BALLS || !ok(data.strikes) || data.strikes >= RULES.MAX_STRIKES || !data.score || !ok(data.score.away) || !ok(data.score.home) || !data.bases || !['first', 'second', 'third'].every(k => validBase(data.bases[k] ?? null)) || typeof data.playerIsAway !== 'boolean') return false;
      this.reset({ playerIsAway: data.playerIsAway });
      const s = this.s, side = data.half === 'top' ? 'away' : 'home';
      Object.assign(s, { inning: data.inning, half: data.half, outs: data.outs, balls: data.balls, strikes: data.strikes, score: { ...data.score }, firstPitch: false, samePitchCount: data.samePitchCount || 0, lastPitchType: data.lastPitchType || null, hbpEscalation: data.hbpEscalation || 0, plays: data.plays || 0 });
      s.bases = { first: null, second: null, third: null };
      for (const k of ['first', 'second', 'third']) if (data.bases[k] && String(data.bases[k]).startsWith(side)) s.bases[k] = data.bases[k];
      if (data.order && ok(data.order.away) && ok(data.order.home)) s.order = { away: data.order.away % 9, home: data.order.home % 9 };
      if (data.riskyStreaks) s.riskyStreaks = { player: data.riskyStreaks.player || 0, cpu: data.riskyStreaks.cpu || 0 };
      if (data.line && Array.isArray(data.line.away) && Array.isArray(data.line.home)) s.line = { away: data.line.away.map(n => n | 0), home: data.line.home.map(n => n | 0) };
      if (data.stats?.away && data.stats?.home) s.stats = { away: { ...stat(), ...data.stats.away }, home: { ...stat(), ...data.stats.home } };
      this.timers = []; this.waiting = null; this.resume = undefined;
      this._placeAll();
      this.task = this._director(true);
      this.syncBoard();
      this.emit('restored', 'Resuming.');
      return true;
    }
  }

  BaseballSim.RULES = RULES; BaseballSim.TIMING = TIMING; BaseballSim.TS = TS; BaseballSim.SPEED = SPEED;
  BaseballSim.BASES = BASES; BaseballSim.BASE_PX = BASE_PX; BaseballSim.FIELDER_PX = FIELDER_PX; BaseballSim.POSITIONS = POSITIONS;
  BaseballSim.MOUND = MOUND; BaseballSim.BRAWL = BRAWL; BaseballSim.BOX = BOX; BaseballSim.FENCE = FENCE; BaseballSim.fenceAt = fenceAt; BaseballSim.CATCHER_GLOVE = CATCHER_GLOVE;
  BaseballSim.PITCH_TYPES = PITCH_TYPES; BaseballSim.BATTING_LOCATIONS = BATTING_LOCATIONS; BaseballSim.ZONES = ZONES; BaseballSim.ZONE_XY = ZONE_XY;
  BaseballSim.FIELDER_NAMES = FIELDER_NAMES; BaseballSim.BASE_NAMES = BASE_NAMES; BaseballSim.FIELDER_RATINGS = FIELDER_RATINGS; BaseballSim.THROW_TUNING = THROW_TUNING; BaseballSim.PRO = PRO; BaseballSim.ROOKIE = ROOKIE; BaseballSim.FAVORED = FAVORED;
  BaseballSim.toPx = toPx; BaseballSim.fromPx = fromPx; BaseballSim.plateCrossing = plateCrossing;
  BaseballSim.rules = { pitchProfile, swingFit, swingQuality, swingOutcome, cpuPitchOutcome, pitchChoices, hitBatterChance, weightedChoice, throwChance, throwSeconds, unassistedChance, groundballThrowOptions, coveringFielder, fairGroundSpot, raceToFirst, basePlan };
  global.BaseballSim = BaseballSim;
  if (typeof module !== 'undefined' && module.exports) module.exports = BaseballSim;
})(typeof window !== 'undefined' ? window : globalThis);
