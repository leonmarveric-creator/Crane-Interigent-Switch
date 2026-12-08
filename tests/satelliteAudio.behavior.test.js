const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html=fs.readFileSync('public/cabin/air/satlink2.html','utf8');
test('stopping the satellite scene while voice decoding prevents further loading',async()=>{
 const loader=html.match(/async function loadVO\(\)\{[^\n]+/)[0];let done,decodes=0;
 const context=vm.createContext({audioStopped:false,VO:{v1:{b:'AA=='},v2:{b:'AA=='}},VB:{},Uint8Array,atob,AC:{decodeAudioData:()=>{decodes++;return new Promise(resolve=>{done=resolve})}}});
 vm.runInContext(loader+'\nthis.load=loadVO',context);const loading=context.load();assert.equal(decodes,1);context.audioStopped=true;done({duration:1});await loading;assert.equal(decodes,1);assert.deepEqual(Object.keys(context.VB),[]);
});
