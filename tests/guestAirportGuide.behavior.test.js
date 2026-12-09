const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.join(__dirname, '..');
const html = vm.runInNewContext(fs.readFileSync(path.join(root, 'lib/nfcPage.ts'), 'utf8').replace('export const NFC_HTML: string =', ''));
const guide = fs.readFileSync(path.join(root, 'public/airport/guide.html'), 'utf8');
const guideTransit = fs.readFileSync(path.join(root, 'public/cabin/transit/index.html'), 'utf8');
function extract(source, start, end, names) {
  const a = source.indexOf(start), b = source.indexOf(end, a);
  assert.ok(a >= 0 && b > a, `missing ${start}`);
  return vm.runInNewContext(source.slice(a, b) + `\n({${names}})`, { URLSearchParams });
}
test('guest card respects selected language and requires terminal selection when unknown', () => {
  const { guestGuideLinks } = extract(html, 'function guestGuideLinks(', '/* END GUEST GUIDE LINKS */', 'guestGuideLinks');
  const missing = guestGuideLinks({terminal:null,mode:null,pax:null}, 'zh');
  assert.equal(missing.length, 2);
  assert.match(missing[0], /d=t1/); assert.match(missing[1], /d=t2/);
  assert.match(missing[0], /l=zh-hans/);
  const known = guestGuideLinks({terminal:'t2',mode:'car',pax:3}, 'ko');
  assert.equal(known.length, 1); assert.match(known[0], /d=t2/);
  assert.match(known[0], /m=car/); assert.match(known[0], /n=3/);
  assert.ok(!known[0].includes('cab'));
});
test('guide accepts only validated guest fragment and preserves legacy language fragments', () => {
  const { guestGuideState } = extract(guide, 'function guestGuideState(', '/* END GUEST GUIDE STATE */', 'guestGuideState');
  const state = {l:'ja', m:'train', d:'t1', n:2};
  assert.deepEqual(JSON.parse(JSON.stringify(guestGuideState(state, 'guest&l=ko&m=car&d=t2&n=4'))), {l:'ko',m:'car',d:'t2',n:4});
  assert.deepEqual(JSON.parse(JSON.stringify(guestGuideState(state, 'guest&l=bogus&m=boat&d=t9&n=999'))), state);
  assert.deepEqual(JSON.parse(JSON.stringify(guestGuideState(state, 'en'))), {...state,l:'en'});
});
test('priority card updates language and disappears without an eligible reservation', () => {
  const a = html.indexOf('function guestGuideLinks('), b = html.indexOf('function renderAir(){', a);
  assert.ok(a >= 0 && b > a);
  const element = { innerHTML: '', visible: false, classList: { add() { element.visible = true }, remove() { element.visible = false } } };
  const context = { URLSearchParams, $: () => element, D: { airportGuide: {terminal:null, mode:'train', pax:2} }, L: 'ja' };
  vm.runInNewContext(html.slice(a,b) + '\nrenderGuestAirport()', context);
  assert.equal(element.visible, true); assert.match(element.innerHTML, /ターミナルを選んでください/);
  assert.match(element.innerHTML, /d=t1/); assert.match(element.innerHTML, /d=t2/);
  vm.runInNewContext('L="en";renderGuestAirport()', context);
  assert.match(element.innerHTML, /Choose your terminal/); assert.match(element.innerHTML, /l=en/);
  vm.runInNewContext('D.airportGuide=null;renderGuestAirport()', context);
  assert.equal(element.visible, false); assert.equal(element.innerHTML, '');
});
test('guest airport card links to the train guide with both station choices', () => {
  const a=html.indexOf('function guestGuideLinks('),b=html.indexOf('function renderAir(){',a);
  const element={innerHTML:'',classList:{add(){},remove(){}}};
  const context={URLSearchParams,$:()=>element,D:{airportGuide:{terminal:'t2',mode:'train',pax:2}},L:'en'};
  vm.runInNewContext(html.slice(a,b)+'\nrenderGuestAirport()',context);
  assert.match(element.innerHTML,/st=rinku/);assert.match(element.innerHTML,/st=hineno/);
  assert.match(element.innerHTML,/terminal=t2/);assert.match(element.innerHTML,/lang=en/);
});
test('train guide labels static estimates, allows station changes, and links official terminal 2 instructions', () => {
  assert.match(guideTransit, /data-station="rinku"/);
  assert.match(guideTransit, /data-station="hineno"/);
  assert.match(guideTransit, /https:\/\/www\.kansai-airport\.or\.jp\/access\/t2/);
  assert.match(guideTransit, /接続待ち時間/);
  assert.match(guideTransit, /7[〜–-]9/);
  assert.doesNotMatch(guideTransit, /<i>● LIVE<\/i>/);
});
test('selected train preserves absolute estimated arrival across midnight and after departure', () => {
  const { pinTransit, readPinnedTransit }=extract(guideTransit,'function pinTransit(', '/* END PINNED TRANSIT */','pinTransit,readPinnedTransit');
  const now=Date.parse('2026-12-10T14:58:00Z');
  const pin=pinTransit({dep:1441,arrival:1447,station:'rinku'},1438,now);
  assert.equal(pin.departAt,Date.parse('2026-12-10T15:01:00Z'));
  assert.equal(pin.arriveAt,Date.parse('2026-12-10T15:07:00Z'));
  assert.equal(readPinnedTransit(JSON.stringify(pin),pin.departAt+60000).arriveAt,pin.arriveAt);
  assert.equal(readPinnedTransit(JSON.stringify(pin),pin.arriveAt+86400001),null);
  assert.equal(readPinnedTransit('{bad',now),null);
});
