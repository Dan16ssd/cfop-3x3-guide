/* Easy advanced F2L: every one of the 41 cases, in every slot, built from only 2 short "words".
   Longer than the shortest algorithms on purpose: there is almost nothing to memorize.
   [recipe, situation group, mirror twin index or -1, case index in AF2L for FR, FL, BR, BL] */
const EF2L=[["Hi",0,1,2,2,1,0],["Yo",0,0,3,3,3,1],["Hi Hi",0,3,1,0,2,3],["Yo Yo",0,2,0,1,0,2],["Hi Yo",0,5,4,9,9,9],["Yo Hi",0,4,5,11,10,11],["Hi U Hi",0,7,7,8,7,17],["Yo U' Yo",0,6,15,14,13,22],["Hi U' Hi",2,9,30,34,31,31],["Yo U Yo",2,8,31,31,30,34],["Hi U2 Hi",1,11,28,25,25,26],["Yo U2 Yo",1,10,29,27,26,28],["Hi U Yo",1,13,27,29,27,29],["Yo U' Hi",1,12,24,26,28,27],["Hi U' Yo",2,15,33,35,35,33],["Yo U Hi",2,14,35,33,33,35],["Hi Hi Yo",1,-1,26,24,24,24],["Hi Yo Hi",0,18,12,4,8,10],["Yo Hi Yo",0,17,13,10,4,12],["Hi U' Hi Hi",0,20,22,13,12,23],["Yo U Yo Yo",0,19,19,7,6,18],["Hi Hi U' Hi",0,22,8,18,19,7],["Yo Yo U Yo",0,21,10,20,21,8],["Hi U Yo Yo",2,24,32,30,34,32],["Yo U' Hi Hi",2,23,34,32,32,30],["Hi Hi U Yo",0,26,20,21,11,13],["Yo Yo U' Hi",0,25,17,5,16,5],["Hi U2 Hi Yo",0,28,16,15,15,4],["Yo U2 Yo Hi",0,27,21,22,22,14],["Hi U' Yo Hi",1,-1,25,28,29,25],["Hi U2 Hi U' Hi",0,31,11,19,20,20],["Yo U2 Yo U Yo",0,30,9,17,18,19],["Hi U2 Hi U2 Hi",0,33,6,16,5,16],["Yo U2 Yo U2 Yo",0,32,14,12,23,21],["Hi U Yo U2 Yo",0,35,23,23,14,15],["Yo U' Hi U2 Hi",0,34,18,6,17,6],["Hi U' Hi Hi U' Hi",3,37,39,36,36,39],["Yo U Yo Yo U Yo",3,36,36,39,39,36],["Hi U2 Hi Hi U Yo",3,-1,38,38,38,38],["Hi U Hi U2 Hi Yo",3,40,37,40,40,37],["Yo U' Yo U2 Yo Hi",3,39,40,37,37,40]];
const EZ_SLOTS=[['FR','','Front-right'],['FL',{R:'F',F:'L',L:'B',B:'R'},'Front-left'],['BR',{R:'B',F:'R',L:'F',B:'L'},'Back-right'],['BL',{R:'L',F:'B',L:'R',B:'F'},'Back-left']];
const EZ_WORDS={Hi:"R U R'",Yo:"F' U' F"};
const ezTr=(alg,m)=>m?alg.split(' ').map(t=>(m[t[0]]||t[0])+t.slice(1)).join(' '):alg;
/* join turns that meet: Hi Hi = R U R' R U R' = R U2 R' */
function ezCancel(alg){const amt=x=>x.endsWith('2')?2:x.endsWith("'")?3:1;let cur=alg.split(' '),changed=true;
  while(changed){changed=false;const out=[];for(const t of cur){const l=out[out.length-1];
    if(l&&l[0]===t[0]){changed=true;const a=(amt(l)+amt(t))%4;out.pop();if(a)out.push(t[0]+['','','2',"'"][a]);}else out.push(t);}cur=out;}
  return cur.join(' ');}
const ezAlg=r=>ezCancel(r.split(' ').map(t=>EZ_WORDS[t]||t).join(' '));
const ezChips=r=>r.split(' ').map(t=>t==='Hi'||t==='Yo'?`<span class="ez-w ez-${t}">${t}</span>`:`<span class="ez-u">${t}</span>`).join('');

function initEasyF2L(){
  const root=document.getElementById('ezRoot');if(!root||typeof AF2L==='undefined')return;
  let slot='FR',only=false;try{const c=JSON.parse(localStorage.getItem('cfop-ez')||'{}');if(EZ_SLOTS.some(s=>s[0]===c.slot))slot=c.slot;only=!!c.only;}catch(e){}
  const save=()=>{try{localStorage.setItem('cfop-ez',JSON.stringify({slot,only}));}catch(e){}};
  root.innerHTML=`<div class="prose"><p>${L('You do not need 41 algorithms. Learn 2 tiny words, Hi and Yo, and every F2L case becomes a short sentence like “Hi U2 Yo”. Some solutions are a few moves longer than the fastest ones, but they are by far the easiest to remember.')}</p></div>
  <div class="ez-words" id="ezWords"></div>
  <div class="cols ez-rules">
    <div class="note"><h3>${L('1. Match the picture')}</h3><p>${L('Turn U until your pieces look like the picture. Then say the sentence and do it. A U inside the sentence is just a U turn between words.')}</p></div>
    <div class="note"><h3>${L('2. Learn one, get its twin')}</h3><p>${L('Almost every case has a mirror twin: swap Hi and Yo, and swap U and U’. So you only learn 22 sentences to know all 41 cases.')}</p></div>
    <div class="note"><h3>${L('3. Same words in every slot')}</h3><p>${L('Face the slot. Hi uses the side on your right, Yo uses the side on your left. The sentence never changes, so one set works for all 4 slots.')}</p></div>
  </div>
  <div class="zb-tabs" id="ezTabs" role="tablist"></div>
  <div class="ez-bar"><label class="chk"><input type="checkbox" id="ezOnly"> ${L('Show only the 22 to learn')}</label><span class="muted" id="ezCount"></span></div>
  <div id="ezCards"></div>`;
  const tabs=document.getElementById('ezTabs'),host=document.getElementById('ezCards'),words=document.getElementById('ezWords'),onlyEl=document.getElementById('ezOnly'),count=document.getElementById('ezCount');
  const col=()=>EZ_SLOTS.findIndex(s=>s[0]===slot);
  const drawCount=()=>{const i=col(),n=EF2L.filter(x=>learned.has('af-'+slot+'-'+x[3+i])).length;count.textContent=Lt('learnedOf',n,41);};
  const draw=()=>{const i=col(),map=EZ_SLOTS[i][1],cfg=AF2L_SLOTS.find(c=>c[0]===slot),home={FR:[1,1],FL:[-1,1],BR:[1,-1],BL:[-1,-1]}[slot];
    [...tabs.children].forEach(b=>b.setAttribute('aria-selected',b.dataset.set===slot));onlyEl.checked=only;
    words.innerHTML=['Hi','Yo'].map(w=>{const a=ezTr(EZ_WORDS[w],map);return `<div class="ez-word"><span class="ez-w ez-${w}">${w}</span><code>${a}</code><small>${L(w==='Hi'?'the side on your right':'the side on your left')}</small><button class="sm" type="button" data-try="${a}" data-w="${w}">${L('Try it')}</button></div>`;}).join('');
    words.querySelectorAll('[data-try]').forEach(b=>{b.onclick=()=>loadCase(b.dataset.try,b.dataset.w);});
    const mask=st=>{const h=st.h;return nz(h)===1||(h[1]===-1&&nz(h)===2)||eq(h,[home[0],-1,home[1]])||eq(h,[home[0],0,home[1]]);};
    host.replaceChildren();let w0=0,grid,num=0;
    EF2L.forEach((x,k)=>{const wc=x[0].split(' ').filter(t=>t==='Hi'||t==='Yo').length;num++;
      if(only&&x[2]>=0&&x[2]<k)return;
      if(wc!==w0){w0=wc;host.insertAdjacentHTML('beforeend',`<div class="group-title">${L('Lesson')} ${wc} · ${wc} ${L(wc>1?'words':'word')}</div>`);grid=document.createElement('div');grid.className='cards';host.appendChild(grid);}
      const alg=ezTr(ezAlg(x[0]),map),st=caseOf(alg);if(cfg[2])applyAlg(st,cfg[2]);
      const cd=card({name:slot+' · '+Lt('case',num),sub:alg.split(' ').length+' moves',alg,tip:AF2L_GROUPS[x[1]]},isoDiagram(st,mask),'af-'+slot+'-'+x[3+i]);
      cd.classList.add('ez-card');const say=document.createElement('div');say.className='ez-say';say.innerHTML=ezChips(x[0]);cd.querySelector('.alg').before(say);
      if(x[2]>=0){const t=document.createElement('div');t.className='ez-twin';t.innerHTML=`<span>${L('Mirror twin')}</span>${ezChips(EF2L[x[2]][0])}`;cd.querySelector('.alg').after(t);}
      grid.appendChild(cd);});
    drawCount();};
  EZ_SLOTS.forEach(([k,,label])=>{const b=document.createElement('button');b.type='button';b.dataset.set=k;b.setAttribute('role','tab');b.innerHTML=`${k} <span class="cnt">${L(label)}</span>`;b.onclick=()=>{slot=k;save();draw();};tabs.appendChild(b);});
  onlyEl.onchange=()=>{only=onlyEl.checked;save();draw();};
  /* the same case can be on screen here and on the Advanced F2L page: keep their Learned ticks together */
  document.addEventListener('change',e=>{const id=e.target.id||'';if(!id.startsWith('lr-af-'))return;
    document.querySelectorAll(`[id="${id}"]`).forEach(x=>{x.checked=e.target.checked;const c=x.closest('.card');if(c)c.classList.toggle('learned',e.target.checked);});drawCount();});
  draw();
}
initEasyF2L();
