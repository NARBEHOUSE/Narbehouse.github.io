# Changelog

## 2026-12-01 - "NARBE" said as one word; Pet Pals seasonal decorations

- Text to speech now says NARBE as one word ("gnar-bee", like "gnarly") instead of spelling out the letters: on Benny's Hub menus, in every game and tool that speaks through the shared voice manager, and in the Companion source. Only the spoken words change; names on screen are spelled as before.
- A voice chosen on Ben's PC under its short Windows name (for example "Microsoft Zira Desktop") now finds the matching browser voice instead of falling back to the first voice.
- NARBE Pet Pals: Decorate Home has a new Seasonal decorations menu (also under the window) to hide or show the window pumpkin, seasonal garlands, spring flowers, window snow, birthday balloons and window fireworks. Each pet remembers its choices. The holiday tree and its tree-decorating event are removed; holiday presents still arrive on December 25 or 26.

## 2026-11-27 - Help in every game's pause menu

- Every game with a pause menu now has Help, which says "I need help" and leaves the menu open. It is new in Glow Pop, Switch Stories, Magic Button, Animal Friends, Show n Sound, Elouise's Word Search, Benny's Ballista, NARBE Robot Pickleball and Benny's Mega Slot, and the website versions of Battle Boats and Bug Blaster now have it too.
- Help plays on the communication speaker chosen in Hub Settings when Speaker Mode is on. Tic Tac Toe, Chess and Checkers, Connect Four, Word Jumble, Battle Boats and Bug Blaster now do this too. Help still speaks when Text to Speech is off.
- With Auto Scan on, the scan now stays on Help until the message has been said, then waits one scan interval before moving on, so the next item can no longer cut "I need help" short. Benny's Ballista now scans its menus through the same shared code as the other games.
- Switch Stories: with Auto Scan and Auto park on, each page now starts parked, so nothing moves while it is read; press Enter to start the scan. Back to Pause on the Go to Page screen lands on Go to Page again.
- With Auto Scan and Parking on (Park when chosen or Auto park), every menu now opens parked: nothing moves until you press Enter to start the scan, then Parking works as set. Redraws, Back and mouse or touch keep scanning; Parking Off is unchanged.

## 2026-11-11 - Big-game preview and copy tools

- The local preview (`npm start`) now serves every game repo in F:\PROJECT FILES\WEBSITES\GAMES at /<repo>/, as GitHub Pages does; `node scripts/serve.cjs --log` prints every request.
- New scripts/copy-big-game.cjs copies a big game from Ben's PC Hub into its website repo and applies the website-only changes (absolute /bennyshub/ shared paths, exit to /bennyshub/, no electron-bridge.js, analytics tag and favicons). It previews by default and only writes with --write.
- No change to the live games: missing speech and sound effects came from testing a game folder on its own, without the main site's shared scripts.

## 2026-11-11 - Switch Stories moves to its own site

- Switch Stories is now published from its own GitHub Pages repo, NARBEHOUSE/switch-stories, at https://narbehouse.github.io/switch-stories/. Its folder bennyshub/apps/games/NARBESWITCHSTORIES/ (116 MB) is removed from this repo, with no redirect page, so the published site drops from 653 MB to 531 MB.
- Benny's Hub, the NARBE House home page and SwitchedGames link to the new address. Saved settings, progress and recent/most-played history carry over (same origin, same catalog id).
- Games marked "onlineOnly" in games.json are not part of the Hub's offline download: the offline settings screen names them, and opening one while offline says it needs the internet.

## 2026-11-11 - Build With Us page; crypto pop-up removed

- Remove the cryptocurrency notice pop-up from the homepage, AI workflow, developer guide and The Dream pages, and delete crypto-statement/modal.js. The statement page and footer links stay.
- New page build-with-us/ (Build for One Award, work with us, sponsor a game, newsletter signup). Homepage gains a Build With Us button under the intro and a Build With Us nav link, and its Get Updates button is replaced by the Stay in the loop newsletter form. Contact Us and Sponsor a Game open the NARBE House collaboration Google Form.
- Benny's Hub: a small newsletter link under the switch kit link, excluded from scanning like the switch kit link.

## 2026-10-17 - Remove the freezing experimental RTC Lite model

- Remove SmolLM2 from web and desktop AI choices and block its model startup/generation. Previous selections move to AI Off while saved phrases, profile and speech settings remain.
- Explain desktop-only Chrome Gemini Nano support, including its absence on Chrome for Android and iPhone/iPad.
- Keep Cloud API, local server and supported desktop Chrome AI; update the website cache to v47.

## 2026-10-17 - Repeat typed RTC Lite messages

- Keep the typed message after speaking so selecting the text box again repeats it. Edit or Clear starts a different message; speaking alone does not regenerate predictions.

## 2026-10-17 - RTC Lite listening feedback and varied replies

- Keep resolved speech-setup warnings out of the board footer and identify actual model-cache misses separately from runtime failures.
- Preserve captured speech when app narration starts during recognition. Show when recent speech is being recognized; newer context remains available during an older suggestion refresh.
- Request different conversational purposes across the eight suggestions, including agreement, disagreement, uncertainty, clarification, alternatives and questions, using the shared local/cloud prompt.
- Add RTC-Convo board to the Hub Tools description and refresh the service-worker cache.

## 2026-10-17 - Sphere Splash concept classification

- Label Sphere Splash as New Concept on the homepage, matching the owner's clarification and the SwitchedGames catalog classification.

## 2026-10-17 - Games, RTC Lite and clearer project documentation

- Publish RTC Lite and the reusable BYOK client/service sources, plus the requested Chasing Rainbows catalog and attribution updates.
- Update Pet Pals care/reminders and Rush assistance; add Magic Button's optional Simple High Contrast.
- Add Sphere Splash with its expanded recorded commentary, new gameplay thumbnail and Bryan R./NARBE LLC credit. Update its PC Hub sources and both website catalogs/homepages.
- Group six development documents under docs/, rename the detailed history, and add a documentation index and repository map.
- Validation: 257 website tests, focused game/browser checks, match/audio checks, build, public-file audit and page-link checks; Companion archive preserved. Physical-switch/device and native Electron runtime checks remain outside this pass.


## 2026-10-10 — Approved legal-page publication and reproducible packaging (WEB-ONLY)

- Owner authorized pushing the reviewed changes. Provider/form-setting and legal-applicability follow-ups remain recorded; no tracking settings change.
- Keep the released Companion license in extension/LICENSE and validate that only website branding differs. Preserve all existing archive bytes and timestamps during builds.
- Add scripts/companion-license.cjs and focused regression tests; update scripts/package-companion.cjs and maintenance documentation. No release revision, runtime or permission change.
- Validation: 257 passing Node tests, successful build, 994 clean page/link checks, clean 1,881-file release audit and unchanged submitted Companion checksum.

## 2026-10-10 — SwitchedGames legal pages and branding (WEB-ONLY)

- Add SwitchedGames, Switched Games and SwitchedGames.org to the maintained branding notices in index.html, bennyshub/index.html and crypto-statement/index.html, with a narrow third-party/contributor-rights clarification.
- Add separate SwitchedGames privacy/terms links before the root page's mirrored Hub/Companion privacy text; that shared text is unchanged.
- Update only the branding note in LICENSE and corresponding README.md branding reference. License grants are unchanged.
- Record the exact scope in docs/history/DEVELOPMENT-HISTORY.md. No deployment, Electron pass, extension runtime change or release-archive change.
- Review evidence and verified originals: F:/PROJECT FILES/WEBSITES/Website Backups/SwitchedGames-legal-2026-10-10-1791679705308.
- Root LICENSE is an input to immutable Companion packaging; build validation and any resulting release-workflow blocker are recorded in the external review report.

## 2026-10-04 — Companion 1.0.7

- Promote the locally tested 1.0.6-blanket-access package to manifest version 1.0.7; packaged runtime files are unchanged apart from the manifest version.
- Keep the single Streaming and news switch, supported-platform list, separate Calendar setup, compact video frame, independent toolbar speech, and silent Parking Off behavior.
- Scan pause uses only a dotted outline; no Paused text is added. Parked feedback remains available when parking is enabled.
- Update the active setup download, release instructions and store-copy version to 1.0.7. Preserve every earlier release and website backup.
- The user reports the local changes are working well. The package is prepared locally; no store submission or website deployment is part of this version update.

## Historical — 2026-10-03 web scan upgrade / Companion 1.0.6 candidate

- Adds recurring blank stops, chosen or automatic loop parking, Space braking, and owned speech waits to stationary choice menus across the web Hub, games, tools and Companion.
- Keeps the new preferences centralized in Hub Settings, using the existing page scroll and visible disabled controls when Auto is Off.
- Preserves selected settings and parent rows through redraws and nested returns. Paused appears on the selected choice with a dashed outline; Parked clears choices and remains visible.
- Keeps native gameplay and multiplayer controls. Adds the approved Racer pause-access notice; hold-based gameplay alternatives remain internal future work.
- Keeps Companion controls in one compact row outside the video, with narrow-window scrolling and fullscreen support.
- Preserves prior website backups and all earlier release candidates. The candidate at that stage was 1.0.6-web-complete; nothing has been deployed or submitted. Electron remains locked.

See [the test guide](docs/testing/SWITCH-ACCESS-TESTING.md), [validation](submission/VALIDATION.md), and [the per-file/per-app record](docs/history/DEVELOPMENT-HISTORY.md).
