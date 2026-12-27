// Automatic texts (Twilio). Run: node backend/test/texting.test.js
const makeEnv=require('./harness'); let fails=0;
const ok=(c,m)=>{ console.log((c?'PASS ':'FAIL ')+m); if(!c) fails++; };

function env(props){
  const E=makeEnv(), sent=[];
  E.ctx.Utilities.base64Encode=s=>Buffer.from(s).toString('base64');
  E.ctx.ScriptApp={getService:()=>({getUrl:()=>'https://script.example/exec'})};
  E.ctx.UrlFetchApp={fetch:(u,o)=>{
    if(/Messages\.json$/.test(u)){ sent.push(Object.assign({auth:o.headers.Authorization},o.payload));
      const bad=o.payload.To==='+18655550666';
      return {getResponseCode:()=>bad?400:201,getContentText:()=>JSON.stringify(bad?{code:21610,message:'unsubscribed'}:{sid:'SM'+sent.length})}; }
    if(/\.mp3$/.test(u)) return {getResponseCode:()=>200,getBlob:()=>({setName(n){this.n=n;return this;}})};
    return {getResponseCode:()=>404,getContentText:()=>'{}'}; }};
  const P=E.ctx.PropertiesService.getScriptProperties(); Object.entries(props||{}).forEach(([k,v])=>P.setProperty(k,v));
  const hook=p=>E.ctx.doPost({parameter:p,postData:{contents:'From=x'}})._t;
  return Object.assign(E,{sent,hook,P});
}
const ON={TWILIO_SID:'AC1',TWILIO_TOKEN:'tok',TEXTING:'on',TWILIO_HOOK_KEY:'hk'};
const ABC={smsNumber:'(865) 555-0900',ownerCell:'865-555-0101',autoTexts:'alerts, missed, incomplete, review',site:'https://abc.example/'};
const slot=E=>E.get({action:'slots',client:'abc-fence'}).days[0].times[0].start;
const book=(E,extra)=>E.post(Object.assign({action:'book',client:'abc-fence',slotStart:slot(E),name:'Pat Smith',phone:'(865) 555-0200',address:'1 Oak St, Kodak',job:'Wood privacy'},extra||{}));

// --- off by default: nothing is sent, booking still works, old email-to-text still works
let E=env({}); E.addClient('abc-fence','owner@abc.com',Object.assign({},ABC,{ownerSms:'8655550101@vtext.com'}));
ok(book(E).ok && E.sent.length===0,'texting off: booking works, no Twilio call');
ok(E.mail.some(m=>m.to==='8655550101@vtext.com'),'texting off: old email-to-text alert still sent');
ok(E.hook({action:'voice',client:'abc-fence',k:'hk',From:'+18655550300'})==='<?xml version="1.0" encoding="UTF-8"?><Response></Response>','texting off: webhook answers empty');

// --- owner alerts
E=env(ON); E.addClient('abc-fence','owner@abc.com',ABC);
const b=book(E,{smsOk:true});
const alert=E.sent.find(s=>s.To==='+18655550101');
ok(b.ok && alert && alert.From==='+18655550900' && /New booking: Wood privacy/.test(alert.Body),'booking texts the owner from the client number');
ok(alert.auth==='Basic '+Buffer.from('AC1:tok').toString('base64'),'Twilio basic auth');
ok(E.sheets.Texts.some(r=>r[3]==='alert'&&r[4]==='sent'&&r[2]==='…0101'),'logged on Texts tab with last 4 digits only');
ok(!E.mail.some(m=>/vtext/.test(m.to)),'no email-to-text when Twilio alerts are on');
let E2=env(ON); E2.addClient('abc-fence','o@x.com',Object.assign({},ABC,{autoTexts:'missed'})); book(E2);
ok(E2.sent.length===0,'alerts not in autoTexts: no owner text');
E2=env(ON); E2.addClient('abc-fence','o@x.com',Object.assign({},ABC,{smsNumber:''})); book(E2);
ok(E2.sent.length===0,'no smsNumber: nothing sent');

// --- missed call
E.sent.length=0;
let x=E.hook({action:'voice',client:'abc-fence',k:'nope',From:'+18655550300'});
ok(!/Say/.test(x) && E.sent.length===0,'wrong webhook key: ignored');
x=E.hook({action:'voice',client:'abc-fence',k:'hk',From:'+18655550300'});
ok(E.sent.length===1 && E.sent[0].To==='+18655550300' && /ABC-FENCE/.test(E.sent[0].Body) && /src=missed/.test(E.sent[0].Body),'missed call: caller gets text with quote link');
ok(/<Say/.test(x) && /just sent you a text/.test(x) && /<Record/.test(x) && /action=voice_done/.test(x) && /action=recording&amp;client=abc-fence&amp;k=hk&amp;from=%2B18655550300/.test(x),'TwiML: greeting + record with callbacks (XML-escaped)');
E.hook({action:'voice',client:'abc-fence',k:'hk',From:'+18655550300'});
ok(E.sent.length===1,'same caller again soon: no second text');
E.hook({action:'voice',client:'abc-fence',k:'hk',From:'+18655550101'});
ok(E.sent.length===1,'owner calling his own number: no text');
x=E.hook({action:'voice',client:'abc-fence',k:'hk',From:'Anonymous'});
ok(E.sent.length===1 && /<Record/.test(x) && !/just sent you a text/.test(x),'blocked caller id: voicemail only');
ok(/<Hangup\/>/.test(E.hook({action:'voice_done',client:'abc-fence',k:'hk'})),'after recording: hang up (no loop)');

// --- voicemail + replies
E.mail.length=0; E.sent.length=0;
E.hook({action:'recording',client:'abc-fence',k:'hk',from:'+18655550300',RecordingUrl:'https://api.twilio.com/rec/RE1',RecordingDuration:'23'});
const vm=E.mail.find(m=>/Voicemail from \(865\) 555-0300 \(0:23\)/.test(m.subject));
ok(vm && vm.to==='owner@abc.com' && vm.attachments && vm.attachments.length===1,'voicemail emailed to owner with the audio');
ok(E.sent.some(s=>s.To==='+18655550101'&&/Voicemail from/.test(s.Body)),'voicemail heads-up text to owner');
E.mail.length=0; E.sent.length=0;
E.hook({action:'sms_in',client:'abc-fence',k:'hk',From:'+18655550300',Body:'Can you come Tuesday? <b>'});
ok(E.mail.some(m=>m.subject==='Text from (865) 555-0300'&&/Can you come Tuesday\? &lt;b&gt;/.test(m.htmlBody)),'customer reply forwarded to owner email (escaped)');
ok(E.sent.some(s=>s.To==='+18655550101'&&/Can you come Tuesday/.test(s.Body)),'customer reply forwarded to owner cell');
E.mail.length=0; E.sent.length=0;
E.hook({action:'sms_in',client:'abc-fence',k:'hk',From:'+18655550300',Body:'STOP'});
ok(!E.mail.length && !E.sent.length,'STOP is left to Twilio');

// --- incomplete quotes
const fmt=E.ctx.Utilities.formatDate, realNow=Date.now;
const atHour=(E,h)=>{ E.ctx.Utilities.formatDate=(d,tz,p)=>p==='H'?String(h):fmt(d,tz,p); };
E.sent.length=0;
E.post({action:'save_lead',client:'abc-fence',name:'Rae Lane',phone:'(865) 555-0400',service:'Chain link',estimateLow:1800,estimateHigh:2400,smsOk:true});
E.post({action:'save_lead',client:'abc-fence',name:'No Box',phone:'(865) 555-0401',service:'Vinyl'});
E.post({action:'save_lead',client:'abc-fence',name:'Opted Out',phone:'(865) 555-0666',service:'Vinyl',smsOk:true});
atHour(E,14); E.ctx.runAutoTexts();
ok(E.sent.length===0,'too fresh (under 30 min): no text yet');
const L=E.sheets.Leads, iU=L[0].indexOf('updated'); L.slice(1).forEach(r=>r[iU]=new Date(realNow()-45*60000));
atHour(E,22); E.ctx.runAutoTexts();
ok(E.sent.length===0,'10 PM: customer texts wait');
atHour(E,14); E.ctx.runAutoTexts();
const rae=E.sent.find(s=>s.To==='+18655550400');
ok(rae && /Hi Rae, this is ABC-FENCE/.test(rae.Body) && /chain link/.test(rae.Body) && /https:\/\/abc\.example\/\?resume=\w{40,}/.test(rae.Body),'ticked the box: follow-up text with a fresh resume link');
ok(!E.sent.some(s=>s.To==='+18655550401'),'did not tick the box: no text');
const iO=L[0].indexOf('optOut'), iT=L[0].indexOf('textedAt');
ok(L.find(r=>/0666/.test(r[L[0].indexOf('phone')]))[iO]==='Yes','Twilio says unsubscribed: lead marked do-not-contact');
const n=E.sent.length; E.ctx.runAutoTexts();
ok(E.sent.length===n,'each lead texted only once');
const resumeKey=rae.Body.match(/resume=(\w+)/)[1];
ok(E.get({action:'resume',client:'abc-fence',t:resumeKey}).ok,'the texted link opens their saved quote');
const T=(()=>{ E.post({action:'login_code',client:'abc-fence',email:'owner@abc.com'}); const code=E.mail.filter(m=>/sign-in code|code/i.test(m.subject)).pop().subject.slice(0,6); return E.post({action:'login_verify',client:'abc-fence',email:'owner@abc.com',code}).token; })();
const ib=E.post({action:'inbox',token:T});
ok(ib.leads.find(l=>l.name==='Rae Lane').textedAt,'inbox shows the lead was auto-texted');
E.post({action:'save_lead',client:'abc-fence',name:'Rae Lane',phone:'(865) 555-0400',smsOk:false});
ok(L.find(r=>/0400/.test(r[L[0].indexOf('phone')]))[L[0].indexOf('smsOk')]==='No','unticking the box is saved');

// --- review texts
E.sent.length=0;
const b2=book(E,{smsOk:true,phone:'(865) 555-0500',slotStart:E.get({action:'slots',client:'abc-fence'}).days[1].times[0].start});
const b3=book(E,{phone:'(865) 555-0501',slotStart:E.get({action:'slots',client:'abc-fence'}).days[1].times[1].start});
E.sent.length=0;
ok(E.post({action:'status',token:T,id:b2.id,status:'Done'}).ok && E.post({action:'status',token:T,id:b3.id,status:'Done'}).ok,'jobs marked Done');
E.ctx.runAutoTexts();
ok(E.sent.length===0,'right after Done: review text waits 30 minutes');
const B=E.sheets.Bookings, iD=B[0].indexOf('doneAt'); B.slice(1).forEach(r=>{ if(r[iD]) r[iD]=new Date(realNow()-3*3600000).toISOString(); });
E.ctx.runAutoTexts();
const rv=E.sent.find(s=>s.To==='+18655550500');
ok(rv && /Hi Pat, thanks for choosing ABC-FENCE/.test(rv.Body) && /google\.com\/search\?q=ABC-FENCE/.test(rv.Body),'review text after the wait (falls back to Google search link)');
ok(!E.sent.some(s=>s.To==='+18655550501'),'no box ticked: no review text');
E.ctx.runAutoTexts(); ok(E.sent.filter(s=>s.To==='+18655550500').length===1,'review text sent once');

// --- booking confirmations (confirm)
E=env(ON); E.addClient('abc-fence','owner@abc.com',Object.assign({},ABC,{autoTexts:'confirm',phone:'(865) 933-0937'}));
const c1=book(E);
const cf=E.sent.find(s=>s.To==='+18655550200');
ok(c1.ok && cf && /^Hi Pat, you’re booked with ABC-FENCE for .+ at 1 Oak St, Kodak\. Need to change it\? Call or text \(865\) 933-0937\. \(Reply STOP/.test(cf.Body),'online booking: customer gets confirmation text');
ok(!E.sent.some(s=>s.To==='+18655550101'),'confirm only: owner not texted');
const Bc=E.sheets.Bookings; ok(Bc[1][Bc[0].indexOf('confirmTexted')],'confirmTexted recorded');
E.post({action:'login_code',client:'abc-fence',email:'owner@abc.com'});
const T2=E.post({action:'login_verify',client:'abc-fence',email:'owner@abc.com',code:E.mail.filter(m=>/code/i.test(m.subject)).pop().subject.slice(0,6)}).token;
ok(E.post({action:'inbox',token:T2}).texting.confirm===true,'inbox told texting confirmations are on');
E.sent.length=0;
const days=E.get({action:'slots',client:'abc-fence'}).days;
ok(E.post({action:'reschedule',token:T2,id:c1.id,slotStart:days[2].times[0].start}).texted && /moved your visit from .+ to /.test(E.sent[0].Body),'moved: customer texted');
E.sent.length=0;
ok(E.post({action:'status',token:T2,id:c1.id,status:'Canceled'}).ok && /had to cancel your visit/.test(E.sent[0].Body) && /src=sms/.test(E.sent[0].Body),'canceled: customer texted with rebook link');
E.sent.length=0;
const nj=E.post({action:'add',token:T2,name:'Lee Ray',phone:'865-555-0700',address:'9 Elm St',job:'Gate repair',slotStart:days[3].times[0].start,source:'Phone call'});
ok(nj.ok && !nj.texted && E.sent.length===0,'+ New Job without OK to text: no text');
const nj2=E.post({action:'add',token:T2,name:'Kim Fox',phone:'865-555-0701',address:'8 Elm St',job:'Gate repair',slotStart:days[3].times[1].start,source:'Phone call',textOk:true});
ok(nj2.texted && E.sent.some(s=>s.To==='+18655550701'&&/Hi Kim, you’re booked/.test(s.Body)) && nj2.booking.smsOk==='Yes','+ New Job with OK to text: confirmation sent, marked OK for review texts');
// day-before reminder by text
E.sent.length=0;
const tmr=new Date(Date.now()+86400000); const iS=Bc[0].indexOf('slotStart'), iCT=Bc[0].indexOf('confirmTexted'), iSt=Bc[0].indexOf('status');
const kim=Bc.find(r=>r[Bc[0].indexOf('name')]==='Kim Fox'); kim[iS]=E.ctx.zoned_(E.ctx.Utilities.formatDate(tmr,'America/New_York','yyyy-MM-dd'),600).toISOString();
E.ctx.sendDigests();
ok(E.sent.some(s=>s.To==='+18655550701'&&/^Reminder: ABC-FENCE will be out tomorrow at/.test(s.Body)),'evening before: reminder text');
const n2=E.sent.length; E.ctx.sendDigests(); ok(E.sent.length===n2,'reminder text sent once');
E2=env(ON); E2.addClient('abc-fence','o@x.com',Object.assign({},ABC,{autoTexts:'alerts'})); book(E2);
ok(!E2.sent.some(s=>s.To==='+18655550200'),'confirm not enabled: no customer text');

// --- owner texts "done": job marked Done, review text follows
E=env(ON); E.addClient('abc-fence','owner@abc.com',Object.assign({},ABC,{autoTexts:'alerts, review'}));
atHour(E,12);
const OWN='+18655550101', inTxt=(from,body)=>{ E.sent.length=0; E.mail.length=0; E.hook({action:'sms_in',client:'abc-fence',k:'hk',From:from,Body:body}); return E.sent; };
const D=E.get({action:'slots',client:'abc-fence'}).days, mk=(name,phone,i,ok_)=>book(E,{name,phone,smsOk:ok_,slotStart:D[3].times[i].start});
const stat=id=>{ const H=E.sheets.Bookings[0], r=E.sheets.Bookings.find(q=>q[H.indexOf('id')]===id); return {s:r[H.indexOf('status')],d:r[H.indexOf('doneAt')]}; };
ok(inTxt(OWN,'done').length===1 && /aren't any open/.test(E.sent[0].Body),'done with nothing open: says so');
const s1=mk('Sarah Cole','(865) 555-0211',0,true);
let o=inTxt('+18655550211','done Sarah');
ok(stat(s1.id).s!=='Done' && o.some(m=>m.To===OWN&&/^Text from/.test(m.Body)),'a customer texting done: not a command, forwarded as usual');
o=inTxt(OWN,'Done sarah!');
ok(stat(s1.id).s==='Done' && stat(s1.id).d && o.length===1 && o[0].To===OWN && /text Sarah for a review in about 30 minutes/.test(o[0].Body),'done Sarah: marked Done, owner gets a confirmation');
ok(/already marked done/.test(inTxt(OWN,'done sarah')[0].Body),'done twice: says already done');
const s2=mk('Sarah Dunn','(865) 555-0212',1,true), s3=mk('Bo Reed','(865) 555-0213',2,false);
ok(/^Which one\?/.test(inTxt(OWN,'done')[0].Body) && /Sarah Dunn \(0212\), Bo Reed \(0213\)/.test(E.sent[0].Body) && stat(s2.id).s!=='Done','several open: asks which one, marks nothing');
ok(/couldn't find an open website request for "Zed"/.test(inTxt(OWN,'done Zed')[0].Body),'unknown name: says so');
o=inTxt(OWN,'done 0213'); ok(stat(s3.id).s==='Done' && /didn't OK texts/.test(o[0].Body),'done by last 4: works, no review promised without consent');
ok(!inTxt(OWN,'thanks').length && !E.mail.length && stat(s2.id).s!=='Done','other texts from the owner are ignored');
ok(!inTxt(OWN,'donety').length,'words that only start with done are ignored');
atHour(E,21); ok(/in the morning/.test(inTxt(OWN,'done')[0].Body) && stat(s2.id).s==='Done','late in the day, only one open: plain done works, says morning');
const Bd=E.sheets.Bookings, dA=Bd[0].indexOf('doneAt'); Bd.slice(1).forEach(r=>{ if(r[dA]) r[dA]=new Date(realNow()-3*3600000).toISOString(); });
E.sent.length=0; atHour(E,12); E.ctx.runAutoTexts();
ok(E.sent.length===2 && E.sent.every(m=>['+18655550211','+18655550212'].includes(m.To)&&/review/.test(m.Body)),'review texts go to both Sarahs, not to Bo');
E2=env(ON); E2.addClient('abc-fence','o@x.com',Object.assign({},ABC,{autoTexts:'alerts'})); const q=book(E2,{smsOk:true}); E2.sent.length=0;
E2.hook({action:'sms_in',client:'abc-fence',k:'hk',From:OWN,Body:'done'});
ok(!E2.sent.length && E2.sheets.Bookings[1][3]!=='Done','review not turned on for a client: done does nothing');
E2=env(Object.assign({},ON,{TEXT_TEST_TO:'865-555-0999'})); E2.addClient('abc-fence','o@x.com',ABC); book(E2,{smsOk:true}); E2.sent.length=0;
E2.hook({action:'sms_in',client:'abc-fence',k:'hk',From:'+18655550999',Body:'done'});
ok(E2.sent.length===1 && E2.sent[0].To==='+18655550999' && /Got it/.test(E2.sent[0].Body),'test mode: the test phone can use done too');

// --- quote requests: photos in the owner's text, opened only for the send
{
  const PIC='data:image/jpeg;base64,'+Buffer.from('x').toString('base64');
  const penv=(o={})=>{ const E=env(ON), files={}, base=E.ctx.UrlFetchApp.fetch; E.files=files; E.o=o; E.calls=[]; let n=0;
    const fld={createFile:()=>{ const id='F'+(++n); files[id]={open:false,was:0}; return {getId:()=>id}; }};
    E.ctx.DriveApp={Access:{ANYONE_WITH_LINK:'any',PRIVATE:'priv'},Permission:{VIEW:'v',NONE:'n'},getFoldersByName:()=>({hasNext:()=>true,next:()=>fld}),createFolder:()=>fld,
      getFileById:id=>{ if(!files[id]) throw new Error('No item with the given ID could be found'); return {getBlob:()=>({setName(){return this;}}),setSharing:a=>{ if(a==='priv'&&E.o.lockFails) throw new Error('server error'); files[id].open=a==='any'; if(files[id].open) files[id].was++; }}; }};
    E.ctx.Utilities.newBlob=()=>({}); E.ctx.Utilities.base64Decode=()=>[];
    E.ctx.PropertiesService={getScriptProperties:()=>Object.assign({},E.P,{getProperties:()=>Object.assign({},E.store),getProperty:k=>k in E.store?E.store[k]:E.P.getProperty(k),setProperty:(k,v)=>{E.store[k]=v;},deleteProperty:k=>{delete E.store[k];}})}; E.store={};
    E.ctx.UrlFetchApp={fetch:(u,q)=>{ q=q||{}; E.calls.push((q.method||'get')+' '+u);
      const lh=u.match(/^https:\/\/lh3\.googleusercontent\.com\/d\/(F\d+)=/); if(lh) return {getResponseCode:()=>files[lh[1]].open&&!E.o.noFetch?200:403,getHeaders:()=>({'Content-Type':'image/jpeg'})};
      if(/\/Media\.json$/.test(u)) return {getResponseCode:()=>200,getContentText:()=>JSON.stringify({media_list:[{sid:'ME1'},{sid:'ME2'}]})};
      if(/\/Media\/ME/.test(u)) return {getResponseCode:()=>204};
      if(typeof q.payload==='string'){ const f=new URLSearchParams(q.payload), media=f.getAll('MediaUrl'); if(E.o.mmsFails) return {getResponseCode:()=>400,getContentText:()=>'{"code":1}'};
        E.sent.push({To:f.get('To'),From:f.get('From'),Body:f.get('Body'),media}); return {getResponseCode:()=>201,getContentText:()=>'{"sid":"SMpic"}'}; }
      return base(u,q); }};
    E.addClient('hodsden','allen@x.com',{name:"Hodsden's Junk Removal",smsNumber:'(865) 555-0900',ownerCell:'865-555-0101',autoTexts:'alerts, confirm',phone:'(865) 555-0101',ownerName:'Allen'});
    E.ask=x=>E.post(Object.assign({action:'book',client:'hodsden',name:'Ryder Mansell',phone:'8655550200',address:'1 Beechwood Dr',job:'Cleanout',when:'This week',details:'Quote request: A garage, shed or basement \u00b7 This week',smsOk:true},x||{}));
    E.isOpen=()=>Object.values(files).some(f=>f.open); E.age=m=>Object.keys(E.store).filter(k=>/^photos_/.test(k)).forEach(k=>{const v=JSON.parse(E.store[k]); v.t-=m*60000; E.store[k]=JSON.stringify(v);}); E.keys=()=>Object.keys(E.store).filter(k=>/^photos_/.test(k)).length; return E; };
  let P=penv(); ok(P.ask({photos:[PIC,PIC]}).ok,'quote with 2 photos: accepted');
  let al=P.sent.find(s=>s.To==='+18655550101');
  ok(al&&al.Body==='New quote request from Ryder Mansell\nA garage, shed or basement, this week\n1 Beechwood Dr\n(865) 555-0200'&&!al.media,'owner alert: readable, words only so the number is tappable');
  let ph=P.sent.filter(s=>s.To==='+18655550101')[1]; ok(ph&&ph.Body==='Photos from Ryder'&&ph.media.length===2,'photos follow right after in their own text');
  let cu=P.sent.find(s=>s.To==='+18655550200');
  ok(cu&&!cu.media&&cu.Body==="Hi Ryder, it's Hodsden's Junk Removal. We got your quote request and Allen will get back to you soon with a price. Questions? Call or text (865) 555-0101. (Reply STOP to opt out.)",'customer confirmation: new wording, no photos');
  ok(P.isOpen(),'photos open while Twilio fetches them'); P.ctx.closePhotos_(); ok(P.isOpen(),'not locked in the first 2 minutes');
  atHour(P,23); P.age(3); P.ctx.runAutoTexts(); ok(!P.isOpen()&&P.keys()===1,'next check locks them, even at 11 PM');
  ok(!P.calls.some(c=>/^delete/.test(c)),"Twilio's copy kept until it has had time to deliver"); P.age(15); P.ctx.runAutoTexts();
  ok(P.calls.filter(c=>/^delete .*Media\/ME/.test(c)).length===2&&P.keys()===0,"then Twilio's copies are deleted, nothing left to do");
  P=penv(); P.ask({urgent:true}); ok(/basement, ASAP\n/.test(P.sent[0].Body)&&!/EMERGENCY/.test(P.sent[0].Body)&&!P.sent[0].media&&!P.calls.some(c=>/lh3/.test(c)),'no photos, ASAP: plain text, no EMERGENCY');
  P=penv({noFetch:true}); P.ask({photos:[PIC]}); ok(/1 photo in your email$/.test(P.sent[0].Body)&&!P.isOpen()&&P.keys()===0,'photo will not load: words go out, says it is in the email, locked at once');
  P=penv({mmsFails:true}); P.ask({photos:[PIC]}); {const o=P.sent.filter(s=>s.To==='+18655550101'); ok(o.length===2&&/^New quote request/.test(o[0].Body)&&o[1].Body==='Their photos are in your email.'&&!P.isOpen()&&P.keys()===0,'picture text refused: told they are in the email, locked at once');}
  P=penv(); P.ask({photos:[PIC]}); P.o.lockFails=true; P.age(3); P.ctx.closePhotos_(); ok(P.isOpen()&&P.keys()===1,'lock fails: remembered'); P.o.lockFails=false; P.ctx.closePhotos_(); ok(!P.isOpen(),'and locked on the next check');
  P=penv(); P.ask({photos:[PIC]}); P.store.TEXTING='off'; P.age(3); P.ctx.runAutoTexts(); ok(!P.isOpen(),'texting turned off: photos still get locked');
}

// --- test mode: every text goes to Ryder's phone
E=env(Object.assign({},ON,{TEXT_TEST_TO:'865-555-0999'})); E.addClient('abc-fence','owner@abc.com',ABC);
E.hook({action:'voice',client:'abc-fence',k:'hk',From:'+18655550300'});
ok(E.sent[0].To==='+18655550999' && /^\[TEST for \(865\) 555-0300\]/.test(E.sent[0].Body),'TEXT_TEST_TO: redirected and labeled');

// --- test mode: emails about the test phone go to PriceWink, real customers still reach the owner
E=env(Object.assign({},ON,{TEXT_TEST_TO:'865-555-0999'})); E.addClient('abc-fence','owner@abc.com',ABC);
const to=()=>E.mail.map(m=>m.to).join(), qr=ph=>{ E.mail.length=0; book(E,{slotStart:undefined,phone:ph,when:'This week',details:'Quote request: Half a trailer'}); return to(); };
const vmail=ph=>{ E.mail.length=0; E.hook({action:'recording',client:'abc-fence',k:'hk',from:ph,RecordingUrl:'https://api.twilio.com/rec/RE2',RecordingDuration:'9'}); return to(); };
ok(qr('(865) 555-0999')==='rj@getpricewink.com'&&vmail('+18655550999')==='rj@getpricewink.com','test phone: quote and voicemail emails skip the client');
ok(qr('(865) 555-0300')==='owner@abc.com'&&vmail('+18655550300')==='owner@abc.com','real customer during test mode: owner still gets the emails');
E=env(ON); E.addClient('abc-fence','owner@abc.com',ABC); ok(qr('(865) 555-0999')==='owner@abc.com','test mode off: always the owner');

// --- voicemail recording in the text
{
  const venv=(o={})=>{ const E=env(ON), files={}; let n=0; E.files=files; E.calls=[]; E.o=o; const base=E.ctx.UrlFetchApp.fetch;
    const fld={createFile:()=>{ const id='V'+(++n); files[id]={open:false,was:0,trashed:false}; return {getId:()=>id}; }};
    E.ctx.DriveApp={Access:{ANYONE_WITH_LINK:'any',PRIVATE:'priv'},Permission:{VIEW:'v',NONE:'n'},getFoldersByName:()=>({hasNext:()=>true,next:()=>fld}),createFolder:()=>fld,
      getFileById:id=>({setSharing:a=>{ files[id].open=a==='any'; if(files[id].open) files[id].was++; },setTrashed:v=>{ files[id].trashed=v; }})};
    E.ctx.UrlFetchApp={fetch:(u,q)=>{ q=q||{}; E.calls.push((q.method||'get')+' '+u);
      const d=u.match(/^https:\/\/drive\.google\.com\/uc\?export=download&id=(V\d+)$/); if(d) return {getResponseCode:()=>files[d[1]].open?200:403,getHeaders:()=>({'Content-Type':E.o.html?'text/html':'audio/mpeg'})};
      if(/\.mp3$/.test(u)) return {getResponseCode:()=>200,getBlob:()=>({setName(){return this;},getBytes:()=>({length:E.o.big?2e6:9e4})})};
      if(/\/Media\.json$/.test(u)) return {getResponseCode:()=>200,getContentText:()=>'{"media_list":[{"sid":"ME1"}]}'};
      if(/\/Media\/ME1\.json$/.test(u)) return {getResponseCode:()=>204,getContentText:()=>''};
      if(/Messages\.json$/.test(u)&&typeof q.payload==='string'){ const f=new URLSearchParams(q.payload), m=f.getAll('MediaUrl'); E.sent.push({To:f.get('To'),Body:f.get('Body'),media:m}); return {getResponseCode:()=>E.o.refuse?400:201,getContentText:()=>'{"sid":"MM1"}'}; }
      return base(u,q); }};
    E.addClient('abc-fence','owner@abc.com',ABC);
    E.hook({action:'recording',client:'abc-fence',k:'hk',from:'+18655550300',RecordingUrl:'https://api.twilio.com/rec/RE1',RecordingDuration:'23'}); return E; };
  const key=E=>Object.keys(E.P.getProperties()).find(k=>/^photos_vm-/.test(k)), now0=Date.now, later=(E,m)=>{ Date.now=()=>now0()+m*60000; try { E.ctx.closePhotos_(); } finally { Date.now=now0; } };
  let V=venv();
  ok(V.sent.length===2&&V.sent[0].Body==='Voicemail from (865) 555-0300 (0:23)'&&!V.sent[0].media&&V.sent[1].Body==='Tap to listen'&&V.sent[1].media.length===1&&V.sent.every(s=>s.To==='+18655550101'),'voicemail: number in one text, recording in the next, both to the owner');
  ok(V.mail.some(m=>/Voicemail from/.test(m.subject)&&m.attachments.length===1),'voicemail still emailed too');
  ok(V.files.V1.open&&key(V),'recording open while Twilio fetches it, and noted for closing');
  later(V,3); ok(!V.files.V1.open&&!V.files.V1.trashed&&key(V),'3 min: locked');
  later(V,12); ok(V.files.V1.trashed&&!key(V)&&V.calls.some(c=>/^delete .*ME1/.test(c)),'12 min: Twilio copy deleted, temporary file trashed');
  for(const [o,n] of [[{html:true},'link not playable'],[{big:true},'too big'],[{refuse:true},'Twilio refuses']]){ V=venv(o); ok(V.sent[V.sent.length-1].Body==='The recording is in your email.'&&!key(V)&&Object.values(V.files).every(f=>!f.open&&f.trashed),n+': points to the email, nothing left open'); }
}
console.log(fails?fails+' FAILED':'ALL PASSED');
if(fails) process.exit(1);
