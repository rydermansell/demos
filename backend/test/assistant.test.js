// AI text assistant. Run: node backend/test/assistant.test.js   (the AI and Twilio are faked; nothing is sent)
const makeEnv=require('./harness'); let fails=0; const ok=(c,m)=>{ console.log((c?'PASS ':'FAIL ')+m); if(!c) fails++; };
const ON={TWILIO_SID:'AC1',TWILIO_TOKEN:'tok',TEXTING:'on',TWILIO_HOOK_KEY:'hk',AI_KEY:'sk-test'};
const CL={smsNumber:'(904) 555-0900',ownerCell:'904-555-0101',ownerName:'Luke',autoTexts:'alerts, confirm, missed, assistant',site:'https://x.example/',phone:'(904) 555-0199'};
const RealDate=Date;
function env(props,client,asst){
  const E=makeEnv(), sent=[], ai=[], got=[], trashed=[]; let now=null, files=0;
  E.answer=()=>({reply:'What town are you in?',status:'asking',job:'Couch',town:'',timing:'',details:'',name:'',owner_note:''}); E.aiCode=200; E.stopReason='end_turn';
  class D extends RealDate{ constructor(...a){ if(a.length) super(...a); else super(now||RealDate.now()); } static now(){ return now||RealDate.now(); } }
  E.ctx.Date=D; E.at=iso=>{ now=new RealDate(iso).getTime(); };
  E.ctx.Utilities.base64Encode=s=>Buffer.from(s).toString('base64'); E.ctx.Utilities.sleep=()=>{ if(E.onSleep) { const f=E.onSleep; E.onSleep=null; f(); } };
  E.ctx.ScriptApp={getService:()=>({getUrl:()=>'https://script.example/exec'})};
  const file=id=>({getId:()=>id,setSharing(){},getBlob:()=>({setName(){return this;}}),setTrashed:()=>trashed.push(id)});
  E.ctx.DriveApp={Access:{},Permission:{},getFoldersByName:()=>({hasNext:()=>false}),createFolder:()=>({createFile:()=>file('F'+(++files))}),getFileById:file};
  E.ctx.UrlFetchApp={fetch:(u,o)=>{ got.push([u,o||{}]);
    const R=(code,t,h)=>({getResponseCode:()=>code,getContentText:()=>t||'',getHeaders:()=>h||{},getBlob:()=>({setName(){return this;}})});
    if(/api\.anthropic\.com/.test(u)){ const b=JSON.parse(o.payload); ai.push(b); return R(E.aiCode,JSON.stringify(E.aiCode===200?{stop_reason:E.stopReason,content:[{type:'thinking'},{type:'text',text:typeof E.answer()==='string'?E.answer():JSON.stringify(E.answer())}]}:{error:{message:'nope'}})); }
    if(/Messages\.json$/.test(u)){ const b=typeof o.payload==='string'?Object.fromEntries(new URLSearchParams(o.payload)):o.payload; if(b.To===E.blocked) return R(400,JSON.stringify({code:21610})); sent.push(b); return R(201,JSON.stringify({sid:'SM'+sent.length})); }
    if(/api\.twilio\.com.*Media/.test(u)) return R(307,'',{Location:'https://mms.example/signed'});
    if(/mms\.example/.test(u)) return R(200);
    if(/lh3\.googleusercontent/.test(u)) return R(200,'',{'Content-Type':'image/jpeg'});
    return R(404,'{}'); }};
  const P=E.ctx.PropertiesService.getScriptProperties(); Object.entries(props||ON).forEach(([k,v])=>P.setProperty(k,v));
  E.addClient('haul','o@haul.com',Object.assign({name:'Test Haul'},CL,client||{}));
  const cols=E.ctx.ASSISTANT_COLS||require('vm').runInContext('ASSISTANT_COLS',E.ctx), a=Object.assign({id:'haul',on:true,trade:'junk',services:'Junk removal',towns:'Jacksonville',callback:'the same day'},asst||{});
  E.sheets.Assistants=[cols.slice(),cols.map(k=>a[k]===undefined?'':a[k])];
  E.at('2026-12-28T15:00:00-05:00'); let n=0;
  E.text=(body,x)=>E.ctx.doPost({parameter:Object.assign({action:'sms_in',client:'haul',k:'hk',From:'+19045550200',Body:body,MessageSid:'MM'+(++n)},x||{})});
  E.chat=()=>{ const s=E.sheets.Chats; if(!s||s.length<2) return null; const o={}; s[0].forEach((h,i)=>o[h]=s[s.length-1][i]); o.info=JSON.parse(o.info||'{}'); o.messages=JSON.parse(o.messages||'[]'); return o; };
  E.cust=()=>sent.filter(s=>s.To==='+19045550200'); E.owner=()=>sent.filter(s=>s.To==='+19045550101');
  E.form=x=>E.post(Object.assign({action:'book',client:'haul',name:'Pat Smith',phone:'(904) 555-0200',address:'1 Oak St, Jacksonville',job:'Furniture',details:'Quote request: Half a trailer',when:'This week',smsOk:true},x||{}));
  E.key=()=>E.ctx.adKey_(E.ctx.findClient_('haul')); E.lead=x=>E.post(Object.assign({action:'ad_lead',client:'haul',key:E.key(),leadId:'L'+(++n),name:'Pat Smith',phone:'904-555-0200',consent:'yes'},x||{}));
  E.run=()=>E.ctx.runAutoTexts();
  return Object.assign(E,{sent,ai,got,trashed,P});
}
let E;
// --- off unless everything is set
for(const [m,p,c,a] of [['no AI key',{...ON,AI_KEY:''}],['feature not listed',ON,{autoTexts:'alerts, confirm'}],['row is off',ON,{},{on:false}],['texting off',{...ON,TEXTING:'off'}]]){
  E=env(p,c,a); E.form(); E.text('hello'); ok(!E.ai.length&&!E.sent.some(s=>/text assistant/.test(s.Body)),'off: '+m); }
E=env(ON,{autoTexts:'alerts, confirm'}); E.form(); ok(E.cust().some(s=>/We got your quote request/.test(s.Body)),'off: the normal confirmation text still goes out');

// --- website form
E=env(); E.form(); ok(E.cust().length===1&&/^Hi Pat, this is the text assistant for Test Haul\. We got your request for furniture! Can you text a picture of it\? \(Reply STOP to opt out\.\)$/.test(E.cust()[0].Body),'form without photo: one text, asks for the picture');
ok(E.owner().length===1,'form: owner still gets his normal alert');
E=env(); E.form({smsOk:false}); ok(!E.chat()&&!E.cust().some(s=>/assistant/.test(s.Body)),'form without the text box ticked: assistant stays out');
E=env(); E.form({photos:['data:image/jpeg;base64,AAAA']}); 

// --- whole conversation
E=env(); E.form(); E.answer=()=>({reply:'Got it. Is it inside or at the curb?',status:'asking',job:'Couch',town:'Mandarin',timing:'',details:'',name:'',owner_note:''});
E.text('its a couch in mandarin'); ok(E.cust().length===2&&E.chat().info.town==='Mandarin'&&E.chat().status==='Asking','reply answered, details kept');
E.answer=()=>({reply:'Thanks! Luke will text you a price the same day.',status:'ready',job:'Couch',town:'Mandarin',timing:'This week',details:'In the garage',name:'Pat',owner_note:''});
const before=E.owner().length; E.text('',{NumMedia:'2',MediaUrl0:'https://api.twilio.com/x/Media/1',MediaContentType0:'image/jpeg',MediaUrl1:'https://evil.example/2',MediaContentType1:'image/jpeg'});
ok(E.chat().status==='Owner'&&E.chat().photos==='F1','photo-only text works; a link that is not Twilio\'s is ignored');
const own=E.owner().slice(before); ok(own.length===2&&/^Ready to quote: Pat\nCouch\nMandarin, This week\nIn the garage\n1 photo\n\(904\) 555-0200$/.test(own[0].Body)&&own[1].MediaUrl,'owner gets one summary, then the picture');
ok(E.got.find(g=>/mms\.example/.test(g[0]))[1].headers===undefined,'Twilio password is not sent to the photo storage link');
const na=E.ai.length; E.text('what time?'); ok(E.ai.length===na&&/Text from Pat .*what time\?/.test(E.owner().pop().Body),'after the handoff, texts go to the owner and the assistant is quiet');
const q=E.ai[0]; ok(q.model==='claude-haiku-5-5'&&q.messages[0].role==='user'&&q.messages[q.messages.length-1].role==='user'&&/Never give, guess/.test(q.system)&&/Test Haul/.test(q.system),'AI request is well formed');
ok(E.mail.some(m=>/Ready to quote/.test(m.subject)&&/The conversation/.test(m.htmlBody)),'owner email has the conversation');

// --- rules enforced in code
for(const r of ['That would be $150.','Probably 200 dollars','It usually costs about 90','See www.other.com']){ E=env(); E.form(); E.answer=()=>({reply:r,status:'asking',job:'',town:'',timing:'',details:'',name:'',owner_note:''}); E.text('how much'); ok(!E.cust().some(s=>s.Body.includes(r))&&/Luke sets the prices/.test(E.cust().pop().Body),'blocked: '+r); }
E=env(); E.form(); E.answer=()=>({reply:'Is it 2 couches or 3?',status:'asking',job:'',town:'',timing:'',details:'',name:'',owner_note:''}); E.text('couches'); ok(/2 couches or 3/.test(E.cust().pop().Body),'normal numbers are fine');
E=env(); E.form(); E.answer=()=>({reply:'word '.repeat(120),status:'asking',job:'',town:'',timing:'',details:'',name:'',owner_note:''}); E.text('hi'); ok(E.cust().pop().Body.length<=320,'long replies are cut');

// --- when things go wrong the owner takes over
for(const [m,f] of [['AI error',e=>e.aiCode=500],['AI answer unreadable',e=>e.answer=()=>'sorry'],['AI cut off',e=>e.stopReason='max_tokens']]){ E=env(); E.form(); f(E); E.text('hi'); ok(/Luke will take a look/.test(E.cust().pop().Body)&&E.chat().status==='Owner'&&/Please take over/.test(E.owner().pop().Body),m+': customer gets a normal reply, owner takes over'); }
E=env(); E.form(); for(let i=0;i<13;i++) E.text('hmm '+i); ok(E.ai.length===12&&/Long chat/.test(E.owner().pop().Body),'long chat goes to the owner after 12 replies');
E=env(); E.P.setProperty('aiuse_haul','2026-12-28|300'); E.form(); E.text('hi'); ok(!E.ai.length&&E.chat().status==='Owner','daily cap stops the AI, owner takes over');

// --- opt out, duplicates, several texts in a row
E=env(); E.form(); E.text('STOP'); const c1=E.cust().length; E.text('hello?'); ok(E.chat().status==='Stopped'&&!E.ai.length&&E.cust().length===c1,'STOP: never texted again');
E.lead(); ok(E.cust().length===c1,'STOP: a new form does not restart it');
E=env(); E.form(); E.text('yes'); ok(E.ai.length===1,'"yes" is an answer, not a keyword, during a chat');
E=env(); E.form(); E.text('a',{MessageSid:'SAME'}); E.text('a',{MessageSid:'SAME'}); ok(E.ai.length===1,'same text delivered twice: one reply');
E=env(); E.form(); E.onSleep=()=>E.text('and a mattress'); E.text('a couch'); ok(E.ai.length===1&&/a couch\nand a mattress/.test(E.ai[0].messages.pop().content),'two quick texts: one reply that covers both');
E=env(); E.form(); E.onSleep=()=>E.text('pause 0200',{From:'+19045550101'}); E.text('hi'); ok(!E.ai.length&&E.chat().status==='Owner','owner pauses while it is thinking: it stays quiet');

// --- owner commands
E=env(); E.form(); E.text('assistant off',{From:'+19045550101'}); ok(E.sheets.Assistants[1][1]===false&&/is off/.test(E.owner().pop().Body),'owner can switch it off'); E.text('hi'); ok(!E.ai.length&&/hi/.test(E.owner().pop().Body),'while off, texts go straight to the owner');
E.text('assistant on',{From:'+19045550101'}); ok(E.sheets.Assistants[1][1]===true,'and back on');
E=env(); E.text('assistant off'); ok(E.sheets.Assistants[1][1]===true,'a customer cannot use owner commands');

// --- people who text in
E=env(); E.text('do you take hot tubs?'); ok(E.ai.length===1&&E.chat().source==='Text','a new person texting in gets an answer');
E=env(); E.form({photos:['x'],smsOk:false}); E.text('running late'); ok(!E.ai.length&&/Text from Pat Smith .*running late/.test(E.owner().pop().Body),'someone with a request already: goes to the owner');
E=env(); E.answer=()=>({reply:'Sorry, we don\'t cover that area.',status:'not_a_fit',job:'Couch',town:'Miami',timing:'',details:'',name:'',owner_note:''}); E.text('miami couch'); ok(E.chat().status==='Closed'&&!E.owner().length&&E.mail.some(m=>/Not a fit/.test(m.subject)),'not a fit: email only, no text to the owner');

// --- wants the owner directly
const P=(r)=>()=>({reply:r,status:'person',job:'Couch',town:'',timing:'',details:'',name:'',owner_note:''});
E=env(); E.form(); E.answer=P('For sure, Luke will text you directly.'); E.text('can i just text luke'); ok(E.chat().status==='Owner'&&/Luke will text you directly\.$/.test(E.cust().pop().Body)&&/^Wants to talk to you, text them: Pat[^]*\(904\) 555-0200$/.test(E.owner().pop().Body),'asks for the owner: handed over at once, owner gets their number');
E=env(); E.form(); E.answer=P('Sure, call him at 904-555-0101'); E.text('whats his number'); ok(!E.cust().some(s=>/555-0101/.test(s.Body))&&/will text you directly/.test(E.cust().pop().Body),'the owner\'s cell is never given out when private');
E=env(ON,{},{giveNumber:'904-555-0101'}); E.form(); E.answer=P('For sure, Luke will text you.'); E.text('whats his number'); ok(/reach Luke at 904-555-0101\.$/.test(E.cust().pop().Body),'given out when the client allows it');
E=env(); E.form(); E.answer=()=>({...P('Our office is (904) 555-0199. What town?')(),status:'asking'}); E.text('office number?'); ok(/555-0199/.test(E.cust().pop().Body),'the public business number is fine');

// --- Facebook leads
E=env(); let r=E.lead(); ok(r.texting&&/What|picture/.test(E.cust()[0].Body)&&/New Facebook lead/.test(E.owner()[0].Body),'Facebook lead: customer texted, owner told');
E=env(); r=E.lead({consent:''}); ok(!r.texting&&!E.cust().length&&/reach out to them/.test(E.owner()[0].Body),'no consent: customer is not texted, owner still told');
E=env(); ok(E.lead({key:'bad'}).error==='auth'&&!E.sent.length,'wrong key refused'); E=env(); E.lead({leadId:'Z'}); ok(E.lead({leadId:'Z'}).duplicate&&E.cust().length===1,'same lead twice: one text');
E=env({...ON,TWILIO_HOOK_KEY:''}); ok(E.lead().error==='auth','no key set up: refused');

// --- hours, follow-ups, giving up
E=env(); E.at('2026-12-28T23:00:00-05:00'); E.lead(); ok(!E.cust().length&&E.chat().status==='Held','11 PM: waits'); E.run(); ok(!E.cust().length,'still waits overnight'); E.at('2026-12-29T08:05:00-05:00'); E.run(); ok(E.cust().length===1&&E.chat().status==='Asking','goes out at 8 AM');
E=env(ON,{},{nights:true}); E.at('2026-12-28T23:00:00-05:00'); E.lead(); ok(E.cust().length===1,'nights = TRUE: texts right away');
E=env(ON,{},{timezone:'America/Los_Angeles'}); E.at('2026-12-28T09:00:00-05:00'); E.lead(); ok(!E.cust().length,'uses the client\'s own time zone');
E=env(); E.at('2026-12-28T23:00:00-05:00'); E.text('you up?'); ok(E.cust().length===1,'answers people who text in at night');
E=env(); E.at('2026-12-28T10:00:00-05:00'); E.form(); E.at('2026-12-28T12:00:00-05:00'); E.run(); ok(E.cust().length===1,'no nudge after 2 hours'); E.at('2026-12-28T13:05:00-05:00'); E.run(); E.run(); ok(E.cust().length===2,'one nudge after 3 hours');
E.at('2026-12-29T11:10:00-05:00'); E.run(); ok(E.cust().length===3,'second nudge next day'); E.at('2026-12-30T11:20:00-05:00'); E.run(); E.run(); ok(E.cust().length===3&&E.chat().status==='Quiet','then it stops for good');
E.text('sorry, still need it'); ok(E.chat().status==='Asking'&&E.ai.length===1,'and picks back up if they write again');
E=env(); E.form(); E.text('',{NumMedia:'1',MediaUrl0:'https://api.twilio.com/x/Media/1',MediaContentType0:'image/jpeg'}); E.at('2027-02-10T19:00:00-05:00'); E.ctx.aiPurge_(); ok(E.sheets.Chats.length===1&&E.trashed.includes('F1'),'old chats and their photos are deleted');
E=env(); E.form(); E.text('STOP'); E.at('2027-02-10T19:00:00-05:00'); E.ctx.aiPurge_(); ok(E.chat().status==='Stopped'&&E.chat().name===''&&!E.chat().messages.length,'opt-outs are remembered, the rest is wiped');

// --- test mode for one client, and the checklist
E=env(ON,{testTo:'865-555-0321'}); E.addClient('allen','a@a.com',{...CL,smsNumber:'(865) 555-0911',ownerCell:'865-555-0777'}); E.form(); E.post({action:'book',client:'allen',name:'Al Bo',phone:'8655550444',address:'2 Elm St',job:'Junk',smsOk:true});
ok(E.sent.filter(s=>s.From==='+19045550900').every(s=>s.To==='+18655550321')&&E.sent.filter(s=>s.From==='+18655550911').every(s=>s.To!=='+18655550321'),'test mode only affects that client');
E.text('i have a couch',{From:'+18655550321'}); ok(E.ai.length===1,'in test mode your phone can play the customer');
E=env(); ok(E.ctx.assistantMissing_(E.ctx.findClient_('haul')).length===0,'checklist: ready'); E=env({...ON,AI_KEY:''},{ownerName:''},{trade:'',towns:''}); ok(E.ctx.assistantMissing_(E.ctx.findClient_('haul')).length===4,'checklist lists what is missing');
console.log(fails?fails+' FAILED':'ALL PASSED'); process.exit(fails?1:0);
