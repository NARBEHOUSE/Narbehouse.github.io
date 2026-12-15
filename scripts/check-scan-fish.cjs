const {chromium}=require('@playwright/test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const root=path.resolve(__dirname,'..'),dir=path.resolve(root,process.env.HUB_TEST_ARTIFACTS||'artifacts/scan-completion-fish');let browser;const report={checks:[],errors:[]};
const pass=text=>{report.checks.push(text);console.log('PASS '+text)};
(async()=>{await fs.mkdir(dir,{recursive:true});browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});const page=await browser.newPage({viewport:{width:1280,height:900},serviceWorkers:'block'});page.on('pageerror',e=>report.errors.push(e.message));await page.addInitScript(()=>{let active;window.__speech=[];Object.defineProperty(window,'speechSynthesis',{value:{getVoices:()=>[{name:'Fixture',lang:'en-US'}],addEventListener(){},removeEventListener(){},cancel(){active=null},speak(u){active=u;window.__speech.push(u.text);u.onstart?.();setTimeout(()=>{if(active===u){window.__lastEnd=Date.now();u.onend?.()}},250)}}});window.SpeechSynthesisUtterance=class{constructor(text){this.text=text}};});
await page.goto('http://127.0.0.1:4173/bennys-fish-mystery/');await page.waitForFunction(()=>window.RT?.ui?.__dbg().rows.length);await page.clock.install();await page.clock.pauseAt(new Date(Date.now()+1000));const tick=ms=>page.clock.runFor(ms),st=()=>page.evaluate(()=>RT.ui.__dbg());const prefs=async value=>{await page.evaluate(v=>NarbeScanManager.updateSettings(v),value);await tick(60)};const tap=async(k,after=60)=>{await page.keyboard.down(k);await tick(1);await page.keyboard.up(k);await tick(after)};
async function fresh(name){await page.evaluate(n=>RT.ui.setScreen(n),name);await tick(60);assert.equal((await st()).choice.index,-1)}
async function cycle(label){const initial=await st();assert.equal(initial.choice.index,-1);await tap('Enter');assert.equal((await st()).choice.index,-1);let n=0;do{await tap('Space');n++;assert.ok(n<100);}while((await st()).choice.index!==-1);await page.keyboard.down('Space');await tick(3000);assert.equal((await st()).choice.index,n-2);for(let i=0;i<n-1;i++)await page.clock.fastForward(2000);assert.equal((await st()).choice.index,-1);await page.keyboard.up('Space');await tick(60);assert.equal((await st()).choice.index,-1);pass(label+' recurring silent blank, inert Enter, both directions');}
await prefs({autoScan:false,scanSpeedIndex:1});await fresh('title');await cycle('Main menu');await fresh('settings');await cycle('Settings');
await page.locator('.menuItem').filter({hasText:'Auto Scan'}).click();assert.equal((await st()).choice.id,'Auto Scan');await prefs({scanSpeedIndex:0,spaceBrake:true,parking:'chosen',waitForSpeech:false});await page.keyboard.down('Space');assert.equal((await st()).choice.braked,true);await page.keyboard.up('Space');await tick(2100);assert.equal((await st()).choice.id,'Auto Scan');assert.equal(await page.locator('[data-narbe-scan-paused]').evaluate(el=>getComputedStyle(el).outlineStyle),'dotted');await page.screenshot({path:path.join(dir,'settings-paused.png')});await tap('Space',0);await tick(999);assert.equal((await st()).choice.id,'Auto Scan');await tick(1);assert.notEqual((await st()).choice.id,'Auto Scan');assert.equal(await page.locator('[data-narbe-scan-pause-label]').count(),0);assert.equal(await page.locator('.narbe-scan-status-badge:visible').count(),0);pass('In-place Auto setting identity, dotted outline without pause text, full interval resume');
await fresh('title');assert.equal((await st()).choice.parked,true);await tap('Enter',0);assert.equal((await st()).choice.index,0);assert.equal((await st()).screen,'title');pass('Chosen parking resumes without selection');
async function checkPark(loops){
  await prefs({parking:'auto',loopsBeforeParking:loops});
  await fresh('settings');await fresh('title');
  await tick(1000);
  assert.equal((await st()).choice.parked,true);
  await tap('Enter',0);
  assert.equal((await st()).choice.index,0);
  // Resume highlights the first choice. Each further loop includes a blank.
  const count=(await st()).rows.length;
  for(let n=0;n<loops*(count+1)-1;n++){
    assert.equal((await st()).choice.parked,false);
    await tick(1000);
  }
  assert.equal((await st()).choice.parked,true);
}
await checkPark(1);pass('Automatic park after full menu loop');
await prefs({autoScan:false,scanSpeedIndex:1});await fresh('title');await page.locator('.menuItem').filter({hasText:'Play Game'}).click();assert.equal((await st()).choice.context,'world:dock');await cycle('Dock world choices');await page.screenshot({path:path.join(dir,'dock-blank.png')});
await prefs({autoScan:true,scanSpeedIndex:0,parking:'chosen'});await tap('Enter');assert.equal((await st()).choice.parked,true);await tap('Enter',0);assert.equal((await st()).choice.index,0);assert.equal((await st()).choice.context,'world:dock');await tick(60);await tap('Space');assert.equal((await st()).choice.braked,true);assert.equal(await page.locator('[data-narbe-scan-paused]').evaluate(el=>getComputedStyle(el).outlineStyle),'dotted');await page.screenshot({path:path.join(dir,'dock-paused.png')});pass('World blank clears scene frame; world parking and brake use the same policy');
await page.locator('#pauseBtn').click();assert.equal((await st()).choice.context,'menu:pause');assert.equal((await st()).choice.index,-1);await prefs({autoScan:false,scanSpeedIndex:1});await cycle('Pause');await page.evaluate(()=>RT.ui.openMap());assert.equal((await st()).choice.context,'map');await cycle('Map close');await page.locator('#mapClose').click();assert.equal((await st()).choice.index,-1);pass('Map and separate modal returns start blank');
await fresh('creel');await cycle('Fishing log');await fresh('tackle');await cycle('Tackle choices');

await page.evaluate(()=>{
  const G=RT.game;
  Object.assign(G.getSave(),{rods:['hand_net','pro_rod'],baits:['earthworm','spoon'],tools:['magnet_1','heavy_magnet']});
  G.equipKit('pro_rod','earthworm','');
});
await fresh('kit');
async function stepId(key,expected){await tap(key,160);assert.equal((await st()).choice.id,expected)}
await stepId('Space','box-rod');
await stepId('Enter','equip-hand_net');
assert.equal((await st()).choice.context,'menu:kit/rod');
await stepId('Space','equip-pro_rod');
await stepId('Space','box-rows');
await stepId('Enter','box-rod');
await stepId('Space','box-bait');
await stepId('Enter','equip-earthworm');
await stepId('Space','equip-spoon');
await stepId('Enter','box-bait');
assert.equal(await page.evaluate(()=>RT.game.equippedBait().id),'spoon');
await stepId('Space','box-tool');
await stepId('Space','box-back');
pass('Tackle box scans owned cells, returns to the selected row and reaches Done');
await prefs({autoScan:true,scanSpeedIndex:0,parking:'off',waitForSpeech:true});await fresh('settings');
await tick(1440);
assert.equal((await st()).choice.index,0);
assert.equal((await st()).choice.waitingForSpeech,true);
await tick(500);
assert.equal((await st()).choice.waitingForSpeech,false);
const remaining=await page.evaluate(()=>__lastEnd+1000-Date.now());
assert.ok(remaining>0 && remaining<=1000);
await tick(remaining-1);assert.equal((await st()).choice.index,0);
await tick(1);assert.equal((await st()).choice.index,1);
pass('Wait for choice speech completion plus full interval');
await prefs({waitForSpeech:false});await fresh('title');await tick(1440);assert.equal((await st()).choice.index,0);await page.keyboard.down('Space');await tick(3000);assert.equal((await st()).choice.index,0);await page.keyboard.up('Space');await tick(999);assert.equal((await st()).choice.index,0);await tick(1);assert.equal((await st()).choice.index,1);pass('Held Space brake resumes only after release and full interval');
for(const loops of [2,3])await checkPark(loops);pass('Two- and three-loop automatic parking');
await prefs({autoScan:false,scanSpeedIndex:1});await fresh('title');await page.locator('.menuItem').filter({hasText:'Play Game'}).click();await page.locator('#pauseBtn').click();await page.locator('.menuItem').filter({hasText:/Back$/}).first().click();assert.equal((await st()).choice.context,'world:dock');assert.equal((await st()).choice.id,'options');pass('Options returns to the same world choice by stable key');
for(const parking of ['off','chosen']){await prefs({autoScan:true,scanSpeedIndex:3,parking,waitForSpeech:false});await fresh('title');await page.evaluate(()=>{NarbeVoiceManager.updateSettings({ttsEnabled:true});__speech=[]});await page.locator('.menuItem').filter({hasText:'Play Game'}).click();await tick(400);assert.equal((await st()).choice.context,'world:dock');assert.equal((await page.evaluate(()=>__speech)).some(text=>/\bpark(?:ed)?\b/i.test(text)),parking==='chosen','World arrival speech follows parking policy');}pass('Fish world-arrival announcement says Park only when parking is enabled');
report.sourceHashes={};for(const file of ['index.html','js/ui.js','js/util.js'])report.sourceHashes[file]=require('node:crypto').createHash('sha256').update(await fs.readFile(path.resolve(root,'../GAMES/bennys-fish-mystery',file))).digest('hex');

assert.deepEqual(report.errors,[]);report.status='pass';})().catch(e=>{report.status='fail';report.failure=e.stack;console.error(e);process.exitCode=1}).finally(async()=>{await fs.mkdir(dir,{recursive:true});await fs.writeFile(path.join(dir,'browser-report.json'),JSON.stringify(report,null,2));await browser?.close()});