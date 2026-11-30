Robot Baseball: Build Spec for VS Code
Goal
Build Robot Baseball, a brand new 3D Three.js game for Benny's Hub. It takes the rules, teams, and flow of Benny's Baseball and rebuilds them as a robot game in 3D, the same way Robot Football was built from Benny's Football.
The big idea is turning Benny's Baseball 2 into a 3D game with new, more hands-on gameplay moments that make it more fun. Follow the existing Accessibility.md for all input and scanning rules; this spec only covers gameplay.
This is a separate game. Do not edit, move, or refactor anything in Benny's Baseball. Read it as a reference only.
Where things live
• Source reference (read only): apps/games/BENNYSBASEBALL2/ (the second version of Benny's Baseball)
• Pattern to copy: apps/games/ROBOTFOOTBALL/
• New game folder: apps/games/ROBOTBASEBALL/
Step 1: Study before building
1.  Read all of Benny's Baseball and write down its rules, innings, outs, strikes and balls, scoring, team list, team colors and names, menus, settings, and how a player controls batting, pitching, and fielding.
2.  Read all of Robot Football and note how it translated Benny's Football: file layout, robot models, renderer and camera setup, audio, season mode, menus, Basic vs Advanced modes, and switch scanning controls.
3.  Before writing code, summarize both in a short notes file at apps/games/ROBOTBASEBALL/NOTES.md so the mapping is clear.
Step 2: File structure
Mirror Robot Football's layout:
• index.html
• css/stadium.css
• js/simulation.js for baseball rules, game state, innings, counts, outs, runners, and scoring
• js/season.js for season and schedule using the same teams as Benny's Baseball
• js/robots.js for low-poly robot players: batter, pitcher, catcher, fielders, umpire bot
• js/renderer.js for the Three.js ballpark, lighting, cameras, ball flight, and effects
• js/audio.js for sound effects and crowd
• js/ui.js for menus, settings, scoreboard, and switch scanning
Reuse shared code patterns from Robot Football wherever they fit instead of reinventing them.
Step 3: Rules and teams
• Keep every rule from Benny's Baseball exactly as it plays now: innings, outs, strike and ball counts, how hits, outs, and home runs are decided, and how the game ends.
• Keep all the same teams, names, and colors, and apply team colors to the robots.
• If Benny's Baseball has any rule that only makes sense top-down, keep the outcome the same and just present it in 3D.
Step 4: The 3D ballpark
• Low-poly stadium in the Robot Football style: diamond, bases, mound, outfield wall, stands, scoreboard, and lights.
• Ball flight uses a real arc so pitches, grounders, line drives, fly balls, and home runs all read clearly.
• Cameras: a behind-the-plate batting view, a pitching view, and a follow-the-ball view on hits. Ease camera moves smoothly.
• Add juice: hit sparks, robot celebrations, screen shake on home runs, and a crowd roar.
Step 5: Gameplay
Controls and scanning follow Accessibility.md, same as Robot Football.
• Batting: keep both batting options from Benny's Baseball 2, Charge to Swing (with its forgiving swing window) and Select a Swing (pick a swing type, take the pitch, bunt, and so on).
• Pitching: pick a pitch type, then throw.
• Fielding: robots move to the ball and catch it automatically, then the player chooses where to throw.
• See the 3D action moments below for how each of these plays out.
3D action moments
These work like the passing and punting moments in Robot Football: the camera moves into the play and the player acts from inside the 3D scene.
Batting
• When a robot comes up to bat, the camera zooms in close behind and beside the batter, so the pitch comes in toward the player.
• Charge to Swing: the player charges and releases to swing, using the same forgiving timing window as Benny's Baseball.
• Select a Swing: before the pitch, scan through the swing options from Benny's Baseball (swing types, take the pitch, bunt, and the rest) and lock one in. The robot then performs that choice against the pitch.
• After contact, the camera follows the ball off the bat.
Catching and throwing
• When a ball heads toward a fielder, the robot catches it and time freezes.
• The camera moves to that fielder's view in 3D, and a prompt asks where to throw the ball.
• An aim arrow shows the throwing direction. The player scans through the bases (first, second, third, home) and the arrow swings to point at each one.
• On select, time resumes and the robot throws to that base, trying to get runners out. Show the throw arc and the out or safe call.
• If the throw beats the runner, show a big out celebration; if not, show the runner sliding in safe.
Step 6: Modes and settings
• Basic mode (default): only the settings Benny's Baseball has. No camera options or extra choices.
• Advanced mode: extra settings like camera style, game speed, and difficulty, matching how Robot Football splits Basic and Advanced.
• Quick Game and Season options like Robot Football.
Step 7: Hook into the Hub
• Add Robot Baseball to the games menu next to Robot Football, with its own tile and icon.
• Make sure it loads from GitHub Pages at apps/games/ROBOTBASEBALL/index.html.
Done when
• A full game plays start to finish with the new 3D batting and throwing moments.
• All Benny's Baseball 2 rules and teams work the same.
• It looks and feels like a sibling to Robot Football.
• Benny's Baseball 2 is completely untouched.