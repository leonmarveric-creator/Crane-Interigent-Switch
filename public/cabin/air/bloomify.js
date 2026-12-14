/* スペシャルゲスト「ブルーム」: 既存の演出ページ (衛星リンクなど) を、作り直さずにローズゴールドと花びらに変える。
 *   ?theme=bloom (または親から window.__CAB_BLOOM) のときだけ動く。three.js の後・演出の前に読み込む。
 *   - 3D: 描画のたびに新しい素材の色・シェーダーの色を青 → ローズに (一度だけ)
 *   - 2D: canvas の塗り・線の色、CSS・SVG の色を青 → ローズに
 *   - 画面の上に花びらを舞わせる */
(function(){
 var on=/[?&]theme=bloom/.test(location.search);try{on=on||!!(parent&&parent.__CAB_BLOOM)}catch(e){}
 if(!on)return;window.__BLOOM=true;
 // ---- 色の変換 (青〜水色 → ローズ。金・白・赤はそのまま) ----
 function rgb2hsl(r,g,b){var mx=Math.max(r,g,b),mn=Math.min(r,g,b),h=0,s=0,l=(mx+mn)/2;if(mx!==mn){var d=mx-mn;s=l>.5?d/(2-mx-mn):d/(mx+mn);h=mx===r?(g-b)/d+(g<b?6:0):mx===g?(b-r)/d+2:(r-g)/d+4;h/=6}return[h,s,l]}
 function hsl2rgb(h,s,l){if(!s)return[l,l,l];function f(p,q,t){if(t<0)t+=1;if(t>1)t-=1;return t<1/6?p+(q-p)*6*t:t<1/2?q:t<2/3?p+(q-p)*(2/3-t)*6:p}var q=l<.5?l*(1+s):l+s-l*s,p=2*l-q;return[f(p,q,h+1/3),f(p,q,h),f(p,q,h-1/3)]}
 function rose(r,g,b){var x=rgb2hsl(r,g,b);if(x[0]<.42||x[0]>.7||x[1]<.18)return null;var y=x[2]>.55?hsl2rgb(.955,Math.min(1,x[1]*.55),Math.min(.93,x[2]*1.08)):hsl2rgb(.68,Math.min(1,x[1]*.75),Math.min(.9,x[2]*1.05));return y} /* 夜桜: 明るい青 → 淡い桜色、暗い青 → 藍色 */
 window.__bloomRGB=rose;
 function hx(n){return("0"+Math.round(Math.max(0,Math.min(1,n))*255).toString(16)).slice(-2)}
 function css(t){if(typeof t!=="string")return t;
  t=t.replace(/#([0-9a-f]{6}|[0-9a-f]{3})\b/gi,function(m,h){if(h.length===3)h=h[0]+h[0]+h[1]+h[1]+h[2]+h[2];var r=parseInt(h.slice(0,2),16)/255,g=parseInt(h.slice(2,4),16)/255,b=parseInt(h.slice(4,6),16)/255,y=rose(r,g,b);return y?"#"+hx(y[0])+hx(y[1])+hx(y[2]):m});
  t=t.replace(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(,\s*[\d.]+\s*)?\)/gi,function(m,r,g,b,a){var y=rose(r/255,g/255,b/255);return y?(a?"rgba(":"rgb(")+Math.round(y[0]*255)+","+Math.round(y[1]*255)+","+Math.round(y[2]*255)+(a||"")+")":m});return t}
 window.__bloomCSS=css;
 // ---- 2D canvas の色 ----
 try{var P=CanvasRenderingContext2D.prototype;["fillStyle","strokeStyle","shadowColor"].forEach(function(k){var d=Object.getOwnPropertyDescriptor(P,k);if(d&&d.set)Object.defineProperty(P,k,{get:d.get,set:function(v){d.set.call(this,typeof v==="string"?css(v):v)},configurable:true})});
  var G=CanvasGradient.prototype,as=G.addColorStop;G.addColorStop=function(o,c){return as.call(this,o,css(c))}}catch(e){}
 // ---- 3D (three.js) の色 ----
 function vecFix(src){return src.replace(/vec([34])\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*([,)])/g,function(m,n,a,b,c,e){var r=+a,g=+b,bl=+c;if(r>1||g>1||bl>1)return m;var y=rose(r,g,bl);return y?"vec"+n+"("+y[0].toFixed(3)+","+y[1].toFixed(3)+","+y[2].toFixed(3)+e:m})}
 function roseW(r,g,b){var y=rose(r,g,b);if(y)return y;var x=rgb2hsl(r,g,b);if(x[1]<.18&&x[2]>.8)return hsl2rgb(.97,.42,.55+(x[2]-.5)*.85);return null}
 function tintColor(c){if(!c||!c.isColor||c.__bl)return;var y=roseW(c.r,c.g,c.b);if(y)c.setRGB(y[0],y[1],y[2]);c.__bl=1}
 function fixMat(M){if(!M||M.__bl)return;M.__bl=1;tintColor(M.color);tintColor(M.emissive);if(M.uniforms)for(var k in M.uniforms){var v=M.uniforms[k]&&M.uniforms[k].value;if(v&&v.isColor&&!v.__bl){v.__bl=1;var y=roseW(v.r,v.g,v.b);if(y)v.setRGB(y[0],y[1],y[2])}else if(v&&v.isVector3&&v.x<=1&&v.y<=1&&v.z<=1&&/col|tint|c$/i.test(k)){var z=rose(v.x,v.y,v.z);if(z)v.set(z[0],z[1],z[2])}}
  if(M.fragmentShader){var f=vecFix(M.fragmentShader);if(f!==M.fragmentShader){M.fragmentShader=f;M.needsUpdate=true}}}
 function fixScene(s){s.traverse(function(o){var m=o.material;if(Array.isArray(m))m.forEach(fixMat);else fixMat(m);if(o.geometry&&o.geometry.attributes&&o.geometry.attributes.color&&!o.geometry.__bl){o.geometry.__bl=1;var a=o.geometry.attributes.color,arr=a.array;for(var i=0;i<a.count;i++){var y=roseW(arr[i*a.itemSize],arr[i*a.itemSize+1],arr[i*a.itemSize+2]);if(y){arr[i*a.itemSize]=y[0];arr[i*a.itemSize+1]=y[1];arr[i*a.itemSize+2]=y[2]}}a.needsUpdate=true}})}
 function wrap(r){if(!r||r.__bl)return r;r.__bl=1;var rr=r.render,n=0;r.render=function(sc,cam){if(sc&&sc.isScene&&(n++%30===0)){try{fixScene(sc);if(sc.background&&sc.background.isColor)tintColor(sc.background);if(sc.fog)tintColor(sc.fog.color)}catch(e){}}var o=rr.apply(this,arguments);if(sc&&sc.isScene&&cam&&cam.isPerspectiveCamera&&window.__bloomTick){try{window.__bloomTick(sc,cam)}catch(e){}}return o};return r}
 if(window.THREE&&THREE.WebGLRenderer){var O=THREE.WebGLRenderer;var Wr=function(p){return wrap(new O(p))};Wr.prototype=O.prototype;THREE.WebGLRenderer=Wr;var pr=O.prototype.render;if(pr){O.prototype.render=function(){return pr.apply(this,arguments)}}}
 // ---- CSS・SVG・文字 ----
 function fixDom(){document.querySelectorAll("style").forEach(function(s){if(!s.__bl){s.__bl=1;s.textContent=css(s.textContent)}});
  document.querySelectorAll("[style]").forEach(function(e){var v=e.getAttribute("style");var w=css(v);if(w!==v)e.setAttribute("style",w)});
  document.querySelectorAll("[stroke],[fill],[stop-color]").forEach(function(e){["stroke","fill","stop-color"].forEach(function(k){var v=e.getAttribute(k);if(v){var w=css(v);if(w!==v)e.setAttribute(k,w)}})})}
 var st=document.createElement("style");st.textContent="html.bloom body{background:#140a0f!important}#bloomPet{position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:40}";
 document.documentElement.classList.add("bloom");(document.head||document.documentElement).appendChild(st);
 function petals(){if(window.__BLOOM_NOPET)return;try{if(/[?&]xs=1/.test(location.search)||(window.parent&&window.parent.__CAB_LITE))return}catch(e){}/* スマホだけ (最軽量): 3D の上に全画面の花びらを重ねない (色だけ夜桜に) */var cv=document.createElement("canvas");cv.id="bloomPet";document.body.appendChild(cv);var cx=cv.getContext("2d"),W,H,Ps=[];function rs(){W=cv.width=innerWidth*devicePixelRatio;H=cv.height=innerHeight*devicePixelRatio}addEventListener("resize",rs);rs();
  var N=/[?&](xs|q=ul)/.test(location.search)?12:24;function np(i){return{x:Math.random()*W,y:i?Math.random()*H:-30,s:(5+Math.random()*9)*devicePixelRatio,vy:.3+Math.random()*.6,vx:-.3+Math.random()*.6,r:Math.random()*6,vr:-.02+Math.random()*.04,ph:Math.random()*6,a:.25+Math.random()*.4}}for(var i=0;i<N;i++)Ps.push(np(true));
  (function lp(){requestAnimationFrame(lp);cx.clearRect(0,0,W,H);Ps.forEach(function(p){p.ph+=.04;p.x+=p.vx+Math.sin(p.ph)*.4;p.y+=p.vy;p.r+=p.vr;cx.save();cx.translate(p.x,p.y);cx.rotate(p.r);cx.scale(1,.75+.25*Math.sin(p.ph));cx.globalAlpha=p.a;cx.fillStyle="#f6b3bf";cx.beginPath();cx.moveTo(0,p.s);cx.bezierCurveTo(p.s*.9,p.s*.3,p.s*.7,-p.s*.7,.15*p.s,-p.s);cx.lineTo(0,-p.s*.75);cx.lineTo(-.15*p.s,-p.s);cx.bezierCurveTo(-p.s*.7,-p.s*.7,-p.s*.9,p.s*.3,0,p.s);cx.fill();cx.restore();if(p.y>H+30)Object.assign(p,np(false))})})()}
 function fixEl(e){if(!e.getAttribute)return;["stroke","fill","stop-color","style"].forEach(function(k){var v=e.getAttribute(k);if(v){var w=css(v);if(w!==v)e.setAttribute(k,w)}})}
 function ready(){fixDom();petals();var mo=new MutationObserver(function(ms){ms.forEach(function(m){if(m.type==="attributes"&&m.target.getAttribute){var t=m.target,k=m.attributeName,v=t.getAttribute(k);if(v){var w=css(v);if(w!==v)t.setAttribute(k,w)}}m.addedNodes&&m.addedNodes.forEach(function(nd){if(nd.nodeType===1){fixEl(nd);if(nd.querySelectorAll)nd.querySelectorAll("[stroke],[fill],[stop-color],[style]").forEach(fixEl);if(nd.tagName==="STYLE"&&!nd.__bl){nd.__bl=1;nd.textContent=css(nd.textContent)}}})})});mo.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:["style","stroke","fill"]})}
 if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",ready);else ready();
})();
