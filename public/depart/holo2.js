/* 旅立ちモード: パネルを開くときの解析の演出 (3D ホログラム・three.js r128)。public/depart/index.html が使う
   DepHolo.run({id:"tr"|"way"|"fl", k:"rinku"|"kix", l:"ja"|..., an:{t,l:{ja..},log:()=>[[txt,ok,on]...]}, d:{...吹き出しの文字}, sfx}) */
(()=>{
"use strict";
const $=id=>document.getElementById(id);
const esc=s=>String(s==null?"":s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
let K="rinku",L="ja",D={},SFX={play(){}},MIN=0;
{const st=document.createElement("style");st.textContent="/* ===== \u89e3\u6790\u306e\u6f14\u51fa (\u30d1\u30cd\u30eb\u3092\u958b\u3044\u305f\u3068\u304d): 3D \u30db\u30ed\u30b0\u30e9\u30e0 ===== */\n.body{position:relative}\n#an{position:absolute;inset:0;z-index:5;display:none;flex-direction:column;align-items:center;justify-content:center;gap:8px;cursor:pointer;overflow:hidden}\n.anl #an{display:flex}\n.anl .body>*:not(#an){visibility:hidden}\n#an .hdr{text-align:center;transition:opacity .25s}\n#an h3{margin:0;font:900 15px Orbitron,sans-serif;letter-spacing:.24em;color:var(--cy);text-shadow:0 0 10px rgba(127,246,255,.7),1.5px 0 rgba(255,60,120,.35),-1.5px 0 rgba(60,200,255,.4)}\n#an .ja{font-size:14px;color:var(--mut);margin-top:4px}\n#an .stg{position:relative;width:100%;max-width:420px;height:min(48vh,330px)}\n#an canvas{position:absolute;inset:0;width:100%;height:100%}\n#an .scl{position:absolute;inset:0;pointer-events:none;background:repeating-linear-gradient(0deg,rgba(0,0,0,.22) 0 1px,transparent 1px 3px);mix-blend-mode:multiply}\n#an .scb{position:absolute;left:0;right:0;top:0;height:40px;pointer-events:none;background:linear-gradient(transparent,rgba(127,246,255,.10),transparent);animation:sb 1.8s linear infinite}\n@keyframes sb{from{transform:translateY(-40px)}to{transform:translateY(340px)}}\n#an svg.ld{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible}\n#an svg.ld line{stroke:rgba(127,246,255,.75);stroke-width:1}\n#an svg.ld circle{fill:none;stroke:var(--gd);stroke-width:1.5}\n#an .co{position:absolute;font:700 9px Orbitron,sans-serif;letter-spacing:.1em;color:var(--cy);padding:3px 6px;border:1px solid rgba(127,246,255,.6);background:rgba(2,10,22,.85);white-space:nowrap;opacity:0;transform:scale(1.5);transition:opacity .2s,transform .3s cubic-bezier(.2,1.4,.4,1)}\n#an .co b{color:var(--ok);font-weight:900}\n#an .co.on{opacity:1;transform:none}\n#an .ft{width:100%;max-width:340px;display:flex;align-items:center;gap:10px;transition:opacity .25s}\n#an .ft b{font:900 26px Orbitron,sans-serif;color:#fff;text-shadow:0 0 12px var(--cy);min-width:64px}\n#an .ft b small{font-size:12px;color:var(--cy)}\n#an .ft .bar{flex:1;height:3px;background:rgba(127,246,255,.15)}\n#an .ft .bar i{display:block;height:100%;width:0;background:linear-gradient(90deg,var(--cy2),var(--cy));box-shadow:0 0 10px var(--cy)}\n#an .log{width:100%;max-width:340px;height:62px;overflow:hidden;font:600 11px/1.6 \"SF Mono\",Menlo,monospace;color:#b9f6ff;display:flex;flex-direction:column;justify-content:flex-end;transition:opacity .25s}\n#an .log div{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;animation:ty .25s steps(18) both}\n#an .log div em{font-style:normal;float:right;color:var(--ok)}\n#an .log div.on{color:var(--ok);font-weight:800}\n@keyframes ty{from{clip-path:inset(0 100% 0 0)}to{clip-path:inset(0 0 0 0)}}\n#an .sk{font-size:11px;color:var(--mut);opacity:.7}\n/* \u89e3\u6790\u306e HUD: \u7167\u6e96\u30fb\u8a08\u6e2c\u5024\u30fb\u5b8c\u4e86\u306e\u5224\u5b9a */\n#an .ret{position:absolute;left:0;top:0;width:96px;height:96px;margin:-48px 0 0 -48px;pointer-events:none;opacity:0;transition:opacity .15s}\n#an .ret.on{opacity:1}\n#an .ret i{position:absolute;inset:0;border-radius:50%;border:1.5px solid var(--gd)}\n#an .ret .r1{border-style:dashed;animation:rot 1.6s linear infinite}\n#an .ret .r2{inset:14px;border-color:rgba(127,246,255,.9);border-left-color:transparent;border-right-color:transparent;animation:rot .9s linear infinite reverse}\n#an .ret .r3{inset:-8px;border:0;background:conic-gradient(var(--gd) 0 6deg,transparent 6deg 84deg,var(--gd) 84deg 96deg,transparent 96deg 174deg,var(--gd) 174deg 186deg,transparent 186deg 264deg,var(--gd) 264deg 276deg,transparent 276deg);-webkit-mask:radial-gradient(circle,transparent 62%,#000 63%,#000 70%,transparent 71%);mask:radial-gradient(circle,transparent 62%,#000 63%,#000 70%,transparent 71%)}\n#an .ret.lk .r3{animation:lkr .35s cubic-bezier(.2,1.4,.4,1)}\n@keyframes lkr{from{transform:scale(2.2) rotate(90deg);opacity:0}}\n#an .ret b{position:absolute;left:50%;top:50%;width:6px;height:6px;margin:-3px;background:var(--gd);border-radius:50%;box-shadow:0 0 10px var(--gd)}\n#an .rl{position:absolute;left:96px;top:4px;min-width:150px;padding:5px 8px;border-left:2px solid var(--gd);background:linear-gradient(90deg,rgba(40,26,4,.92),rgba(2,10,22,.85));font:700 10px Orbitron,sans-serif;letter-spacing:.1em;color:#fff;white-space:nowrap}\n#an .ret.flip .rl{left:auto;right:96px;border-left:0;border-right:2px solid var(--gd);text-align:right;background:linear-gradient(270deg,rgba(40,26,4,.92),rgba(2,10,22,.85))}\n#an .rl em{display:block;font-style:normal;color:var(--gd);font-size:11px}\n#an .rl span{display:block;font:600 10px \"SF Mono\",Menlo,monospace;color:#bff;letter-spacing:0;margin-top:2px;white-space:pre}\n#an .tel{position:absolute;top:6px;bottom:6px;width:62px;font:600 8px/1.5 \"SF Mono\",Menlo,monospace;color:rgba(127,246,255,.55);overflow:hidden;pointer-events:none}\n#an .tel.L{left:4px}#an .tel.R{right:4px;text-align:right}\n#an .tel i{display:block;height:3px;margin:5px 0;background:linear-gradient(90deg,var(--cy2),var(--cy));box-shadow:0 0 6px var(--cy);transition:width .12s}\n#an .tel.R i{margin-left:auto}\n#an .md{position:absolute;left:50%;bottom:4px;transform:translateX(-50%);font:700 8px Orbitron,sans-serif;letter-spacing:.24em;color:rgba(127,246,255,.7);white-space:nowrap}\n#an .md b{color:var(--gd)}\n#an .cmp{position:absolute;left:50%;top:44%;transform:translate(-50%,-50%) scale(2.4);opacity:0;padding:8px 16px;border:2px solid var(--ok);background:rgba(0,30,20,.75);font:900 15px Orbitron,sans-serif;letter-spacing:.2em;color:var(--ok);text-align:center;white-space:nowrap;box-shadow:0 0 30px rgba(77,255,176,.35);pointer-events:none}\n#an .cmp small{display:block;font-size:10px;letter-spacing:.3em;color:#dfffee;margin-top:3px}\n#an .cmp.on{animation:stp .45s cubic-bezier(.2,1.3,.4,1) forwards}\n@keyframes stp{to{transform:translate(-50%,-50%) scale(1);opacity:1}}\n#an .flash{position:absolute;inset:0;background:radial-gradient(circle,rgba(127,246,255,.35),transparent 60%);opacity:0;pointer-events:none}\n#an .flash.on{animation:fls .4s}\n@keyframes fls{0%{opacity:1}100%{opacity:0}}\n.out #an .ret,.out #an .tel,.out #an .md,.out #an .cmp,\n.out #an .hdr,.out #an .ft,.out #an .log,.out #an .sk,.out #an .co,.out #an svg.ld{opacity:0}\n/* \u7d50\u679c\u304c\u300c\u30ed\u30c3\u30af\u300d\u3055\u308c\u3066\u51fa\u3066\u304f\u308b */\n.rv{animation:rv .55s cubic-bezier(.2,.8,.2,1) both}\n@keyframes rv{0%{opacity:0;transform:translateX(-14px);filter:brightness(3)}50%{opacity:1;filter:brightness(1.8)}100%{transform:none;filter:none}}\n.rv::before{animation:lk .55s both}\n@keyframes lk{0%{transform:scale(1.8);opacity:0}100%{transform:none;opacity:1}}\n\n";document.head.appendChild(st)}
const V=(x,y,z)=>new THREE.Vector3(x,y,z);
function polyl(pts,close){const a=[];for(let i=0;i<pts.length-(close?0:1);i++){const p=pts[i],q=pts[(i+1)%pts.length];a.push(p,q)}return a}
function circ(c,r,ax,n=28){const a=[];for(let i=0;i<n;i++){const t=i/n*Math.PI*2;a.push(ax==="x"?V(c.x,c.y+Math.cos(t)*r,c.z+Math.sin(t)*r):ax==="y"?V(c.x+Math.cos(t)*r,c.y,c.z+Math.sin(t)*r):V(c.x+Math.cos(t)*r,c.y+Math.sin(t)*r,c.z))}return polyl(a,1)}
function box(x0,x1,y0,y1,z0,z1){const P=[[x0,y0,z0],[x1,y0,z0],[x1,y1,z0],[x0,y1,z0],[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]].map(p=>V(...p));const E=[[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]];return E.flatMap(([a,b])=>[P[a],P[b]])}
/* ===== 3D ホログラム (面は透けるガラス + 輪郭の光る線 + 少しの光点。下から組み上がり、ゆっくり回る) ===== */
function rngf(seed){let a=seed>>>0;return()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
/* 形を作る道具: 断面を並べた面 (loft)・線・光点 */
function Kit(tf){const K={geos:[],L:[],D:[]};const T=p=>tf(p[0],p[1],p[2]);
 K.loft=(R,capS,capE,wire=[1,4])=>{const n=R[0].length,pos=[],idx=[];R.forEach(r=>r.forEach(p=>{const v=T(p);pos.push(v.x,v.y,v.z)}));
  for(let i=0;i<R.length-1;i++)for(let k=0;k<n;k++){const a=i*n+k,b=i*n+(k+1)%n,c=(i+1)*n+k,d=(i+1)*n+(k+1)%n;idx.push(a,c,b,b,c,d)}
  const cap=(r,base)=>{const c=r.reduce((s,p)=>[s[0]+p[0]/n,s[1]+p[1]/n,s[2]+p[2]/n],[0,0,0]),v=T(c),ci=pos.length/3;pos.push(v.x,v.y,v.z);for(let k=0;k<n;k++)idx.push(base+k,base+(k+1)%n,ci)};
  if(capE)cap(R[R.length-1],(R.length-1)*n);if(capS)cap(R[0],0);
  const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));g.setIndex(idx);g.computeVertexNormals();K.geos.push(g);
  R.forEach((r,i)=>{if(i%wire[0]===0||i===R.length-1)for(let k=0;k<n;k++)K.line(r[k],r[(k+1)%n])});
  for(let k=0;k<n;k+=wire[1])for(let i=0;i<R.length-1;i++)K.line(R[i][k],R[i+1][k]);
  R.forEach((r,i)=>{if(i%2===0)for(let k=0;k<n;k+=wire[1]*2)K.dot(r[k])})};
 K.line=(a,b)=>{const p=T(a),q=T(b);K.L.push(p.x,p.y,p.z,q.x,q.y,q.z)};
 K.poly=(P,close)=>{for(let i=0;i<P.length-(close?0:1);i++)K.line(P[i],P[(i+1)%P.length])};
 K.dot=a=>{const p=T(a);K.D.push(p.x,p.y,p.z)};
 K.box=(cx,cz,w,d,y0,y1,ang=0,fill=true)=>{const c=Math.cos(ang),s=Math.sin(ang),q=(x,y,z)=>[cx+x*c-z*s,y,cz+x*s+z*c],x=w/2,z=d/2;
  const P=[q(-x,y0,-z),q(x,y0,-z),q(x,y0,z),q(-x,y0,z),q(-x,y1,-z),q(x,y1,-z),q(x,y1,z),q(-x,y1,z)];
  [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]].forEach(([a,b])=>K.line(P[a],P[b]));
  if(fill){const F=[[0,1,5,4],[1,2,6,5],[2,3,7,6],[3,0,4,7],[4,5,6,7]],pos=[];F.forEach(([a,b,cc,d])=>[a,b,cc,a,cc,d].forEach(i=>{const v=T(P[i]);pos.push(v.x,v.y,v.z)}));const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));g.computeVertexNormals();K.geos.push(g)}
  return P};
 return K}
const sEll=(x,y0,y1,w,ex,n=36)=>{const A=[],hh=(y1-y0)/2,yc=y0+hh;for(let k=0;k<n;k++){const a=k/n*Math.PI*2,c=Math.cos(a),s=Math.sin(a);A.push([x,yc+Math.sign(s)*Math.pow(Math.abs(s),ex)*hh,Math.sign(c)*Math.pow(Math.abs(c),ex)*w])}return A};
/* 飛行機 (双発のワイドボディ機) */
function PLANE(){const S=1/20,K=Kit((x,y,z)=>V(x*S,y*S+.9,z*S));
 const rad=x=>x>20?2.9*Math.sqrt(Math.max(.002,1-((x-20)/10.4)**2)):x<-17?2.9*Math.max(.06,1-Math.pow((-17-x)/13.5,1.6)):2.9,yc=x=>x<-17?((-17-x)/13)*1.7:0;
 const FX=[];for(let x=-30.3;x<=30.3;x+=1.15)FX.push(x);FX.push(30.38);
 K.loft(FX.map(x=>{const R=rad(x),A=[];for(let k=0;k<28;k++){const a=k/28*Math.PI*2;A.push([x,yc(x)+Math.cos(a)*R,Math.sin(a)*R])}return A}),1,1,[3,7]);
 for(let x=-14;x<18;x+=1.05)for(const sd of[1,-1])K.dot([x,.95,sd*Math.sqrt(2.9*2.9-.95*.95)]);// 窓の列
 K.poly([[25.4,.9,-1.2],[26.6,1.3,-.7],[26.6,1.3,.7],[25.4,.9,1.2]]);
 const foil=(xl,c,y,z,t,n=18)=>{const A=[];for(let k=0;k<n;k++){const a=k/n*Math.PI*2,u=.5-.5*Math.cos(a);A.push([xl-u*c,y+Math.sin(a)*t*c*(a<Math.PI?.6:.35)*(1-u*.4),z])}return A};
 for(const sd of[1,-1]){
  K.loft([0,.15,.3,.45,.6,.75,.9,1].map(s=>foil(3-s*15.5,9.6*(1-.7*s),-1.25+s*2.4,sd*(2.7+s*26.5),.11*(1-.35*s))),0,1,[1,6]);
  K.loft([0,.33,.66,1].map(s=>foil(-23.5-s*5.5,5.2*(1-.6*s),1.4+s*.9,sd*(1+s*8.6),.09)),0,1,[1,6]);
  const ER=[];for(let L=0;L<=1.001;L+=.125){const R=1.55*(1-.25*L*L),A=[];for(let k=0;k<20;k++){const a=k/20*Math.PI*2;A.push([2.6-L*6.6,-2.9+Math.cos(a)*R,sd*11.2+Math.sin(a)*R])}ER.push(A)}K.loft(ER,0,1,[2,5]);
  K.poly(ER[0],1)}
 K.loft([0,.33,.66,1].map(s=>{const c=7.5*(1-.6*s),xl=-21.5-s*7.2,y=2.6+s*8.8,A=[];for(let k=0;k<16;k++){const a=k/16*Math.PI*2,u=.5-.5*Math.cos(a);A.push([xl-u*c,y,Math.sin(a)*.5*(1-u*.5)])}return A}),0,1,[1,4]);
 return K}
/* 電車 (JR 西日本の通勤型 225 系がモデル) */
function TRAIN(){const S=1/7,K=Kit((x,y,z)=>V(x*S,y*S,z*S)),W=1.48,FX=8.7;
 const body=[];for(let x=-9.9;x<FX;x+=1.3)body.push(x);body.push(FX);
 K.loft(body.map(x=>sEll(x,.38,3.65,W,.3)),1,0,[1,9]);
 const NX=[FX,9.2,9.6,9.85,10.0],TOP=[3.65,3.6,3.45,3.25,3.08],WW=[W,1.47,1.44,1.4,1.36],BOT=[.38,.38,.42,.5,.56];
 K.loft(NX.map((x,k)=>sEll(x,BOT[k],TOP[k],WW[k],.3)),0,1,[1,3]);
 const b2=[];for(let x=-21.5;x<-10.6;x+=1.3)b2.push(x);b2.push(-10.6);K.loft(b2.map(x=>sEll(x,.38,3.65,W,.3)),1,1,[1,9]);
 const rect=(x0,x1,y0,y1,z)=>K.poly([[x0,y0,z],[x1,y0,z],[x1,y1,z],[x0,y1,z]],1);
 for(const sd of[1,-1]){const z=sd*(W+.01);
  for(const d of[-6.3,0,6.3]){rect(d-.65,d+.65,.45,3.35,z);K.line([d,.45,z],[d,3.35,z]);rect(d-.55,d-.08,1.9,2.9,z);rect(d+.08,d+.55,1.9,2.9,z)}
  for(const[a,b]of[[-9.4,-6.95],[-5.65,-.65],[.65,5.65],[6.95,FX-.4]]){for(let x=a;x<b-.3;x+=1.7)rect(x+.1,Math.min(b-.12,x+1.6),1.95,2.95,z)}
  for(let x=-21;x<-11;x+=3.2)rect(x+.3,x+2.8,1.95,2.95,z);
  K.line([-21.4,1.0,z],[FX,1.0,z])}
 K.poly([[10.0,2.0,-1.15],[10.0,2.0,1.15],[9.88,3.05,1.1],[9.88,3.05,-1.1]],1);// 前の大きな窓
 K.poly([[9.9,3.1,-.6],[9.9,3.1,.6],[9.85,3.25,.6],[9.85,3.25,-.6]],1);// 行き先表示
 for(const z of[-1,1]){const A=[];for(let k=0;k<12;k++){const a=k/12*6.283;A.push([10.02,1.05+Math.sin(a)*.18,z+Math.cos(a)*.18])}K.poly(A,1);for(let i=0;i<6;i++)K.dot([10.03,1.05,z])}
 K.poly([[10.0,.6,-1.3],[10.0,.6,1.3],[10.25,.08,1.3],[10.25,.08,-1.3]],1);
 for(const x of[-4,3.2,-17])K.box(x,0,2.8,1.7,3.65,4.0,0,false);
 for(const sg of[1,-1])K.poly([[-17,3.75,-.7],[-17+sg*1.7,4.6,0],[-17,5.3,0],[-17,3.75,.7]]);K.line([-17.8,5.3,0],[-16.2,5.3,0]);
 for(const bx of[-7.2,6.2,-19.6])for(const ax of[-1.05,1.05])for(const sd of[1,-1]){const A=[];for(let k=0;k<14;k++){const a=k/14*6.283;A.push([bx+ax+.43*Math.cos(a),.43+.43*Math.sin(a),sd*1.15])}K.poly(A,1)}
 for(const z of[-.72,.72])K.line([-22,0,z],[14,0,z]);for(let x=-22;x<14;x+=1.1)K.line([x,-.02,-1.3],[x,-.02,1.3]);
 return K}
/* りんくうタウン駅 5 番出口のまわり (空港ガイドと同じ配置: 単位 m) */
const RINKU={TY:18,
 BX:[[22,-15,150,52,0,22],[20,-20,104,32,22,120],[20,-20,76,26,120,240],[20,-20,58,22,240,256],[0,12,44,22,0,150],[-176,-8,50,46,0,62],[0,-73,140,46,16,28],[-30,-50,250,14,17,18.5]],
 PATH:[[-132,0,-14],[-143,0,-34],[-146,0,-40],[-146,18,-40],[-144,18,-50],[-100,18,-50],[-40,18,-50],[-10,18,-58],[0,18,-70]]};
/* 関空・第 1 ターミナルのまわり (国土地理院の建物・道路・線路) */
const CITY={"rinku": {"nb": 176, "b": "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", "nr": 308, "r": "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", "nl": 58, "l": "+v4X/5r+xv64/7j/pf+o/1IARAAlABgAJQAYALj/uP/yANgAUgBEAPIA1QBkAFIAZABSAFIARAC4/7j/5v4G/7z/u/+4/7j/qgF2ASgBCgEoAQoB3gDGAI0BXAEOAfAADgHwAN4AxAD6/hT/8v4M//L+DP/8/hb/+v4O/wL/Fv+q/7z/lv+o/1AAMQDS/8D/PwBEAML/0/8+/0T/NP8+/z7/SP80/0D/Pv9O/zT/Rv8+/1P/NP9K/4j/fv9+/3b/kv+U/4T/h/+W/53/hv+O/6n/u/+O/6L/5v4C/2r+mP7m/v7+fP6k/tL/wP+4/6j/wv/T/6r/vP/yANUAJQAYACUAGACn/6j/8gDaAKIAkACiAJAAfwBvAH8AbwCi/6j/8gDoAD8ARADyAMYAUAAxABn/Lv/8/hb/H/8v/wL/Fv80/0b/Gf8u/zT/Sv8Z/y7/NP8+/x//L/80/0D/H/8v/37/dv8+/0T/hP+H/z7/SP+G/47/Pv9O/47/ov8+/1P/zv+7/4j/fv++/7v/kv+U/7j/u/+W/53/VgEuAd4AwgCsAVwBdQE6AXUBOgFQARsBUAEbAd4AtADeANcARAEyAUQBMgF7AVYB3gDIAD8BIAE="}, "t1": {"nb": 19, "b": "gv/Z/jAAFwCNAAcAAADq/xz/wgBYAI0AFAAAAMAAK/8jABEAjQAKAAAAuwAv/xYAEQCNAA4AAAAn/zf/wQBBAI0ADgAAAE7/Vv/ZAE4AhQAIAAAA0v6M/zAADwAzAAoAAABa/6H/xwBAAI0AEwAAAM7+AwCRAFgAjAAQAAAA2/4JAIQAPgCMABQAAACp/iEAkwBYAIwAFAAAADD+RwAvAA4AogAIAAAAgP5PAGkAJgARAAoAAAAe/2kAJAASAAAACgAAAP7+kgB3AB8AjQAQAAAA/v6SAHcAHwCNAAoAAADD/cEAFwAWADQACgAAAI393wBLACwAjgAPAAAAjf3fAEsALACOABEAAAA=", "nr": 202, "r": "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", "nl": 123, "l": "dv4/AEr+UwBK/lMAOv5ZADr+WQAR/mMAEf5jANL9aQDS/WkArv1lAK79ZQCP/WAAj/1gAK79ZQCu/WUA1f1pANX9aQAR/mMAEf5jACP+XwC4/g8Am/4jAJv+IwB2/j8AuP4lAJD+NwCQ/jcAdv4/AMb+BQC4/g8Axv4eALj+JQC4/g8Asv4TALj+JQCy/ikAYABo/hwA4v4cAOL+5P8d/+T/Hf+O/2f/jv9n/1j/j/9Y/4//9P7h//T+4f+4/g8AHADi/g4A/f4OAP3+8f8j//H/I/+5/1v/uf9b/wz/6/8M/+v/5/4JAOf+CQDM/hsAzP4bALj+JQC+AMn9ogD1/aIA9f1UAHz+GAFf/eQAmf3kAJn90ACx/dAAsf29AMr9vQDK/aoA5/2i/WEAj/1cAKT9ZQCO/WEAjv1hAKT9ZQCy/WMAov1hAKT9ZQC0/WkAtv1kALL9YwC0/WkAuv1pAM39ZQC2/WQAhP4zAFP+TABT/kwAOv5WADr+VgAY/mAAGP5gAPb9ZQD2/WUAzf1lANL9awD+/WkA/v1pACb+YgAm/mIAQP5ZAED+WQCI/jkAuP4TAIT+MwC4/hkAhP4zAIj+OQC4/iEAuP4mAIj+OQC6/WkA0v1rAMb+EwC4/hkAxv4LALj+EwDG/iAAuP4mALj+IQDG/hoAov1hAJr9XwCy/WMAov1hAKT9ZQC0/WkAtv1kALL9YwC0/WkAuv1pAM39ZQC2/WQAGv5fAPb9ZQD2/WUAzf1lANL9awD+/WkA/v1pABj+ZQAY/mUALv5fALr9aQDS/WsAuP4TALL+FwC4/hkAsv4dALL+JQC4/iEAuP4mALL+KQDW/z7/wv9R/8L/Uf+O/33/jv99//z+8v/8/vL/3/4FAN/+BQC4/hkANQCw/ggA8f4IAPH+8/8L//P/C//U/y3/1P8t/63/UP+t/1D/Wv+T/1r/k//j/vT/4/70/7j+EwA6ALD+KgDR/ioA0f4YAP/+GAD//gwAGv8MABr/AgAp/wIAKf/y/z7/8v8+/8T/Z//E/2f/CP///wj////v/g0A7/4NALj+JgC4/iEA5P4JAOT+CQD+/vb//v72/3L/mf9y/5n/2v9B/zUAsP4CAA3/AgAN//H/I//0/yX/AgAS/wIAEv8MAAP/DAAD/zoAsP7x/yP/1v8+/9r/Qf/x/yP/1v8+//T/Jf/a/0H/9P8l/14AaP41ALD+OgCw/mIAaP6+AMX9oADz/aAA8/1SAHz+WAB8/qQA9f2kAPX9vgDM/QABdf3MALP9zACz/aoA4/2qAOv9zwC1/c8Atf0DAXf9"}};
const dec16=(b64,n,k)=>{const s=atob(b64),u=new Uint8Array(s.length);for(let i=0;i<s.length;i++)u[i]=s.charCodeAt(i);return new Int16Array(u.buffer,0,n*k)};
const MODEL={
 tr(){const K=TRAIN(),S=1/7;return{K,mode:0,spin:.42,cam:[3.9,1.25,3.6,.0,.32,-.1],parts:[
   ["CAB UNIT",[8.5,0,-1.6],[10.3,3.8,1.6],"MODEL  JR-W 225\nFRONT  OK\nLIGHTS ON"],["BOGIE · FRONT",[4.8,-.1,-1.6],[7.7,1.0,1.6],"TYPE   WN-DRIVE\nWHEELS 4/4"],["DOORS × 3",[-7.1,.4,1.3],[7.1,3.5,1.6],"OPEN   LEFT\nWIDTH  1.3 m"],["PANTOGRAPH",[-19.2,3.6,-1.2],[-14.8,5.6,1.2],"POWER  1500 V DC\nCONTACT OK"]].map(([n,a,b,sp])=>({n,a:V(a[0]*S,a[1]*S,a[2]*S),b:V(b[0]*S,b[1]*S,b[2]*S),sp})),path:[V(-3.1,.62,0),V(1.5,.62,0)],
  co:[[D.tr0,V(1.0,.56,0)],[D.tr1,V(-.9,.38,.21)],[D.tr2,V(.9,0,.2)],[D.tr3,V(-2,.53,-.21)]]}},
 fl(){const K=PLANE(),S=1/20,q=(x,y,z)=>V(x*S,y*S+.9,z*S),P=[];for(let i=0;i<=40;i++){const t=i/40;P.push(V(-2.4+4.8*t,.25+Math.sin(t*Math.PI)*1.5,-1.4+.8*t))}
  return{K,mode:0,spin:.38,cam:[0,1.9,6.0,0,.55,0],parts:[
   ["COCKPIT",[21,-3,-3],[31,3.5,3],"FLIGHT "+D.fno+"\nCREW   ONBOARD"],["ENGINE · L",[-4.2,-4.6,9.5],[2.8,-1.2,13],"THRUST 74.2 kN\nN1     STANDBY"],["WING · L",[-13,-1.6,2.6],[3.4,1.4,29.5],"SPAN   58.0 m\nFLAPS  T/O"],["TAIL",[-31,-1,-9.8],[-20.5,12,9.8],"STATUS NOMINAL\nRUDDER OK"]].map(([n,a,b,sp])=>({n,a:q(...a),b:q(...b),sp})),path:P,showPath:1,
   co:[[D.fno+" <b>FOUND</b>",V(1.2,.95,0)],["KIX <b>"+D.term+"</b>",P[0]],[D.fat,P[40]],["CHECK-IN <b>"+D.fck+"</b>",V(-.3,.9,1.4)]]}},
 way(){if(K==="rinku"){const S=1/75,Y=.55,C=[-60,-40],tf=(x,y,z)=>V((x-C[0])*S,y*Y*S,(z-C[1])*S),Rk=RINKU,Kt=Kit(tf);
   Rk.BX.forEach(([x,z,w,d,y0,y1])=>{Kt.box(x,z,w,d,y0,y1);if(y1-y0>40)for(let y=y0+6;y<y1;y+=6)Kt.poly([[x-w/2,y,z-d/2],[x+w/2,y,z-d/2],[x+w/2,y,z+d/2],[x-w/2,y,z+d/2]],1)});
   {const A=[],B=[];for(let k=0;k<20;k++){const a=k/20*6.283;A.push([-146+Math.cos(a)*5,0,-40+Math.sin(a)*5]);B.push([-146+Math.cos(a)*5,26,-40+Math.sin(a)*5])}Kt.poly(A,1);Kt.poly(B,1);for(let k=0;k<20;k+=5)Kt.line(A[k],B[k])}
   for(const x of[-104,-138])Kt.line([x,0,-150],[x,0,60]);for(const z of[-108,-118])Kt.line([-260,28,z],[200,28,z]);for(const z of[-80,-66])Kt.line([-260,18,z],[200,18,z]);
   for(let x=-260;x<=200;x+=20)Kt.line([x,0,-150],[x,0,60]);for(let z=-150;z<=60;z+=20)Kt.line([-260,0,z],[200,0,z]);
   const P=Rk.PATH.map(q=>tf(q[0],q[1]+1.5,q[2]));const bx=(x,z,w,d,y0,y1)=>[tf(x-w/2,y0-1,z-d/2),tf(x+w/2,y1+1,z+d/2)];
   const PT=[["DROP-OFF · EXIT 5",[-132,-14,26,26,0,4],"STOP   CAR LANE\nSIDE   EXIT 5"],["ROUND ELEVATOR",[-146,-40,14,14,0,26],"FLOOR  1F → 2F\nTHEN   TURN LEFT"],["2F DECK",[-30,-50,250,14,17,18.5],"THEN   RIGHT 140 m\nCEILING BLUE WAVE"],["RINKU TOWN STN",[0,-73,140,46,16,28],"GATE   NANKAI · JR\nTICKET ¥370"]];
   return{K:Kt,mode:1,org:P[0],spin:.06,cam:[-3.4,3.3,-3.4,.2,.2,.2],parts:PT.map(([n,b,sp])=>{const[a,c]=bx(...b);return{n,a,b:c,sp}}),path:P,showPath:1,
    co:[["DROP-OFF <b>EXIT 5</b>",P[0]],["ELEVATOR <b>2F</b>",P[3]],["2F DECK <b>OK</b>",P[5]],["GATE <b>LOCKED</b>",P[8]]]}}
  // 関空 第 1 ターミナル (u = 滑走路に平行な向き, v = 滑走路側が +)。本館 (波打つ屋根) + 長さ約 1.7 km のウイング + 4 階の車寄せ + 駅とホテル
  const S=1/420,YY=1.7,tf=(u,y,v)=>V(u*S,y*YY*S,v*S),Kt=Kit(tf);
  const sec=(u,v0,v1,hy,n=14)=>{const A=[];for(let k=0;k<=n;k++){const w=k/n,v=v0+(v1-v0)*w;A.push([u,hy(w),v])}A.push([u,0,v1]);A.push([u,0,v0]);return A};
  const MU=[];for(let u=-150;u<=150.1;u+=25)MU.push(u);
  Kt.loft(MU.map(u=>sec(u,-62,62,w=>30+9*Math.sin(w*Math.PI*1.35)-4*w)),1,1,[1,2]);// 本館: 波の屋根
  const WU=[];for(let u=-828;u<=828.1;u+=46)WU.push(u);
  Kt.loft(WU.map(u=>{const k=1-Math.pow(u/880,2)*.55;return sec(u,62,104,w=>(9+13*Math.sin(w*Math.PI))*k,10)}),1,1,[1,3]);// ウイング: 両端ほど低い
  for(let u=-780;u<=780;u+=78){if(Math.abs(u)<170)continue;Kt.box(u,116,8,26,5,8,0,false);Kt.box(u,132,22,8,0,9,0,false)}// 搭乗橋
  Kt.box(0,-82,420,14,22.5,24.5);Kt.box(-235,-82,60,14,12,22.5,0,false);Kt.box(235,-82,60,14,12,22.5,0,false);// 4 階の車寄せ (高架の道路)
  Kt.box(-28,-173,110,48,0,18);Kt.box(-28,-118,22,96,8,12);Kt.box(95,-180,70,40,0,95);// 駅・連絡通路・ホテル
  for(let u=-900;u<=900;u+=60)Kt.line([u,0,150],[u,0,320]);for(let v=150;v<=320;v+=34)Kt.line([-900,0,v],[900,0,v]);// エプロン
  for(let u=-900;u<=900;u+=100)Kt.line([u,0,-260],[u,0,-130]);
  const R=[[40,26,-80],[30,26,-55],[-20,26,-15],[0,26,40]],P=R.map(q=>tf(...q)),bx=(u,v,w,d,y0,y1)=>[tf(u-w/2,y0,v-d/2),tf(u+w/2,y1,v+d/2)];
  const PT=[["4F CURB · DEPARTURES",[40,-80,60,18,20,30],"STOP   4F LANE\nSIDE   INTL DEP"],["DEPARTURE HALL",[0,-40,260,40,20,34],"FLOOR  4F\nGATES  INTL"],["CHECK-IN COUNTERS",[-20,-15,50,28,20,30],"ZONES  A–H\nFIND   YOUR FLIGHT"],["SECURITY",[0,40,90,26,18,30],"WAIT   ~15 min\nTHEN   IMMIGRATION"]];
  return{K:Kt,mode:1,org:P[0],spin:.05,cam:[-1.7,2.3,-2.7,.15,.05,.25],parts:PT.map(([n,b,sp])=>{const[a,c]=bx(...b);return{n,a,b:c,sp}}),path:P,showPath:1,co:[["4F <b>CURB</b>",P[0]],["DEPARTURES",P[1]],["CHECK-IN <b>A–H</b>",P[2]],["SECURITY",P[3]]]}}};
const GL="uniform float uT,uBy,uMode,uHS,uO;uniform vec3 uOrg,uH0,uH1;varying vec3 vP;float rev(){float r=uMode<.5?vP.y:length(vP.xz-uOrg.xz);return uBy-r;}float hil(){vec3 h=step(uH0,vP)*step(vP,uH1);return h.x*h.y*h.z;}float hly(){return(vP.y-uH0.y)/max(uH1.y-uH0.y,1e-4);}";
/* 投影機 (下から照らす光): レンズ・光の円すい (縁と筋が光る)・中心の芯・上る光の粒・レーザーの線・走査の輪・床の照り返し・点灯の閃光
 *   big (街・空港の地図): 円すいの代わりに、台のふちから立ち上る光の幕 */
function projector(base,big,RS,add){
 const T=THREE,G=new T.Group();base.add(G);const H=2.6,R0=.22,R1=2.0;
 const NZ="float hs(float n){return fract(sin(n)*43758.5453);}float ns(float x){float i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(hs(i),hs(i+1.),f);}";
 const volM=(k,col)=>new T.ShaderMaterial({transparent:true,blending:add,depthWrite:false,side:T.DoubleSide,uniforms:{u:{value:0},uT:{value:0},uC:{value:new T.Color(col)},uK:{value:k},uH:{value:big?.95:H}},
  vertexShader:"uniform float uH;varying float h,vA;varying vec3 vN,vV;void main(){h=clamp(position.y/uH,0.,1.);vA=atan(position.z,position.x)/6.2832+.5;vec4 w=modelMatrix*vec4(position,1.);vN=normalize(mat3(modelMatrix)*normal);vV=normalize(cameraPosition-w.xyz);gl_Position=projectionMatrix*viewMatrix*w;}",
  fragmentShader:NZ+"uniform float u,uT,uK;uniform vec3 uC;varying float h,vA;varying vec3 vN,vV;void main(){float ed=1.-abs(dot(normalize(vN),normalize(vV)));float ry=ns(vA*31.+uT*.7)*ns(vA*83.-uT*1.1);float st=pow(ns(vA*140.+floor(uT*9.)*.37),6.);float sc=fract(h*2.6-uT*.55);sc=smoothstep(0.,.03,sc)*smoothstep(.09,.03,sc);float fl=.9+.1*sin(uT*47.)*sin(uT*13.);float fall=pow(1.-h,"+(big?"1.2":"1.7")+");float a=(.06+pow(ed,2.6)*.8+ry*.22+st*.4+sc*.3)*fall*u*uK*fl;vec3 c=mix(vec3(1.),uC,smoothstep(0.,.28,h));gl_FragColor=vec4(c*a,a);}"});
 const parts=[];
 // 床の照り返し
 const gl=new T.Mesh(new T.PlaneGeometry(1,1).rotateX(-Math.PI/2),new T.ShaderMaterial({transparent:true,blending:add,depthWrite:false,uniforms:{u:{value:0},uT:{value:0}},
  vertexShader:"varying vec2 vU;void main(){vU=uv-.5;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
  fragmentShader:"uniform float u,uT;varying vec2 vU;void main(){float r=length(vU)*2.;float a=exp(-r*r*5.)*.55+exp(-r*r*60.)*.6;float ca=.5+.5*sin(r*40.-uT*4.);a+=smoothstep(1.,.2,r)*ca*.05;gl_FragColor=vec4(vec3(.35,.8,1.)*a*u,a*u);}"}));
 gl.scale.setScalar((big?6.4:5.2)*RS);gl.position.y=-.012;G.add(gl);parts.push(gl.material);
 // 光の円すい (外・芯) / 光の幕
 let cone=null,core=null,cur=null;
 if(!big){cone=new T.Mesh(new T.CylinderGeometry(R1,R0,H,96,24,true).translate(0,H/2,0),volM(1,0x7ff6ff));G.add(cone);parts.push(cone.material);
  core=new T.Mesh(new T.CylinderGeometry(.42,.07,H,48,12,true).translate(0,H/2,0),volM(1.6,0xbff9ff));G.add(core);parts.push(core.material)}
 else{cur=new T.Mesh(new T.CylinderGeometry(2.86*RS,2.86*RS,.95,160,8,true).translate(0,.475,0),volM(1.4,0x7ff6ff));G.add(cur);parts.push(cur.material)}
 // 上る光の粒 (位置はシェーダーで計算)
 const NP=big?420:300,pa=new Float32Array(NP*3),pp=new Float32Array(NP*3);for(let i=0;i<NP;i++){pa[i*3]=Math.random()*6.2832;pa[i*3+1]=big?.94+Math.random()*.08:Math.sqrt(Math.random());pa[i*3+2]=Math.random()}
 const pg=new T.BufferGeometry();pg.setAttribute("position",new T.BufferAttribute(pp,3));pg.setAttribute("aP",new T.BufferAttribute(pa,3));
 const dM=new T.ShaderMaterial({transparent:true,blending:add,depthWrite:false,uniforms:{u:{value:0},uT:{value:0},uPR:{value:Math.min(devicePixelRatio||1,2)}},
  vertexShader:"attribute vec3 aP;uniform float uT,uPR;varying float vH;void main(){float H="+(big?"1.1":H.toFixed(2))+";float y=fract(aP.z+uT*(.08+aP.z*.07))*H;vH=y/H;float r="+(big?(2.86*RS).toFixed(3)+"*aP.y":"("+R0.toFixed(3)+"+("+R1.toFixed(3)+"-"+R0.toFixed(3)+")*vH)*aP.y*.92")+";float a=aP.x+uT*.25;vec3 p=vec3(cos(a)*r,y,sin(a)*r);vec4 mv=modelViewMatrix*vec4(p,1.);gl_PointSize=(1.6+aP.z*2.2)*uPR*(4./-mv.z);gl_Position=projectionMatrix*mv;}",
  fragmentShader:"uniform float u;varying float vH;void main(){vec2 c=gl_PointCoord-.5;float d=dot(c,c);if(d>.25)discard;float a=(1.-d*4.)*(1.-vH)*smoothstep(0.,.08,vH)*u;gl_FragColor=vec4(vec3(.75,.97,1.)*a,a);}"});
 const dust=new T.Points(pg,dM);dust.frustumCulled=false;G.add(dust);parts.push(dM);
 // レーザーの線 (レンズから上の輪へ)
 const LZ=new T.Group();if(!big){const v=[];for(let i=0;i<18;i++){const a=i/18*Math.PI*2;v.push(0,0,0,Math.cos(a)*R1,H,Math.sin(a)*R1)}const g=new T.BufferGeometry();g.setAttribute("position",new T.Float32BufferAttribute(v,3));
  const lzM=new T.ShaderMaterial({transparent:true,blending:add,depthWrite:false,uniforms:{u:{value:0},uT:{value:0}},vertexShader:"varying float h;void main(){h=position.y/"+H.toFixed(2)+";gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
   fragmentShader:"uniform float u,uT;varying float h;void main(){float p=fract(h*1.5-uT*1.2);float a=(pow(1.-h,1.5)*.22+smoothstep(.08,0.,abs(p-.5)-.0)*.0+exp(-pow((p-.5)/.04,2.))*.5*(1.-h))*u;gl_FragColor=vec4(vec3(.6,.95,1.)*a,a);}"});
  LZ.add(new T.LineSegments(g,lzM));parts.push(lzM)}G.add(LZ);
 // レンズ (六角の絞り・熱い中心)
 const LN=new T.Group();if(!big){
  const lens=new T.Mesh(new T.CircleGeometry(.5,64).rotateX(-Math.PI/2),new T.ShaderMaterial({transparent:true,blending:add,depthWrite:false,uniforms:{u:{value:0},uT:{value:0}},
   vertexShader:"varying vec2 vU;void main(){vU=uv-.5;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
   fragmentShader:"uniform float u,uT;varying vec2 vU;void main(){float r=length(vU)*2.;float an=atan(vU.y,vU.x);float hx=cos(floor(.5+an/1.0472)*1.0472-an)*r;float ring=smoothstep(.02,0.,abs(hx-.62))*.9+smoothstep(.015,0.,abs(r-.86))*.7;float blades=step(.5,fract(an/1.0472*1.+uT*.3))*smoothstep(.62,.58,hx)*smoothstep(.3,.34,hx)*.18;float hot=exp(-r*r*14.)*1.6;float a=(ring+blades+hot)*u;gl_FragColor=vec4(mix(vec3(.45,.9,1.),vec3(1.),hot/1.6)*a,a);}"}));
  lens.position.y=.004;LN.add(lens);parts.push(lens.material);
  const hexR=new T.Mesh(new T.RingGeometry(.56,.6,6,1).rotateX(-Math.PI/2),new T.MeshBasicMaterial({color:0xffc35a,transparent:true,opacity:.0,blending:add,depthWrite:false,side:T.DoubleSide}));hexR.position.y=.006;LN.add(hexR);LN.userData.hex=hexR}
 G.add(LN);
 // 閃光 (横に伸びる光)
 const fc=document.createElement("canvas");fc.width=512;fc.height=128;{const g=fc.getContext("2d");let gr=g.createRadialGradient(256,64,0,256,64,64);gr.addColorStop(0,"rgba(255,255,255,1)");gr.addColorStop(.25,"rgba(160,240,255,.7)");gr.addColorStop(1,"rgba(60,180,255,0)");g.fillStyle=gr;g.fillRect(0,0,512,128);
  gr=g.createLinearGradient(0,0,512,0);gr.addColorStop(0,"rgba(80,200,255,0)");gr.addColorStop(.5,"rgba(200,250,255,.9)");gr.addColorStop(1,"rgba(80,200,255,0)");g.fillStyle=gr;g.fillRect(0,61,512,6)}
 const flare=new T.Sprite(new T.SpriteMaterial({map:new T.CanvasTexture(fc),transparent:true,blending:add,depthWrite:false,depthTest:false,opacity:0}));flare.position.y=.05;flare.scale.set(3,.75,1);if(!big)G.add(flare);
 // 走査の輪 (組み上がりの高さで、円すいを横切る)
 const sR=new T.Mesh(new T.TorusGeometry(1,.012,6,160).rotateX(Math.PI/2),new T.MeshBasicMaterial({color:0xdffdff,transparent:true,opacity:0,blending:add,depthWrite:false}));
 const sD=new T.Mesh(new T.CircleGeometry(1,96).rotateX(-Math.PI/2),new T.ShaderMaterial({transparent:true,blending:add,depthWrite:false,side:T.DoubleSide,uniforms:{u:{value:0}},vertexShader:"varying vec2 vU;void main(){vU=uv-.5;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",fragmentShader:"uniform float u;varying vec2 vU;void main(){float r=length(vU)*2.;float a=(smoothstep(.6,1.,r)*.22+step(.5,fract(r*14.))*.02)*u;gl_FragColor=vec4(vec3(.5,.9,1.)*a,a);}"}));
 if(!big){G.add(sR,sD)}
 let fo=1;
 return{up(t,n,by,done){const ig=Math.min(1,t/.5),e=1-Math.pow(1-ig,3),fl=.88+.12*Math.sin(n*.031)*Math.sin(n*.0137);
   parts.forEach(m=>{if(m.uniforms){if(m.uniforms.uT)m.uniforms.uT.value=t;if(m.uniforms.u)m.uniforms.u.value=e*fo}});
   if(cone){cone.scale.set(1,Math.max(.001,e),1);core.scale.set(1,Math.max(.001,e),1);LZ.scale.set(1,Math.max(.001,e),1);LZ.rotation.y=t*.18}
   if(cur)cur.scale.set(1,Math.max(.001,e),1);
   if(LN.userData.hex){LN.userData.hex.rotation.y=-t*.6;LN.userData.hex.material.opacity=.7*e*fo}
   flare.material.opacity=(Math.exp(-t*3.5)*1.4+.35*fl)*fo*Math.min(1,t*8);const fs=1+Math.exp(-t*4)*2.2;flare.scale.set(3.2*fs,.8*fs,1);
   // 走査の輪: 組み上がり中は先端の高さ、終わったらゆっくり上下
   if(!big){const yb=base.position.y;let y=done?(.5+.45*Math.sin(t*.9))*H*.8:Math.min(H,Math.max(0,by-yb));const r=R0+(R1-R0)*(y/H);sR.position.y=sD.position.y=y;sR.scale.set(r,r,r);sD.scale.set(r,1,r);
    const o=(done?.35:.95)*e*fo;sR.material.opacity=o;sD.material.uniforms.u.value=o}},
  fold(f){fo=1-f}};
}
let H=null;
function holo(id,st){
 if(!window.THREE)return null;
 const cv=document.createElement("canvas"),stg=$("anStg");stg.prepend(cv);
 const W=stg.clientWidth,Hh=stg.clientHeight,R=new THREE.WebGLRenderer({canvas:cv,antialias:true});R.setPixelRatio(Math.min(devicePixelRatio||1,2));R.setSize(W,Hh,false);R.setClearColor(0x02050c,1);
 const sc=new THREE.Scene(),cam=new THREE.PerspectiveCamera(36,W/Hh,.05,60),M=MODEL[id](),Kt=M.K;
 cam.position.set(M.cam[0],M.cam[1],M.cam[2]);const LK0=V(M.cam[3],M.cam[4],M.cam[5]);cam.lookAt(LK0);
 // 光のにじみ (ブルーム)。読み込めない端末では無し
 let comp=null;try{if(THREE.EffectComposer&&THREE.UnrealBloomPass){comp=new THREE.EffectComposer(R);comp.addPass(new THREE.RenderPass(sc,cam));comp.addPass(new THREE.UnrealBloomPass(new THREE.Vector2(W,Hh),.85,.55,.12))}}catch(e){comp=null}
 const add=THREE.AdditiveBlending,CY=0x7ff6ff,GD=0xffc35a,root=new THREE.Group();sc.add(root);
 const lm=(c,o)=>new THREE.LineBasicMaterial({color:c,transparent:true,opacity:o,blending:add,depthWrite:false});
 const U={uWv:{value:-9},uWa:{value:0},uWo:{value:(M.org||V(0,.5,0)).clone()},uGs:{value:M.mode===1?.045:id==="fl"?.05:.055},uT:{value:0},uBy:{value:-9},uMode:{value:M.mode},uHS:{value:0},uO:{value:1},uOrg:{value:(M.org||V(0,0,0)).clone()},uH0:{value:V(9,9,9)},uH1:{value:V(9,9,9)},uPR:{value:R.getPixelRatio()}};
 // 投影台
 const big=M.mode===1,base=new THREE.Group();base.position.y=big?-.01:-.5;sc.add(base);
 const ringTex=kind=>{const c=document.createElement("canvas");c.width=2048;c.height=64;const g=c.getContext("2d");g.fillStyle="#8fe3ff";
  if(kind===0){g.globalAlpha=.9;g.fillRect(0,30,2048,1.5);for(let i=0;i<360;i++){const x=i/360*2048,L=i%30===0?22:i%10===0?13:i%5===0?8:4;g.globalAlpha=i%10===0?.95:.5;g.fillRect(x,31-L,1.4,L)}g.font="15px Menlo,monospace";g.globalAlpha=.85;for(let i=0;i<360;i+=30)g.fillText(String(i).padStart(3,"0"),i/360*2048+5,58)}
  else{for(let k=0;k<14;k++){const x=k/14*2048;g.globalAlpha=k%3===0?.9:.45;g.fillRect(x+6,k%2?20:14,2048/14*(k%3===0?.62:.38),k%2?6:3)}g.globalAlpha=.6;for(let i=0;i<2048;i+=8)g.fillRect(i,46,1,4)}
  const t=new THREE.CanvasTexture(c);t.wrapS=THREE.RepeatWrapping;t.anisotropy=4;return t};
 const tring=(r,w,tex,o)=>{const g=new THREE.RingGeometry(r,r+w,256,1),p=g.attributes.position,uv=g.attributes.uv;for(let i=0;i<p.count;i++){const x=p.getX(i),y=p.getY(i);uv.setXY(i,Math.atan2(y,x)/(Math.PI*2)+.5,(Math.hypot(x,y)-r)/w)}
  const m=new THREE.Mesh(g,new THREE.MeshBasicMaterial({map:tex,transparent:true,opacity:o,side:THREE.DoubleSide,depthWrite:false,blending:add}));m.rotation.x=-Math.PI/2;return m};
 const RS=big?1.3:1;const rA=tring(1.9*RS,.12*RS,ringTex(0),.9),rB=tring(2.2*RS,.08*RS,ringTex(1),.7);base.add(rA,rB);
 const tor=new THREE.Mesh(new THREE.TorusGeometry(2.05*RS,.004,6,256),new THREE.MeshBasicMaterial({color:0x6fd3ff,transparent:true,opacity:.6,blending:add,depthWrite:false}));tor.rotation.x=Math.PI/2-.25;base.add(tor);
 base.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(circ(V(0,0,0),1.5*RS,"y",128)),lm(GD,.35)));
 const sw=new THREE.Mesh(new THREE.RingGeometry(.3,big?2.86:2.2,64,1,0,.9).rotateX(-Math.PI/2),new THREE.MeshBasicMaterial({color:CY,transparent:true,opacity:.1,blending:add,depthWrite:false,side:THREE.DoubleSide}));base.add(sw);
 let beam=null;const PJ=projector(base,big,RS,add);
 const obj=new THREE.Group();root.add(obj);
 // 面: ふちほど光るガラス + 細い走査線。組み上がる先端は白く光る
 const shell=new THREE.ShaderMaterial({transparent:false,depthWrite:true,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:1,uniforms:U,
  vertexShader:"varying vec3 vP,vN,vV;void main(){vP=position;vec4 w=modelMatrix*vec4(position,1.);vN=normalize(mat3(modelMatrix)*normal);vV=normalize(cameraPosition-w.xyz);gl_Position=projectionMatrix*viewMatrix*w;}",
  fragmentShader:GL+"uniform float uGs,uWv,uWa;uniform vec3 uWo;varying vec3 vN,vV;float gd(float v,float s){float f=abs(fract(v/s+.5)-.5)*s;return 1.-smoothstep(0.,fwidth(v)*1.2,f);}void main(){float e=rev();if(e<0.)discard;vec3 N=normalize(vN);float fr=pow(1.-abs(dot(N,vV)),2.4);float g=max(gd(vP.x,uGs),gd(vP.y,uGs))*.55+gd(vP.z,uGs)*.25;float ed=exp(-pow(e/.03,2.));float h=hil(),ly=hly(),bd=h*smoothstep(.12,0.,abs(ly-uHS)),dn=h*step(ly,uHS);vec3 c=vec3(.006,.03,.055)+vec3(.02,.09,.14)*(1.-fr)*.4;c+=mix(vec3(.12,.55,.85),vec3(1.,.68,.25),dn)*g*.34;c+=mix(vec3(.25,.75,1.),vec3(1.,.75,.35),dn)*fr*.45;c+=vec3(.5,.9,1.)*ed*.9;c+=vec3(1.,.95,.85)*bd*.55;float wd=length(vP-uWo);c+=vec3(.55,.95,1.)*exp(-pow((wd-uWv)/.07,2.))*uWa*1.3+vec3(.2,.6,.9)*step(wd,uWv)*uWa*.15;gl_FragColor=vec4(c*mix(1.,uO,.6),1.);}"});
 shell.extensions={derivatives:true};
 Kt.geos.forEach(g=>obj.add(new THREE.Mesh(g,shell)));
 // 外側を包む光の膜 (スターリンクの地球と同じ: 少しふくらませた裏面だけを、縁ほど明るく)
 const halo=new THREE.ShaderMaterial({transparent:true,depthWrite:false,blending:add,side:THREE.BackSide,uniforms:U,
  vertexShader:"uniform float uInf;varying vec3 vP,vN,vW;void main(){vP=position;vec3 p=position+normal*uInf;vec4 w=modelMatrix*vec4(p,1.);vW=w.xyz;vN=normalize(mat3(modelMatrix)*normal);gl_Position=projectionMatrix*viewMatrix*w;}",
  fragmentShader:GL+"uniform float uL;varying vec3 vN,vW;void main(){if(rev()<0.)discard;vec3 V=normalize(cameraPosition-vW);float d=abs(dot(normalize(vN),V));float f=smoothstep(0.,.42,d)*pow(1.-d,3.5);gl_FragColor=vec4(vec3(.2,.65,1.)*f*.95*uL,1.)*uO;}"});
 U.uInf={value:M.mode===1?.012:id==="fl"?.02:.016};U.uL={value:0};
 Kt.geos.forEach(g=>obj.add(new THREE.Mesh(g,halo)));
 // 線: 輪郭・断面・窓のふち
 const lineM=new THREE.ShaderMaterial({transparent:true,depthWrite:false,depthTest:true,blending:add,uniforms:U,
  vertexShader:"varying vec3 vP;void main(){vP=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
  fragmentShader:GL+"void main(){float e=rev();if(e<0.)discard;float fr=smoothstep(.08,0.,e);float h=hil(),ly=hly(),bd=h*smoothstep(.12,0.,abs(ly-uHS)),dn=h*step(ly,uHS);vec3 c=mix(vec3(.45,.9,1.),vec3(1.,.78,.35),dn);c=mix(c,vec3(1.),max(bd,fr));gl_FragColor=vec4(c*(.7+fr*1.2+bd*1.3+dn*.3),1.)*uO;}"});
 {const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.Float32BufferAttribute(Kt.L,3));obj.add(new THREE.LineSegments(g,lineM))}
 // 光点: 線の交わる所だけ (ノイズにしない)
 const dotM=new THREE.ShaderMaterial({transparent:true,depthWrite:false,blending:add,uniforms:U,
  vertexShader:"uniform float uPR;varying vec3 vP;void main(){vP=position;vec4 mv=modelViewMatrix*vec4(position,1.);gl_PointSize=2.6*uPR*(5./-mv.z);gl_Position=projectionMatrix*mv;}",
  fragmentShader:GL+"void main(){if(rev()<0.)discard;vec2 c=gl_PointCoord-.5;float d=dot(c,c);if(d>.25)discard;gl_FragColor=vec4(vec3(.8,1.,1.)*(1.-d*4.)*.8,1.)*uO;}"});
 if(Kt.D.length){const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.Float32BufferAttribute(Kt.D,3));obj.add(new THREE.Points(g,dotM))}
 // 組み上がりの範囲
 let y0=1e9,y1=-1e9;for(let i=1;i<Kt.L.length;i+=3){y0=Math.min(y0,Kt.L[i]);y1=Math.max(y1,Kt.L[i])}
 // 走査の輪 (街のとき)
 let ring=null;if(big){ring=new THREE.Mesh(new THREE.RingGeometry(.97,1,96).rotateX(-Math.PI/2),new THREE.MeshBasicMaterial({color:0xcffcff,transparent:true,opacity:.8,blending:add,depthWrite:false,side:THREE.DoubleSide}));ring.position.copy(U.uOrg.value);obj.add(ring)}
 // 光の玉と経路
 const pp=new THREE.Points(new THREE.BufferGeometry().setFromPoints([V(0,0,0)]),new THREE.PointsMaterial({color:GD,size:big?.14:.18,transparent:true,opacity:0,blending:add,depthWrite:false}));obj.add(pp);
 let pathL=[0];for(let i=1;i<M.path.length;i++)pathL.push(pathL[i-1]+M.path[i].distanceTo(M.path[i-1]));
 const at=u=>{const d=u*pathL[pathL.length-1];let i=1;while(i<pathL.length-1&&pathL[i]<d)i++;const k=(d-pathL[i-1])/((pathL[i]-pathL[i-1])||1);return M.path[i-1].clone().lerp(M.path[i],k)};
 let pl=null;if(M.showPath){pl=new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(polyl(M.path)),lm(GD,.95));pl.visible=false;obj.add(pl)}
 // 吹き出しと引き出し線
 const ld=$("anLd");ld.innerHTML=M.co.map(()=>'<line/><circle r="3"/>').join("");
 $("anCo").innerHTML=M.co.map(([t],i)=>`<div class="co" id="co${i}">${t}</div>`).join("");
 const t0=performance.now(),T1=st*1.1/1000;let fold=0,raf=0,glT=0,yaw=0,lt0=t0;
 const PR=M.parts||[],PS=T1+.1,PD=st>300?.27:.14,END=PS+PR.length*PD;let pi=-1,done2=0,tel=0;
 const C0=cam.position.clone();let camT=LK0.clone(),camP=C0.clone(),lt=LK0.clone();
 const ret=$("ret"),hx=()=>Array.from({length:4},()=>((Math.random()*65535)|0).toString(16).toUpperCase().padStart(4,"0")).join(" ");
 $("telR").innerHTML=Array.from({length:9},()=>"<i></i>").join("");$("cmpS").textContent="MATCH "+(98+Math.random()*1.8).toFixed(1)+"% · "+(PR.length||M.co.length)+" COMPONENTS";
 if(PR.length)SFX.play("hum",.5);
 const hb=new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1,1,1)),lm(GD,0));hb.visible=false;obj.add(hb);
 const hp=new THREE.Mesh(new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2),new THREE.MeshBasicMaterial({color:0xcffcff,transparent:true,opacity:0,blending:add,depthWrite:false,side:THREE.DoubleSide}));hp.visible=false;obj.add(hp);
 const ease=x=>1-Math.pow(1-x,3);let wv0=0;
 function frame(n){raf=requestAnimationFrame(frame);const t=(n-t0)/1000,dt=Math.min(.05,(n-lt0)/1000);lt0=n;U.uT.value=t;
  // 組み上がり (下から / 中心から)
  const a=ease(Math.min(1,t/T1));U.uBy.value=M.mode===1?a*6.5:y0-.02+(y1-y0+.06)*a;
  U.uL.value=Math.min(1,Math.max(0,(t-T1*.6)/.5));if(wv0){const w=(n-wv0)/1000;U.uWv.value=w*4.2;U.uWa.value=Math.max(0,1-w/.75)}
  if(ring){ring.scale.set(Math.max(.01,U.uBy.value),1,Math.max(.01,U.uBy.value));ring.material.opacity=a<.98?.8:Math.max(0,ring.material.opacity-.05)}
  PJ.up(t,n,U.uBy.value,a>=1);
  // ゆっくり回る (解析中は遅く)
  yaw+=dt*M.spin*(pi>=0?.25:1);root.rotation.y=yaw+(id==="fl"?-.45:id==="tr"?-.15:0);obj.position.y=M.mode===1?0:.05*Math.sin(t*1.8);
  sw.rotation.y=-t*2.4;base.rotation.y=t*.15;rB.rotation.z=-t*.4;tor.rotation.z=t*.3;
  if(n>glT){glT=n+800+Math.random()*1200;obj.position.x=(Math.random()-.5)*.06;U.uO.value=.55}else if(n>glT-740){obj.position.x=0;U.uO.value=1}
  if(t>T1*.8){pp.material.opacity=1;pp.position.copy(at(((t-T1*.8)*.5)%1));if(pl)pl.visible=true}
  // 部品を 1 つずつ解析
  const k=t>=PS&&t<END?Math.floor((t-PS)/PD):-1;
  if(k!==pi){pi=k;if(k>=0){const q=PR[k],sz=q.b.clone().sub(q.a);U.uH0.value.copy(q.a);U.uH1.value.copy(q.b);ret.classList.add("on");ret.classList.remove("lk");void ret.offsetWidth;ret.classList.add("lk");$("retN").textContent=q.n;$("retS").textContent=q.sp;SFX.play("part");$("mdT").textContent=q.n;hb.position.copy(q.a.clone().add(q.b).multiplyScalar(.5));hb.visible=hp.visible=true;hp.scale.set(sz.x*1.15,1,sz.z*1.15)}
   else{U.uH0.value.set(9,9,9);U.uH1.value.set(9,9,9);hb.visible=hp.visible=false;ret.classList.remove("on");if(t>=END&&PR.length&&!done2){done2=1;$("cmp").classList.add("on");$("fl").classList.add("on");$("mdT").textContent="COMPLETE";SFX.play("stamp");wv0=n;U.uWo.value.copy(M.org||(()=>{const c=V(0,0,0);PR.forEach(q=>c.add(q.a).add(q.b));return c.multiplyScalar(1/(2*PR.length))})())}}}
  if(pi>=0){const q=PR[pi],u=Math.min(1,((t-PS)-pi*PD)/(PD*.85));U.uHS.value=u*1.1-.05;hp.position.set((q.a.x+q.b.x)/2,q.a.y+(q.b.y-q.a.y)*Math.min(1,Math.max(0,u)),(q.a.z+q.b.z)/2);hp.material.opacity=.2*(1-u*.6);hb.material.opacity=Math.min(1,u*4);
   const s2=1+(1-Math.min(1,u*5))*.25;hb.scale.set((q.b.x-q.a.x)*1.04*s2,(q.b.y-q.a.y)*1.04*s2,(q.b.z-q.a.z)*1.04*s2);
   const m=q.a.clone().add(q.b).multiplyScalar(.5).applyMatrix4(obj.matrixWorld);camT=m;camP=m.clone().add(C0.clone().sub(m).multiplyScalar(.7))}else{camT=LK0;camP=C0}
  cam.position.lerp(camP,.12);lt.lerp(camT,.12);cam.lookAt(lt);
  if(fold){const f=Math.min(1,(n-fold)/280);root.scale.set(1-f*f,Math.max(.02,1-f*3),1-f*f);base.scale.setScalar(1-f);PJ.fold(f)}
  comp?comp.render():R.render(sc,cam);
  const rc=cv.getBoundingClientRect(),L=ld.children;
  if(pi>=0){const q=PR[pi],m=q.a.clone().add(q.b).multiplyScalar(.5).applyMatrix4(obj.matrixWorld).project(cam),x=(m.x*.5+.5)*rc.width,y=(-m.y*.5+.5)*rc.height;ret.style.left=x+"px";ret.style.top=y+"px";ret.classList.toggle("flip",x>rc.width*.55)}
  if(n-tel>90){tel=n;const L1=$("telL");if(L1){L1.textContent=Array.from({length:14},hx).join("\n");L1.style.whiteSpace="pre";[...$("telR").children].forEach(e=>e.style.width=(15+Math.random()*85)+"%")}}
  const Q=M.co.map(([,p],i)=>{const v=p.clone().applyMatrix4(obj.matrixWorld).project(cam),x=(v.x*.5+.5)*rc.width,y=(-v.y*.5+.5)*rc.height;return{i,x,y,left:x<rc.width/2,by:y+(i%2?26:-34)}});
  for(const side of[true,false]){const g=Q.filter(q=>q.left===side).sort((a,b)=>a.by-b.by);let last=-1e9;g.forEach(q=>{q.by=Math.max(q.by,last+26,12);last=q.by});let over=last-(rc.height-14);if(over>0)g.forEach(q=>q.by-=over)}
  Q.forEach(({i,x,y,left,by})=>{const c=$("co"+i);if(!c)return;const bx=left?8:rc.width-8;c.style.left=left?bx+"px":"auto";c.style.right=left?"auto":(rc.width-bx)+"px";c.style.top=(by-9)+"px";
   const on=c.classList.contains("on"),ln=L[i*2],ci=L[i*2+1],cw=c.offsetWidth;ln.setAttribute("x1",x);ln.setAttribute("y1",y);ln.setAttribute("x2",left?bx+cw:bx-cw);ln.setAttribute("y2",by);ci.setAttribute("cx",x);ci.setAttribute("cy",y);ln.style.opacity=ci.style.opacity=on?1:0})}
 raf=requestAnimationFrame(frame);
 return{dur:(PR.length?END+.75:T1+st*3/1000)*1000,fold(){fold=performance.now()},kill(){cancelAnimationFrame(raf);if(comp)comp.passes.forEach(p=>p.dispose&&p.dispose());R.dispose();sc.traverse(o=>{o.geometry&&o.geometry.dispose();o.material&&o.material.dispose()});cv.remove()}};
}

let AN={};
const seen={};let anT=[];
function analyze(id){
 const a=AN[id];if(!a)return;anT.forEach(clearTimeout);anT=[];if(H){H.kill();H=null}
 const fast=seen[id];seen[id]=1;const st=fast?200:520; // 2 回目からは短く
 const sh=$("sh"),an=$("an");sh.classList.remove("out");sh.classList.add("anl");
 an.innerHTML=`<div class="hdr"><h3>${a.t}</h3><div class="ja">${esc(a.l[L])}</div></div>
  <div class="stg" id="anStg"><div class="scl"></div><div class="scb"></div><svg class="ld" id="anLd"></svg><div id="anCo"></div><div class="tel L" id="telL"></div><div class="tel R" id="telR"></div><div class="ret" id="ret"><i class="r3"></i><i class="r1"></i><i class="r2"></i><b></b><div class="rl"><em id="retN"></em><span id="retS"></span></div></div><div class="flash" id="fl"></div><div class="cmp" id="cmp">ANALYSIS COMPLETE<small id="cmpS"></small></div><div class="md">SCAN MODE · <b id="mdT">STRUCTURAL</b></div></div>
  <div class="ft"><b class="num"><span id="anP">0</span><small>%</small></b><div class="bar"><i id="anB"></i></div></div><div class="log" id="anLog"></div><div class="sk">TAP TO SKIP</div>`;
 try{H=holo(id,st)}catch(e){H=null;const c=document.querySelector("#anStg canvas");if(c)c.remove()}SFX.play("open");
 const lines=a.log(),total=H?H.dur:st*(lines.length+1),gap=total/(lines.length+.8);
 lines.forEach(([txt,ok,on],i)=>anT.push(setTimeout(()=>{const d=document.createElement("div");if(on)d.className="on";d.innerHTML=esc(txt)+(ok?`<em>${esc(ok)}</em>`:"");$("anLog").appendChild(d);SFX.play(on?"ok":"tick");const c=$("co"+i);if(c&&!on){c.classList.add("on");setTimeout(()=>SFX.play("lock"),110)}},gap*(i+.5))));
 const t0=performance.now(),TT=Math.max(total,MIN-100);const pr=()=>{const p=Math.min(1,(performance.now()-t0)/TT);const P=$("anP"),B=$("anB");if(!P)return;P.textContent=Math.round(p*100);B.style.width=p*100+"%";if(p<1&&sh.classList.contains("anl"))requestAnimationFrame(pr)};requestAnimationFrame(pr);
 anT.push(setTimeout(done,Math.max(total+100,MIN)));an.onclick=done;
}
function done(){anT.forEach(clearTimeout);anT=[];const sh=$("sh");if(!sh.classList.contains("anl")||sh.classList.contains("out"))return;sh.classList.add("out");SFX.play("fold");if(H)H.fold();
 anT.push(setTimeout(()=>{if(H){H.kill();H=null}sh.classList.remove("anl","out");[...$("shB").children].forEach((c,i)=>{c.classList.remove("rv");void c.offsetWidth;c.style.animationDelay=(i*.09)+"s";c.classList.add("rv")})},300))}
window.DepHolo={
 run(o){MIN=o.minMs||0;K=o.k||"rinku";L=o.l||"ja";D=o.d||{};SFX=o.sfx||SFX;AN={[o.id]:o.an};if(o.no3d){const T3=window.THREE;window.THREE=undefined;try{analyze(o.id)}finally{window.THREE=T3}}else analyze(o.id)},
 stop(){anT.forEach(clearTimeout);anT=[];if(H){H.kill();H=null}const sh=$("sh");if(sh)sh.classList.remove("anl","out")}
};
})();
