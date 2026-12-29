/* Summit Shine additions to the owner inbox: week with real weather, next wash, job checklists, wash wording.
   The shared inbox calls window.PWB at a few hooks; without this file it behaves as it always has. */
(function(){
  document.documentElement.classList.add('ss');
  document.head.appendChild(Object.assign(document.createElement('style'),{textContent:`
/* Summit Shine look for the owner inbox. Loaded only for ?c=summitshine; every rule is under .ss so no other inbox changes. */
.ss{--paper:#f1f4f7;--paper2:#e2e8ee;--card:#fdfefe;--ink:#0a1727;--ink2:#12263d;--body:#364556;--muted:#566575;--line:#d9e0e7;--line2:#e8edf1;--tag:#4cc3ff;--tag-ink:#04182b;
  --ok:#0b5f8f;--ok-bg:#e0f1fb;--red:#a93526;--red-bg:#f9e6e2;--disp:"Archivo",system-ui,sans-serif;--f:"Hanken Grotesk",system-ui,-apple-system,sans-serif;
  --spring:cubic-bezier(.22,1.12,.36,1);--glide:cubic-bezier(.32,.72,0,1);--s:14px;--m:16px;--l:19px;--xl:30px}
.ss body{background:var(--paper)}
.ss ::selection{background:rgb(76 195 255/.35)}
.ss :focus-visible{outline-color:#0b6bc7}
/* header */
.ss .top{background:linear-gradient(180deg in oklch,#071220,#0d2036);padding:calc(16px + env(safe-area-inset-top,0px)) 16px 20px}
.ss #sub,.ss .top h1,.ss .stats,.ss .month{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);margin:0;padding:0}
.ss .stats{display:block}
.lock{display:flex;align-items:center;gap:11px}
.lock svg{width:58px;height:auto;flex:none;overflow:visible}
.lock b{display:block;font:italic 900 18px/1 var(--disp);font-stretch:125%;letter-spacing:-.03em;color:#fff;white-space:nowrap}.lock b i{color:var(--tag)}
.lock small{display:block;margin-top:4px;font:italic 800 10.5px/1 var(--disp)!important;font-stretch:112%;letter-spacing:.07em;text-transform:uppercase;color:#c3d1de!important}
.ss .ref{border-radius:50%;width:44px;height:44px}
.ss .mini .ref{width:36px;height:36px}
.hero{max-width:720px;margin:24px auto 0}
.hero h2{margin:0;font:800 var(--xl)/1.08 var(--disp);font-stretch:104%;letter-spacing:-.03em;color:#fff;text-wrap:balance}
.hero p{margin:8px 0 0;font-size:var(--m);line-height:1.4;color:#a9bacb;font-variant-numeric:tabular-nums}
.hero p button{border:0;background:none;padding:6px 0;margin:-6px 0;color:var(--tag);font-weight:700;cursor:pointer}
/* week with real weather */
.week{max-width:720px;margin:20px auto 0;display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:4px}
.wd{position:relative;display:flex;flex-direction:column;align-items:center;gap:5px;border:0;border-radius:12px;padding:10px 0 11px;background:none;color:#a9bacb;font:500 var(--s)/1.15 var(--f);font-variant-numeric:tabular-nums;cursor:pointer;transition:background-color .22s var(--ease),transform .16s var(--ease)}
.wd b{font:700 var(--l)/1 var(--disp);color:#fff}
.wd svg{width:20px;height:20px;color:#8fa3b7}.wd.wet svg,.wd.wet .deg{color:var(--tag)}.wd.sun svg{color:#ffd56b}
.wd .deg{min-height:16px}
.wd .dots{display:flex;gap:3px;height:6px}.wd .dots i{width:6px;height:6px;border-radius:50%;background:var(--tag)}
.wd.now{background:rgb(255 255 255/.09)}
.wd:active{transform:scale(.94)}
@media (hover:hover) and (pointer:fine){.wd:hover{background:rgb(255 255 255/.13)}}
.wx{max-width:720px;margin:12px auto 0;display:flex;align-items:center;gap:12px;padding:12px 12px 12px 14px;border-radius:12px;background:rgb(76 195 255/.13);color:#dcedf8;font-size:var(--m);line-height:1.35}
.wx svg{flex:none;width:22px;height:22px;color:var(--tag)}.wx span{flex:1;min-width:0}
.wx button{flex:none;border:0;border-radius:6px;min-height:44px;padding:0 14px;background:rgb(255 255 255/.12);color:#fff;font-weight:700;cursor:pointer;transition:transform .16s var(--ease)}.wx button:active{transform:scale(.96)}
/* next wash */
.nxt{position:relative;max-width:720px;margin:16px auto 0;border-radius:18px;overflow:hidden;isolation:isolate;background:#16304c;box-shadow:0 18px 40px -24px rgb(0 0 0/.8)}
.nxt>img{position:absolute;inset:0;z-index:-2;width:100%;height:100%;object-fit:cover;object-position:50% 38%}
.nxt::after{content:"";position:absolute;inset:0;z-index:-1;background:linear-gradient(180deg in oklch,rgb(7 18 32/.12) 0%,rgb(7 18 32/.62) 45%,rgb(7 18 32/.94) 100%)}
.nxt .hit{display:block;width:100%;border:0;background:none;padding:76px 16px 14px;text-align:left;color:#dbe5ee;font:500 var(--m)/1.4 var(--f);cursor:pointer}
.nxt .hit b{display:block;margin-bottom:4px;font:800 22px/1.15 var(--disp);letter-spacing:-.02em;color:#fff}
.nxt .ab{display:grid;grid-template-columns:1fr 1fr;gap:8px;padding:0 10px 10px}
.nxt .ab a{display:flex;align-items:center;justify-content:center;gap:8px;min-height:48px;border-radius:8px;text-decoration:none;font-weight:700;background:var(--tag);color:var(--tag-ink);transition:transform .16s var(--ease),background-color .2s}
.nxt .ab a+a{background:rgb(255 255 255/.14);color:#fff}.nxt .ab a:active{transform:scale(.97)}.nxt .ab svg{width:18px;height:18px}
@media (hover:hover) and (pointer:fine){.nxt .ab a:hover{background:#7ad4ff}.nxt .ab a+a:hover{background:rgb(255 255 255/.22)}}
/* tools row */
.ss .hcal{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:14px;padding:0}
.ss .hcal #sync,.ss .hcal .hx{display:contents}
.ss .calbtn{flex-direction:column;justify-content:center;gap:6px;min-height:64px;width:100%;border-radius:12px;background:rgb(255 255 255/.06);color:#dbe5ee;font-size:var(--s);font-weight:600;transition:background-color .22s,transform .16s var(--ease)}
.ss .calbtn:active{transform:scale(.96)}.ss .calbtn svg{width:20px;height:20px;color:var(--tag)}.ss .calbtn span{text-decoration:none}.ss .calbtn small,.ss .calbtn u{display:none}
@media (hover:hover) and (pointer:fine){.ss .calbtn:hover{background:rgb(255 255 255/.12)}}
/* list */
.ss .tabs{margin-top:18px;padding:4px;border-radius:12px;background:var(--paper2)}
.ss .tabs i{top:4px;bottom:4px;left:4px;width:calc((100% - 8px)/3);border-radius:8px;transition:transform .42s var(--spring)}
.ss .tabs button{font-size:var(--m)}.ss .tabs button em{font-size:var(--s)}
.ss .demo{background:none;padding:2px 4px;margin-top:14px;font-size:var(--s);color:var(--muted)}.ss .demo svg{color:var(--muted)}.ss .demo b{color:var(--body)}
.ss .leadbn{background:var(--card);color:var(--muted);box-shadow:0 0 0 1px rgb(10 23 39/.08);padding:14px 16px 14px 14px}
.ss .leadbn b{color:var(--ink);font-size:var(--m)}.ss .leadbn span{font-size:var(--s)}.ss .leadbn em{color:#0b63b5}.ss .leadbn i{background:var(--ink);color:#fff}
.ss .day{padding:26px 20px 10px;font:800 var(--l)/1.2 var(--disp);letter-spacing:-.02em}.ss .day span{font:500 var(--s) var(--f);letter-spacing:0}.ss .day.red::before{display:none}
.ss .bk{border-radius:18px;margin-bottom:12px;box-shadow:0 0 0 1px rgb(10 23 39/.07),0 1px 2px rgb(10 23 39/.04),0 10px 24px -18px rgb(10 23 39/.22);overflow:hidden;transition:box-shadow .4s var(--glide),opacity .22s var(--ease),transform .3s var(--glide)}
.ss .bk.urgent{box-shadow:0 0 0 1px rgb(169 53 38/.3),0 10px 24px -18px rgb(10 23 39/.22)}
.ss .bk.open,.ss .bk.urgent.open{box-shadow:0 0 0 1px rgb(10 23 39/.1),0 28px 50px -28px rgb(10 23 39/.45)}
.ss .bk:not(.blkd) .sum{grid-template-columns:72px minmax(0,1fr);gap:14px;padding:12px 14px 12px 12px;border-radius:18px;align-items:center}
.ss .th{display:block;width:72px;height:88px;border-radius:10px;object-fit:cover;background:#cfd9e2;transition:transform .5s var(--glide)}
.ss .bk[data-s=Canceled] .th,.ss .bk[data-s=Done] .th{filter:saturate(.35);opacity:.75}
.ss .nm .t{font:800 var(--l)/1.15 var(--disp);letter-spacing:-.02em;color:var(--ink);font-variant-numeric:tabular-nums;white-space:nowrap}.ss .bk.urgent .nm .t{color:var(--red)}
.ss .bk[data-s=Done] .t,.ss .bk[data-s=Canceled] .t{color:var(--muted)}
.ss .nm .v{display:block;margin-top:4px;font:600 var(--m)/1.3 var(--f);color:var(--ink)}
.ss .nm small{font-size:var(--s);margin-top:1px;-webkit-line-clamp:1}
.ss .ft{margin-top:5px}.ss .nm .amt{font-size:var(--m);font-weight:700}
.ss .open-l span{display:none}.ss .chev{width:20px;height:20px;color:#7a8a9a;transition:transform .4s var(--spring)}
.ss .sl{font-size:var(--s);padding:5px 9px;border-radius:6px}
.ss .bk[data-s=New] .sl{background:var(--tag)}
.ss .bk[data-s=Done] .sl{background:var(--paper2);color:var(--body)}
.ss .more{transition:grid-template-rows .46s var(--glide)}
.ss .in{transform:translateY(-8px);transition:opacity .2s var(--ease),transform .46s var(--glide)}.ss .bk.open .in{transform:none;transition-delay:.05s,0s}
.ss .r{font-size:var(--m)}.ss .r small{font-size:var(--s)}.ss .r>svg{color:#0b6bc7}.ss .r u{text-decoration-color:#b5c3cf}
.ss .bits{display:flex;flex-wrap:wrap;gap:6px;margin-top:4px}.ss .bits i{font-style:normal;font-weight:600;font-size:var(--s);padding:5px 10px;border-radius:6px;background:var(--paper)}
.ss .tag{clip-path:none;padding:0;background:none;color:var(--ink);font-size:22px}
.ss .acts a,.ss .go,.ss .save{border-radius:8px}.ss .acts a,.ss .go.ghost{background:var(--paper);box-shadow:none}.ss .acts a.call{background:var(--ink)}
.ss .acts a{font-size:var(--m)}
.ss .go{position:relative;overflow:hidden;font-size:17px}
@media (hover:hover) and (pointer:fine){.ss button.go:not(.ghost):hover{background:#7ad4ff}.ss .acts a:not(.call):hover{background:var(--paper2)}.ss .bk:not(.open):hover .th{transform:scale(1.04)}}
.ss .next p{font-size:var(--m)}.ss .alt{text-decoration-color:#b5c3cf}
/* job checklist */
.ck{margin-top:16px;padding:14px 14px 6px;border-radius:12px;background:var(--paper)}
.ck h3{display:flex;justify-content:space-between;margin:0 0 4px;font:700 var(--m)/1.3 var(--f);color:var(--ink)}.ck h3 span{font-weight:500;font-size:var(--s);color:var(--muted);font-variant-numeric:tabular-nums}
.ck button{display:flex;align-items:center;gap:12px;width:100%;min-height:44px;border:0;background:none;padding:4px 0;text-align:left;font-size:var(--m);color:var(--ink);cursor:pointer}
.ck button i{flex:none;display:grid;place-items:center;width:24px;height:24px;border-radius:7px;background:#fff;box-shadow:inset 0 0 0 1.5px #b3c0cc;transition:background-color .2s,box-shadow .2s,transform .35s var(--spring)}
.ck button svg{width:15px;height:15px;color:#fff;stroke-dasharray:24;stroke-dashoffset:24;transition:stroke-dashoffset .28s var(--ease)}
.ck button[aria-pressed=true]{color:var(--muted)}.ck button[aria-pressed=true] i{background:#0b6bc7;box-shadow:none}.ck button[aria-pressed=true] svg{stroke-dashoffset:0}.ck button:active i{transform:scale(.86)}
/* the clean sweep: a wet shine crosses the card when a wash is confirmed or done */
.ss .bk.sweep::after{content:"";position:absolute;inset:0;pointer-events:none;background:linear-gradient(105deg,transparent 30%,rgb(76 195 255/.28) 46%,rgb(255 255 255/.85) 50%,rgb(76 195 255/.2) 55%,transparent 70%);transform:translateX(-100%);animation:sweep .85s var(--glide) forwards}
@keyframes sweep{to{transform:translateX(100%)}}
.ss .bk.blkd{border-radius:12px;border-color:#b9c5d0}.ss .bk.blkd .tm b{font-size:var(--m)}
.ss .rm{border-radius:8px}
.ss .fab{border-radius:10px;font-size:var(--m);transition:transform .42s var(--glide)}
.ss .ver{display:none}
/* sheets */
.ss .sheet{border-radius:22px 22px 0 0;animation:up .5s var(--glide)}
.ss .sheet h2{font-size:24px;letter-spacing:-.025em}
.ss .sheet-bg{background:rgb(5 14 25/.55)}
.ss .steps,.ss .tpl{background:var(--paper)}.ss .ic{background:var(--paper)}.ss .opt,.ss .sub,.ss .ld,.ss .lnk{border-radius:12px}
.ss .chips button{border-radius:8px;font-size:var(--m);min-height:44px}.ss .chips button small{font-size:var(--s)}
.ss .fun li i::after{background:#0b6bc7}.ss .fun li:last-child i::after{background:var(--tag)}
.ss .sk{background-image:linear-gradient(90deg,#fdfefe 0%,#e9eef3 50%,#fdfefe 100%)}
.ss .toast{border-radius:10px}
.ss body.out .hero,.ss body.out .week,.ss body.out .wx,.ss body.out .nxt{display:none}
/* first load only */
.ss .rise{animation:ssrise .7s var(--glide) both;animation-delay:var(--d,0ms)}
@keyframes ssrise{from{opacity:0;transform:translateY(14px)}}
/* computer: schedule on the right, day at a glance on the left */
@media(min-width:1000px){
  .ss body{display:grid;grid-template-columns:420px minmax(0,1fr);align-items:start}
  .ss .top{position:sticky;top:0;height:100svh;overflow:auto;padding:28px 28px 28px;scrollbar-width:none}
  .ss main{width:100%;max-width:760px;margin:0 auto;padding:16px 24px 110px}
  .ss .mini{display:none}.ss .day{top:0}
  .ss .fab{right:max(32px,calc((100vw - 420px - 760px)/2 + 32px))}
  .ss .sheet{left:420px;border-radius:22px;bottom:24px;max-height:calc(100svh - 48px)}
  .ss .toast{left:calc(50% + 210px)}
}
@media(prefers-reduced-motion:reduce){.ss .bk.sweep::after{display:none}.ss .in{transform:none}}
@media(max-width:999px){.ss body.attop .fab{transform:translateY(calc(100% + 40px))}}
@media(max-width:430px){.ss .acts{gap:6px}.ss .acts a{font-size:var(--s);gap:5px}.ss .acts a svg{width:16px;height:16px}}
`}));
  const $=s=>document.querySelector(s), esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const RM=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const px=(id,w)=>'https://images.pexels.com/photos/'+id+'/pexels-photo-'+id+'.jpeg?auto=compress&cs=tinysrgb&w='+w;
  const KINDS=[
    {re:/house|siding/i,img:5652626,job:'house wash',prep:'Please close your windows and doors before we get there.',ck:['Windows and doors closed','Outlets and lights covered','Plants wet down','Water spigot on']},
    {re:/drive|concrete|walk/i,img:3935333,job:'driveway cleaning',prep:'Please move any cars off the driveway before we get there.',ck:['Cars moved','Loose dirt swept','Oil spots treated','Water spigot on']},
    {re:/patio|deck/i,img:10847167,job:'patio cleaning',prep:'Please move any furniture and grills off before we get there.',ck:['Furniture and grill moved','Loose boards checked','Low pressure on wood','Water spigot on']},
    {re:/fence/i,img:18758090,job:'fence cleaning',prep:'Please keep pets inside while we work.',ck:['Loose boards checked','Plants wet down','Low pressure on wood','Water spigot on']},
    {re:/commerc|store/i,img:29854540,job:'storefront cleaning',prep:'',ck:['Done before they open','Doors and outlets covered','Wet floor signs out','Water spigot on']}];
  const kind=b=>KINDS.find(k=>k.re.test(b.service||''))||KINDS[0];
  const I=p=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+p+'</svg>';
  const CLOUD='<path d="M7 17a4 4 0 0 1-.4-8A5.500 5.500 0 0 1 17 9.300 3.900 3.900 0 0 1 17 17z"/>';
  const CLOUDHI='<path d="M7 14a4 4 0 0 1-.4-8A5.500 5.500 0 0 1 17 6.300 3.900 3.900 0 0 1 17 14z"/>';
  const W={sun:I('<circle cx="12" cy="12" r="4"/><path d="M12 3v1.500M12 19.500V21M3 12h1.500M19.500 12H21M5.600 5.600l1.100 1.100M17.300 17.300l1.100 1.100M5.600 18.400l1.100-1.100M17.300 6.700l1.100-1.100"/>'),
    cloud:I(CLOUD),rain:I(CLOUDHI+'<path d="M8.500 17.500 7.500 20M12.500 17.500 11.500 20M16.500 17.500 15.500 20"/>'),snow:I(CLOUDHI+'<path d="M8 18.500v.01M12 20v.01M16 18.500v.01"/>')};
  const CHECK=I('<path d="M5 12.500l4.500 4.500L19 7.500" stroke-width="1.500" transform="translate(0 0)"/>').replace('stroke-width="2"','stroke-width="3.200"').replace(' stroke-width="1.500" transform="translate(0 0)"','');
  const key=d=>d.getFullYear()+'-'+d.getMonth()+'-'+d.getDate();
  const time=d=>d.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'});
  const dayWord=d=>{ const t=new Date(), n=Math.round((new Date(d.getFullYear(),d.getMonth(),d.getDate())-new Date(t.getFullYear(),t.getMonth(),t.getDate()))/864e5); return n===0?'Today':n===1?'Tomorrow':d.toLocaleDateString('en-US',{weekday:'long'}); };
  const tel=b=>String(b.phone||'').replace(/[^\d+]/g,''), maps=b=>'https://maps.google.com/?q='+encodeURIComponent(b.address||'');
  let api=null, wx={}, last='', first=true;
  const CKK='pw_ss_checks'; let CK={}; try{ CK=JSON.parse(localStorage.getItem(CKK)||'{}'); }catch(e){}

  /* ---- header ---- */
  function build(){
    $('#biz').parentNode.insertAdjacentHTML('beforebegin','<div class="lock" aria-hidden="true"><svg viewBox="4 0 696 214"><path fill="#0b2347" stroke="#2ea3f2" stroke-width="7" stroke-linejoin="round" d="M14 206 172 113 205 121 357 8 475 93 508 72 690 160V206z"/><path fill="#fff" d="M637 169 514 92 475 122 472 122 357 34 208 144 175 133 48 204 70 204 175 149 179 155 179 160 172 173 213 153 188 190 281 125 251 192 340 104 324 97 359 54 515 181 483 138 520 156 512 131 517 109 617 170z"/><path fill="#4cc3ff" d="M403 164 400 162 382 163 380 166 380 184 402 184zM350 163 350 182 353 185 370 185 373 180 372 163zM382 133 380 152 402 154 403 134zM350 134 350 151 352 154 370 154 373 151 373 136 371 133 352 133z"/></svg><span><b>Summit <i>Shine</i></b><small>Pressure washing</small></span></div>');
    $('.top>.row').insertAdjacentHTML('afterend','<div class="hero rise" id="ssHero"></div><div class="week rise" style="--d:70ms" id="ssWeek"></div><div class="wx" id="ssWx" hidden></div><div class="nxt rise" style="--d:130ms" id="ssNext" hidden></div>');
    $('#openShare span').textContent='Share link';
    document.title='Bookings | Summit Shine';
    /* wash wording in the shared sheets */
    const set=(s,p)=>{ const e=$(s); if(e) e.placeholder=p; };
    set('#mJob','House wash'); set('#jJob','House wash'); set('#mAddr','123 Main St, Maryville'); set('#jAddr','123 Main St, Maryville'); set('#jPrice','250');
    document.querySelectorAll('#cSheet .sh-help').forEach(e=>e.innerHTML=e.innerHTML.replace('before each estimate','before each wash'));
    $('#ssWeek').addEventListener('click',e=>{ const b=e.target.closest('.wd'); if(b) goDay(b.dataset.k); });
    $('#ssHero').addEventListener('click',e=>{ if(e.target.closest('button')) document.querySelector('.tabs [data-t=new]').click(); });
    $('#ssWx').addEventListener('click',e=>{ const b=e.target.closest('button'); if(b) api.openMove(b.dataset.id); });
    $('#ssNext').addEventListener('click',e=>{ const b=e.target.closest('.hit'); if(b) openCard(b.dataset.id); });
    let ti=0; $('#tabs').addEventListener('click',e=>{ const b=e.target.closest('button'); if(!b) return; const i=[...$('#tabs').querySelectorAll('button')].indexOf(b), dir=Math.sign(i-ti); ti=i; if(!dir||RM) return;
      $('#list').animate([{opacity:0,transform:'translateX('+dir*22+'px)'},{opacity:1,transform:'none'}],{duration:300,easing:'cubic-bezier(.32,.72,0,1)'}); });
    $('#list').addEventListener('click',e=>{ const b=e.target.closest('.ck button'); if(b){ const id=b.closest('.bk').dataset.id, n=+b.dataset.n, a=CK[id]||(CK[id]=[]), on=!a[n]; a[n]=on?1:0; b.setAttribute('aria-pressed',String(on));
        b.closest('.ck').querySelector('h3 span').textContent=a.filter(Boolean).length+' of '+b.parentNode.querySelectorAll('button').length; try{ localStorage.setItem(CKK,JSON.stringify(CK)); }catch(x){} return; }
      const s=e.target.closest('[data-set=Confirmed],[data-set=Done]'); if(s||e.target.closest('[data-out=Won]')) sweep(e.target.closest('.bk')||null); },true);
    const top=()=>document.body.classList.toggle('attop',scrollY<140); addEventListener('scroll',top,{passive:true}); top();
    weather(); }
  function sweep(card){ if(!card||RM) return; const id=card.dataset.id; requestAnimationFrame(()=>{ const c=[...document.querySelectorAll('#list .bk')].find(x=>x.dataset.id===id); if(!c) return; c.classList.remove('sweep'); void c.offsetWidth; c.classList.add('sweep'); setTimeout(()=>c.classList.remove('sweep'),900); }); }
  const smooth=RM?'auto':'smooth';
  function upTab(){ const t=document.querySelector('.tabs [data-t=up]'); if(t.getAttribute('aria-pressed')!=='true') t.click(); }
  function scrollTo_(el,off){ scrollTo({top:el.getBoundingClientRect().top+scrollY-off,behavior:smooth}); }
  function goDay(k){ upTab(); const b=api.B().find(x=>x.slotStart&&x.status!=='Canceled'&&x.status!=='Done'&&key(new Date(x.slotStart))===k);
    if(!b){ api.toast('Nothing booked that day.'); return; }
    const c=[...document.querySelectorAll('#list .bk')].find(x=>x.dataset.id===b.id); if(c){ let h=c.previousElementSibling; scrollTo_(h&&h.classList.contains('day')?h:c,innerWidth<1000?44:0); } }
  function openCard(id){ upTab(); const c=[...document.querySelectorAll('#list .bk')].find(x=>x.dataset.id===id); if(!c) return; const was=c.classList.contains('open'); if(!was) api.toggle(c); setTimeout(()=>scrollTo_(c,innerWidth<1000?120:64),was?0:350); }

  function paint(a){ if(!api){ api=a; build(); } const B=a.B(), now=Date.now(), up=B.filter(b=>b.status!=='Canceled'&&b.status!=='Done'&&b.slotStart&&new Date(b.slotStart)>now-36e5).sort((x,y)=>new Date(x.slotStart)-new Date(y.slotStart));
    const wk=up.filter(b=>new Date(b.slotStart)<now+7*864e5), nNew=B.filter(b=>b.status==='New').length, val=wk.reduce((s,b)=>s+((+b.estimateLow||0)+(+b.estimateHigh||0))/2,0);
    const h='<h2>'+(wk.length?wk.length+(wk.length===1?' wash':' washes')+' coming up':'Your week is open')+'</h2><p>'+(val?'About '+a.fmt(val)+' in the next 7 days':'Share your link to fill it')+(nNew?', <button type="button">'+nNew+' new to answer</button>':', all answered')+'</p>';
    if($('#ssHero').innerHTML!==h) $('#ssHero').innerHTML=h;
    let w=''; const t=new Date();
    for(let i=0;i<7;i++){ const d=new Date(t.getFullYear(),t.getMonth(),t.getDate()+i), k=key(d), n=up.filter(b=>key(new Date(b.slotStart))===k).length, x=wx[k];
      w+='<button type="button" class="wd'+(i?'':' now')+(x?x.pop>=40?' wet':x.ic==='sun'?' sun':'':'')+'" data-k="'+k+'" aria-label="'+d.toLocaleDateString('en-US',{weekday:'long',month:'short',day:'numeric'})+', '+n+' booked'+(x?', '+x.txt+', high '+x.hi+(x.pop?', '+x.pop+'% chance of rain':''):'')+'"><span>'+d.toLocaleDateString('en-US',{weekday:'short'})+'</span><b>'+d.getDate()+'</b>'+(x?W[x.ic]+'<span class="deg">'+(x.pop>=40?x.pop+'%':x.hi+'°')+'</span>':'')+'<span class="dots">'+'<i></i>'.repeat(Math.min(n,3))+'</span></button>'; }
    if(w!==last){ $('#ssWeek').innerHTML=w; last=w; }
    const bad=up.find(b=>{ const x=wx[key(new Date(b.slotStart))]; return x&&(x.pop>=60||x.hi<=36); }), wb=$('#ssWx'); wb.hidden=!bad;
    if(bad){ const d=new Date(bad.slotStart), x=wx[key(d)], cold=x.pop<60; wb.innerHTML=(cold?W.snow:W.rain)+'<span>'+(cold?'High of only '+x.hi+'° ':x.pop+'% chance of '+(x.ic==='snow'?'snow ':'rain '))+esc(dayWord(d).replace('Today','today').replace('Tomorrow','tomorrow'))+'. '+esc(String(bad.name).split(' ')[0])+' is booked at '+time(d)+'.</span><button type="button" data-id="'+esc(bad.id)+'">Move it</button>'; }
    const n=up[0], nx=$('#ssNext'); nx.hidden=!n;
    if(n){ const d=new Date(n.slotStart), m=kind(n), sig=n.id+n.slotStart; if(nx.dataset.sig!==sig){ nx.dataset.sig=sig;
      nx.innerHTML='<img src="'+px(m.img,900)+'" alt=""><button type="button" class="hit" data-id="'+esc(n.id)+'"><b>'+esc(dayWord(d))+' at '+time(d)+'</b>'+esc(n.service)+' for '+esc(n.name)+'<br>'+esc(n.address)+'</button><div class="ab"><a href="'+maps(n)+'" target="_blank" rel="noopener">'+I('<path d="M3 11l18-8-8 18-2-8z"/>')+'Directions</a><a href="tel:'+esc(tel(n))+'">'+I('<path d="M5 4h4l2 5-2.500 1.500a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>')+'Call</a></div>'; } }
    const sy=$('#sync .calbtn span'); if(sy) sy.textContent=$('#sync .calbtn').classList.contains('on')?'Synced':'Calendar';
    if(first){ first=false; setTimeout(()=>document.querySelectorAll('.top .rise').forEach(e=>e.classList.remove('rise')),1200); } }

  /* ---- weather: the National Weather Service forecast for Maryville. No forecast, no weather shown. ---- */
  async function weather(){ try{ const c=JSON.parse(sessionStorage.getItem('pw_ss_wx')||'null'); if(c&&Date.now()-c.t<18e5){ wx=c.d; paint(api); return; } }catch(e){}
    try{ const p=await (await fetch('https://api.weather.gov/points/35.7565,-83.9705')).json(), f=await (await fetch(p.properties.forecast)).json(), o={};
      f.properties.periods.forEach(q=>{ const m=q.startTime.match(/^(\d+)-(\d+)-(\d+)/), k=(+m[1])+'-'+(m[2]-1)+'-'+(+m[3]), pop=(q.probabilityOfPrecipitation&&q.probabilityOfPrecipitation.value)||0; if(o[k]) return; if(!q.isDaytime&&Object.keys(o).length) return;
        o[k]={hi:q.temperature,pop,txt:q.shortForecast,ic:/snow|sleet|flurr|ice/i.test(q.shortForecast)?'snow':pop>=40?'rain':/^(mostly |partly )?(sunny|clear)/i.test(q.shortForecast)?'sun':'cloud'}; });
      wx=o; try{ sessionStorage.setItem('pw_ss_wx',JSON.stringify({t:Date.now(),d:o})); }catch(e){} paint(api); }catch(e){} }

  /* ---- one booking ---- */
  function row(b,k,h){
    const d=b.slotStart?new Date(b.slotStart):null, m=kind(b), open=h.open, town=String(b.address||'').indexOf(',')<0?'':String(b.address).split(',').pop().trim();
    const est=b.estimateLow?(+b.estimateHigh&&+b.estimateHigh!==+b.estimateLow?h.fmt(b.estimateLow)+' – '+h.fmt(b.estimateHigh):h.fmt(b.estimateLow)):'';
    const r=(ic,l,v,href)=>href?'<a class="r" href="'+href+'"'+(href.indexOf('http')===0?' target="_blank" rel="noopener"':'')+'>'+ic+'<span><small>'+l+'</small><u>'+v+'</u></span></a>':'<div class="r">'+ic+'<span>'+(l?'<small>'+l+'</small>':'')+v+'</span></div>';
    const own=b.details==='Added by you', live=b.status==='New'||b.status==='Confirmed', a=CK[b.id]||[], ph=h.photos(b), bits=String(b.details||'').replace(/^[^:]{0,40}: /,'').split(' · ').filter(Boolean);
    return '<article class="bk'+(b.urgent?' urgent':'')+(open?' open':'')+'" data-id="'+esc(b.id)+'" data-s="'+esc(b.status)+'" style="--d:'+Math.round(180+70*Math.pow(Math.min(k,7),.7))+'ms">'+
      '<button class="sum" type="button" aria-expanded="'+open+'"><img class="th" src="'+px(m.img,240)+'" alt="" loading="lazy"><span class="nm"><span class="hd"><span class="t">'+(b.urgent?'As soon as you can':d?time(d):'Needs a time')+'</span><span class="sl">'+h.sl(b.status)+'</span></span>'+
        '<span class="v">'+esc(b.service)+'</span><small>'+esc(b.name)+(town?', '+esc(town):'')+(h.you?' (your test)':'')+'</small><span class="ft"><span class="amt">'+(est||'Free estimate')+'</span><span class="open-l"><span>'+(open?'Close':'Details')+'</span>'+h.IC.chev+'</span></span></span></button>'+
      '<div class="more"><div><div class="in"><div class="rows">'+
        (est?r(h.IC.tag,own?'Your price':'Price they saw','<span class="tag">'+est+'</span>'):'')+
        (bits.length&&!own?r(h.IC.job,'The job','<span class="bits">'+bits.map(x=>'<i>'+esc(x)+'</i>').join('')+'</span>'):'')+
        (b.notes?r(h.IC.note,own?'Notes':'Note from '+esc(String(b.name).split(' ')[0]),esc(b.notes)):'')+(ph?r(h.IC.cam,'Photos',ph):'')+
        (b.address?r(h.IC.pin,'Address',esc(b.address),maps(b)):'')+(b.phone?r(h.IC.phone,'Phone',esc(b.phone),'tel:'+esc(tel(b))):'')+(b.source?r(h.IC.src,'Found you on',esc(b.source)):'')+'</div>'+
        (b.phone||b.address?'<div class="acts" style="grid-template-columns:repeat('+((b.phone?2:0)+(b.address?1:0))+',minmax(0,1fr))">'+(b.phone?'<a class="call" href="tel:'+esc(tel(b))+'">'+h.IC.call+'Call</a><a class="txt" href="sms:'+esc(tel(b))+'">'+h.IC.text+'Text</a>':'')+(b.address?'<a href="'+maps(b)+'" target="_blank" rel="noopener">'+h.IC.nav+'Directions</a>':'')+'</div>':'')+
        (live?'<div class="ck"><h3>Before you spray<span>'+a.filter(Boolean).length+' of '+m.ck.length+'</span></h3>'+m.ck.map((c,i)=>'<button type="button" data-n="'+i+'" aria-pressed="'+!!a[i]+'"><i>'+CHECK+'</i>'+c+'</button>').join('')+'</div>':'')+
        '<div class="next">'+h.next+'</div></div></div></div></article>'; }
  const next=s=>s.replace('You confirmed this one. Finished the visit?','All set. Tap this when the wash is finished.').replace('Mark as done','Wash finished').replace('Marked as done. Did you get the job?','Wash finished. Did you get paid?').replace('Yes, we got it','Yes, I got paid').replace('Marked as not won. On to the next one.','Marked as not paid.').replace('Job won. Nice work.','Paid. Nice work.').replace('What did it sell for?','How much did you make?').replace('placeholder="4,800"','placeholder="250"');

  function draft(b,kind_,c){ const m=kind(b), hi='Hi '+c.first+', this is Summit Shine Pressure Washing. ', at=c.when+(c.street?' at '+c.street:''), j=m.job;
    if(kind_==='review') return hi+'Thanks for letting us do your '+j+'! If you’re happy with how it turned out, would you leave us a quick Google review? '+c.review;
    if(kind_==='moved'&&c.when) return hi+'We had to move your '+j+'. Your new time is '+at+'. Reply here if that doesn’t work and we’ll find another one.';
    if(b.status==='Canceled') return hi+'Sorry we couldn’t make that time work for your '+j+'. Want to pick a new one? Just reply with a day that’s good for you.';
    if(b.status==='Done') return hi+'Thanks for having us out for your '+j+'! If we missed a spot, let us know and we’ll come fix it.';
    if(b.urgent) return hi+'We got your '+j+' request and saw you need it done soon. What’s the latest day that works for you?';
    if(!c.when) return hi+'Thanks for reaching out about a '+j+'. What day works best for you?';
    return hi+(b.status==='New'?'Thanks for booking! ':'')+'You’re all set for your '+j+' '+at+'. '+(m.prep?m.prep+' ':'')+'Reply here if anything changes.'; }

  window.PWB={paint,row,next,draft,urgent:['Wants it fast','Call these first'],
    stats:s=>{ const v={Website:940,Google:705,'Phone call':620,Facebook:210,Referral:450}; s.bySource.forEach(x=>x.wonValue=v[x.source]||x.wonValue); return s; },
    leads:l=>l.map(x=>x.id==='SL-1'?Object.assign(x,{name:'Kim Harper',email:'kim.harper@example.com'}):x)};
})();
