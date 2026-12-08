const test = require('node:test');
const assert = require('node:assert/strict');
const { createReadiness } = require('../lib/departReadiness.js');
test('a temporary failure is retried when the connection recovers without spamming', async () => {
 let now=10000, calls=0, online=false;
 const r=createReadiness(async()=>{calls++;return online},()=>now);
 assert.equal(await r(),false); online=true;
 assert.equal(await r(),false); assert.equal(calls,1);
 now+=5000; assert.equal(await r(),true);assert.equal(await r(),true); assert.equal(calls,2);
});
test('simultaneous attempts share a single preparation',async()=>{
 let done,calls=0; const r=createReadiness(()=>{calls++;return new Promise(resolve=>{done=resolve})},()=>10000);
 const a=r(),b=r(); await Promise.resolve();done(true);assert.equal(await a,true);assert.equal(await b,true);assert.equal(calls,1);
});
