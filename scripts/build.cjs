// Build the NARBE House website into dist/. Benny's Hub (https://narbehouse.github.io/bennyshub/) and every game
// (https://narbehouse.github.io/<repo>/) are their own GitHub Pages repos now, so this site publishes only its pages.
const fs=require('node:fs/promises'),path=require('node:path');
const root=path.resolve(__dirname,'..'),dest=path.join(root,'dist');
const publicRoots=['build-with-us','codex-physical-builds','crypto-statement','logos','videos','steviesmusic','index.html','ai-workflow.html','developer-guide.html','the-dream.html','LICENSE','switch-test'];
async function build(){
  const existing=await fs.lstat(dest).catch(()=>null);if(existing){if(existing.isSymbolicLink()||(await fs.realpath(dest))!==dest)throw Error('Refusing unsafe build destination');await fs.rm(dest,{recursive:true});}
  await fs.mkdir(dest);
  const {isPublicFile,bookUsFiles}=require('./public-files.cjs');
  for(const item of [...publicRoots,...bookUsFiles])await fs.cp(path.join(root,item),path.join(dest,item),{recursive:true,filter:source=>isPublicFile(root,source)});
  await require('./trinkey-public.cjs').publishTrinkey(root,dest);
  await fs.writeFile(path.join(dest,'.nojekyll'),'');
  console.log('Website pages copied to dist/. Benny\u2019s Hub and the games publish from their own repos.');
}
module.exports={publicRoots};
if(require.main===module)build().catch(e=>{console.error(e.message);process.exitCode=1;});
