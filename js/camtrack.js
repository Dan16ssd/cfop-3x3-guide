/* Camera cube tracking: "Reconstruct a solve from video" and the live camera on the timer page.
   One engine for both:
   1. a color label for every pixel of a downscaled frame (a WebGPU compute shader when the browser has it, else canvas),
   2. sticker blobs,
   3. a 3D pose fit of the cube to those blobs (2 or 3 sides at once, tilted any way),
   4. a move search against the known cube state (from the scramble), so a misread sticker can't invent a move.
   Moves come out in WCA orientation (white top, green front), the same as the smart cubes. Nothing leaves the device. */
(function(){
'use strict';
const FN='URFDLB';
const add=(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]],mul=(a,k)=>[a[0]*k,a[1]*k,a[2]*k],dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],
  crs=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];

/* ---------- facelet model: Kociemba order U R F D L B, color id = home face ---------- */
const FACES=[[[0,1,0],[1,0,0],[0,0,1]],[[1,0,0],[0,0,-1],[0,-1,0]],[[0,0,1],[1,0,0],[0,-1,0]],
  [[0,-1,0],[1,0,0],[0,0,-1]],[[-1,0,0],[0,0,1],[0,-1,0]],[[0,0,-1],[-1,0,0],[0,-1,0]]]; // normal, right, down
const GEO=[],KEY={};
FACES.forEach(([n,r,d],f)=>{for(let i=0;i<9;i++){const o=add(mul(r,i%3-1),mul(d,(i/3|0)-1));const p=add(n,o);
  GEO.push({f,p,n,r,d,c:add(mul(n,1.5),o)});KEY[p+'|'+n]=f*9+i;}});
const turn=(v,n)=>{const c=crs(n,v),k=dot(n,v);return [n[0]*k-c[0],n[1]*k-c[1],n[2]*k-c[2]];}; // a quarter turn clockwise seen from n
const ID=Int16Array.from({length:54},(_,i)=>i);
const comp=(a,b)=>{const c=new Int16Array(54);for(let j=0;j<54;j++)c[j]=a[b[j]];return c;};
const appl=(s,P)=>{const o=new Int8Array(54);for(let j=0;j<54;j++)o[j]=s[P[j]];return o;};
function qperm(n,sel){const P=Int16Array.from(ID);for(let i=0;i<54;i++){const g=GEO[i];if(sel(g.p))P[KEY[turn(g.p,n)+'|'+turn(g.n,n)]]=i;}return P;}
const NRM={U:[0,1,0],D:[0,-1,0],R:[1,0,0],L:[-1,0,0],F:[0,0,1],B:[0,0,-1]};
const BASE={U:['U',p=>p[1]===1],D:['D',p=>p[1]===-1],R:['R',p=>p[0]===1],L:['L',p=>p[0]===-1],F:['F',p=>p[2]===1],B:['B',p=>p[2]===-1],
  M:['L',p=>p[0]===0],E:['D',p=>p[1]===0],S:['F',p=>p[2]===0],
  r:['R',p=>p[0]>=0],l:['L',p=>p[0]<=0],u:['U',p=>p[1]>=0],d:['D',p=>p[1]<=0],f:['F',p=>p[2]>=0],b:['B',p=>p[2]<=0],
  x:['R',()=>true],y:['U',()=>true],z:['F',()=>true]};
const GRP={R:0,L:0,M:0,r:0,l:0,x:0,U:1,D:1,E:1,u:1,d:1,y:1,F:2,B:2,S:2,f:2,b:2,z:2};
/* what each turn is in plain face turns: M = R L' x', r = L x ... (rotations turn no layer) */
const EMIT={U:[['U',1]],D:[['D',1]],R:[['R',1]],L:[['L',1]],F:[['F',1]],B:[['B',1]],M:[['R',1],['L',-1]],E:[['U',1],['D',-1]],S:[['F',-1],['B',1]],
  r:[['L',1]],l:[['R',1]],u:[['D',1]],d:[['U',1]],f:[['B',1]],b:[['F',1]],x:[],y:[],z:[]};
const SUF=['','','2',"'"];
const PERM={},TOK=[];
Object.keys(BASE).forEach((k,bi)=>{const [ax,sel]=BASE[k],p1=qperm(NRM[ax],sel),p2=comp(p1,p1),p3=comp(p2,p1);PERM[k]=[ID,p1,p2,p3];
  const c='URFDLB'.includes(k)?(k==='B'?1.25:k==='D'?1.1:1):'MES'.includes(k)?1.4:'xyz'.includes(k)?1.6:1.3;
  [1,2,3].forEach(a=>TOK.push({k,a,P:PERM[k][a],c,g:GRP[k],bi,name:k+SUF[a]}));});
const ROT=[ID];{const seen=new Set([ID.join()]);for(let i=0;i<ROT.length;i++)for(const g of [PERM.x[1],PERM.y[1]]){const q=comp(ROT[i],g),k=q.join();if(!seen.has(k)){seen.add(k);ROT.push(q);}}}
const SOLVED=Int8Array.from({length:54},(_,i)=>i/9|0);
const isSolvedS=s=>{for(let f=0;f<6;f++)for(let i=0;i<9;i++)if(s[f*9+i]!==s[f*9+4])return false;return true;};
function algTokens(str){return String(str||'').replace(/[()\[\]]/g,' ').trim().split(/\s+/).filter(Boolean).map(t=>{
  const m=t.match(/^([URFDLB])w(2'|'2|2|')?$/)||t.match(/^([URFDLBMESxyzurfdlb])(2'|'2|2|')?$/);if(!m)throw new Error('Unknown move "'+t+'"');
  const k=/w/.test(t)?m[1].toLowerCase():m[1];return [k,m[2]==="'"?3:m[2]?2:1];});}
const stateFrom=scr=>{let s=SOLVED;for(const [k,a] of algTokens(scr))s=appl(s,PERM[k][a]);return s;};
/* model-frame turns -> WCA face turns, using the center colors to know which side is where */
function emitSeq(s,seq){const out=[];for(const t of seq){for(const [mf,sg] of EMIT[t.k]){const a=((t.a*sg)%4+4)%4;out.push(FN[s[FN.indexOf(mf)*9+4]]+SUF[a]);}s=appl(s,t.P);}return out;}

/* best sequence (up to 3 turns, plus a whole-cube rotation after losing the cube) that explains what the camera sees */
function search(H,idx,val,rots,deep){
  const n=idx.length;let best={cost:1e9,m:99,seq:[],state:H,rot:ID};
  const ev=(s,seq,c0,rot)=>{let m=0;for(let k=0;k<n;k++)if(s[idx[k]]!==val[k])m++;const c=m*4+c0;if(c<best.cost)best={cost:c,m,seq,state:s,rot};};
  const ok=(a,b)=>a.g!==b.g||a.bi<b.bi;
  for(const r of rots){const s0=r===ID?H:appl(H,r),rc=r===ID?0:0.5;ev(s0,[],rc,r);
    for(const t1 of TOK){const s1=appl(s0,t1.P);ev(s1,[t1],rc+t1.c,r);
      for(const t2 of TOK){if(!ok(t1,t2))continue;const c2=rc+t1.c+t2.c;if(c2>=best.cost)continue;const s2=appl(s1,t2.P);ev(s2,[t1,t2],c2,r);
        if(!deep)continue;
        for(const t3 of TOK){if(!ok(t2,t3))continue;const c3=c2+t3.c;if(c3>=best.cost)continue;let m=0;const P=t3.P;
          for(let k=0;k<n;k++)if(s2[P[idx[k]]]!==val[k]){m++;if(m*4+c3>=best.cost)break;}
          if(m*4+c3<best.cost)best={cost:m*4+c3,m,seq:[t1,t2,t3],state:appl(s2,P),rot:r};}}}}
  return best;}

/* ---------- color: hue-saturation-value features, learned per cube and light ---------- */
const DEFHSV=[[0,0.05,0.9],[350,0.8,0.65],[145,0.8,0.6],[55,0.8,0.88],[22,0.85,0.92],[215,0.85,0.65]];
const VW=0.8;
const featHSV=(h,s,v)=>[s*Math.cos(h*Math.PI/180),s*Math.sin(h*Math.PI/180),VW*v];
function featRGB(r,g,b){const mx=Math.max(r,g,b),mn=Math.min(r,g,b),d=mx-mn;let h=0;if(d>1e-5)h=mx===r?(g-b)/d:mx===g?2+(b-r)/d:4+(r-g)/d;
  const a=h*Math.PI/3,s=mx>1e-5?d/mx:0;return [s*Math.cos(a),s*Math.sin(a),VW*mx];}
const WGSL=`
struct Prm{W:u32,H:u32,thr:f32,vmin:f32,gains:vec4<f32>,refs:array<vec4<f32>,6>};
@group(0) @binding(0) var tex:texture_2d<f32>;
@group(0) @binding(1) var smp:sampler;
@group(0) @binding(2) var<storage,read_write> outb:array<u32>;
@group(0) @binding(3) var<uniform> prm:Prm;
fn feat(c:vec3<f32>)->vec3<f32>{
  let mx=max(c.r,max(c.g,c.b));let mn=min(c.r,min(c.g,c.b));let d=mx-mn;var h=0.0;
  if(d>1e-5){if(mx==c.r){h=(c.g-c.b)/d;}else if(mx==c.g){h=2.0+(c.b-c.r)/d;}else{h=4.0+(c.r-c.g)/d;}}
  let a=h*1.0471976;var s=0.0;if(mx>1e-5){s=d/mx;}
  return vec3<f32>(s*cos(a),s*sin(a),0.8*mx);}
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id:vec3<u32>){
  if(id.x>=prm.W||id.y>=prm.H){return;}
  let sz=vec2<f32>(f32(prm.W),f32(prm.H));let uv=(vec2<f32>(id.xy)+0.5)/sz;let o=0.25/sz;
  var c=(textureSampleLevel(tex,smp,uv+vec2<f32>(-o.x,-o.y),0.0).rgb+textureSampleLevel(tex,smp,uv+vec2<f32>(o.x,-o.y),0.0).rgb
        +textureSampleLevel(tex,smp,uv+vec2<f32>(-o.x,o.y),0.0).rgb+textureSampleLevel(tex,smp,uv+vec2<f32>(o.x,o.y),0.0).rgb)*0.25;
  c=clamp(c*prm.gains.rgb,vec3<f32>(0.0),vec3<f32>(1.0));
  var best=255u;var bd=prm.thr;let mx=max(c.r,max(c.g,c.b));let mn=min(c.r,min(c.g,c.b));
  if(mx>=prm.vmin){let s=(mx-mn)/mx;
    if(s<0.28){if(mx>=prm.gains.w){best=0u;}}
    else{let f=feat(c);for(var k=1u;k<6u;k++){let dd=distance(f,prm.refs[k].xyz);if(dd<bd){bd=dd;best=k;}}}}
  let q=vec3<u32>(c*255.0+0.5);
  outb[id.y*prm.W+id.x]=(best<<24u)|(q.r<<16u)|(q.g<<8u)|q.b;}`;

class Vision{
  constructor(){this.cv=document.createElement('canvas');this.cx=this.cv.getContext('2d',{willReadFrequently:true});
    this.refs=DEFHSV.map(x=>featHSV(...x));this.gains=[1,1,1];this.thr=0.45;this.wmin=0.45;this.vmin=0.15;this.gpu=null;this.size=360;}
  async useGPU(){if(this.gpuTried)return !!this.gpu;this.gpuTried=true;
    try{if(!navigator.gpu)return false;const ad=await navigator.gpu.requestAdapter();if(!ad)return false;const dev=await ad.requestDevice();
      const pipe=await dev.createComputePipelineAsync({layout:'auto',compute:{module:dev.createShaderModule({code:WGSL}),entryPoint:'main'}});
      this.gpu={dev,pipe,smp:dev.createSampler({magFilter:'linear',minFilter:'linear'}),ub:dev.createBuffer({size:128,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST})};
      dev.lost.then(()=>{this.gpu=null;});return true;}catch(e){this.gpu=null;return false;}}
  /* starts reading the frame right away (before any await), so the caller can hand in a canvas that changes next */
  grab(src){const sw=src.videoWidth||src.width,sh=src.videoHeight||src.height;if(!sw||!sh)return null;
    const k=Math.min(1,this.size/Math.max(sw,sh)),W=Math.round(sw*k),H=Math.round(sh*k);
    if(this.gpu){try{return this.gpuRun(src,sw,sh,W,H);}catch(e){this.gpu=null;}}
    if(this.cv.width!==W||this.cv.height!==H){this.cv.width=W;this.cv.height=H;}
    this.cx.drawImage(src,0,0,W,H);return Promise.resolve(this.cpuRun(this.cx.getImageData(0,0,W,H).data,W,H));}
  cpuRun(d,W,H){const n=W*H,lab=new Uint8Array(n),rgb=new Uint8Array(n*3),[gr,gg,gb]=this.gains,R=this.refs,t2=this.thr*this.thr,vm=this.vmin,wm=this.wmin;
    for(let i=0;i<n;i++){let r=d[i*4]*gr,g=d[i*4+1]*gg,b=d[i*4+2]*gb;if(r>255)r=255;if(g>255)g=255;if(b>255)b=255;rgb[i*3]=r;rgb[i*3+1]=g;rgb[i*3+2]=b;
      r/=255;g/=255;b/=255;const mx=r>g?(r>b?r:b):(g>b?g:b);let l=255;
      if(mx>=vm){const mn=r<g?(r<b?r:b):(g<b?g:b),dd=mx-mn;let h=0;if(dd>1e-5)h=mx===r?(g-b)/dd:mx===g?2+(b-r)/dd:4+(r-g)/dd;
        const a=h*1.0471976,s=dd/mx;
        if(s<0.28){if(mx>=wm)l=0;}
        else{const f0=s*Math.cos(a),f1=s*Math.sin(a),f2=VW*mx;let bd=t2;for(let k=1;k<6;k++){const q=R[k],x=f0-q[0],y=f1-q[1],z=f2-q[2],e=x*x+y*y+z*z;if(e<bd){bd=e;l=k;}}}}
      lab[i]=l;}
    return {lab,rgb,seg:segOf(rgb,n,wm),W,H};}
  gpuRun(src,sw,sh,W,H){const G=this.gpu,dev=G.dev;
    if(!G.tex||G.tw!==sw||G.th!==sh){if(G.tex)G.tex.destroy();G.tex=dev.createTexture({size:[sw,sh],format:'rgba8unorm',usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST|GPUTextureUsage.RENDER_ATTACHMENT});G.tw=sw;G.th=sh;G.bg=null;}
    if(!G.ob||G.n!==W*H){if(G.ob){G.ob.destroy();G.rb.destroy();}G.n=W*H;
      G.ob=dev.createBuffer({size:W*H*4,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC});G.rb=dev.createBuffer({size:W*H*4,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});G.bg=null;}
    if(!G.bg)G.bg=dev.createBindGroup({layout:G.pipe.getBindGroupLayout(0),entries:[{binding:0,resource:G.tex.createView()},{binding:1,resource:G.smp},{binding:2,resource:{buffer:G.ob}},{binding:3,resource:{buffer:G.ub}}]});
    dev.queue.copyExternalImageToTexture({source:src},{texture:G.tex},[sw,sh]);
    const u=new ArrayBuffer(128),dv=new DataView(u);dv.setUint32(0,W,true);dv.setUint32(4,H,true);dv.setFloat32(8,this.thr,true);dv.setFloat32(12,this.vmin,true);
    this.gains.forEach((g,i)=>dv.setFloat32(16+i*4,g,true));dv.setFloat32(28,this.wmin,true);this.refs.forEach((r,k)=>r.forEach((v,j)=>dv.setFloat32(32+k*16+j*4,v,true)));
    dev.queue.writeBuffer(G.ub,0,u);
    const ce=dev.createCommandEncoder(),p=ce.beginComputePass();p.setPipeline(G.pipe);p.setBindGroup(0,G.bg);p.dispatchWorkgroups(Math.ceil(W/8),Math.ceil(H/8));p.end();
    ce.copyBufferToBuffer(G.ob,0,G.rb,0,W*H*4);dev.queue.submit([ce.finish()]);
    return G.rb.mapAsync(GPUMapMode.READ).then(()=>{const a=new Uint32Array(G.rb.getMappedRange().slice(0));G.rb.unmap();
      const n=W*H,lab=new Uint8Array(n),rgb=new Uint8Array(n*3);for(let i=0;i<n;i++){const v=a[i];lab[i]=v>>>24;rgb[i*3]=(v>>>16)&255;rgb[i*3+1]=(v>>>8)&255;rgb[i*3+2]=v&255;}
      return {lab,rgb,seg:segOf(rgb,n,this.wmin),W,H};});}
}

/* ---------- regions of one hue (for finding stickers): 0 = white-ish, 1..12 = 30-degree hue bins, 255 = dark or gray ---------- */
function segOf(rgb,n,wm){const seg=new Uint8Array(n);
  for(let i=0;i<n;i++){const r=rgb[i*3]/255,g=rgb[i*3+1]/255,b=rgb[i*3+2]/255,mx=r>g?(r>b?r:b):(g>b?g:b),mn=r<g?(r<b?r:b):(g<b?g:b),d=mx-mn,s=mx>0?d/mx:0;
    if(mx<0.12){seg[i]=255;continue;}if(s<0.28){seg[i]=mx>=wm?0:255;continue;}
    let h=d>1e-5?(mx===r?(g-b)/d:mx===g?2+(b-r)/d:4+(r-g)/d):0;h=(h*60+375)%360;seg[i]=1+Math.floor(h/30);}
  return seg;}
/* ---------- sticker blobs (connected pixels of one color) ---------- */
function findBlobs(lab,W,H){const n=W*H,id=new Int32Array(n).fill(-1),par=[];const find=x=>{while(par[x]!==x){par[x]=par[par[x]];x=par[x];}return x;};
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=y*W+x,l=lab[i];if(l===255)continue;
    const a=x>0&&lab[i-1]===l?id[i-1]:-1,b=y>0&&lab[i-W]===l?id[i-W]:-1;
    if(a<0&&b<0){id[i]=par.length;par.push(par.length);}else if(a>=0&&b>=0){id[i]=a;const ra=find(a),rb=find(b);if(ra!==rb)par[rb]=ra;}else id[i]=a>=0?a:b;}
  const st=new Map();
  for(let i=0;i<n;i++){if(id[i]<0)continue;const r=find(id[i]);let o=st.get(r);if(!o){o={l:lab[i],a:0,sx:0,sy:0,x0:1e9,y0:1e9,x1:-1,y1:-1};st.set(r,o);}
    const x=i%W,y=(i/W)|0;o.a++;o.sx+=x;o.sy+=y;if(x<o.x0)o.x0=x;if(x>o.x1)o.x1=x;if(y<o.y0)o.y0=y;if(y>o.y1)o.y1=y;}
  const out=[];for(const o of st.values()){if(o.a<6)continue;const bw=o.x1-o.x0+1,bh=o.y1-o.y0+1;
    out.push({l:o.l,a:o.a,x:o.sx/o.a,y:o.sy/o.a,fill:o.a/(bw*bh),asp:Math.max(bw,bh)/Math.min(bw,bh)});}
  return out;}
const stickerish=(b,lo,hi)=>b.a>=lo&&b.a<=hi&&b.fill>0.42&&b.asp<3.2;

/* ---------- 3D pose: yaw, pitch, roll, scale (px per sticker), center; mild perspective ---------- */
function rotM(P){const cy=Math.cos(P.yaw),sy=Math.sin(P.yaw),cp=Math.cos(P.pitch),sp=Math.sin(P.pitch),cr=Math.cos(P.roll),sr=Math.sin(P.roll);
  // Rz(roll) * Rx(pitch) * Ry(yaw)
  const a=[cy,0,sy, sp*sy,cp,-sp*cy, -cp*sy,sp,cp*cy];
  return [cr*a[0]-sr*a[3],cr*a[1]-sr*a[4],cr*a[2]-sr*a[5], sr*a[0]+cr*a[3],sr*a[1]+cr*a[4],sr*a[2]+cr*a[5], a[6],a[7],a[8]];}
const prj=(P,R,v)=>{const X=R[0]*v[0]+R[1]*v[1]+R[2]*v[2],Y=R[3]*v[0]+R[4]*v[1]+R[5]*v[2],Z=R[6]*v[0]+R[7]*v[1]+R[8]*v[2],m=P.d/(P.d-Z);return [P.ox+m*(P.tx-P.ox+P.s*X),P.oy+m*(P.ty-P.oy-P.s*Y),Z];}; // true perspective about the picture's center
function project(P){const R=rotM(P),x=new Float32Array(54),y=new Float32Array(54),v=new Float32Array(54);
  for(let i=0;i<54;i++){const g=GEO[i],q=prj(P,R,g.c);x[i]=q[0];y[i]=q[1];v[i]=R[6]*g.n[0]+R[7]*g.n[1]+R[8]*g.n[2];}
  let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;for(const a of [-1.5,1.5])for(const b of [-1.5,1.5])for(const c of [-1.5,1.5]){const q=prj(P,R,[a,b,c]);x0=Math.min(x0,q[0]);x1=Math.max(x1,q[0]);y0=Math.min(y0,q[1]);y1=Math.max(y1,q[1]);}
  return {x,y,v,R,box:[x0,y0,x1,y1]};}
function poseCost(P,B,F,full){const pr=project(P),{seg:lab,W,H}=F;let sp=0,np=0;const vis=[];
  for(let i=0;i<54;i++){const v=pr.v[i];if(v<0.25)continue;vis.push(i);const w=Math.min(1,Math.max(0.15,(v-0.1)/0.25));let bd=1e18;
    for(const b of B){const dx=b.x-pr.x[i],dy=b.y-pr.y[i],d=dx*dx+dy*dy;if(d<bd)bd=d;}
    let e=Math.min(Math.sqrt(bd)/P.s,0.45),e2=e*e;
    // a solved side of a stickerless cube is one big blob: still count its color as cube
    if(e2>0.02){const xi=Math.round(pr.x[i]),yi=Math.round(pr.y[i]);if(xi>=0&&yi>=0&&xi<W&&yi<H&&lab[yi*W+xi]!==255)e2=Math.min(e2,0.07);}
    sp+=w*e2;np+=w;}
  if(np<5)return 1;
  let sb=0,nb=0;const [x0,y0,x1,y1]=pr.box;
  const amin=0.25*(0.8*P.s)**2;
  for(const b of B){if(b.a<amin||b.x<x0||b.x>x1||b.y<y0||b.y>y1)continue;let bd=1e18;for(const i of vis){const dx=b.x-pr.x[i],dy=b.y-pr.y[i],d=dx*dx+dy*dy;if(d<bd)bd=d;}
    const e=Math.min(Math.sqrt(bd)/P.s,0.45);sb+=e*e;nb++;}
  let extra=0;
  if(full){/* checks that need no blobs (same-color stickers of a stickerless cube merge into one blob):
      each sticker's area is one color, and just past the cube's outline the edge sticker's color does not go on */
    const lab2=(x,y)=>{x=Math.round(x);y=Math.round(y);return x<0||y<0||x>=W||y>=H?255:lab[y*W+x];};
    let pin=0,nin=0,pout=0,nout=0;
    for(const i of vis){if(pr.v[i]<0.3)continue;const g=GEO[i],lc=lab2(pr.x[i],pr.y[i]),k=i%9,row=(k/3)|0,col=k%3;
      for(const [a,b] of [[.28,.28],[-.28,.28],[.28,-.28],[-.28,-.28]]){const q=prj(P,pr.R,add(g.c,add(mul(g.r,a),mul(g.d,b))));const l=lab2(q[0],q[1]);nin++;if(l===255||l!==lc)pin++;}
      for(const [on,o] of [[col===0,mul(g.r,-1)],[col===2,g.r],[row===0,mul(g.d,-1)],[row===2,g.d]]){if(!on)continue;
        if(pr.R[6]*o[0]+pr.R[7]*o[1]+pr.R[8]*o[2]>0.05)continue;const q=prj(P,pr.R,add(g.c,mul(o,0.66)));nout++;if(lc!==255&&lab2(q[0],q[1])===lc)pout++;}}
    extra=0.08*(nin?pin/nin:0)+0.08*(nout?pout/nout:0);}
  // a held cube shows at least two sides: a one-side fit is usually a wrong one
  if(typeof full==='object')Object.assign(full,{pts:sp/np,blobs:0.5*(nb?sb/nb:0.2),nb,few:vis.length<14,extra,nvis:vis.length});
  return sp/np+0.5*(nb?sb/nb:0.2)+(vis.length<14?0.05:0)+extra;}
function refine(P,B,F,st,iters){let c=poseCost(P,B,F,true);st={...st};const K=['yaw','pitch','roll','s','tx','ty','d'];
  for(let it=0;it<iters;it++){let imp=false;
    for(const k of K)for(const sg of [1,-1]){const Q={...P};Q[k]+=k==='s'?P.s*st.s*sg:k[0]==='t'?P.s*st.t*sg:k==='d'?P.d*st.s*2*sg:st.a*sg;if(Q.d<5||Q.d>40)continue;const cq=poseCost(Q,B,F,true);if(cq<c){c=cq;P=Q;imp=true;}}
    if(!imp){st.a/=2;st.s/=2;st.t/=2;if(st.a<0.006)break;}}
  return {P,c};}
const DEG=Math.PI/180;
function acquire(B,F,box){const [bx0,by0,bx1,by1]=box,size=Math.max(bx1-bx0,by1-by0);
  // size and center come from the stickers themselves, not from the search box (it may include other things)
  const inb=B.filter(b=>b.x>bx0&&b.x<bx1&&b.y>by0&&b.y<by1),sq=inb.map(b=>Math.sqrt(b.a)).sort((a,b)=>a-b);
  const s0=sq.length>=3?sq[Math.floor(sq.length*0.75)]/0.8:size/4.2;
  let cx=(bx0+bx1)/2,cy=(by0+by1)/2;if(inb.length>=3){const xs=inb.map(b=>b.x).sort((a,b)=>a-b),ys=inb.map(b=>b.y).sort((a,b)=>a-b);cx=xs[xs.length>>1];cy=ys[ys.length>>1];}
  const cand=[];
  for(const sc of [0.8,1,1.25])for(let yaw=-45;yaw<=45;yaw+=15)for(let pitch=-60;pitch<=60;pitch+=15)for(let roll=-30;roll<=30;roll+=15){
    const s=s0*sc;for(const [dx,dy] of [[0,0],[0.75,0],[-0.75,0],[0,0.75],[0,-0.75],[0.75,0.75],[-0.75,0.75],[0.75,-0.75],[-0.75,-0.75]]){const P={yaw:yaw*DEG,pitch:pitch*DEG,roll:roll*DEG,s,tx:cx+dx*s,ty:cy+dy*s,d:16,ox:F.W/2,oy:F.H/2};cand.push([poseCost(P,B,F),P]);}}
  cand.sort((a,b)=>a[0]-b[0]);let best={c:1e9};
  for(const [,P] of cand.slice(0,24)){const r=refine(P,B,F,{a:0.12,s:0.08,t:0.3},40);if(r.c<best.c)best=r;}
  return best;}
/* where could the cube be? Group sticker-like blobs that sit next to each other; each big group is a candidate (most first) */
function autoBoxes(B,W,H){const ok=B.filter(b=>stickerish(b,10,W*H/30)),n=ok.length;if(n<4)return [];
  const g=new Int32Array(n).fill(-1),out=[];let k=0;
  for(let i=0;i<n;i++){if(g[i]>=0)continue;g[i]=k;const st=[i],mem=[];
    while(st.length){const j=st.pop();mem.push(ok[j]);
      for(let q=0;q<n;q++)if(g[q]<0&&Math.hypot(ok[q].x-ok[j].x,ok[q].y-ok[j].y)<2.2*Math.max(Math.sqrt(ok[q].a),Math.sqrt(ok[j].a))){g[q]=k;st.push(q);}}
    k++;if(mem.length<4)continue;
    let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;for(const b of mem){x0=Math.min(x0,b.x);x1=Math.max(x1,b.x);y0=Math.min(y0,b.y);y1=Math.max(y1,b.y);}
    const med=Math.sqrt(mem.map(b=>b.a).sort((a,b)=>a-b)[mem.length>>1]),c=[(x0+x1)/2,(y0+y1)/2],h=Math.max(x1-x0,y1-y0)/2+med*1.2;
    out.push({n:mem.length,box:[c[0]-h,c[1]-h,c[0]+h,c[1]+h]});}
  return out.sort((a,b)=>b.n-a.n).slice(0,4).map(o=>o.box);}
/* find the cube anywhere in the frame (or in a box the user drew): try each candidate, keep the best 3D fit */
function locate(B,F,boxes){let best={c:1e9,P:null};
  for(const box of boxes){const side=Math.max(box[2]-box[0],box[3]-box[1]);
    const Bf=B.filter(b=>stickerish(b,12,(side/3)**2)&&b.x>box[0]&&b.x<box[2]&&b.y>box[1]&&b.y<box[3]);if(Bf.length<3)continue;
    const r=acquire(Bf,F,box);if(r.c<best.c)best={...r,box};if(best.c<0.02)break;}
  return best;}

/* ---------- read the sticker colors at the fitted pose ---------- */
function readStickers(P,F){const pr=project(P),{lab,rgb,W,H}=F,out=[];
  for(let i=0;i<54;i++){const v=pr.v[i];if(v<0.3)continue;const r=Math.max(1.2,0.2*P.s*Math.sqrt(v)),cx=pr.x[i],cy=pr.y[i];
    const cnt=new Int32Array(7),sum=new Float64Array(21);let tot=0;
    for(let y=Math.ceil(cy-r);y<=cy+r;y++){if(y<0||y>=H)continue;for(let x=Math.ceil(cx-r);x<=cx+r;x++){if(x<0||x>=W)continue;const p=y*W+x,l=lab[p]===255?6:lab[p];
      cnt[l]++;sum[l*3]+=rgb[p*3];sum[l*3+1]+=rgb[p*3+1];sum[l*3+2]+=rgb[p*3+2];tot++;}}
    if(tot<4)continue;let k=0;for(let j=1;j<6;j++)if(cnt[j]>cnt[k])k=j;
    const all=[0,1,2].map(c=>{let s=0;for(let j=0;j<7;j++)s+=sum[j*3+c];return s/tot;});
    const conf=cnt[k]/tot>=0.6;out.push({i,lab:conf?k:-1,col:cnt[k]?[sum[k*3]/cnt[k],sum[k*3+1]/cnt[k],sum[k*3+2]/cnt[k]]:all,all,x:cx,y:cy,v});}
  return out;}

/* ---------- the engine ---------- */
class Engine{
  constructor(V,o){this.V=V;this.mode=o.mode||'video';this.relax=o.relax??true;this.box=o.box||null;this.minDt=o.minDt||0.045;this.reset(o.start||SOLVED);}
  reset(start){this.A0=start;this.H=null;this.P=null;this.lostN=0;this.reacq=false;this.hist=[];this.moves=[];this.motion=null;this.pend=null;this.status='search';this.R=[];this.lostAt=null;this.adaptN=0;this.prev=null;}
  get solved(){return !!this.H&&isSolvedS(this.H);}
  async find(src){const pf=this.V.grab(src);if(!pf)return null;const F=await pf;this.F=F;const B=findBlobs(F.seg,F.W,F.H);
    const ub=this.box?this.box.map((v,i)=>v*(i%2?F.H:F.W)):null,boxes=ub?[ub]:autoBoxes(B,F.W,F.H);const r=locate(B,F,boxes);this.cost=r.c;this.nBox=boxes.length;
    this.P=r.P&&r.c<0.055?r.P:null;this.R=this.P?readStickers(this.P,F):[];this.status='track';return this.P;}
  async process(src,t){const pf=this.V.grab(src);if(!pf)return;const F=await pf;this.F=F;const B=findBlobs(F.seg,F.W,F.H);this.B=B;
    if(this.P){const e=(0.82*this.P.s)**2,[x0,y0,x1,y1]=project(this.P).box,m=this.P.s;
      const Bf=B.filter(b=>stickerish(b,e*0.08,e*2.6)&&b.x>x0-m&&b.x<x1+m&&b.y>y0-m&&b.y<y1+m);
      const r=refine(this.P,Bf,F,{a:0.05,s:0.04,t:0.15},14);
      this.cost=r.c;if(r.c<0.065){this.P=r.P;this.lostN=0;}else{if(++this.lostN>5){this.P=null;if(this.H)this.reacq=true;}}}
    if(!this.P){const ub=this.box?this.box.map((v,i)=>v*(i%2?F.H:F.W)):null;
      // a box the user drew is used alone; the live guide square is tried first, then anywhere else in view
      const boxes=ub&&this.mode!=='live'?[ub]:[...(ub?[ub]:[]),...autoBoxes(B,F.W,F.H)];
      if(!boxes.length){this.status='search';this.R=[];return;}
      const r=locate(B,F,boxes);this.cost=r.c;const box=ub||boxes[0],side=Math.max(box[2]-box[0],box[3]-box[1]);
      if(r.P&&r.c<0.055){this.P=r.P;this.lostN=0;}
      else if(this.mode==='live'&&ub&&!this.H){const P={yaw:0,pitch:30*DEG,roll:0,d:16,ox:F.W/2,oy:F.H/2,s:side/4.4,tx:(box[0]+box[2])/2,ty:(box[1]+box[3])/2};
        const R=readStickers(P,F);if(R.filter(x=>x.lab>=0).length>=14)this.P=P;}
      if(!this.P){this.status='search';this.R=[];return;}}
    const R=readStickers(this.P,F);this.R=R;
    if(!this.H){this.init(R);return;}
    this.track(R,t);}
  /* first look: which way is the cube held? Try all 24 and keep the one whose colors group best. That also teaches the engine this cube's colors in this light. */
  init(R){const use=R.filter(r=>r.v>0.4);if(use.length<12){this.status='search';return;}
    const f=use.map(r=>featRGB(r.all[0]/255,r.all[1]/255,r.all[2]/255)),D=DEFHSV.map(x=>featHSV(...x));
    let best=null;
    for(const rho of ROT){const S=appl(this.A0,rho),m=Array.from({length:6},()=>[0,0,0,0]);
      use.forEach((r,j)=>{const c=S[r.i],q=m[c];q[0]+=f[j][0];q[1]+=f[j][1];q[2]+=f[j][2];q[3]++;});
      let cost=0;m.forEach((q,c)=>{if(!q[3])return;for(let a=0;a<3;a++)q[a]/=q[3];const d=D[c];cost+=0.35*q[3]*((q[0]-d[0])**2+(q[1]-d[1])**2+(q[2]-d[2])**2);});
      use.forEach((r,j)=>{const q=m[S[r.i]];cost+=(f[j][0]-q[0])**2+(f[j][1]-q[1])**2+(f[j][2]-q[2])**2;});
      if(!best||cost<best.cost)best={cost,S};}
    // colors that don't group cleanly mean a bad fit (or bad light): wait for a better frame
    {let sp=0;const m=Array.from({length:6},()=>[0,0,0,0]);use.forEach((r,j)=>{const q=m[best.S[r.i]];for(let a=0;a<3;a++)q[a]+=f[j][a];q[3]++;});
      use.forEach((r,j)=>{const q=m[best.S[r.i]];sp+=Math.hypot(f[j][0]-q[0]/q[3],f[j][1]-q[1]/q[3],f[j][2]-q[2]/q[3]);});
      this.initSpread=sp/use.length;if(this.log)this.log.push(['init',+this.initSpread.toFixed(3),use.length]);if(this.initSpread>0.12){this.P=null;this.status='search';return;}}
    // white balance from the white stickers, then this cube's own color centers
    const V=this.V,wh=use.filter(r=>best.S[r.i]===0);
    if(wh.length>=2){const m=[0,1,2].map(c=>wh.reduce((s,r)=>s+r.all[c],0)/wh.length),avg=(m[0]+m[1]+m[2])/3;
      const g=m.map(v=>Math.min(1.6,Math.max(0.6,avg/Math.max(1,v))));V.gains=V.gains.map((x,c)=>x*g[c]);
      use.forEach(r=>{r.all=r.all.map((v,c)=>Math.min(255,v*g[c]));});
      V.wmin=Math.max(0.18,Math.min(0.5,0.6*Math.min(...wh.map(r=>Math.max(...r.all)/255))));}
    for(let c=0;c<6;c++){const rs=use.filter(r=>best.S[r.i]===c);if(!rs.length)continue;
      const m=[0,1,2].map(k=>rs.reduce((s,r)=>s+r.all[k],0)/rs.length/255);const fq=featRGB(...m);V.refs[c]=V.refs[c].map((v,k)=>0.25*v+0.75*fq[k]);}
    this.H=best.S;this.status='track';this.hist=[];}
  track(R,t){const seen=new Set();
    for(const r of R){seen.add(r.i);const h=this.hist[r.i]||(this.hist[r.i]={l:-1,n:0,t0:t});
      if(r.lab>=0){if(h.l===r.lab)h.n++;else{h.l=r.lab;h.n=1;h.t0=t;}}else{h.l=-1;h.n=0;}}
    for(let i=0;i<54;i++)if(!seen.has(i)&&this.hist[i])this.hist[i].l=-1;
    const idx=[],val=[];let mism=0,moving=false,tSet=-1;
    for(const r of R){const h=this.hist[r.i];
      if(h.l>=0&&h.n>=2&&t-h.t0>=this.minDt-1e-6){idx.push(r.i);val.push(h.l);if(this.H[r.i]!==h.l){mism++;tSet=Math.max(tSet,h.t0);}}
      else if(r.lab>=0&&this.H[r.i]!==r.lab)moving=true;}
    if((moving||mism)&&this.motion==null)this.motion=t;
    this.status=this.reacq?'search':'track';
    if(!mism&&!this.reacq){if(!moving)this.motion=null;this.pend=null;if(idx.length>=12&&++this.adaptN%8===0)this.adapt(R);return;}
    if(idx.length<9)return;
    const tol=idx.length>=22?1:0;
    let b=search(this.H,idx,val,this.reacq?ROT:[ID],false);
    if(b.m>tol&&!this.reacq){const b3=search(this.H,idx,val,[ID],true);if(b3.cost<b.cost)b=b3;}
    if(this.log)this.log.push([+t.toFixed(3),idx.length,mism,b.m,b.seq.map(x=>x.name).join(' '),idx.map((i,k)=>b.state[i]!==val[k]?i+':'+b.state[i]+'>'+val[k]:'').filter(Boolean).join(' ')]);
    // fast turning leaves a stray sticker or two mid-turn: take a sequence that explains nearly everything
    const good=b.m<=tol||(this.relax&&idx.length>=12&&b.m<=2&&b.m*4<=mism);
    if(good&&(b.seq.length||b.rot!==ID)){
      const start=b.rot===ID?this.H:appl(this.H,b.rot),mv=emitSeq(start,b.seq),t1=tSet>0?tSet:t,t0=Math.min(this.motion??t1,t1);
      this.prev={H:this.H,n:this.moves.length,t0};
      mv.forEach((m,k)=>{const tm=mv.length>1?t0+(t1-t0)*(k+1)/mv.length:t1;this.moves.push({m,t:tm});if(this.onMove)this.onMove(m,tm);});
      this.H=b.state;this.motion=null;this.pend=null;this.reacq=false;this.lostAt=null;return;}
    if(good){this.reacq=false;this.pend=null;return;}
    // nothing fits: maybe the last turn we accepted was a mid-turn misread. Re-explain from the state before it, and replace it if that works
    if(this.prev&&!this.reacq){const P0=this.prev,b2=search(P0.H,idx,val,[ID],true);
      if(b2.m<=tol&&b2.seq.length){const gone=this.moves.splice(P0.n);
        if(this.onMove)gone.slice().reverse().forEach(x=>this.onMove(x.m[0]+SUF[(4-(x.m.endsWith("'")?3:x.m.endsWith('2')?2:1))%4],t));
        const mv=emitSeq(P0.H,b2.seq),t1=tSet>0?tSet:t;mv.forEach((m,k)=>{const tm=P0.t0+(t1-P0.t0)*(k+1)/mv.length;this.moves.push({m,t:tm});if(this.onMove)this.onMove(m,tm);});
        this.H=b2.state;this.prev=null;this.motion=null;this.pend=null;this.lostAt=null;return;}}
    // nothing fits: a misread that stays is corrected; a big mismatch that stays means the camera lost the cube state
    if(!this.pend)this.pend={t};
    else if(mism<=2&&t-this.pend.t>0.8){idx.forEach((i,k)=>{if(this.H[i]!==val[k])this.H[i]=val[k];});this.pend=null;}
    else if(t-this.pend.t>1.5&&this.lostAt==null){this.lostAt=t;this.status='lost';}}
  adapt(R){const V=this.V;for(const r of R){if(r.lab<0||this.H[r.i]!==r.lab)continue;const f=featRGB(r.col[0]/255,r.col[1]/255,r.col[2]/255);
    V.refs[r.lab]=V.refs[r.lab].map((v,k)=>0.97*v+0.03*f[k]);}}
  /* draw what the engine sees onto a canvas laid over the video */
  draw(cx,sx,sy,live){const P=this.P;if(!P){if(live&&this.box){const b=this.box;cx.strokeStyle='rgba(255,255,255,.85)';cx.lineWidth=3;cx.setLineDash([12,8]);
      cx.strokeRect(b[0]*cx.canvas.width,b[1]*cx.canvas.height,(b[2]-b[0])*cx.canvas.width,(b[3]-b[1])*cx.canvas.height);cx.setLineDash([]);}return;}
    const R=rotM(P),col=['#f4f6f8','#e0243c','#1fb85b','#ffd500','#ff7a1a','#2667ff'];cx.lineWidth=1.5;
    for(let i=0;i<54;i++){const g=GEO[i],v=R[6]*g.n[0]+R[7]*g.n[1]+R[8]*g.n[2];if(v<0.3)continue;
      const q=[[-.45,-.45],[.45,-.45],[.45,.45],[-.45,.45]].map(([a,b])=>prj(P,R,add(g.c,add(mul(g.r,a),mul(g.d,b)))));
      cx.beginPath();q.forEach((p,k)=>k?cx.lineTo(p[0]*sx,p[1]*sy):cx.moveTo(p[0]*sx,p[1]*sy));cx.closePath();
      cx.strokeStyle=this.status==='track'?'rgba(47,210,122,.9)':'rgba(255,176,58,.9)';cx.stroke();
      const rd=this.R.find(r=>r.i===i);if(rd&&rd.lab>=0){const c=prj(P,R,g.c);cx.fillStyle=col[rd.lab];cx.beginPath();cx.arc(c[0]*sx,c[1]*sy,Math.max(3,P.s*sx*0.12),0,7);cx.fill();cx.strokeStyle='#000';cx.stroke();}}}
}

/* site model helpers (white bottom) for splits and the 3D replay */
const siteOf=moves=>moves.map(m=>conjZ2(m)[0]);
const BOTTOMS=['','x','x\'','x2','z','z\''];
const rotClone=(s,r)=>{const c=cloneS(s);if(r)applyAlg(c,r);return c;};
const crossOk=s=>okBy(s,st=>st.p[1]===-1&&nz(st.p)<=2);
const slotsOk=s=>[[1,1],[-1,1],[1,-1],[-1,-1]].filter(([x,z])=>okBy(s,st=>st.p[0]===x&&st.p[2]===z&&st.p[1]<1)).length;
function phases(scr,moves){const site=solved();applyAlg(site,conjZ2(scr).join(' '));const states=[cloneS(site)];
  for(const m of siteOf(moves.map(x=>x.m))){applyAlg(site,m);states.push(cloneS(site));}
  let best=null;
  for(const b of BOTTOMS){const rs=states.map(s=>rotClone(s,b));const cr=rs.findIndex(crossOk),f2=rs.findIndex(f2lDone);
    const key=(f2<0?1e6:f2)*1000+(cr<0?999:cr);if(!best||key<best.key)best={key,b,rs,cr};}
  const {rs,cr}=best,mark={};if(cr<0)return {idx:{},bottom:best.b};
  mark.Cross=cr;for(let k=1;k<=4;k++){const i=rs.findIndex((s,j)=>j>=cr&&crossOk(s)&&slotsOk(s)>=k);if(i<0)break;mark['F2L '+k]=Math.max(i,mark[k>1?'F2L '+(k-1):'Cross']);}
  const f2=mark['F2L 4'];if(f2!=null){const o=rs.findIndex((s,j)=>j>=f2&&f2lDone(s)&&topDone(s));if(o>=0){mark.OLL=o;const p=rs.findIndex((s,j)=>j>=o&&isSolved(s));if(p>=0)mark.PLL=p;}}
  return {idx:mark,bottom:best.b};}

/* ======================= Reconstruct a solve from video ======================= */
const V0=new Vision();
function initRecon(){
  const root=document.getElementById('rcRoot');if(!root)return;
  root.innerHTML=`<div class="prose"><p>${L('Film your solve, upload the video with its scramble, and the site reads every move from the video: cross, each F2L pair, OLL and PLL splits, your TPS, and a 3D replay next to your video. It runs on your device; the video is never uploaded.')}</p></div>
  <div class="cols rc-tips">
    <div class="note"><h3>${L('1. Film it well')}</h3><p>${L('Put the phone behind you, looking over your shoulder at the cube, so it sees the top and the front. 60 fps, bright even light, and the whole cube in view the whole time.')}</p></div>
    <div class="note"><h3>${L('2. Add the scramble')}</h3><p>${L('Paste the scramble you used (white top, green front). The video must start with the cube already scrambled. You can hold it any way you like.')}</p></div>
    <div class="note"><h3>${L('3. Mark and decode')}</h3><p>${L('Mark when the solve starts and ends, then press Decode. The site finds the cube by itself; only if it picks the wrong spot, draw a box around the cube.')}</p></div>
  </div>
  <div class="rc-in"><label class="btn rc-file"><input type="file" id="rcFile" accept="video/*"> <span>${L('Choose video')}</span></label>
    <input id="rcScr" class="rc-scr" type="text" spellcheck="false" autocomplete="off" placeholder="${L('Scramble')}: R U R' F2 …">
    <button class="sm" id="rcUseT" type="button">${L('Use the timer’s scramble')}</button></div>
  <div class="rc-stage" id="rcStage" hidden>
    <div class="rc-vid" id="rcVidBox"><video id="rcVid" playsinline muted preload="auto"></video><canvas id="rcOv"></canvas></div>
    <div class="rc-side"><div class="rc-cube" id="rcCube"></div><div class="muted rc-eng" id="rcEng"></div></div>
  </div>
  <div class="rc-ctl" id="rcCtl" hidden>
    <div class="rc-row"><button class="sm" id="rcPlay" type="button">▶</button><input type="range" id="rcSeek" min="0" max="1" step="0.001" value="0"><span class="rc-time" id="rcNow">0.00</span></div>
    <div class="rc-row"><button class="sm" id="rcStart" type="button">${L('Mark start')}</button><b class="rc-time" id="rcT0">–</b>
      <button class="sm" id="rcEnd" type="button">${L('Mark end')}</button><b class="rc-time" id="rcT1">–</b>
      <button class="sm" id="rcBox" type="button" hidden>${L('Wrong spot? Draw a box')}</button>
      <span class="dv-sp"></span><button class="primary" id="rcGo" type="button">${L('Decode')}</button></div>
    <div class="rc-row"><progress id="rcProg" max="1" value="0" hidden></progress><span class="rc-msg" id="rcMsg" aria-live="polite"></span></div>
  </div>
  <div id="rcOut" aria-live="polite"></div>`;
  const $=id=>document.getElementById(id),vid=$('rcVid'),ov=$('rcOv'),ox=ov.getContext('2d'),seek=$('rcSeek'),msgEl=$('rcMsg');
  let t0=null,t1=null,box=null,boxMode=false,busy=false,cancel=false,result=null,trace=[],cube=null,url=null,found=null,ptok=0,ptimer=0;
  const freshColors=()=>{V0.gains=[1,1,1];V0.wmin=0.45;V0.refs=DEFHSV.map(x=>featHSV(...x));};
  /* show where the cube is as soon as a frame is on screen: no box needed */
  const preview=async()=>{if(busy||!vid.videoWidth||result)return;const tok=++ptok;await V0.useGPU();freshColors();const E=new Engine(V0,{box});
    let P=null;try{P=await E.find(vid);}catch(e){}if(tok!==ptok||busy)return;found=P?{P,R:E.R,status:'track',F:{W:E.F.W,H:E.F.H}}:null;draw();$('rcBox').hidden=false;
    msg(P?(box?L('Found the cube in your box.'):L('Found the cube automatically.')):L('I can’t see the cube in this frame. Move to a frame where the whole cube is clear, or draw a box around it.'),!P);};
  const later=()=>{clearTimeout(ptimer);ptimer=setTimeout(preview,250);};
  vid.addEventListener('loadeddata',later);vid.addEventListener('seeked',()=>{if(vid.paused)later();});
  const msg=(t,bad)=>{msgEl.textContent=t;msgEl.classList.toggle('bad',!!bad);};
  const f2=v=>v==null?'–':v.toFixed(2);
  $('rcUseT').onclick=()=>{if(window.TIMER)$('rcScr').value=window.TIMER.scr.textContent.trim();};
  $('rcFile').onchange=e=>{const f=e.target.files[0];if(!f)return;if(url)URL.revokeObjectURL(url);url=URL.createObjectURL(f);vid.src=url;
    $('rcStage').hidden=false;$('rcCtl').hidden=false;t0=t1=null;box=null;result=null;trace=[];found=null;$('rcOut').replaceChildren();$('rcT0').textContent=$('rcT1').textContent='–';msg('');};
  vid.onloadedmetadata=()=>{seek.max=vid.duration||1;t0=0;t1=vid.duration;$('rcT0').textContent=f2(t0);$('rcT1').textContent=f2(t1);fit();};
  const fit=()=>{const r=vid.getBoundingClientRect();ov.width=Math.round(r.width);ov.height=Math.round(r.height);draw();};
  if('ResizeObserver' in window)new ResizeObserver(fit).observe($('rcVidBox'));
  const draw=()=>{ox.clearRect(0,0,ov.width,ov.height);
    if(box){ox.strokeStyle='#ffd23f';ox.lineWidth=2;ox.setLineDash([8,6]);ox.strokeRect(box[0]*ov.width,box[1]*ov.height,(box[2]-box[0])*ov.width,(box[3]-box[1])*ov.height);ox.setLineDash([]);}
    if(!trace.length&&found)Engine.prototype.draw.call(found,ox,ov.width/found.F.W,ov.height/found.F.H);
    if(trace.length){const tt=vid.currentTime;let k=-1;for(let i=0;i<trace.length&&trace[i].t<=tt+1e-3;i++)k=i;
      if(k>=0&&tt-trace[k].t<0.1&&trace[k].P){const T=trace[k];Engine.prototype.draw.call(T,ox,ov.width/T.F.W,ov.height/T.F.H);}}};
  const tick=()=>{seek.value=vid.currentTime;$('rcNow').textContent=f2(vid.currentTime);draw();replay();};
  vid.addEventListener('timeupdate',tick);vid.addEventListener('seeked',tick);
  const loop=()=>{if(!vid.paused){tick();requestAnimationFrame(loop);}};
  vid.addEventListener('play',()=>{$('rcPlay').textContent='❚❚';loop();});vid.addEventListener('pause',()=>{$('rcPlay').textContent='▶';});
  $('rcPlay').onclick=()=>{if(busy)return;vid.paused?vid.play():vid.pause();};
  seek.oninput=()=>{if(!busy)vid.currentTime=+seek.value;};
  $('rcStart').onclick=()=>{t0=vid.currentTime;if(t1!=null&&t1<=t0)t1=vid.duration;$('rcT0').textContent=f2(t0);$('rcT1').textContent=f2(t1);};
  $('rcEnd').onclick=()=>{t1=vid.currentTime;if(t0!=null&&t0>=t1)t0=0;$('rcT0').textContent=f2(t0);$('rcT1').textContent=f2(t1);};
  $('rcBox').onclick=()=>{boxMode=!boxMode;$('rcBox').classList.toggle('on',boxMode);msg(boxMode?L('Drag a box around the cube on the video.'):'');};
  let drag=null;
  ov.addEventListener('pointerdown',e=>{if(!boxMode)return;const r=ov.getBoundingClientRect();drag=[(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height];ov.setPointerCapture(e.pointerId);});
  ov.addEventListener('pointermove',e=>{if(!drag)return;const r=ov.getBoundingClientRect(),p=[(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height];
    box=[Math.min(drag[0],p[0]),Math.min(drag[1],p[1]),Math.max(drag[0],p[0]),Math.max(drag[1],p[1])];draw();});
  ov.addEventListener('pointerup',()=>{if(!drag)return;drag=null;boxMode=false;$('rcBox').classList.remove('on');if(box&&(box[2]-box[0]<0.03||box[3]-box[1]<0.03))box=null;draw();found=null;draw();later();});
  const seekTo=t=>new Promise(res=>{if(Math.abs(vid.currentTime-t)<1e-4&&vid.readyState>=2)return res();const to=setTimeout(res,3000);vid.addEventListener('seeked',()=>{clearTimeout(to);res();},{once:true});vid.currentTime=t;});
  $('rcGo').onclick=async()=>{
    if(busy){cancel=true;return;}
    const scr=$('rcScr').value.trim();let A0;try{A0=stateFrom(scr);}catch(e){msg(L('That scramble has a move I can’t read: ')+e.message.replace(/^Unknown move /,''),true);return;}
    if(!scr){msg(L('Paste the scramble first: the engine needs to know where the pieces start.'),true);return;}
    if(!vid.duration){msg(L('Choose a video first.'),true);return;}
    busy=true;cancel=false;vid.pause();$('rcGo').textContent=L('Stop');$('rcProg').hidden=false;$('rcOut').replaceChildren();trace=[];result=null;
    clearTimeout(ptimer);ptok++;found=null;const gpu=await V0.useGPU();freshColors();
    $('rcEng').textContent=gpu?L('Engine: WebGPU'):L('Engine: CPU (this browser has no WebGPU)');
    const E=new Engine(V0,{mode:'video',start:A0,box});
    const a=t0||0,b=Math.min(t1==null?vid.duration:t1,vid.duration),step=1/60,w0=performance.now();let lostMsg=null,doneAt=null;
    // returns true when decoding should stop
    const onFrame=async t=>{await E.process(vid,t);
      trace.push({t,P:E.P,R:E.R,status:E.status,F:E.F?{W:E.F.W,H:E.F.H}:{W:1,H:1}});
      $('rcProg').value=(t-a)/Math.max(1e-6,b-a);
      if(trace.length%6===0){msg(E.H?Lt('rcReading',E.moves.length):L('Looking for the cube…'));ox.clearRect(0,0,ov.width,ov.height);if(E.F)E.draw(ox,ov.width/E.F.W,ov.height/E.F.H);}
      if(E.lostAt!=null&&lostMsg==null)lostMsg=E.lostAt;
      if(E.solved&&E.moves.length){if(doneAt==null)doneAt=t;if(t-doneAt>0.25)return true;}else doneAt=null;
      return cancel||t>=b;};
    if(vid.requestVideoFrameCallback){
      // play the video and read every frame as it is shown (much faster than seeking frame by frame); pause while the engine works
      // slow-motion playback: the speed adapts to how fast this device runs the engine, so frames arrive while it is free
      await seekTo(a);const q0=performance.now();await onFrame(vid.currentTime);let ms=Math.max(8,performance.now()-q0),busyF=false,fdt=1/60,last=vid.currentTime;
      const rate=()=>Math.min(1,Math.max(0.0625,fdt*1000/(ms*1.6)));
      await new Promise(res=>{let done=false;const fin=()=>{if(!done){done=true;vid.pause();res();}};
        const cb=async(now,meta)=>{if(done)return;vid.requestVideoFrameCallback(cb);const t=meta.mediaTime;if(busyF||t<=last+1e-4)return;
          const gap=t-last;if(gap>1e-3&&gap<fdt*0.9)fdt=gap;last=t;busyF=true;const q=performance.now();const stop=await onFrame(t);busyF=false;
          ms=ms*0.8+(performance.now()-q)*0.2;vid.playbackRate=rate();if(stop)fin();};
        vid.addEventListener('ended',fin,{once:true});vid.playbackRate=rate();vid.requestVideoFrameCallback(cb);vid.play().catch(fin);});
      vid.playbackRate=1;}
    else for(let t=a;t<=b+1e-6;t+=step){await seekTo(t);if(await onFrame(t))break;await new Promise(r=>setTimeout(r));}
    busy=false;$('rcGo').textContent=L('Decode');$('rcProg').hidden=true;
    msg(cancel?L('Stopped.'):Lt('rcDone',((performance.now()-w0)/1000).toFixed(1)));
    if(!E.H){$('rcOut').innerHTML=`<p class="rc-bad">${L('The cube was not found in the video. Draw a box around it and make sure it is bright and in focus.')}</p>`;return;}
    result={scr,moves:E.moves,t0:a,end:E.solved?E.moves[E.moves.length-1].t:b,solved:E.solved,lostAt:lostMsg};show();draw();};
  const merge=list=>{const o=[];for(const x of list){const f=x.m[0],a=x.m.endsWith("'")?3:x.m.endsWith('2')?2:1,top=o[o.length-1];
    if(top&&top.f===f&&x.t-top.t<0.4){top.a=(top.a+a)%4;top.t=x.t;if(!top.a)o.pop();}else o.push({f,a,t:x.t});}return o.map(x=>({m:x.f+SUF[x.a],t:x.t}));};
  const show=()=>{const R=result,ms=R.moves=merge(R.moves),ph=phases(R.scr,ms),idx=ph.idx,tot=Math.max(0.01,R.end-R.t0);
    const at=i=>i===0?R.t0:ms[i-1].t;
    const keys=['Cross','F2L 1','F2L 2','F2L 3','F2L 4','OLL','PLL'].filter(k=>idx[k]!=null);
    let prev=0;const rows=keys.map(k=>{const i=idx[k],from=prev;prev=i;const d=at(i)-at(from),n=i-from;return {k,from,to:i,d,n};});
    if(prev<ms.length)rows.push({k:L('Rest'),from:prev,to:ms.length,d:R.end-at(prev),n:ms.length-prev});
    const tps=ms.length/tot;
    const html=`<div class="dv-sum"><b>${(tot).toFixed(2)}</b><span>${ms.length} ${L('moves')}</span><span>${tps.toFixed(2)} ${L('TPS')}</span>${idx.Cross!=null?`<span>${L('Cross color')}: ${L(crossName(R.scr,ms,ph.bottom))}</span>`:''}</div>
      ${R.solved?'':`<p class="rc-bad">${R.lostAt!=null?Lt('rcLost',(R.lostAt-R.t0).toFixed(2)):L('The cube did not end solved in the decoded part: some moves were missed. Try better light, a box around the cube, or check the scramble.')}</p>`}
      <table class="rc-tab"><thead><tr><th>${L('Step')}</th><th>${L('Time')}</th><th>${L('Turns')}</th><th>${L('TPS')}</th><th>${L('Moves')}</th></tr></thead><tbody>
      ${rows.map(r=>`<tr><td>${L(r.k)}</td><td>${r.d.toFixed(2)}</td><td>${r.n}</td><td>${r.d>0?(r.n/r.d).toFixed(1):'–'}</td><td class="rc-mv">${ms.slice(r.from,r.to).map((m,j)=>`<button type="button" class="rc-m" data-t="${m.t}" title="${(m.t-R.t0).toFixed(2)} s">${m.m}</button>`).join(' ')}</td></tr>`).join('')}
      </tbody></table>
      <div class="rc-acts"><button class="sm" id="rcCopy" type="button">${L('Copy moves')}</button>${R.solved&&window.TIMER?`<button class="sm" id="rcSave" type="button">${L('Save time to the timer')}</button>`:''}</div>`;
    $('rcOut').innerHTML=html;
    $('rcOut').querySelectorAll('.rc-m').forEach(b=>b.onclick=()=>{vid.currentTime=Math.max(0,+b.dataset.t-0.15);});
    $('rcCopy').onclick=()=>{const t=ms.map(m=>m.m).join(' ');navigator.clipboard&&navigator.clipboard.writeText(t).then(()=>msg(L('Copied.')),()=>{});};
    if($('rcSave'))$('rcSave').onclick=()=>{window.TIMER.record(tot*1000);$('rcSave').disabled=true;msg(L('Saved to the timer.'));};
    if(!cube&&window.THREE&&window.Cube3D){try{cube=new Cube3D($('rcCube'),{speed:60,touch:'none'});}catch(e){cube=null;}}
    shown=-1;replay();};
  let shown=-1;
  const replay=()=>{if(!result||!cube)return;let n=0;while(n<result.moves.length&&result.moves[n].t<=vid.currentTime+1e-3)n++;if(n===shown)return;shown=n;
    const s=solved();applyAlg(s,conjZ2(result.scr).join(' '));for(const m of siteOf(result.moves.slice(0,n).map(x=>x.m)))applyAlg(s,m);cube.model=s;cube.sync(s);};
}
/* which color the cross was on: the side whose center ends on the bottom after the chosen rotation */
function crossName(scr,moves,b){const s=solved();if(b)applyAlg(s,b);const c=s.find(st=>nz(st.p)===1&&st.p[1]===-1);
  // the rotation is applied to a solved site cube: its bottom center color is the cross color (centers never move in face turns)
  return {W:'white',Y:'yellow',G:'green',B:'blue',R:'red',O:'orange'}[c.c]||'white';}

/* ======================= Live camera (timer page) ======================= */
async function live(host,{onMove,onMsg}){
  host.innerHTML='<div class="dv-camv"><video playsinline muted autoplay></video><canvas></canvas><span class="dv-camst"></span></div>';
  const vid=host.querySelector('video'),cv=host.querySelector('canvas'),cx=cv.getContext('2d'),stEl=host.querySelector('.dv-camst');
  let stream;try{stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:'user',width:{ideal:1280},height:{ideal:720},frameRate:{ideal:60}}});}
  catch(e){onMsg(L('Camera blocked: allow the camera for this site and try again.'),true);host.replaceChildren();return null;}
  vid.srcObject=stream;await vid.play().catch(()=>{});
  const V=new Vision();V.size=300;const gpu=await V.useGPU();
  const E=new Engine(V,{mode:'live',start:SOLVED,minDt:0.05});
  const setBox=()=>{const w=vid.videoWidth||16,h=vid.videoHeight||9,m=Math.min(w,h)*0.55;E.box=[(w-m)/2/w,(h-m)/2/h,(w+m)/2/w,(h+m)/2/h];};setBox();
  let on=true,busy=false,last='',frames=0,fpsT=performance.now(),fps=0;
  E.onMove=m=>onMove(m);
  const say=()=>{const s=E.H?(E.status==='lost'?L('Lost the cube’s state: solve it, then tap “Mark as solved”.'):E.status==='search'?L('Looking for the cube…'):L('Tracking: turn away.')):E.P?L('Found it: hold still for a moment…'):L('Show your solved cube to the camera, top side tilted toward it. Anywhere in view is fine.');
    if(s!==last){last=s;onMsg(s,E.status==='lost');}};
  let lastTry=0;
  const step=async()=>{if(!on)return;const nowT=performance.now();
    // the full search (cube not found yet) is heavy: try it a few times a second and keep the camera smooth; tracking runs every frame
    if(!busy&&vid.readyState>=2&&(E.P||nowT-lastTry>300)){busy=true;if(!E.P)lastTry=nowT;try{await E.process(vid,nowT/1000);}catch(e){}busy=false;frames++;
      const r=vid.getBoundingClientRect();if(cv.width!==Math.round(r.width)||cv.height!==Math.round(r.height)){cv.width=Math.round(r.width);cv.height=Math.round(r.height);}
      cx.clearRect(0,0,cv.width,cv.height);if(E.F)E.draw(cx,cv.width/E.F.W,cv.height/E.F.H,false);say();
      const now=performance.now();if(now-fpsT>1000){fps=frames*1000/(now-fpsT);frames=0;fpsT=now;stEl.textContent=(gpu?'WebGPU':'CPU')+' · '+fps.toFixed(0)+' fps';}}
    if(vid.requestVideoFrameCallback)vid.requestVideoFrameCallback(step);else requestAnimationFrame(step);};
  vid.onloadedmetadata=setBox;step();
  return {stop(){on=false;stream.getTracks().forEach(t=>t.stop());host.replaceChildren();},reset(){E.reset(SOLVED);setBox();}};
}

window.CamTrack={findBlobs,autoBoxes,locate,poseCost,readStickers,Vision,Engine,stateFrom,appl,PERM,TOK,ROT,SOLVED,search,emitSeq,isSolvedS,live,phases,GEO,project};
initRecon();
})();
