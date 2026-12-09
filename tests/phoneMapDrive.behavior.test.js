const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { stripTypeScriptTypes } = require('node:module');
function setup() {
  const source = fs.readFileSync('components/cabin/cabinDrive.ts','utf8');
  const js = stripTypeScriptTypes(source, {mode:'strip'}).replace(/^import .*;\s*$/gm,'').replace(/export /g,'');
  const elements = new Map(); const created=[]; let handler;
  const element = tag => ({tag,style:{},children:[],textContent:'',innerHTML:'',classList:{add(){},remove(){},toggle(){}},setAttribute(){},appendChild(el){this.children.push(el)},remove(){this.removed=true},querySelector(sel){if(!elements.has(sel))elements.set(sel,element(sel));return elements.get(sel)}});
  const host=element('host'); const hostClasses = new Set();
  host.classList={add:k=>hostClasses.add(k),remove:k=>hostClasses.delete(k),contains:k=>hostClasses.has(k)};
  const window={__CAB_LITE:true,addEventListener(){},removeEventListener(){},setInterval(fn){handler=fn;return 1}};
  const document={createElement(tag){created.push(tag);return element(tag)}};
  const data={eta:25,remKm:9.4,kmh:62,arrived:false,sub:null,lyr:{a:'one',b:'two'},song:{t:'Song',a:'Singer'},qr:null,frac:.2};
  const ctx={window,document,Date,clearInterval(){},requestAnimationFrame:fn=>fn(),fxLogStart(){},fxLogEnd(){},freeFrame(){},setTimeout,Math};
  vm.createContext(ctx);vm.runInContext(js+'\nthis.createDrive=createDrive;',ctx);
  let layouts=0;
  const drive=ctx.createDrive({host:()=>host,layout:()=>layouts++,canShow:()=>true,coverOk:()=>true,route:()=>({key:'t1',dir:'in'}),data:()=>data});
  return {drive,window,created,elements,data,hostClasses,layouts:()=>layouts,tick:()=>handler()};
}
test('phone driving uses the existing map without creating a WebGL iframe or pausing map updates',()=>{
 const x=setup();x.drive.start();assert.equal(x.created.includes('iframe'),false);assert.equal(x.window.__CAB_BG,false);assert.equal(x.drive.on(),true);
});
test('phone map leaves lyrics to the hologram and displays speech, distance, speed and QR data',()=>{
 const x=setup();x.drive.start();x.tick();
 assert.equal(x.elements.get('[data-drive="speed"]').textContent,'62');
 assert.equal(x.elements.get('[data-drive="distance"]').textContent,'9.4');
 assert.equal(x.elements.get('[data-drive="line"]').textContent,'');
 x.data.sub={t:'ASTREA speaks',s:''};x.tick();assert.equal(x.elements.get('[data-drive="line"]').textContent,'ASTREA speaks');
 x.data.qr={img:'data:image/png;base64,AA',k:'KEY',t:'Scan'};x.tick();assert.equal(x.elements.get('[data-drive="qr-img"]').src,'data:image/png;base64,AA');
});
test('map remains full size when an effect hides the HUD and resets after the trip',()=>{
 const x=setup();x.drive.start();assert.equal(x.hostClasses.has('phone-hud'),true);assert.equal(x.layouts(),1);x.drive.suspend();assert.equal(x.hostClasses.has('phone-map'),true);assert.equal(x.hostClasses.has('phone-hud'),false);
 x.drive.stop();assert.equal(x.hostClasses.has('phone-map'),false);assert.equal(x.layouts(),2);
});
