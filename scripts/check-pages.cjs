// Check every link in the built website. Exact filename case matters: GitHub Pages runs on a case-sensitive filesystem.
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../dist'),files=[];
function walk(dir){for(const e of fs.readdirSync(dir,{withFileTypes:true})){const p=path.join(dir,e.name);if(e.isDirectory())walk(p);else files.push(path.relative(root,p).replaceAll('\\','/'));}}
walk(root);const names=new Set(files),issues=[],external=new Set();let checked=0;
// The other GitHub Pages sites on narbehouse.github.io: Benny's Hub and each game's own repo. Links into them are
// checked in those repos, not here. Add a new game repo here before the website links to it.
const OTHER_SITES=['a-maze-in-stories','animal-friends','benny-says','bennys-ballista','bennys-baseball','bennys-basketball','bennys-battle-boats','bennys-bowling','bennys-bug-blaster','bennys-chess','bennys-checkers','bennys-connect-four','bennys-dice','bennys-fish-mystery','bennys-football','bennys-matchy-match','bennys-museum-of-discovery','bennys-p3gl','bennys-race-tracks','bennys-show-n-sound','bennys-sphere-splash','bennys-tic-tac-toe','bennys-word-jumble','bennyshub','bens-food-court','build-n-bash','build-n-ride','chasing-rainbows','color-splash','elouises-word-search','glow-pop','magic-button','mini-golf','narbe-holiday-lights-tour','narbe-loops','narbe-racer','pet-pals','robot-baseball','robot-football','robot-pickleball','space-explorer','switch-songs','switch-stories','trivia-master','winter-builder'];
function check(from,value){
  value=value.replaceAll('&amp;','&').trim();
  if(!value||/^(?:[a-z]+:|\/\/|#|\{)/i.test(value)||value.includes('${'))return;
  let target;try{target=decodeURIComponent(new URL(value,'https://narbehouse.github.io/'+from).pathname).slice(1);}catch{return;}
  if(!target||target.endsWith('/'))target+='index.html';
  if(OTHER_SITES.some(name=>target.startsWith(name+'/'))){external.add('/'+target);return;}
  checked++;
  if(!names.has(target))issues.push({from,target});
}
for(const file of files){
  if(!/\.(html|css)$/.test(file))continue;
  const text=fs.readFileSync(path.join(root,file),'utf8').replace(/<!--[\s\S]*?-->/g,'');
  if(file.endsWith('.html'))for(const match of text.matchAll(/\b(?:src|href|poster)\s*=\s*["']([^"']+)["']/gi))check(file,match[1]);
  if(file.endsWith('.css'))for(const match of text.matchAll(/url\(\s*["']?([^'"\)]+)["']?\s*\)/gi))check(file,match[1]);
}
const report={checked,issues,external:[...external].sort()};fs.mkdirSync(path.resolve(__dirname,'../artifacts'),{recursive:true});
fs.writeFileSync(path.resolve(__dirname,'../artifacts/pages-links.json'),JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,2));if(issues.length)process.exitCode=1;
