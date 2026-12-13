/* ブルーム × スカイゲートブースト: 画面に貼る花びらではなく、橋の空間の中に「光の花びら」を置く。
 *   bloomify.js の後に読み込む。ブルームのときだけ動く。
 *   - 花びらは橋と一緒に後ろへ流れる (車が花の中を走り抜ける)
 *   - 速度が上がると花びらが光の筋に伸びる。点火の瞬間は車の後ろから花びらが吹き出す
 *   - 平面の花びらは消す (偽物っぽさの原因) */
(function(){
 if(!window.__BLOOM||!window.THREE)return;
 window.__BLOOM_NOPET=1;
 var Q=window.__HQ||"std",N=Q==="ul"?260:Q==="lite"?420:720,NB=Q==="ul"?90:180;
 function G(n,f){try{var v=(0,eval)(n);return typeof v==="number"?v:f}catch(e){return f}}
 var geo=new THREE.InstancedBufferGeometry(),q=new THREE.PlaneGeometry(1,1);
 geo.index=q.index;geo.setAttribute("position",q.attributes.position);geo.setAttribute("uv",q.attributes.uv);
 var TOT=N+NB,A=new Float32Array(TOT*4),B=new Float32Array(TOT*4);
 for(var i=0;i<TOT;i++){var burst=i>=N;
  A[i*4]=Math.random()*64-32;                                   // x (橋の周期 64)
  A[i*4+1]=burst?0.55+Math.random()*.5:-0.4+Math.pow(Math.random(),1.6)*4.6; // y
  var z=(Math.random()*2-1);A[i*4+2]=burst?z*1.2:Math.sign(z||1)*(1.35+Math.abs(z)*6.5); // z (車の真上は避ける)
  A[i*4+3]=burst?1:0;
  B[i*4]=.045+Math.random()*.075;  B[i*4+1]=Math.random()*6.283; B[i*4+2]=Math.random(); B[i*4+3]=Math.random()}
 geo.setAttribute("a",new THREE.InstancedBufferAttribute(A,4));geo.setAttribute("b",new THREE.InstancedBufferAttribute(B,4));
 geo.instanceCount=TOT;
 var U={uOff:{value:0},uT:{value:0},uSp:{value:0},uA:{value:0},uBr:{value:0},uFire:{value:-99}};
 var M=new THREE.ShaderMaterial({transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,uniforms:U,
  vertexShader:"attribute vec4 a;attribute vec4 b;uniform float uOff,uT,uSp,uA,uBr,uFire;varying vec2 vU;varying float vR,vA,vH,vS;\n"+

  "void main(){float isB=a.w;vec3 c=a.xyz;float sp=uSp;\n"+
  " float drift=uT*(.25+b.z*.35);c.x=mod(c.x-uOff+drift*.6+32.,64.)-32.;c.y+=sin(uT*.7+b.y)*.18;c.z+=cos(uT*.5+b.y*1.3)*.22;\n"+
  " float ft=uT-uFire;float bk=0.;if(isB>.5){float life=1.6+b.z*1.2;float u=ft/life;bk=step(0.,u)*step(u,1.)*(1.-u);float d=ft*(5.+b.w*8.);c=vec3(-2.2-d,.75+a.y*.6+ft*(b.z-.3)*1.4,a.z*(.4+ft*2.2));}\n"+
  " vec4 vc=modelViewMatrix*vec4(c,1.);vec2 d2=(viewMatrix*vec4(1.,0.,0.,0.)).xy;float dl=length(d2);d2=dl>1e-4?d2/dl:vec2(1.,0.);\n"+
  " float s=clamp((sp-24.)/55.,0.,1.);if(isB>.5)s=max(s,.6);vS=s;\n"+
  " float ang=b.y+uT*(.9+b.w*1.4);vec2 r1=vec2(cos(ang),sin(ang));vec2 ax=normalize(mix(r1,d2,s*.85+.001));vec2 ay=vec2(-ax.y,ax.x);\n"+
  " float flip=.3+.7*abs(sin(uT*(1.3+b.z*2.)+b.w*6.283));\n"+
  " float sz=b.x*(1.+isB*.4);vR=1.+s*(1.6+b.z*2.4);float L=sz*vR;float W=sz*flip*.72;\n"+
  " vec2 off=ax*(position.x+.5*(vR>1.?1.:0.)*0.)*L*2.;vc.xy+=ax*(position.x*L*2.+(L-sz))+ay*position.y*W*2.;vU=uv;\n"+
  " float fx=1.-smoothstep(14.,24.,abs(c.x));float near=smoothstep(1.5,4.5,-vc.z);\n"+
  " vA=(isB>.5?bk:uA*(.45+.55*uBr))*fx*near*(.45+.55*b.w);vH=b.z;\n"+
  " gl_Position=projectionMatrix*vc;}",
  fragmentShader:"varying vec2 vU;varying float vR,vA,vH,vS;void main(){vec2 p=vU*2.-1.;\n"+
  " float q=(vU.x)*vR;float y=q*2.-1.;\n"+
  " float w=(1.-y*y)*(.62+.38*(1.-y))*.95;float notch=smoothstep(.0,.2,abs(p.y)+(.94-y)*.9);float pet=smoothstep(w,w-.3,abs(p.y))*step(q,1.)*notch;\n"+
  " float tail=step(1.,q)*exp(-(q-1.)*1.5)*exp(-p.y*p.y*10.)*.38*vS;\n"+
  " float sh=pet+tail;float core=exp(-((y+.15)*(y+.15)+p.y*p.y)*3.)*step(q,1.);\n"+
  " vec3 cA=vec3(1.,.50,.64),cB=vec3(1.,.66,.70),cC=vec3(.95,.38,.56);vec3 col=mix(mix(cA,cB,vH),cC,smoothstep(.7,1.,vH));col=mix(col,vec3(1.,.88,.88),core*.45);\n"+
  " float a=sh*vA;if(a<.004)discard;gl_FragColor=vec4(col*a*.9,a);}"});
 var mesh=new THREE.Mesh(geo,M);mesh.frustumCulled=false;mesh.renderOrder=5;
 var added=false,last=performance.now(),t=0,brPrev=0,ua=0;
 window.__bloomTick=function(sc,cam){
  if(!added){sc.add(mesh);added=true}
  var n=performance.now(),dt=Math.min(.05,(n-last)/1000);last=n;t+=dt;
  var br=G("brA",0),sp=G("spd",0),off=G("uOffV",0);
  U.uT.value=t;U.uOff.value=off;U.uSp.value+= (sp-U.uSp.value)*Math.min(1,dt*3);U.uBr.value+=(br-U.uBr.value)*Math.min(1,dt*2);
  ua+=(1-ua)*Math.min(1,dt*.6);U.uA.value=ua;
  if(br>.5&&brPrev<=.5)U.uFire.value=t;brPrev=br};
})();
