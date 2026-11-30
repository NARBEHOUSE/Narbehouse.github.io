# ROBOTBASEBALL

Robot Baseball is a 3D robot baseball game for Benny's Hub, playable with one or two switches. It rebuilds Benny's Baseball the way Robot Football rebuilt Benny's Football. It keeps the same rules, the same nine colour teams (named like Robot Football's: the Rustbots, Blueborgs, Greentrons, Goldbots, Violetrons, Copperbots, Rosebots, Chromebots and Carbonbots), the same season (with the odds leaned your way on Rookie), and plays them in a night ballpark with a full team of robots. Open `index.html` through the hub, or directly in a browser with WebGL. The engine, models and sounds are bundled locally, so there is no account, CDN or build step.

## How a game goes

Choose **Quick game** (pick your team and a rival) or **Season** (16 games, then the playoffs). Every pitch waits for a choice, and nothing is chosen until you scan to it: each menu opens with nothing highlighted.

- **Batting.** You watch from behind the catcher, the pitch coming straight down the middle. With **Pick a Swing** (the default), the pitch is called first: its type, where it is going and whether it is favourable. Then choose **Normal**, **Power**, **Bunt** or **Take** (and **Steal** with a runner on). **Hold to Charge** is the alternative: choose **Ready to swing**, then hold Enter while the pitch comes in. Up to 2 seconds is a bunt, 2 to 4 a normal swing and 4 to 6 a power swing. Let go when the ball glows green: it crawls through the green for about three seconds. Keep holding to take the pitch. With a runner on, **Steal** is a choice too: highlighting it swings the camera out to the runner it would send, lit up, with the bag he would go for, and choosing it rides along with him to the slide and the call.
- **Pitching.** The strike zone is split into five locations, the middle and the four corners, each tinted by its pitch's badge: green Favorable, yellow Neutral, red Risky. Highlight one and it lights up, with its pitch, badge and spot named over the zone. A Favorable pitch is the safe choice: it gets more strikes and gives up fewer hits.
- **Fielding.** When the ball is fielded, time freezes. The bases glow and the throw arrow swings between them, each base with its chance of an out. Choose a base, or throw it back to the pitcher to end the play. That includes a double or triple into the outfield: throw to second or third to catch the batter stretching it, or home to cut down a run. The throw goes as soon as you choose, and a force out is called the moment the ball beats the runner. Outfielders hustle: they sprint to the ball and come up with it already turned to the infield, and on a ball in the gap the shortstop or second baseman runs out to take the relay.

Pause is a choice in all three, and every result is spoken before the next menu. On a walk or a hit batter the camera goes with him down the line to first.

Benny's Baseball's rules are kept, with changes from play-testing: the Hold to Charge pitch crawls through the green a little longer (3.1 seconds instead of 2.4, timed along the ball's path so a late release costs less); a double or triple to your outfield stops for your throw instead of playing itself out; Favorable pitches are clearly better than Neutral ones; and on Rookie the computer's hitters find fewer holes, your swings a few more, and fewer double and triple plays come off your grounders (`tools/balance.cjs` measures it: a player who takes the hints wins about 4 games in 5, where Benny's Baseball's odds gave the computer the edge). Otherwise that means three strikes, four balls, three outs and nine innings, extra innings and walk-offs, force plays, double and triple plays, steals, hit batters and the benches clearing on the third: a silly robot brawl. The hit batter and the catcher go at it straight away; the rest pour out, square up to someone from the other team and either start swinging or stand nose to nose shouting. Big punches knock heads and arms flying, and when it is over each robot walks over to what he lost, picks it up and puts it back on. Then the hit batter takes first, the camera going with him, and the game goes straight back to the pitch. A season is 16 games against every other team twice. Ten wins reach a best-of-three quarterfinal and best-of-three semifinal, then a best-of-five championship, and 16–0 goes straight to the championship.

## Basic and Advanced

**Game mode** in Settings picks **Basic** (the default) or **Advanced**. Basic shows only the settings Benny's Baseball has: graphics, text to speech, voice, batting style, Simple High Contrast, auto scan, scan speed and sound. Voice and the scan rows stay because a game opened outside the hub has no other way to reach them. Advanced adds difficulty (Rookie or Pro), game speed, camera style, reduced motion, large text and crowd sound. Rookie leans the game your way; Pro plays Benny's Baseball's odds with a little push-back.

## How the robots move

Every robot is posed from the real game every frame. Each motion is measured in Node by `tools/motion-qa.cjs`, which plays whole seeded games through the real simulation and rig:

- **Swing:** the batter loads over his back shoulder, strides toward the pitcher and turns his chest through the ball. The bat meets the ball exactly at contact, on every pitch location and on bunts. A swing and a miss passes clearly over or under it. The top hand lets go after contact for a one-handed finish over the front shoulder, then the bat comes down and back to his stance. Inside pitches make him back off and pitches away make him lean in. He sinks into his legs for low pitches.
- **Pitch, throw and toss:** the ball leaves the hand at the release, within about two centimetres. Both are three-quarter deliveries: the hand drops past the hip, swings out and up to cocked beside the shoulder, passes wide of the head and lets go with the arm about 32 degrees out from the trunk, never behind his head. The follow-through finishes low across his body with the elbow bent, the arm passing in front of the chest rather than through it. `tools/throw-view.cjs` shows it frame by frame.
- **Catches:** the glove meets the ball where it arrives, and a fielder squares up to where he takes it (a ball rolling away he chases down and takes facing the way it went). The catcher takes pitches in his crouch, and covers take force throws with a foot on the bag and a stretch. On a tag the fielder drops into a deep crouch, turned so his glove side faces the runner. The glove waits down by the bag and comes down on the runner's shoe as he slides in. A caught ball turns with the fielder.
- **Running:** robots speed up and brake like athletes, and planted feet never slide. Runners adjust their last strides so a foot lands on every bag they pass. They run through first base in the runner's lane, slide feet first into the bag, and get up onto it when safe. Robots step around each other.
- **Own body:** hands, arms and the bat stay clear of the robot's chest, head and hips. `tools/batter-clip.cjs` checks the batter at every pitch location, and `tools/pose-clip.cjs` checks every other animation.
- **Brawl:** robots pair off by who can reach whom first and square up 0.95 m apart. Nobody throws a punch until his man is in front of him, and every punch lands on him: the left jabs to the body under the other's high guard, the right goes over his low one to the visor, and a big one to the shoulder lands because that guard has dropped. The robot hit snaps back or rocks off it. A knocked-off part flies to a clear spot the game picks and lies on the grass. Its owner comes up beside it, crouches, lifts it with the hands he has (a head by its sides, an arm by its forearm, held across his chest) and sets it back on with no jump. With reduced motion they only shout. `tools/brawl-qa.cjs` measures all of it.
- **Hands and joints:** the batter grips the bat with closed fists (fingertips folded in, thumbs across them), knuckles along the handle, and they never spin. No shoulder, elbow or wrist snaps or flips: when what moves an arm changes (taking up or dropping the bat, a reach called off) it eases across. A throw or toss eases out of whatever the arms were doing, such as a catcher still holding the pitch where he caught it. A robot turns quickly but never snaps round. `tools/motion-qa.cjs` reports the fastest turn of every joint by animation.

## Verification

From the repository root (Node only; no browser is launched):

- `node --test bennyshub/apps/games/ROBOTBASEBALL/tests/simulation.test.cjs`
- `node --test bennyshub/apps/games/ROBOTBASEBALL/tests/season.test.cjs`
- `node bennyshub/apps/games/ROBOTBASEBALL/tools/motion-qa.cjs 80`: contact, catches, releases, tags on the runner's shoe, feet, bags, collisions and self-clipping across a whole game.
- `node bennyshub/apps/games/ROBOTBASEBALL/tools/batter-clip.cjs` and `tools/pose-clip.cjs`: limbs against the body (pose-clip includes the tag with the ball in the glove). Add `--sheets <dir>` to batter-clip for rendered strips.
- `node bennyshub/apps/games/ROBOTBASEBALL/tools/brawl-qa.cjs` (add `--away`, `--runners` or `--calm`): the benches-clearing brawl. It checks how soon the first punch lands, every punch against what it hits, punches at nobody, limbs into either robot, the knocked-off parts on the grass and in the hands, and the hit batter on first afterwards.
- `node bennyshub/apps/games/ROBOTBASEBALL/tools/batting-view.cjs`: the batting camera's framing (zone centred and clear of the panels, pitcher in view, catcher and umpire out of the zone). Add `--out <dir>` for the rendered views.
- `node bennyshub/apps/games/ROBOTBASEBALL/tools/balance.cjs 2000 sensible` (or `casual`, `random`, and `pro`): who has the edge over whole games, and what each pitch badge brings.
- `node bennyshub/apps/games/ROBOTBASEBALL/tools/outfield-timing.cjs`: how fast outfielders get to the ball and get rid of it, and which way they face.
- `JSDOM=<path>/node_modules/jsdom node bennyshub/apps/games/ROBOTBASEBALL/tests/dom-smoke.cjs 30` (add `charge` for Hold to Charge): plays the real page by Space and Enter.

## Code and assets

- `js/simulation.js`: Benny's Baseball's rules and odds, the play director, running (speed profiles, bag touches, slides) and the ball.
- `js/season.js`: the nine teams, validated season storage and the playoff series.
- `js/robots.js`: the procedural robot rig and its uniforms, helmets, catcher's gear and gloves.
- `js/renderer.js`: the ballpark, cameras, effects and every robot pose. That covers leg and arm IK, the batter's swing planner, catches, throws and footwork.
- `js/ui.js`: menus, scanning, speech, settings and saves.
- `js/audio.js` and `tools/generate-audio.mjs`: sound playback. The bat, glove and baseball sounds are synthesised offline; the menu blips and crowd come from Robot Football.
- `tools/node-preview.cjs`: renders views of the ballpark on the CPU. The hub tile `images/games/robotbaseball.png` is its `contact` shot, your hit from the batting camera as the bat meets the ball: `node tools/node-preview.cjs <dir> --shots contact --contact-frames 0 --clean --w 1120 --h 754 --ss 2`.

Three.js is bundled from the hub's local engine and keeps its MIT licence header. The models, art and sounds are original.
