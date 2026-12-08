const test = require('node:test');
const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
const { createSecureChannel } = require('../lib/departSecure.js');
const { createDepartureSender, createDepartureReceiver } = require('../lib/departRelay.ts');

test('two devices with different clocks securely route only a prepared trip and stop cleanly', async () => {
 const key=await webcrypto.subtle.importKey('raw',webcrypto.getRandomValues(new Uint8Array(32)),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
 const now=9010000; let aClock=now-180000, bClock=now+240000; let connected=true; let seen=[];
 const aPackets=[], bPackets=[]; let aSecure,bSecure,receiver;
 const sender=createDepartureSender({trip:()=> 'trip',now:()=>aSecure.now(),session:()=> 'unique-session-123',send:(e,p)=>aSecure.send(e,p)});
 const player={prepare:async()=>true,voice:async name=>{seen.push(['voice',name]);return true},fx:(name)=>{seen.push(['fx',name]);return true},ticks:()=>true,stop:()=>seen.push(['stop'])};
 receiver=createDepartureReceiver({trip:()=> 'trip',now:()=>bSecure.now(),ready:()=>true,player,send:(e,p)=>bSecure.send(e,p)});
 const common={crypto:webcrypto,load:async()=>({key,slot:10,now}),connected:()=>connected};
 aSecure=createSecureChannel({...common,now:()=>aClock,send:(e,p)=>{aPackets.push([e,p]);return true},receive:(e,p)=>sender.receive(e,p)});
 bSecure=createSecureChannel({...common,now:()=>bClock,send:(e,p)=>{bPackets.push([e,p]);return true},receive:(e,p)=>receiver.receive(e,p)});
 assert.equal(await aSecure.prepare(),true);assert.equal(await bSecure.prepare(),true);
 const ready=sender.prepare(); await aSecure.drain(); await bSecure.receive(...aPackets.shift()); await new Promise(r=>setTimeout(r,10)); await bSecure.drain(); await aSecure.receive(...bPackets.shift()); assert.equal(await ready,true);
 assert.equal(sender.cue({kind:'voice',name:'d1'}),true); await aSecure.drain(); await bSecure.receive(...aPackets.shift()); await new Promise(r=>setTimeout(r,10)); await bSecure.drain(); await aSecure.receive(...bPackets.shift());
 assert.deepEqual(seen,[['voice','d1']]);
 assert.equal(sender.cue({kind:'stop'}),true);await aSecure.drain();await bSecure.receive(...aPackets.shift());await new Promise(r=>setTimeout(r,10));assert.deepEqual(seen,[['voice','d1'],['stop']]);
 aSecure.stop(); bSecure.stop();
});
