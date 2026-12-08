const test = require('node:test');
const assert = require('node:assert/strict');
const { createDepartureSender, createDepartureReceiver } = require('../lib/departRelay.ts');

function setup({ prepared = true, trip = 'trip-1' } = {}) {
  let now = 10000; const queue = []; const played = [];
  const player = { prepare: async () => prepared, voice: n => { played.push(['voice', n]); }, fx: (n,a) => { played.push(['fx',n,a]); }, ticks: (d,i) => { played.push(['ticks',d,i]); }, stop: () => played.push(['stop']) };
  const sender = createDepartureSender({ trip: () => trip, now: () => now, session: () => 'unique-session-123', send: (ev,p) => { queue.push(['phone', ev, p]); return true; } });
  const receiver = createDepartureReceiver({ trip: () => trip, now: () => now, ready: () => true, player, send: (ev,p) => { queue.push(['ipad',ev,p]); return true; } });
  async function flush() { while (queue.length) { const [to,ev,p]=queue.shift(); if(to === 'phone') { await receiver.receive(ev,p); await new Promise(resolve => setImmediate(resolve)); } else sender.receive(ev,p); } }
  return { sender, receiver, queue, played, flush, advance: ms => { now+=ms; } };
}

test('requires readiness acknowledgement and sends compact ordered cues', async () => {
 const h=setup(); const ready=h.sender.prepare(); await h.flush(); assert.equal(await ready,true);
 h.sender.cue({kind:'fx',name:'lift',args:[1]}); h.sender.cue({kind:'ticks',durationMs:1000,intervalMs:200}); await h.flush();
 assert.deepEqual(h.played,[['fx','lift',[1]],['ticks',1000,200]]);
});
test('rejected readiness does not suppress local playback',async()=>{
 const h=setup({prepared:false}); const ready=h.sender.prepare(); await h.flush(); assert.equal(await ready,false); assert.equal(h.sender.cue({kind:'voice',name:'d1'}),false);
});
test('ignores stale, wrong-trip, duplicate and wrong-session messages',async()=>{
 const h=setup(); const ready=h.sender.prepare(); await h.flush(); assert.equal(await ready,true);
 h.sender.cue({kind:'voice',name:'d1'}); const [target,ev,p]=h.queue.shift();
 await h.receiver.receive(ev,{...p,t:'wrong'}); await h.receiver.receive(ev,{...p,s:'wrong'}); await h.receiver.receive(ev,{...p,at:p.at-9000});
 await h.receiver.receive(ev,p); await h.receiver.receive(ev,p);
 assert.deepEqual(h.played,[['voice','d1']]);
});
test('stopped session ignores later cues',async()=>{
 const h=setup(); const ready=h.sender.prepare(); await h.flush(); await ready;
 h.sender.cue({kind:'stop'}); await h.flush(); h.sender.cue({kind:'voice',name:'d1'}); await h.flush();
 assert.deepEqual(h.played,[['stop']]);
});

test('rejects replayed offers and an excessive cue burst', async () => {
 const h=setup(); const ready=h.sender.prepare(); const offer={...h.queue[0][2]}; await h.flush(); await ready;
 h.sender.cue({kind:'fx',name:'impact',args:[]}); await h.flush();
 await h.receiver.receive('dep',offer);
 for(let n=2;n<80;n++) await h.receiver.receive('dep',{...offer,n,kind:'fx',name:'impact',args:[]});
 assert.equal(h.played.filter(x=>x[0]==='stop').length,0);
 assert.ok(h.played.filter(x=>x[0]==='fx').length<=25);
});

test('when the realtime connection drops, cue fails and local playback may resume', async () => {
 let connected=true; const queue=[];
 const sender=createDepartureSender({trip:()=> 'trip-1',now:()=>10000,session:()=> 'unique-session-123',send:(e,p)=>{if(!connected)return false;queue.push([e,p]);return true;}});
 const ready=sender.prepare(); const offer=queue[0][1]; sender.receive('dep-ready',{t:offer.t,s:offer.s,at:10000,ready:true}); assert.equal(await ready,true);
 connected=false; assert.equal(sender.cue({kind:'fx',name:'impact'}),false);
 assert.equal(sender.cue({kind:'voice',name:'d1'}),false);
});
test('stops routing after an unacknowledged cue',async()=>{
 const h=setup(); const ready=h.sender.prepare(); await h.flush(); assert.equal(await ready,true);
 assert.equal(h.sender.cue({kind:'fx',name:'impact',args:[]}),true);
 h.queue.length=0; h.advance(4500);
 assert.equal(h.sender.cue({kind:'voice',name:'d1'}),false);
});
test('stopping while the phone prepares prevents a late ready acknowledgement', async () => {
 let finish; const replies=[]; let stops=0;
 const r=createDepartureReceiver({trip:()=> 'trip',now:()=>10000,ready:()=>true,send:(e,p)=>{replies.push([e,p]);return true;},player:{prepare:()=>new Promise(resolve=>{finish=resolve}),stop:()=>stops++,voice(){},fx(){},ticks(){}}});
 const preparing=r.receive('dep',{t:'trip',s:'unique-session-123',n:1,at:10000,kind:'offer'});
 await r.receive('dep',{t:'trip',s:'unique-session-123',n:2,at:10000,kind:'stop'}); finish(true); await preparing;
 assert.equal(stops,1); assert.deepEqual(replies,[]);
});
test('failed preparation cleans up its player',async()=>{
 let stops=0;const r=createDepartureReceiver({trip:()=> 'trip',now:()=>10000,ready:()=>true,send:()=>true,player:{prepare:async()=>false,stop:()=>stops++,voice(){},fx(){},ticks(){}}});
 await r.receive('dep',{t:'trip',s:'unique-session-123',n:1,at:10000,kind:'offer'}); await new Promise(resolve => setImmediate(resolve)); assert.equal(stops,1);
});
test('stop is not blocked by a stalled voice decode',async()=>{
 let finish; const replies=[]; let stops=0;
 const r=createDepartureReceiver({trip:()=> 'trip',now:()=>10000,ready:()=>true,send:(e,p)=>{replies.push([e,p]);return true},player:{prepare:async()=>true,stop:()=>stops++,voice:()=>new Promise(resolve=>{finish=resolve}),fx(){},ticks(){}}});
 await r.receive('dep',{t:'trip',s:'unique-session-123',n:1,at:10000,kind:'offer'}); await new Promise(resolve => setImmediate(resolve));
 const voice=r.receive('dep',{t:'trip',s:'unique-session-123',n:2,at:10000,kind:'voice',name:'d1'});
 let completed=false;void voice.then(()=>{completed=true});await Promise.resolve();
 assert.equal(completed,true,'message processing should not wait for a stalled decode');
 await r.receive('dep',{t:'trip',s:'unique-session-123',n:3,at:10000,kind:'stop'});assert.equal(stops,1);
 finish(true);await Promise.resolve();await Promise.resolve();assert.equal(replies.filter(x=>x[1].n===2).length,0);
});
test('the signed offer selects only supported audio scenes',async()=>{
 const offers=[];const a=createDepartureSender({trip:()=> 'trip',now:()=>10000,session:()=> 'unique-session-123',send:(e,p)=>{offers.push(p);return true}});
 const pending=a.prepare('satlink2');assert.equal(offers[0].scene,'satlink2');a.receive('dep-ready',{t:'trip',s:'unique-session-123',at:10000,ready:true});assert.equal(await pending,true);
 let scene=null;const b=createDepartureReceiver({trip:()=> 'trip',now:()=>10000,ready:()=>true,send:()=>true,player:{prepare:async v=>{scene=v;return true},stop(){},voice(){},fx(){},ticks(){}}});
 await b.receive('dep',{...offers[0],scene:'unknown'});await new Promise(resolve=>setImmediate(resolve));assert.equal(scene,null);
 await b.receive('dep',offers[0]);await new Promise(resolve=>setImmediate(resolve));assert.equal(scene,'satlink2');b.stop();
});
