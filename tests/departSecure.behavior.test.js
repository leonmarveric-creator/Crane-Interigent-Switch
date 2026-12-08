const test = require('node:test');
const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
const { createSecureChannel } = require('../lib/departSecure.js');

test('a long-running receiver can reply after the signing key rotates', async () => {
 let now = 9010000;
 const key = await webcrypto.subtle.importKey('raw', webcrypto.getRandomValues(new Uint8Array(32)), {name:'HMAC',hash:'SHA-256'}, false, ['sign','verify']);
 const packets = [], replies = [];
 const common = {crypto:webcrypto, now:()=>now, connected:()=>true, load:async slot=>({key,slot:slot ?? Math.floor(now/900000),now})};
 let receiver;
 receiver = createSecureChannel({...common,send:(e,p)=>{replies.push([e,p]);return true},receive:()=>{assert.equal(receiver.send('dep-ready',{t:'trip'}),true)}});
 await receiver.prepare();
 now = 10801000;
 const sender = createSecureChannel({...common,send:(e,p)=>{packets.push([e,p]);return true},receive:()=>{}});
 await sender.prepare();
 sender.send('dep',{t:'trip'}); await sender.drain();
 await receiver.receive(...packets[0]); await receiver.drain();
 assert.equal(replies.length,1);
});

test('authenticated cues preserve ordering and tampered or replayed signatures cannot execute', async () => {
 const sent=[]; const received=[]; const raw=webcrypto.getRandomValues(new Uint8Array(32));
 const key=await webcrypto.subtle.importKey('raw',raw,{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
 const options={crypto:webcrypto,load:async()=>({key,slot:10,now:9010000}),now:()=>9010000,connected:()=>true};
 const sender=createSecureChannel({...options,send:(e,p)=>{sent.push([e,p]);return true;},receive:()=>{}});
 const receiver=createSecureChannel({...options,send:()=>true,receive:(e,p)=>received.push([e,p])});
 await sender.prepare(); await receiver.prepare();
 assert.equal(sender.send('dep',{t:'trip',s:'session',n:1,at:10000,kind:'offer',scene:'depart'}),true);
 sender.send('dep',{t:'trip',s:'session',n:2,at:10000,kind:'fx',name:'impact'});
 await sender.drain(); assert.equal(sent.length,2);
 const altered=structuredClone(sent[0][1]); altered.body.scene='satlink2';
 await receiver.receive(...[sent[0][0],altered]);
 await Promise.all(sent.map(x=>receiver.receive(...x)));
 assert.deepEqual(received.map(x=>x[1].n),[1,2]);
 receiver.stop(); await receiver.receive(...sent[0]); assert.equal(received.length,2);
});

test('a failed key preparation never sends and does not claim readiness', async () => {
 const c=createSecureChannel({crypto:webcrypto,load:async()=>{throw Error('offline')},now:()=>0,connected:()=>true,send:()=>true,receive:()=>{}});
 assert.equal(await c.prepare(),false);
 assert.equal(c.send('dep',{t:'t'}),false);
});
test('the outgoing cryptographic queue is bounded if signing stalls',async()=>{
 let finish; const stalled={subtle:{sign:()=>new Promise(resolve=>{finish=resolve})}};
 const c=createSecureChannel({crypto:stalled,load:async()=>({key:{},slot:10,now:9010000}),now:()=>9010000,connected:()=>true,send:()=>true,receive:()=>{}});
 assert.equal(await c.prepare(),true);const results=[];for(let i=0;i<80;i++)results.push(c.send('dep',{t:'trip',n:i}));assert.ok(results.includes(false));
 c.stop();await Promise.resolve();if(finish)finish(new Uint8Array(32));await c.drain();
});
test('an authenticated stop passes through while the phone decodes a voice',async()=>{
 const { createDepartureReceiver } = require('../lib/departRelay.ts');
 let release; const received=[];const raw=webcrypto.getRandomValues(new Uint8Array(32));const key=await webcrypto.subtle.importKey('raw',raw,{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);const packets=[];
 const common={crypto:webcrypto,load:async()=>({key,slot:10,now:9010000}),now:()=>9010000,connected:()=>true};
 const sender=createSecureChannel({...common,send:(e,p)=>{packets.push([e,p]);return true;},receive:()=>{}});
 const relay=createDepartureReceiver({trip:()=> 'trip',now:()=>9010000,ready:()=>true,send:()=>true,player:{prepare:async()=>true,voice:()=>{received.push('voice');return new Promise(resolve=>{release=resolve})},stop:()=>received.push('stop'),fx(){},ticks(){}}});
 const receiver=createSecureChannel({...common,send:()=>true,receive:(e,p)=>relay.receive(e,p)});
 await sender.prepare();await receiver.prepare();
 for(const [n,kind] of [[1,'offer'],[2,'voice'],[3,'stop']])sender.send('dep',{kind,t:'trip',s:'unique-session',n,at:9010000,name:'d1'});await sender.drain();
 for(const packet of packets)await receiver.receive(...packet);
 assert.deepEqual(received,['voice','stop']);release(true);sender.stop();receiver.stop();
});
test('an authenticated stop cancels a preparation that is still decoding',async()=>{
 const { createDepartureReceiver } = require('../lib/departRelay.ts');let finish,stops=0,replies=0;
 const key=await webcrypto.subtle.importKey('raw',webcrypto.getRandomValues(new Uint8Array(32)),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);const packets=[];
 const common={crypto:webcrypto,load:async()=>({key,slot:10,now:9010000}),now:()=>9010000,connected:()=>true};
 const sender=createSecureChannel({...common,send:(e,p)=>{packets.push([e,p]);return true},receive:()=>{}});
 const relay=createDepartureReceiver({trip:()=> 'trip',now:()=>9010000,ready:()=>true,send:()=>{replies++;return true},player:{prepare:()=>new Promise(resolve=>{finish=resolve}),voice(){},stop(){stops++},fx(){},ticks(){}}});
 const receiver=createSecureChannel({...common,send:()=>true,receive:(e,p)=>relay.receive(e,p)});await sender.prepare();await receiver.prepare();
 for(const [n,kind] of [[1,'offer'],[2,'stop']])sender.send('dep',{kind,t:'trip',s:'unique-session',n,at:9010000});await sender.drain();
 const offering=receiver.receive(...packets[0]);await new Promise(r=>setTimeout(r,10));const stopping=receiver.receive(...packets[1]);await new Promise(r=>setTimeout(r,30));assert.equal(stops,1);
 finish(true);await Promise.all([offering,stopping]);assert.equal(replies,0);sender.stop();receiver.stop();
});

test('voice cancel events must be signed and cannot be tampered with', async () => {
 const key=await webcrypto.subtle.importKey('raw',webcrypto.getRandomValues(new Uint8Array(32)),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
 const sent=[],received=[]; const opts={crypto:webcrypto,load:async()=>({key,slot:10,now:9010000}),now:()=>9010000,connected:()=>true};
 const sender=createSecureChannel({...opts,send:(e,p)=>{sent.push([e,p]);return true;},receive:()=>{}});
 const receiver=createSecureChannel({...opts,send:()=>true,receive:(event,body)=>received.push(body.n)});
 await sender.prepare(); await receiver.prepare(); sender.send('voice-cancel',{t:'trip',n:9010000,at:9010000}); await sender.drain();
 const forged=structuredClone(sent[0][1]); forged.body.n++; await receiver.receive('voice-cancel',forged); assert.deepEqual(received,[]);
 await receiver.receive(...sent[0]); assert.deepEqual(received,[9010000]);
 sender.stop(); receiver.stop();
});
