'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../../GAMES/bennys-fish-mystery');
// The game is a separate Pages checkout. A partial or broken checkout must
// fail here, but a CI checkout of the Hub alone has no game scripts to load.
const check=fs.existsSync(root)?test:test.skip;

function fixture({start=true}={}){
  const clips=[],timers=new Map(),spoken=[];
  let enabled=true,next=0;
  const voice={
    getSettings:()=>({ttsEnabled:enabled,rate:1,volume:1}),
    cancel(){},
    speak(text){
      spoken.push(text);
      return {started:Promise.resolve(enabled),finished:Promise.resolve({reason:enabled?'end':'disabled',started:enabled}),cancel(){}};
    }
  };
  class Clip extends EventTarget{
    constructor(){super();clips.push(this)}
    emit(type){this.dispatchEvent(new Event(type))}
    play(){this.paused=false;if(start)this.emit('playing');return Promise.resolve()}
    pause(){this.paused=true;this.emit('pause')}
    removeAttribute(key){delete this[key]}
    load(){}
  }
  class Request{
    open(){}
    send(){this.status=200;this.responseText=JSON.stringify({lines:{sample:'sample.mp3'}});this.onloadend()}
  }
  const context={
    window:{NarbeVoiceManager:voice,RT:{v2:{settings:{dialogue:1},voice:{}}}},
    document:{addEventListener(){}},Audio:Clip,XMLHttpRequest:Request,AbortController,console,
    setTimeout(fn,ms){timers.set(++next,{fn,ms});return next},clearTimeout(id){timers.delete(id)}
  };
  context.RT=context.window.RT;
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(root,'js/util.js'),'utf8'),context);
  return {speak:context.RT.util.speakChoice,clips,timers,spoken,setEnabled:value=>enabled=value};
}

check('Fish choice speech waits for its recorded clip normal end',async()=>{
  const f=fixture(), ticket=f.speak('A recorded label','sample');
  assert.equal(await ticket.started,true);
  assert.equal(f.clips[0].src,'audio/vo/sample.mp3');
  let settled=false;
  ticket.finished.then(()=>settled=true);
  await Promise.resolve();
  assert.equal(settled,false);
  f.clips[0].emit('ended');
  assert.equal((await ticket.finished).reason,'end');
  assert.equal(f.timers.size,0);
});

check('Fish recording that never starts falls back to a bounded voice-manager ticket',async()=>{
  const f=fixture({start:false}), ticket=f.speak('slow','sample');
  const timer=[...f.timers.values()][0];
  assert.equal(timer.ms,8000);
  timer.fn();
  assert.equal((await ticket.finished).reason,'end');
  assert.equal(f.clips[0].paused,true);
  assert.deepEqual(f.spoken,['slow']);
  assert.equal(f.timers.size,0);
});

check('Fish recorded label cancellation stops its own clip and permits reuse',async()=>{
  const f=fixture(), ticket=f.speak('sample','sample');
  ticket.cancel();
  assert.equal((await ticket.finished).reason,'cancelled');
  assert.equal(f.clips[0].paused,true);
  assert.equal(f.timers.size,0);
  const next=f.speak('next','sample');
  assert.equal(f.clips.length,1);
  assert.equal(await next.started,true);
  ticket.cancel();
  assert.equal(f.clips[0].paused,false);
  f.clips[0].emit('ended');
  assert.equal((await next.finished).reason,'end');
});

check('Fish choice recording failure and disabled TTS use voice-manager completion',async()=>{
  const f=fixture(), ticket=f.speak('sample','sample');
  f.clips[0].emit('error');
  assert.equal((await ticket.finished).reason,'end');
  assert.deepEqual(f.spoken,['sample']);
  f.setEnabled(false);
  assert.equal((await f.speak('quiet','sample').finished).reason,'disabled');
  assert.equal(f.clips.length,1);
});
