// Games whose website copy is its own GitHub Pages repo (https://narbehouse.github.io/<repo>/), kept locally in
// F:\PROJECT FILES\WEBSITES\GAMES\<repo>. The local preview (serve.cjs) serves every folder there by itself; the link
// checks use BIG_GAMES; scripts/copy-big-game.cjs uses GAMES to copy a game from Ben's PC Hub (the Electron app, the
// source of truth) into its repo with the website-only changes. Listing a game here does not put it in any catalog.
const GAMES={
  'switch-stories':{
    source:'NARBESWITCHSTORIES',             // bennyshub/apps/games/<source> in Ben's PC Hub
    // PC files that never go to the website: production references the game does not load.
    // ARTWORK.json/CHARACTERS.json: per-book image-generation prompts and art-continuity notes (2026-11-22).
    exclude:['**/source/','**/incoming/','**/reference/','**/art/','**/prototype/','**/*.pdf','stories/*/images/','**/*-PROMPTS.json',
      'stories/*/ARTWORK.json','stories/*/CHARACTERS.json'],
    // Website-owned files: made or changed for the website only. The copy never overwrites or removes them.
    // js/descriptions.js: the web copy reads descriptions through the parent page's offline cache (2026-10-30, 37e13a8).
    keep:['README.md','LICENSE','CREDITS.md','.gitignore','.nojekyll','tests/','js/descriptions.js'],
    cacheTag:true,                           // ?v=<date> on the game's own scripts and styles in index.html
  },
  'bens-food-court':{
    source:'BENSFOODCOURT',
    exclude:[],                              // everything, reference art and docs included (for the hand-over)
    // LICENSE.md: the Ben's Food Court Community License (2026-12-08), the same in the PC copy and the repo.
    // .github/: the Pages workflow, in the repo only.
    keep:['README.md','LICENSE.md','.gitignore','.nojekyll','.github/'],
    cacheTag:false,
  },
  'a-maze-in-stories':{
    source:'NARBEAMAZEINSTORIES',
    // The whole game folder (code, data, assets, tools, tests and docs), so new adventures can be built from the repo
    // (2026-12-08: "we are going to be expanding a maze in stories to a ton of different adventures"). Its art and
    // sound working files stay on the PC (local-reference/narbememorymaze-art-source, outside the game folder).
    // README.md, LICENSE.md (its community license) and CREDITS.md come from the PC copy, which is the same.
    exclude:[],
    keep:['.gitignore','.nojekyll','.github/'],
    cacheTag:false,
  },
  'color-splash':{
    source:'NARBECOLORSPLASH',
    // art-source/: line art, area labels and art jobs (about 125 MB) that build library/; tools/: the Node build and
    // review scripts that read them; tests/: Node and jsdom tests run on the PC. The game loads none of them (2026-11-28).
    exclude:['art-source/','tools/','tests/'],
    keep:['README.md','LICENSE','.gitignore','.nojekyll'],
    cacheTag:true,
  },
};
module.exports={GAMES,BIG_GAMES:Object.keys(GAMES)};
