// Quote request emails: a branded client gets their own logo and sender name, everyone else is unchanged. Run: node backend/test/quotebrand.test.js
const makeEnv=require('./harness'); const E=makeEnv(); let fails=0;
const ok=(c,m)=>{ console.log((c?'PASS ':'FAIL ')+m); if(!c) fails++; };
E.addClient('royalhaul','luka@x.com',{name:'Royal Haul'}); E.addClient('hodsdens','allen@x.com');
const send=(client,extra)=>{ E.mail.length=0; const r=E.post(Object.assign({action:'book',client,name:'Pat Smith',phone:'8655550100',address:'12 Main St',job:'Garage cleanout',service:'Garage cleanout',noSlot:true,details:'Quote request: Half a truck'},extra||{})); return {r,m:E.mail.find(m=>/@x\.com/.test(m.to))}; };
const a=send('royalhaul'), b=send('hodsdens');
console.log(JSON.stringify(a.r), a.m&&a.m.name, '|', a.m&&a.m.subject); console.log(JSON.stringify(b.r), b.m&&b.m.name, '|', b.m&&b.m.subject);
if(a.m) require('fs').writeFileSync('/home/claude/rh/mail.html',a.m.htmlBody);
ok(a.m&&a.m.name==='New quote request'&&/^Garage cleanout, Pat Smith$/.test(a.m.subject),'Royal Haul: sender and subject');
ok(a.m&&/email-logo\.png/.test(a.m.htmlBody)&&!/PriceWink/.test(a.m.htmlBody),'Royal Haul: logo, no PriceWink');
ok(b.m&&b.m.name==='PriceWink bookings'&&/^New quote request: /.test(b.m.subject)&&!/email-logo/.test(b.m.htmlBody)&&/sent by PriceWink/.test(b.m.htmlBody),'other clients unchanged');
console.log(fails?fails+' FAILED':'ALL PASSED'); process.exit(fails?1:0);
