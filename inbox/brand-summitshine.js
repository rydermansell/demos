/* Summit Shine additions to the owner inbox: week with real weather, next wash, job checklists, wash wording.
   The shared inbox calls window.PWB at a few hooks; without this file it behaves as it always has. */
(function(){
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
