// Games whose website copy is its own GitHub Pages repo (https://narbehouse.github.io/<repo>/), kept locally in
// ../GAMES/<repo> beside this repo. The local preview (serve.cjs) serves every folder there by itself; the link
// checks use BIG_GAMES; the local copy script uses GAMES to copy a game from Ben's PC Hub (the Electron app, the
// source of truth) into its repo with the website-only changes. Listing a game here does not put it in any catalog.
//
// A game's repo holds what the game loads, with its README, licence and credits. publish: when given, the only PC
// paths that are copied (everything else stays on the PC). exclude: PC paths never copied. keep: website-owned files
// the copy never overwrites or removes.
const GAMES={
  'bennys-fish-mystery':{
    source:'BENNYSFISHMYSTERY',
    publish:['index.html','lake.css','js/','images/','audio/','THIRD-PARTY-LICENSES.txt'],
    // Only ship assets the current game uses. Keep legacy sprites, recording notes and authoring files on PC.
    exclude:['js/surveys.js','images/bait/deep_rig-icon.png','images/tools/*-icon.png',
      'images/fish/bluegill.png','images/fish/largemouth_dingus.png','images/items/anchor.png','images/npc/walt_full.png',
      ...['boat.png','crown.png','debt.png','grub.png','title.png','spoon.svg','stinkbait.svg'].map(f=>'images/icons/'+f)],
    runtimeFile:rel=>rel.endsWith('/') || /^(?:index\.html|lake\.css|THIRD-PARTY-LICENSES\.txt|js\/[^/]+\.js|images\/.+\.(?:png|svg)|audio\/vo\/(?:index\.json|[^/]+\.mp3))$/.test(rel),
    keep:['LICENSE','.gitignore','.nojekyll'],
    cacheTag:true,
  },
  'switch-stories':{
    source:'NARBESWITCHSTORIES',             // bennyshub/apps/games/<source> in Ben's PC Hub
    // PC files that never go to the website: production references the game does not load.
    // ARTWORK.json/CHARACTERS.json: per-book image-generation prompts and art-continuity notes.
    exclude:['**/source/','**/incoming/','**/reference/','**/art/','**/prototype/','**/*.pdf','stories/*/images/','**/*-PROMPTS.json',
      'stories/*/ARTWORK.json','stories/*/CHARACTERS.json','ASSET-OPTIMIZATION.md'],
    // Website-owned files: made or changed for the website only. The copy never overwrites or removes them.
    // js/descriptions.js: the web copy reads descriptions through the parent page's offline cache.
    // DEVELOPMENT.md and tests/: kept in the local copy only; the repo's .gitignore leaves them out.
    keep:['README.md','DEVELOPMENT.md','LICENSE','CREDITS.md','.gitignore','.nojekyll','tests/','js/descriptions.js'],
    cacheTag:true,                           // ?v=<date> on the game's own scripts and styles in index.html
  },
  'bens-food-court':{
    source:'BENSFOODCOURT',
    publish:['index.html','css/','js/','packs/'],
    // LICENSE.md: the Ben's Food Court Community License, the same in the PC copy and the repo.
    // .github/: the Pages workflow, in the repo only.
    keep:['README.md','LICENSE.md','.gitignore','.nojekyll','.github/'],
    cacheTag:false,
  },
  'a-maze-in-stories':{
    source:'NARBEAMAZEINSTORIES',
    // README.md, LICENSE.md (its community license) and CREDITS.md come from the PC copy, which is the same.
    publish:['index.html','css/','js/','data/','assets/','vendor/','README.md','LICENSE.md','CREDITS.md'],
    keep:['.gitignore','.nojekyll','.github/'],
    cacheTag:false,
  },
  'color-splash':{
    source:'NARBECOLORSPLASH',
    // art-source/: line art, area labels and art jobs that build library/; tools/: the Node build and review
    // scripts that read them; tests/: Node and jsdom tests run on the PC. The game loads none of them.
    exclude:['art-source/','tools/','tests/'],
    keep:['README.md','LICENSE','.gitignore','.nojekyll'],
    cacheTag:true,
  },
};
module.exports={GAMES,BIG_GAMES:Object.keys(GAMES)};
