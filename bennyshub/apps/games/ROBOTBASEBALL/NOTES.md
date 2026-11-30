# Robot Baseball — study notes

Robot Baseball rebuilds Benny's Baseball (folder `BENNYSBASEBALL2`, read only) as a
Three.js robot game, the same way Robot Football was built from Benny's Football.
These notes map one onto the other before any code was written.

## 1. Benny's Baseball 2 (the rules source)

**Files:** `js/constants.js` (rules, tables, pitch profiles), `js/game.js` (game flow,
outcomes, base running), `js/fielding.js` (throw odds), `js/season.js`, `js/scenes.js`
(menus, settings), `js/ui.js` (ScanList, BaseTargetSelector, PitchZoneGrid, ScanInput).

**Game:** 9 innings, 3 outs, 3 strikes, 4 balls. Tied after 9 goes to extra innings.
Walk-off: the home team leading in the bottom of the 9th or later ends the game after
the play. Home leading after the top of the 9th or later ends it without a bottom half.
Home or away is a coin flip (fixed for a whole playoff series).

**Count:** a foul adds a strike only below two strikes. A swinging miss or called strike
adds a strike; three is a strikeout. A ball out of the zone on a take adds a ball; four is
a walk (forced runners move up). A terminal result resets the count.

**Player batting** (the CPU picks a random pitch from 5 types and 10 named locations):
- *Pick a Swing* (default): Normal, Power, Bunt, Take Pitch. Swing quality comes from
  `bb2SwingQuality(swing, pitch, location)`, built from the pitch profile's ease (pitch type
  and location) and the swing's fit. Pitches read Favorable, Neutral or Difficult.
- *Hold to Charge*: hold Enter. 0–2 s bunt, 2–4 s normal, 4–6 s power. The pitch takes
  7.5 s (eased so it crawls through the contact window, progress .78–.98). Timing score =
  max(|progress − .90| / (1.6 / 7.5), swing quality). Still holding when the pitch arrives =
  no swing (a take).
- Outcome tables (`processInteractiveSwingOutcome`): score > 1.5 is a miss; bunt table;
  > .8 weak contact (foul / ground out / single); > .4 decent; else good (HR, triple, double,
  single, pop out, foul by power level). Location maps Inside / Middle / everything else
  "Outside" (a quirk kept as is: "High Middle" counts as Outside).
- Taking: a ball when the location is out of the zone (|x| > 1), else a called strike.
  "Wide Inside" takes hit the batter 8% of the time.
- Ground outs: two outs → batter out. No outs with runners on 1st and 2nd → 50% triple
  play. ≤ 1 out with a runner on 1st → 50% double play, else the batter is out and the
  runners move up. A run can't score on a force out that ends the inning.
- Bases empty, a ground out or a non-power single becomes a real race to first: random
  fielder (SS, 2B, 3B, P), random reaction, ball and runner speeds, arm-rated throw.
- Steals (instead of a pitch): 2nd 70%, 3rd 50%; count unchanged.

**Player pitching:** a fresh hand of 5 pitches per pitch, one per zone (High Inside, High
Outside, Low Outside, Low Inside, Center): two RISKY, one to three FAVORABLE, the rest
NEUTRAL (effectiveness .58 / .80 / .52). Risky pitches hit their spot 60% (others 86%);
a missed spot drifts to the middle. CPU outcome = `PITCH_PROBABILITIES` table per type,
modified by effectiveness, risk (located: strikes ×1.55, hits ×.6; missed: hanger),
repetition (3rd straight same pitch onward: −5 strike per repeat, hits boosted) and
location (Middle turns balls into strikes; Inside halves balls). Risky pitches can hit
the batter (3.5%, doubling each consecutive risky pitch, max 80%); non-risky inside .8%.
- Third hit batter in a row of escalation → benches clear, then everyone returns. Second
  → "The umpire warns both teams". A non-risky pitch resets the escalation.
- CPU ground ball → **you choose the throw**: only forced bases are offered (1st always,
  2nd with a runner on 1st, 3rd with 1st+2nd, home with bases loaded) plus "Throw to the
  pitcher" (end the play, batter safe). The fielder covering his own bag gets "Take it to
  the bag" (unassisted). Out chance = context base (force .90, double-play relay .62,
  cutdown .33) + arm (±.06 per point from 3) − distance beyond 250 px × .0004, clamped
  .05–.95. A force at 2nd with < 2 outs tries an automatic double-play relay.
- CPU single → outfielder fields it and you choose a long "cutdown" throw (same bases).
- CPU pop fly → automatic catch (CF, LF, RF, SS or 2B). Doubles, triples, homers automatic.
  *Robot Baseball change (play-testing, 2026-11-28):* a double or triple to your outfield stops
  for your throw too, when the outfielder gathers it: Throw to 2nd / 3rd (catch the batter
  stretching; context `stretch` .25), Throw Home when a runner is coming round from 2nd or 1st
  (`cutdown`), or Throw to the Pitcher. Same arm and distance terms; the hit still counts as a hit.
  Thrown out for the third out, only runs already across the plate count.

**Base running (`updateBases`):** single/walk move only the forced chain; double scores
2nd and 3rd, 1st goes to 3rd; triple clears the bases; homer scores everyone.

**Season:** 9 color teams (Red, Blue, Green, Yellow, Purple, Orange, Pink, White, Black).
16 games (8 opponents, each twice). 10+ wins → best-of-3 quarterfinal, best-of-3
semifinal, best-of-5 championship. 16–0 goes straight to the championship series. A new
series draws an opponent not yet faced in the playoffs. Saved after every play.

**Menus / settings:** Quick Game, Season Mode, Instructions, Settings, Exit Game.
Settings: Graphics quality, Batting (Pick a Swing / Hold to Charge), Sound effects, Music,
Next track, Music mode, TTS, Voice, Auto Scan, Scan Speed, High Contrast, Reset Season.
Pause: Resume, Graphics, Batting, Music, Sound, TTS, Voice, Next track, Help, Quit.

## 2. Robot Football (the pattern to copy)

- Layout: `index.html`, `css/stadium.css`, `js/simulation.js` (DOM-free rules + live
  positions, `step(dt)`, events to the UI), `js/season.js`, `js/robots.js` (plate-and-joint
  robots, team materials, `_batchRigid`), `js/renderer.js` (procedural stadium, sky shader,
  instanced robot crowd, light towers, jumbotron canvas, spark point cloud, eased cameras,
  `projectPlayer` for DOM tags), `js/audio.js` (SafeAudio WAVs + crowd loop that ducks under
  speech), `js/ui.js` (menus, settings, speech coordination, scanning).
- Scanning: `NarbeChoiceScanAdapter` over DOM buttons; every menu opens with nothing
  highlighted; Pause is a scan item in every in-game choice; field choices are DOM buttons
  pinned to projected 3D positions.
- Speech: scanning interrupts; announcements queue; a result holds until speech ends.
- Basic (default) vs Advanced: gameplay reads `effective()`, which overlays fixed Basic
  values; Basic settings and pause are short lists. Saves: exhibition + season checkpoints.

## 3. The mapping

| Benny's Baseball 2 | Robot Baseball |
| --- | --- |
| Phaser 2D diamond, px coordinates | Three.js ballpark in meters; BB2 px kept for odds via `toPx()` |
| Sprite players | RF-style robots: batter, pitcher, catcher, 6 fielders, 2 umpire bots |
| Ready to Swing → pitch freezes → swing menu | Pitch is called first, then one at-bat menu (Normal, Power, Bunt, Take, steals, Pause); the robot performs it against the pitch |
| Hold to Charge, 7.5 s pitch | An 8.3 s pitch: the same 4.9 s out of the hand, then a 3.4 s crawl through the green window (BB2 2.6 s), so the green lasts 3.1 s; timing is still scored along the path with BB2's window, so a late release costs less. Seen from behind the catcher, the ball glowing in the window |
| PitchZoneGrid | The strike zone split into 5 locations (middle and four corners) in 3D at the plate, each tinted by its badge; the highlighted one lights up and its pitch is named over the zone. Favorable pitches get strike ×1.2 and hits ×0.8 on top of BB2's effectiveness bonus (it barely beat Neutral). |
| BaseTargetSelector throw menu | Time freezes in the fielder's view; an aim arrow swings between bases |
| Odds (BB2 exactly) | Rookie (the default) leans the player's way after play-testing found the computer had the edge (a sensible player won 40%): computer hits ×0.82, 8% of your outs become singles, double plays 40% and triple plays 20% (BB2 50/50), throws +3%. Pro keeps BB2's odds plus its push-back. `tools/balance.cjs`: sensible 82%, casual 39% on Rookie; sensible 40% on Pro. |
| Benches clear: everyone shoves | A robot brawl: pairs trade punches, a few heads and arms get knocked flying, then float back and click on; everyone goes straight back (the hit batter to first) and the game returns to the pitch. |
| Season scene (series) | RF-style Season HQ with BB2's series rules |
| Music | Robot Football's stadium crowd (the sibling has no music) |

**Estimated beats:** BB2's race to first includes two sprite-animation beats (gathering
the grounder, the throwing windup) whose length comes from sprite sheets. Robot Baseball
uses 0.30 s and 0.25 s (BB2 time) for them. All BB2 race times play 2.2× slower in 3D (`TS` in simulation.js) so
robots move at believable speeds; every time in a race scales together, so outcomes match.
