/**
 * PriceWink booking backend (Google Apps Script web app).
 * One deployment serves every PriceWink client. Each client is a row on the "Clients" tab.
 *
 * Public (customers):
 *   GET  ?action=slots&client=<id>                   open times for the next two weeks
 *   (Never name a URL parameter "c" or "sid": Apps Script reserves them and answers "Page Not Found". Old ?c= links still work as a fallback.)
 *   GET  ?action=auth&client=<id>                    business name for the sign-in screen (nothing private)
 *   POST {action:"book", client, slotStart, ...}     books a time (re-checks it is still free)
 *
 *   POST {action:"track", client, event, source}     site counts: visit / start / quote / contact / call (no personal info)
 *   POST {action:"save_lead", client, name, phone, ...}  saves an unfinished quote (after the customer gives name + phone)
 *   GET  ?action=resume&client=<id>&t=<token>        the customer's own saved quote, for their "pick up where you left off" link
 *   POST {action:"forget_lead", client, t}           the customer deletes their saved quote
 *
 * Owner sign-in (no password is ever stored):
 *   POST {action:"login_code", client, email}             emails a 6-digit code (same answer whether or not the email is on file)
 *   POST {action:"login_verify", client, email, code}     code -> device session token
 *   POST {action:"login_google", client, credential}      Google ID token -> device session token
 *   POST {action:"login_invite", client, invite}          one-time setup link -> device session token
 *
 * Owner actions: every one sends {token} and is checked by ownerAction_(). The business is taken from the
 * session, never from the request, so one owner can never reach another business's data.
 *   inbox, photo, status, block, unblock, connect, disconnect, reschedule, add (+ New Job), outcome, connectTicket, signout,
 *   lead (contacted / don't contact / delete / make a resume link), followup (save the follow-up message)
 *
 * Open times automatically skip anything on the owner's own calendars: Google calendars shared with this
 * account (free/busy is enough) and private calendar links (iPhone/iCloud, Outlook). See README.md.
 * sendDigests() emails each owner tomorrow's schedule every evening (run installTriggers() once).
 *
 * Bookings land on the "Bookings" tab, on the client's Google Calendar (which the owner sees on
 * their phone), and in the owner's email. The customer gets a confirmation email if they gave one,
 * an email if the owner cancels or moves the visit, and a reminder the evening before (sendDigests).
 * Automatic texts through Twilio (owner alerts, missed-call text-back, incomplete-quote and review texts) are off until
 * set up: see "automatic texts" below and README.md. Twilio's webhooks POST ?action=voice / sms_in (form fields, not JSON).
 * Setup steps: see README.md next to this file.
 */

const TZ = 'America/New_York';
const DAYS_AHEAD = 14;
const CLIENT_COLS = ['id', 'name', 'ownerEmail', 'ownerSms', 'calendarId', 'days', 'start', 'end', 'slotMinutes', 'leadHours', 'inboxKey', 'active', 'phone', 'site', 'busyCalendars', 'busyIcs', 'digest', 'reviewUrl', 'loginEmails', 'followupText', 'smsNumber', 'ownerCell', 'autoTexts', 'missedText', 'reviewText', 'ownerName', 'testTo'];
const BLOCK_PREFIX = 'Blocked: ';
/** Emails go out from your business address. It must be set up in this Gmail account under Settings > Accounts > "Send mail as".
 *  If it isn't (or Gmail refuses), emails still go out from the Gmail address, so nothing is ever lost. */
const MAIL_FROM = 'rj@getpricewink.com';
const INBOX_BASE = 'https://app.getpricewink.com/inbox/';   // Cloudflare Pages (free, unlimited traffic), serving this repo
const BOOKING_COLS = ['id', 'created', 'client', 'status', 'slotStart', 'slotLabel', 'service', 'details', 'estimateLow', 'estimateHigh', 'urgent', 'name', 'phone', 'email', 'address', 'notes', 'eventId', 'photos', 'outcome', 'jobValue', 'reminded', 'source', 'smsOk', 'doneAt', 'reviewTexted', 'confirmTexted'];
const STATUSES = ['New', 'Confirmed', 'Done', 'Canceled'];
const SESSION_COLS = ['tokenHash', 'client', 'email', 'method', 'device', 'created', 'lastSeen', 'expires', 'revoked'];
const LEAD_COLS = ['id', 'client', 'created', 'updated', 'status', 'step', 'name', 'phone', 'email', 'address', 'service', 'details', 'estimateLow', 'estimateHigh', 'slotLabel', 'source', 'state', 'resumeHash', 'resumeExpires', 'bookingId', 'contactedAt', 'optOut', 'smsOk', 'textedAt'];
const EVENT_COLS = ['date', 'client', 'event', 'source'];
const TEXT_COLS = ['date', 'client', 'to', 'kind', 'status', 'detail'];   // log of every automatic text (only the last 4 digits of each number)
const ABANDON_MINUTES = 30;    // an unfinished quote counts as an incomplete lead after this long with no activity
const LEAD_DAYS = 30;          // incomplete leads (and their contact info) are deleted after this many days without activity
const RESUME_DAYS = 7;         // "pick up where you left off" links work this long
const EVENT_DAYS = 35;         // raw visit counts are kept this long (no personal info in them)
const SESSION_DAYS = 180;      // a signed-in phone stays signed in this long after its last use
const INVITE_HOURS = 72;       // one-time setup links expire after this
const CODE_MINUTES = 10;       // emailed sign-in codes expire after this
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/* ------------------------------------------------------------------ one-time setup (run from the editor) */

/** Creates the spreadsheet and its tabs. Run once. */
function setup() {
  const props = PropertiesService.getScriptProperties();
  // Uses the spreadsheet this script is attached to (Extensions > Apps Script from inside the
  // "PriceWink bookings" sheet), otherwise the one it set up before, otherwise makes a new one.
  let ss = null;
  try { ss = SpreadsheetApp.getActiveSpreadsheet(); } catch (err) {}
  if (!ss && props.getProperty('SHEET_ID')) ss = SpreadsheetApp.openById(props.getProperty('SHEET_ID'));
  if (!ss) ss = SpreadsheetApp.create('PriceWink bookings');
  props.setProperty('SHEET_ID', ss.getId());
  ensureSheet_(ss, 'Clients', CLIENT_COLS);
  ensureSheet_(ss, 'Bookings', BOOKING_COLS);
  ensureSheet_(ss, 'Sessions', SESSION_COLS);
  ensureSheet_(ss, 'Leads', LEAD_COLS);
  ensureSheet_(ss, 'Events', EVENT_COLS);
  ensureSheet_(ss, 'Texts', TEXT_COLS);
  const first = ss.getSheetByName('Sheet1'); if (first && ss.getSheets().length > 1) ss.deleteSheet(first);
  installTriggers();   // nightly summary emails + auto-setup of new client rows
  Logger.log('Spreadsheet ready: ' + ss.getUrl());
}

/**
 * Adds a client. Edit the values below and run it once per new client.
 * Creates their bookings calendar and prints the inbox link to give the owner.
 */
function addClient() {
  const c = {
    id: 'gonzalez',                         // short name used in the site and inbox links
    name: 'Gonzalez Tree Service',
    ownerEmail: 'owner@example.com',        // where new-booking emails go
    ownerSms: '',                           // optional: carrier email-to-text address, e.g. 8655551234@vtext.com
    busyCalendars: '',                      // owner's Google calendar(s) shared with this account, comma-separated (usually their Gmail address)
    busyIcs: '',                            // owner's private calendar link(s) from iPhone/iCloud or Outlook, comma-separated
    digest: true,                           // email tomorrow's schedule every evening
    days: 'Mon,Tue,Wed,Thu,Fri,Sat',        // days that take estimate visits
    start: '08:00', end: '17:00',           // first and last start times
    slotMinutes: 60,                        // one visit per hour
    leadHours: 12,                          // no bookings sooner than this
    phone: '(865) 367-4667',
    site: 'https://rydermansell.github.io/demos/gonzalez-tree/',
    reviewUrl: '',                          // their Google "write a review" link, or just their Google Place ID (ChIJ...), used by Ask for a review
  };
  const ss = sheet_();
  if (findClient_(c.id)) throw new Error('A client with id "' + c.id + '" already exists. Edit their row on the Clients tab instead.');
  c.active = true;
  ss.getSheetByName('Clients').appendRow(CLIENT_COLS.map(k => c[k] === undefined ? '' : cell_(c[k])));
  const done = prepare_(findClient_(c.id), false);
  Logger.log('Added ' + c.name + '.\nOwner inbox link: ' + ownerLink_(done) + '\nOne-time setup link (signs their phone in, ' + INVITE_HOURS + ' hours): ' + makeInvite_(done.id));
}

/**
 * New client = new row on the Clients tab (by hand, or by Claude through Google Sheets).
 * The first time a row is used (or within 10 minutes, via the trigger) it gets its bookings calendar,
 * that calendar is shared with the owner (they can add jobs to it too), an inbox key if blank,
 * and you get an email with the owner's inbox link. Safe to run any time.
 */
function setupNewClients() {
  const rows = sheet_().getSheetByName('Clients').getDataRange().getValues();
  for (let r = 1; r < rows.length; r++) { const c = findClient_(rows[r][0]); if (c && isOn_(c.active) && (!c.calendarId || !c.inboxKey)) prepare_(c, true); }
}
function prepare_(client, lock) {
  if (!client || (client.calendarId && client.inboxKey)) return client;
  const l = lock ? LockService.getScriptLock() : null;
  if (l) l.waitLock(15000);
  try {
    client = findClient_(client.id);   // re-read inside the lock so two visits can't make two calendars
    if (client.calendarId && client.inboxKey) return client;
    let shared = false;
    if (!client.calendarId) {
      const cal = CalendarApp.createCalendar(client.name + ' bookings', { timeZone: TZ, color: CalendarApp.Color.YELLOW });
      setClientField_(client.id, 'calendarId', cal.getId());
      if (client.ownerEmail) {
        try { Calendar.Acl.insert({ role: 'writer', scope: { type: 'user', value: String(client.ownerEmail).trim() } }, cal.getId(), { sendNotifications: true }); shared = true; } catch (err) {}
      }
    }
    if (!client.inboxKey) setClientField_(client.id, 'inboxKey', Utilities.getUuid().replace(/-/g, '').slice(0, 20));
    const ready = findClient_(client.id), me = Session.getEffectiveUser().getEmail();
    if (me) sendMail_({ to: me, subject: 'PriceWink: ' + ready.name + ' is set up',
      body: ready.name + ' is ready to take bookings.\n\nOwner inbox link (they sign in with their email code or Google):\n' + ownerLink_(ready) +
        '\n\nOne-time setup link (signs one phone in without a code; expires in ' + INVITE_HOURS + ' hours, run inviteLink() for a new one):\n' + makeInvite_(ready.id) +
        '\n\nBookings calendar: ' + (shared ? 'created and shared with ' + ready.ownerEmail + '.' : 'created. Share it with the owner in Google Calendar (no owner email on the row, or sharing failed).') +
        '\nSite: ' + (ready.site || '(not set)') + '\nClient id for the site: ' + ready.id });
    return ready;
  } finally { if (l) try { l.releaseLock(); } catch (err) {} }
}

/* ------------------------------------------------------------------ web endpoints */

function doGet(e) {
  const p = (e && e.parameter) || {}, cid = String(p.client || p.c || '');
  try {
    if (p.action === 'connectInfo') {   // used by the Connect app (connect/Code.gs), with a short-lived ticket from the inbox
      const t = ticketAuth_(p.ticket);
      if (!t || t.client !== cid) return json_({ ok: false, error: 'auth' });
      const tc = findClient_(t.client);
      return json_({ ok: true, name: tc ? tc.name : '', shareWith: Session.getEffectiveUser().getEmail() });
    }
    let client = findClient_(cid);
    if (!client || !isOn_(client.active)) return json_({ ok: false, error: 'unknown_client' });
    client = prepare_(client, true);
    if (p.action === 'slots') return json_({ ok: true, tz: TZ, days: openSlots_(client) });
    if (p.action === 'auth') return json_({ ok: true, name: client.name });
    if (p.action === 'resume') return json_(resumeLead_(client, String(p.t || '')));
    if (p.action === 'ics') {   // calendar subscription for owners on iPhone / Outlook (read-only, its own token)
      if (!p.t || !safeEq_(String(p.t), feedToken_(client))) return ContentService.createTextOutput('Not found').setMimeType(ContentService.MimeType.TEXT);
      return ContentService.createTextOutput(feed_(client)).setMimeType(ContentService.MimeType.ICAL);
    }
    return json_({ ok: false, error: 'unknown_action' });
  } catch (err) { console.error(err); return json_({ ok: false, error: 'server' }); }
}

const LOGIN_ACTIONS = { login_code: loginCode_, login_verify: loginVerify_, login_google: loginGoogle_, login_invite: loginInvite_ };
const OWNER_READS = ['inbox', 'photo', 'connectTicket', 'signout'];
const OWNER_WRITES = ['status', 'block', 'unblock', 'connect', 'disconnect', 'reschedule', 'add', 'outcome', 'lead', 'followup'];
const PUBLIC_ACTIONS = { track: track_, save_lead: saveLead_, forget_lead: forgetLead_ };

function doPost(e) {
  const tp = (e && e.parameter) || {};
  if (TWILIO_HOOKS.indexOf(String(tp.action || '')) >= 0) return twilioHook_(tp);   // Twilio posts form fields, not JSON
  let d;
  try { d = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { return json_({ ok: false, error: 'bad_json' }); }
  try {
    const a = String(d.action || 'book');
    if (a === 'ad_lead') return json_(adLead_(d));   // Facebook lead forms through Zapier or Make (Assistant.gs)
    if (a === 'demo_request') return json_(demoRequest_(d));   // getpricewink.com "Request my demo" form
    if (LOGIN_ACTIONS[a]) return json_(LOGIN_ACTIONS[a](d));
    if (OWNER_READS.indexOf(a) >= 0 || OWNER_WRITES.indexOf(a) >= 0) return json_(ownerAction_(a, d));
    if (PUBLIC_ACTIONS[a]) {
      const pc = findClient_(d.client);
      if (!pc || !isOn_(pc.active)) return json_({ ok: false, error: 'unknown_client' });
      return json_(a === 'track' ? track_(pc, d) : locked_(() => PUBLIC_ACTIONS[a](findClient_(pc.id), d)));
    }
    if (a !== 'book') return json_({ ok: false, error: 'unknown_action' });
    return json_(locked_(() => {
      let client = findClient_(d.client);
      if (!client || !isOn_(client.active)) return { ok: false, error: 'unknown_client' };
      return book_(prepare_(client, false), d);
    }));
  } catch (err) { console.error(err); return json_({ ok: false, error: 'server' }); }
}

/** The one gate for owner actions: a valid session (or, for the Connect app only, a connect ticket) decides the business. */
function ownerAction_(a, d) {
  const auth = (a === 'connect' && d.ticket) ? ticketAuth_(d.ticket) : authOwner_(d.token);
  if (!auth) return { ok: false, error: 'auth' };
  if (d.client && String(d.client) !== auth.client) return { ok: false, error: 'auth' };   // never switch businesses on the browser's word
  let client = findClient_(auth.client);
  if (!client || !isOn_(client.active)) return { ok: false, error: 'auth' };
  client = prepare_(client, true);
  if (a === 'inbox') {
    const bookings = bookingsFor_(client.id);
    return { ok: true, name: client.name, me: auth.email || '', reviewUrl: reviewUrl_(client), site: String(client.site || ''), bookings: bookings, blocks: blocksFor_(client),
      synced: syncedSources_(client), sources: sources_(client), feed: feedToken_(client), leads: leadsFor_(client.id), followup: followupText_(client), stats: stats_(client.id, bookings), texting: { confirm: textOn_(client, 'confirm') } };
  }
  if (a === 'photo') return photo_(client, String(d.id || ''));
  if (a === 'connectTicket') return { ok: true, ticket: makeTicket_(client.id) };
  if (a === 'signout') return signout_(auth, !!d.others);
  return locked_(() => {
    const fresh = findClient_(client.id);   // re-read inside the lock
    if (a === 'status') return setStatus_(fresh, d);
    if (a === 'block') return block_(fresh, d);
    if (a === 'unblock') return unblock_(fresh, d);
    if (a === 'connect') return connect_(fresh, d);
    if (a === 'disconnect') return disconnect_(fresh, d);
    if (a === 'reschedule') return reschedule_(fresh, d);
    if (a === 'add') return addByOwner_(fresh, d);
    if (a === 'outcome') return outcome_(fresh, d);
    if (a === 'lead') return leadOp_(fresh, d);
    if (a === 'followup') { setClientField_(fresh.id, 'followupText', clean_(d.text, 600)); return { ok: true, followup: followupText_(findClient_(fresh.id)) }; }
    return { ok: false, error: 'unknown_action' };
  });
}
function locked_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try { return fn(); } finally { try { lock.releaseLock(); } catch (err) {} }
}

/* ------------------------------------------------------------------ getpricewink.com demo requests */

const DEMO_COLS = ['date', 'name', 'business', 'email', 'phone', 'type', 'interest', 'bestTime', 'page'];
/** The marketing site's "Request my demo" form: saved on the Demo requests tab and emailed to you (reply goes straight to them). */
function demoRequest_(d) {
  if (d.website_url) return { ok: true };                                    // honeypot = bot
  const f = { name: clean_(d.name, 80), business: clean_(d.business, 100), email: clean_(d.email, 120), phone: clean_(d.phone, 30),
    type: clean_(d.type, 80), interest: clean_(d.interest, 80), bestTime: clean_(d.best_time, 40), page: clean_(d.page, 200) };
  // the /demo ad page and /welcome send a placeholder email: treat it as "no email"
  if (f.email.toLowerCase() === 'ads@getpricewink.com') f.email = '';
  const digits = f.phone.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  const okEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email);
  if (f.business.length < 2 || (!okEmail && digits.length < 10 && f.type !== 'Onboarding')) return { ok: false, error: 'missing_fields' };
  if (!bump_(CacheService.getScriptCache(), 'demoreq_' + Math.floor(Date.now() / 3600000), 30, 3700)) return { ok: false, error: 'slow_down' };
  locked_(() => appendRowByHeader_(tab_('Demo requests', DEMO_COLS), DEMO_COLS, Object.assign({ date: new Date() }, f)));
  const me = Session.getEffectiveUser().getEmail() || MAIL_FROM;
  const isAd = /ad signup|Facebook page:/i.test(f.interest), isOnb = f.type === 'Onboarding';
  const src = (f.page.match(/utm_content=([\w-]+)/) || [])[1] || '';
  const biz = f.business.replace(/ \(owner\)$/, '');
  const btn = (href, label, dark) => '<a href="' + esc_(href) + '" style="display:inline-block;margin:0 10px 10px 0;padding:14px 22px;border-radius:12px;font-weight:700;font-size:16px;text-decoration:none;' +
    (dark ? 'background:#0e1b2e;color:#ffffff' : 'background:#ffc933;color:#1a1400') + '">' + label + '</a>';
  let subject, inner;
  if (isOnb) {
    subject = 'Onboarding done: ' + biz;
    inner = '<h2 style="margin:0 0 6px;font-size:22px">' + esc_(biz) + ' finished onboarding</h2>' +
      '<p style="margin:0 0 16px;color:#3a4556">' + esc_(f.bestTime) + '</p>' +
      '<p style="margin:0;padding:14px 16px;border-radius:12px;background:#f5f1e8">' + esc_(f.interest) + '</p>';
  } else if (isAd) {
    const first = /^Facebook page:/i.test(f.interest);
    subject = (first ? 'Facebook page added: ' : 'New demo signup: ') + biz + (f.type ? ' (' + f.type + ')' : '');
    const sms = 'Hey, it\'s Ryder from PriceWink! Got your request for ' + biz + ', I\'m starting on your demo now. Can you send me some pics of your work and your logo if you have one?';
    inner = '<h2 style="margin:0 0 4px;font-size:24px">' + esc_(biz) + '</h2>' +
      '<p style="margin:0 0 18px;color:#3a4556;font-size:16px">' + esc_([f.type, f.phone].filter(String).join(' · ')) + (src ? ' · from the <b>' + esc_(src) + '</b> ad' : '') + '</p>' +
      (first ? '<p style="margin:0 0 18px;padding:12px 16px;border-radius:12px;background:#f5f1e8">' + esc_(f.interest) + '</p>' : '') +
      (digits.length === 10 ? btn('https://www.getpricewink.com/t/?n=' + digits + '&b=' + encodeURIComponent(sms), 'Text them now', true) + btn('tel:+1' + digits, 'Call', false) : '') +
      '<p style="margin:8px 0 0;font-size:13px;color:#6c7280">"Text them now" opens your messages with a hello already typed. Text back within 5 minutes if you can.</p>';
  } else {
    subject = 'Demo request: ' + biz + (f.type ? ' (' + f.type + ')' : '');
    const rows = [['Name', f.name], ['Business', biz], ['Email', f.email], ['Phone', f.phone], ['Type of business', f.type], ['Interested in', f.interest], ['Best time', f.bestTime]].filter(r => r[1]);
    inner = '<h2 style="margin:0 0 12px">New demo request</h2><table cellpadding="6" style="border-collapse:collapse">' +
      rows.map(r => '<tr><td style="color:#5d6459">' + esc_(r[0]) + '</td><td><b>' + esc_(r[1]) + '</b></td></tr>').join('') + '</table>' +
      (okEmail ? '<p>Reply to this email to answer ' + esc_(f.name.split(' ')[0]) + ' directly.</p>' : '') +
      (digits.length === 10 ? '<p>' + btn('https://www.getpricewink.com/t/?n=' + digits, 'Text them', true) + btn('tel:+1' + digits, 'Call', false) + '</p>' : '');
  }
  const mail = { to: MAIL_FROM || me, name: 'PriceWink website', subject: subject,
    htmlBody: '<div style="font-family:-apple-system,system-ui,sans-serif;font-size:15px;color:#0e1b2e;max-width:520px">' + inner + '</div>' };
  if (okEmail) mail.replyTo = f.email;
  sendMail_(mail);
  return { ok: true };
}

/* ------------------------------------------------------------------ owner sign-in */

/** Email a 6-digit code. Always answers the same way, so nobody can test which emails are on file. */
function loginCode_(d) {
  const email = normEmail_(d.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: 'bad_email' };
  const cache = CacheService.getScriptCache();
  if (!bump_(cache, 'otpN_' + sha_(email), 5, 1800)) return { ok: false, error: 'slow_down' };
  const client = loginClient_(d.client, email);
  if (!client) return { ok: true };
  if (!bump_(cache, 'otpC_' + client.id, 20, 1800)) return { ok: true };
  const code = String(parseInt(Utilities.getUuid().replace(/-/g, '').slice(0, 12), 16) % 1000000).padStart(6, '0');
  cache.put(otpKey_(client.id, email), JSON.stringify({ h: sha_(code + '|' + client.id + '|' + email), n: 0 }), CODE_MINUTES * 60);
  sendMail_({
    to: email, name: 'PriceWink', subject: code + ' is your ' + client.name + ' sign-in code',
    htmlBody: '<div style="font-family:system-ui,sans-serif;font-size:15px;color:#0E1B2E"><p>Your code to open the ' + esc_(client.name) + ' bookings inbox:</p>' +
      '<p style="font-size:32px;font-weight:800;letter-spacing:6px;margin:12px 0">' + code + '</p>' +
      '<p style="color:#5F6675">It works for ' + CODE_MINUTES + ' minutes. If you didn’t ask for it, ignore this email. Nobody can sign in without the code.</p></div>'
  });
  return { ok: true };
}
function loginVerify_(d) {
  const email = normEmail_(d.email), code = String(d.code || '').replace(/\D/g, '');
  const client = loginClient_(d.client, email);
  if (!client || code.length !== 6) return { ok: false, error: 'bad_code' };
  const cache = CacheService.getScriptCache(), key = otpKey_(client.id, email), raw = cache.get(key);
  if (!raw) return { ok: false, error: 'expired' };
  const o = JSON.parse(raw);
  if (!safeEq_(o.h, sha_(code + '|' + client.id + '|' + email))) {
    o.n++;
    if (o.n >= 5) { cache.remove(key); return { ok: false, error: 'too_many' }; }
    cache.put(key, JSON.stringify(o), CODE_MINUTES * 60);
    return { ok: false, error: 'bad_code' };
  }
  cache.remove(key);
  return { ok: true, token: createSession_(client.id, email, 'code', d.device), client: client.id, name: client.name };
}
function loginGoogle_(d) {
  const email = verifyGoogle_(String(d.credential || ''));
  if (!email) return { ok: false, error: 'google_failed' };
  const client = loginClient_(d.client, email);
  if (!client) return { ok: false, error: 'not_allowed' };
  return { ok: true, token: createSession_(client.id, email, 'google', d.device), client: client.id, name: client.name };
}
/** One-time setup link (for setting up an owner's phone in person). Used once, then it's dead. */
function loginInvite_(d) {
  const inv = String(d.invite || ''); if (inv.length < 40) return { ok: false, error: 'invite_bad' };
  const h = sha_(inv), sh = tab_('Sessions', SESSION_COLS), rows = sh.getDataRange().getValues(), H = rows[0], now = new Date();
  for (let r = 1; r < rows.length; r++) {
    const o = rowObj_(H, rows[r]);
    if (o.method !== 'invite' || !safeEq_(String(o.tokenHash), h)) continue;
    if (d.client && String(d.client) !== String(o.client)) return { ok: false, error: 'invite_bad' };
    if (o.revoked) return { ok: false, error: 'invite_used' };
    if (new Date(o.expires) < now) return { ok: false, error: 'invite_used' };
    sh.getRange(r + 1, H.indexOf('revoked') + 1).setValue('used ' + Utilities.formatDate(now, TZ, 'yyyy-MM-dd HH:mm'));
    const c = findClient_(o.client); if (!c || !isOn_(c.active)) return { ok: false, error: 'invite_bad' };
    return { ok: true, token: createSession_(c.id, String(o.email || c.ownerEmail || ''), 'setup-link', d.device), client: c.id, name: c.name };
  }
  return { ok: false, error: 'invite_bad' };
}

/** Which business this email may open: the one asked for (if the email is allowed there), or the first business it's allowed on. */
function loginClient_(clientId, email) {
  if (!email) return null;
  if (clientId) { const c = findClient_(clientId); return c && isOn_(c.active) && allowedEmails_(c).indexOf(email) >= 0 ? c : null; }
  const rows = sheet_().getSheetByName('Clients').getDataRange().getValues(), H = rows[0];
  for (let r = 1; r < rows.length; r++) { const c = rowObj_(H, rows[r]); if (isOn_(c.active) && allowedEmails_(c).indexOf(email) >= 0) return c; }
  return null;
}
/** ownerEmail, plus anyone in loginEmails (comma-separated), for example a spouse who answers the phone. */
function allowedEmails_(c) { return [c.ownerEmail].concat(String(c.loginEmails || '').split(',')).map(normEmail_).filter(String); }

function createSession_(clientId, email, method, device) {
  const token = randToken_(), now = new Date();
  const row = { tokenHash: sha_(token), client: clientId, email: email, method: method, device: clean_(device, 40), created: now, lastSeen: now, expires: new Date(now.getTime() + SESSION_DAYS * 86400000), revoked: '' };
  tab_('Sessions', SESSION_COLS).appendRow(SESSION_COLS.map(k => cell_(row[k])));
  return token;
}
/** Checks a device token. Returns { client, email, hash } or null. Cached for 5 minutes; lastSeen is written at most twice a day. */
function authOwner_(token) {
  token = String(token || ''); if (token.length < 40) return null;
  const h = sha_(token), cache = CacheService.getScriptCache(), hit = cache.get('sess_' + h), now = Date.now();
  if (hit) { const o = JSON.parse(hit); if (o.exp > now) return { client: o.c, email: o.e, hash: h }; }
  const sh = tab_('Sessions', SESSION_COLS), rows = sh.getDataRange().getValues(), H = rows[0];
  for (let r = 1; r < rows.length; r++) {
    const o = rowObj_(H, rows[r]);
    if (String(o.tokenHash) !== h || o.method === 'invite') continue;
    if (o.revoked || new Date(o.expires).getTime() < now) return null;
    let exp = new Date(o.expires).getTime();
    if (now - new Date(o.lastSeen).getTime() > 12 * 3600000) {   // rolling: each use pushes the expiry out again
      exp = now + SESSION_DAYS * 86400000;
      sh.getRange(r + 1, H.indexOf('lastSeen') + 1, 1, 2).setValues([[new Date(now), new Date(exp)]]);
    }
    cache.put('sess_' + h, JSON.stringify({ c: String(o.client), e: String(o.email || ''), exp: exp }), 300);
    return { client: String(o.client), email: String(o.email || ''), hash: h };
  }
  return null;
}
/** Sign out this device, or (others) every other device for this business. */
function signout_(auth, others) {
  const sh = tab_('Sessions', SESSION_COLS), rows = sh.getDataRange().getValues(), H = rows[0], cache = CacheService.getScriptCache();
  const iR = H.indexOf('revoked') + 1, stamp = 'signed out ' + Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm');
  let n = 0;
  for (let r = 1; r < rows.length; r++) {
    const o = rowObj_(H, rows[r]);
    if (String(o.client) !== auth.client || o.revoked || o.method === 'invite') continue;
    const mine = String(o.tokenHash) === auth.hash;
    if (others ? mine : !mine) continue;
    sh.getRange(r + 1, iR).setValue(stamp); cache.remove('sess_' + o.tokenHash); n++;
  }
  return { ok: true, signedOut: n };
}
/** Run from the editor: makes a one-time setup link for the client id below (for setting up an owner's phone in person). */
function inviteLink() {
  const id = 'abc-fence';   // <- client id
  Logger.log(makeInvite_(id));
}
function makeInvite_(clientId) {
  const c = findClient_(clientId); if (!c) throw new Error('No client with id ' + clientId);
  const token = randToken_(), now = new Date();
  const row = { tokenHash: sha_(token), client: c.id, email: normEmail_(c.ownerEmail), method: 'invite', device: '', created: now, lastSeen: '', expires: new Date(now.getTime() + INVITE_HOURS * 3600000), revoked: '' };
  tab_('Sessions', SESSION_COLS).appendRow(SESSION_COLS.map(k => cell_(row[k])));
  return INBOX_BASE + '?c=' + encodeURIComponent(c.id) + '#invite=' + token;
}
/** Short-lived ticket the inbox hands to the Connect app, so the owner's session token never goes in a link. */
function makeTicket_(clientId) {
  const t = randToken_(); CacheService.getScriptCache().put('tkt_' + sha_(t), clientId, 900); return t;
}
function ticketAuth_(t) {
  t = String(t || ''); if (t.length < 40) return null;
  const c = CacheService.getScriptCache().get('tkt_' + sha_(t)); return c ? { client: c, email: '', hash: '' } : null;
}
/** Verifies a Google Sign-In ID token (signature, audience, expiry) with Google, and returns the verified email. */
function verifyGoogle_(cred) {
  const cid = PropertiesService.getScriptProperties().getProperty('GOOGLE_CLIENT_ID');
  if (!cid || cred.length < 100) return null;
  const r = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(cred), { muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) return null;
  const t = JSON.parse(r.getContentText());
  if (t.aud !== cid || ['accounts.google.com', 'https://accounts.google.com'].indexOf(t.iss) < 0) return null;
  if (String(t.email_verified) !== 'true' || Number(t.exp) * 1000 < Date.now()) return null;
  return normEmail_(t.email);
}
/** reviewUrl may hold a full link (e.g. their g.page/r/.../review link) or just a Google Place ID ("ChIJ..."), which becomes the write-a-review link. */
function reviewUrl_(c) { const r = String(c.reviewUrl || '').trim(); return /^ChIJ[\w-]+$/.test(r) ? 'https://search.google.com/local/writereview?placeid=' + r : r; }
function ownerLink_(c) { return INBOX_BASE + '?c=' + encodeURIComponent(c.id) + '#start'; }
function otpKey_(clientId, email) { return 'otp_' + sha_(clientId + '|' + email); }
/** Counts an attempt; false once there have been max of them within the window. */
function bump_(cache, key, max, secs) { const n = Number(cache.get(key) || 0); if (n >= max) return false; cache.put(key, String(n + 1), secs); return true; }

/* ------------------------------------------------------------------ booking */

function book_(client, d) {
  const name = clean_(d.name, 80), phone = clean_(d.phone, 30), address = clean_(d.address, 160);
  if (d.website) return { ok: true, id: 'ignored' };                       // honeypot field filled = bot
  if (name.length < 2 || phone.replace(/\D/g, '').length < 10 || address.length < 5) return { ok: false, error: 'missing_fields' };
  const urgent = !!d.urgent;
  let start = null, slotLabel = urgent ? 'Emergency, ASAP' : clean_(d.when, 60) || 'Flexible';
  if (d.slotStart) {
    start = new Date(d.slotStart);
    if (isNaN(start)) return { ok: false, error: 'bad_slot' };
    if (!slotIsOpen_(client, start)) return { ok: false, error: 'slot_taken' };
    slotLabel = label_(start);
  }
  const id = 'B' + Utilities.formatDate(new Date(), TZ, 'yyMMdd') + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
  const b = {
    id: id, created: new Date(), client: client.id, status: 'New', slotStart: start ? start.toISOString() : '', slotLabel: slotLabel,
    service: clean_(d.job, 60), details: clean_(d.details, 600), estimateLow: Number(d.estimateLow) || '', estimateHigh: Number(d.estimateHigh) || '',
    urgent: urgent ? 'Yes' : '', name: name, phone: phone, email: clean_(d.email, 120), address: address, notes: clean_(d.notes, 600), eventId: '',
    photos: '', outcome: '', jobValue: '', reminded: '', source: clean_(d.source, 40) || 'Website', smsOk: d.smsOk === true ? 'Yes' : ''
  };
  try { b.photos = savePhotos_(client, id, d.photos).join(','); } catch (err) { b.photos = ''; }   // a photo problem never blocks a booking
  const range = b.estimateLow ? '$' + fmt_(b.estimateLow) + ' to $' + fmt_(b.estimateHigh) : '';
  // calendar event (the slot is held for slotMinutes)
  if (start && client.calendarId) {
    const cal = CalendarApp.getCalendarById(client.calendarId);
    if (cal) {
      const ev = cal.createEvent('Estimate: ' + b.service + ' - ' + name, start, new Date(start.getTime() + Number(client.slotMinutes || 60) * 60000), {
        location: address,
        description: [b.service + (range ? ' (' + range + ')' : ''), b.details, 'Customer: ' + name + ', ' + phone + (b.email ? ', ' + b.email : ''), b.notes ? 'Notes: ' + b.notes : '', 'Booking ' + id + ' via PriceWink'].filter(String).join('\n')
      });
      b.eventId = ev.getId();
    }
  }
  appendBooking_(b);
  try { completeLeads_(client.id, b.phone, id, String(d.leadKey || '')); } catch (err) { console.error(err); }   // never blocks a booking
  notifyOwner_(client, b, range);
  if (b.email) notifyCustomer_(client, b);
  let assisted = false;
  try { assisted = aiFromBooking_(client, b); } catch (err) { console.error(err); }   // the assistant asks for what's missing (Assistant.gs)
  if (!assisted) try { confirmText_(client, b); } catch (err) { console.error(err); }   // never blocks a booking
  return { ok: true, id: id, slotLabel: slotLabel };
}

/** Who gets the owner's email. In test mode (TEXT_TEST_TO), anything from the test phone comes to MAIL_FROM instead, so testing never bothers the client. */
function ownerMail_(client, fromPhone) {
  const cfg = smsCfg_(client);
  return cfg && cfg.testTo && e164_(fromPhone) === cfg.testTo ? MAIL_FROM : client.ownerEmail;
}
function notifyOwner_(client, b, range) {
  if (!b.slotStart && /^Quote request/.test(String(b.details || ''))) return notifyOwnerQuote_(client, b);
  const inbox = ownerLink_(client);
  const subject = (b.urgent ? 'EMERGENCY request: ' : 'New booking: ') + b.service + ' - ' + b.slotLabel;
  const nPhotos = String(b.photos || '').split(',').filter(String).length;
  const rows = [['When', b.slotLabel], ['Job', b.service], ['Estimate', range], ['Details', b.details], ['Name', b.name], ['Phone', b.phone], ['Email', b.email], ['Address', b.address], ['Notes', b.notes], ['Photos', nPhotos ? nPhotos + ' attached. Open your inbox to see them.' : '']].filter(r => r[1]);
  const html = '<div style="font-family:system-ui,sans-serif;font-size:15px;color:#121a14">' +
    '<h2 style="margin:0 0 12px">' + esc_(subject) + '</h2><table cellpadding="6" style="border-collapse:collapse">' +
    rows.map(r => '<tr><td style="color:#5d6459">' + esc_(r[0]) + '</td><td><b>' + esc_(String(r[1])) + '</b></td></tr>').join('') + '</table>' +
    '<p><a href="tel:' + b.phone.replace(/[^\d+]/g, '') + '">Call ' + esc_(b.name) + '</a> &nbsp;·&nbsp; <a href="https://maps.google.com/?q=' + encodeURIComponent(b.address) + '">Directions</a> &nbsp;·&nbsp; <a href="' + inbox + '">Open your inbox</a></p>' +
    '<p style="color:#8a8f86;font-size:12px">Booking ' + b.id + ' · sent by PriceWink</p></div>';
  if (client.ownerEmail) sendMail_({ to: ownerMail_(client, b.phone), subject: subject, htmlBody: html, replyTo: b.email || undefined, name: 'PriceWink bookings' });
  ownerShortAlert_(client, b, inbox);
}

/** Quote requests (no time picked): the customer's photos go right in the email, with Call / Text / Directions buttons. No owner inbox needed. */
function notifyOwnerQuote_(client, b) {
  const subject = (b.urgent ? 'ASAP quote request: ' : 'New quote request: ') + b.service + ', ' + b.name;
  const size = String(b.details || '').replace(/^Quote request:\s*/, '').split(' · ')[0];
  const notes = String(b.notes || '').replace(/(^|\s·\s)\d+ photos? attached$/, '').trim();
  const rows = [['Job', b.service], ['Load size', size], ['When', b.slotLabel], ['Name', b.name], ['Phone', b.phone], ['Email', b.email], ['Address', b.address], ['Notes', notes]].filter(r => r[1]);
  const inline = {}, imgs = [];
  String(b.photos || '').split(',').filter(String).forEach((id, i) => {
    try { inline['p' + i] = DriveApp.getFileById(id).getBlob().setName('photo-' + (i + 1) + '.jpg'); imgs.push('<img src="cid:p' + i + '" alt="Photo ' + (i + 1) + '" style="display:block;width:100%;max-width:560px;height:auto;border-radius:10px;margin:0 0 10px">'); } catch (err) { console.error(err); }
  });
  const digits = String(b.phone).replace(/[^\d+]/g, '');
  const btn = (href, label, main) => '<a href="' + href + '" style="display:inline-block;padding:12px 18px;margin:0 8px 8px 0;border-radius:8px;font-weight:700;text-decoration:none;' + (main ? 'background:#8fc94a;color:#0c0f0b' : 'background:#eef0ea;color:#0c0f0b') + '">' + label + '</a>';
  const html = '<div style="font-family:system-ui,sans-serif;font-size:15px;color:#121a14;max-width:600px">' +
    '<h2 style="margin:0 0 6px">' + esc_(subject) + '</h2>' +
    '<p style="margin:0 0 14px;color:#5d6459">Text them a price, or call if you need more details.</p>' +
    '<p style="margin:0 0 10px">' + btn('sms:' + digits, 'Text ' + esc_(b.name.split(' ')[0]), true) + btn('tel:' + digits, 'Call', false) + btn('https://maps.google.com/?q=' + encodeURIComponent(b.address), 'Directions', false) + '</p>' +
    '<table cellpadding="6" style="border-collapse:collapse;margin:0 0 14px">' +
    rows.map(r => '<tr><td style="color:#5d6459;vertical-align:top;white-space:nowrap">' + esc_(r[0]) + '</td><td><b>' + esc_(String(r[1])) + '</b></td></tr>').join('') + '</table>' +
    (imgs.length ? '<p style="margin:0 0 8px;color:#5d6459">Photos they sent</p>' + imgs.join('') : '<p style="color:#5d6459">No photos sent.</p>') +
    '<p style="color:#8a8f86;font-size:12px;margin-top:16px">Request ' + b.id + ' from your website · sent by PriceWink</p></div>';
  if (client.ownerEmail) sendMail_({ to: ownerMail_(client, b.phone), subject: subject, htmlBody: html, inlineImages: imgs.length ? inline : undefined, replyTo: b.email || undefined, name: 'PriceWink bookings' });
  if (textOn_(client, 'alerts') && client.ownerCell) { try { quoteAlertText_(client, b, size); } catch (err) { console.error(err); } }
  else ownerShortAlert_(client, b, '');
}

/**
 * Quote request text to the owner: who, how much, when, where and their number, then the customer's photos (up to ALERT_PHOTOS) in a second text.
 * Two texts on purpose: in a text that has pictures, Apple's Messages app underlines phone numbers a few letters off, so the number is hard to tap.
 */
const ALERT_PHOTOS = 4;
function quoteAlertText_(client, b, size) {
  const ids = String(b.photos || '').split(',').filter(String), when = b.urgent ? 'ASAP' : String(b.slotLabel || '').replace(/^[A-Z](?=[a-z])/, c => c.toLowerCase());
  const open = openPhotos_(b.id, ids.slice(0, ALERT_PHOTOS)), n = open.urls.length, left = ids.length - n;
  let res = { ok: false };
  try {
    sendSms_(client, client.ownerCell, ['New quote request from ' + b.name, [size || b.service, when].filter(String).join(', '), b.address, prettyPhone_(b.phone),
      left ? left + (n ? ' more' : '') + (left === 1 ? ' photo' : ' photos') + ' in your email' : ''].filter(String).join('\n'), 'alert');
    if (n) res = sendSms_(client, client.ownerCell, 'Photos from ' + (String(b.name || '').trim().split(' ')[0] || 'the customer'), 'photos', open.urls);
  } finally { photosSent_(open, res.ok ? res.sid : ''); }
  if (n && !res.ok) sendSms_(client, client.ownerCell, 'Their photos are in your email.', 'alert');   // the picture text was refused
}

/*
 * Photos in a text: Twilio has to fetch each picture from a public link, so the files are opened "anyone with the link" just for the send.
 * closePhotos_ (every 15 minutes) makes them private again, then deletes Twilio's copy. What still needs closing is kept in script
 * properties (photos_<booking id>) and written BEFORE anything is opened, so a crash can never leave a photo open for good.
 */
const PHOTO_OPEN_MINUTES = 2, TWILIO_MEDIA_MINUTES = 10;
function openPhotos_(bookingId, ids) {
  const out = { key: 'photos_' + bookingId, ids: ids, urls: [] };
  if (!ids.length || !smsCfg_()) return out;
  PropertiesService.getScriptProperties().setProperty(out.key, JSON.stringify({ ids: ids, t: Date.now() }));
  ids.forEach(id => {
    try {
      DriveApp.getFileById(id).setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      const url = 'https://lh3.googleusercontent.com/d/' + id + '=w1000-rj', t = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
      if (t.getResponseCode() === 200 && /^image\//i.test(String(t.getHeaders()['Content-Type'] || ''))) out.urls.push(url);
    } catch (err) { console.error(err); }
  });
  return out;
}
function photosSent_(open, sid) {
  if (!open.ids.length || !smsCfg_()) return;
  const p = PropertiesService.getScriptProperties();
  if (sid && open.urls.length) p.setProperty(open.key, JSON.stringify({ ids: open.ids, t: Date.now(), sid: sid, trash: open.trash }));
  else if (lockPhotos_(open.ids) && (!open.trash || trashFiles_(open.ids))) p.deleteProperty(open.key);   // nothing went out: lock them right away
}
/** Puts temporary files (voicemail copies) in the trash. True when every one is gone. */
function trashFiles_(ids) {
  let ok = true;
  ids.forEach(id => { try { DriveApp.getFileById(id).setTrashed(true); } catch (err) { if (!/not found|no item with the given id/i.test(String(err))) ok = false; console.error(err); } });
  return ok;
}
/** Makes the files private again. True when every one is locked (or gone). */
function lockPhotos_(ids) {
  let ok = true;
  ids.forEach(id => { try { const f = DriveApp.getFileById(id); f.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE); } catch (err) { if (!/not found|no item with the given id/i.test(String(err))) ok = false; console.error(err); } });   // a deleted file needs no lock
  return ok;
}
function closePhotos_() {
  const p = PropertiesService.getScriptProperties(), all = p.getProperties(), now = Date.now();
  Object.keys(all).filter(k => k.indexOf('photos_') === 0).forEach(k => {
    let o; try { o = JSON.parse(all[k]); } catch (err) { p.deleteProperty(k); return; }
    const age = (now - Number(o.t || 0)) / 60000;
    if (!o.locked) {
      if (age < PHOTO_OPEN_MINUTES || !lockPhotos_(o.ids || [])) return;   // not yet, or a file would not lock: try again next time
      o.locked = true; if (!o.sid) { if (!o.trash || trashFiles_(o.ids || [])) p.deleteProperty(k); return; }
      p.setProperty(k, JSON.stringify(o));
    }
    if (age >= TWILIO_MEDIA_MINUTES && (deleteTwilioMedia_(o.sid) || age > 2 * 1440) && (!o.trash || trashFiles_(o.ids || []))) p.deleteProperty(k);
  });
}
/** Deletes the pictures Twilio stored with one message. True when none are left. */
function deleteTwilioMedia_(sid) {
  const id = PropertiesService.getScriptProperties().getProperty('TWILIO_SID'), token = PropertiesService.getScriptProperties().getProperty('TWILIO_TOKEN');
  if (!id || !token) return false;
  const base = 'https://api.twilio.com/2010-04-01/Accounts/' + id + '/Messages/' + sid + '/Media', o = { muteHttpExceptions: true, headers: { Authorization: 'Basic ' + Utilities.base64Encode(id + ':' + token) } };
  try {
    const r = UrlFetchApp.fetch(base + '.json', o); if (r.getResponseCode() !== 200) return r.getResponseCode() === 404;
    return (JSON.parse(r.getContentText()).media_list || []).every(m => { const c = UrlFetchApp.fetch(base + '/' + m.sid + '.json', Object.assign({ method: 'delete' }, o)).getResponseCode(); return c < 300 || c === 404; });
  } catch (err) { console.error(err); return false; }
}

function ownerShortAlert_(client, b, inbox) {
  const short = (b.urgent ? 'EMERGENCY: ' : (b.slotStart ? 'New booking: ' : 'New quote request: ')) + b.service + ', ' + b.slotLabel + '. ' + b.name + ' ' + b.phone + ', ' + b.address;
  if (textOn_(client, 'alerts') && client.ownerCell) { try { sendSms_(client, client.ownerCell, short + (inbox ? '\nOpen: ' + inbox : ''), 'alert'); } catch (err) { console.error(err); } }
  else if (client.ownerSms) sendMail_({ to: client.ownerSms, subject: '', body: short });
}

function notifyCustomer_(client, b) {
  const byOwner = b.details === 'Added by you';
  const when = !b.slotStart ? 'We got your request and will reach out shortly to set a time.'
    : byOwner ? 'You’re on our schedule for <b>' + esc_(b.slotLabel) + '</b>.' : 'Your free estimate visit is booked for <b>' + esc_(b.slotLabel) + '</b>.';
  sendMail_({
    to: b.email, name: client.name, replyTo: client.ownerEmail || undefined,
    subject: (b.slotStart ? 'You’re booked: ' + b.slotLabel : 'Request received') + ' - ' + client.name,
    htmlBody: '<div style="font-family:system-ui,sans-serif;font-size:15px;color:#121a14"><p>Hi ' + esc_(b.name.split(' ')[0]) + ',</p><p>' + when + '</p>' +
      '<p>Job: ' + esc_(b.service) + '<br>Address: ' + esc_(b.address) + '</p>' +
      '<p>Need to change it? Call or text ' + esc_(client.phone || '') + '.</p><p>' + esc_(client.name) + '</p></div>'
  });
}

function setStatus_(client, d) {
  if (STATUSES.indexOf(d.status) < 0) return { ok: false, error: 'bad_status' };
  const sh = sheet_().getSheetByName('Bookings'), rows = sh.getDataRange().getValues(), H = rows[0];
  const iId = H.indexOf('id'), iC = H.indexOf('client'), iS = H.indexOf('status'), iE = H.indexOf('eventId');
  for (let r = 1; r < rows.length; r++) {
    if (rows[r][iId] === d.id && rows[r][iC] === client.id) {
      const was = String(rows[r][iS]);
      sh.getRange(r + 1, iS + 1).setValue(d.status);
      if (d.status === 'Done' && was !== 'Done') { const row = bookingRow_(client, d.id); if (row) setCells_(row, { doneAt: new Date().toISOString() }); }   // review text timing
      let emailed = false;
      if (d.status === 'Canceled' && rows[r][iE] && client.calendarId) {        // free the slot
        const cal = CalendarApp.getCalendarById(client.calendarId), ev = cal && cal.getEventById(rows[r][iE]);
        if (ev) ev.deleteEvent();
      }
      if (d.status === 'Canceled' && was !== 'Canceled') {                      // tell the customer, if they left an email
        const b = {}; H.forEach((k, i) => b[k] = rows[r][i]);
        if (b.email) { try { notifyCanceled_(client, b); emailed = true; } catch (err) { emailed = false; } }
        if (b.confirmTexted && textOn_(client, 'confirm')) {
          try { sendSms_(client, b.phone, 'Hi ' + (String(b.name || '').split(' ')[0] || 'there') + ', we’re sorry, ' + client.name + ' had to cancel your visit' + (b.slotLabel ? ' on ' + b.slotLabel : '') + '.' +
            (client.site ? ' Pick a new time: ' + siteLink_(client, 'sms') : '') + (client.phone ? ' Or call ' + client.phone + '.' : ''), 'canceled'); } catch (err) {}
        }
      }
      return { ok: true, emailed: emailed };
    }
  }
  return { ok: false, error: 'not_found' };
}

/** Sent when the owner cancels a booking in the inbox. Plain, apologetic, with a way to pick a new time. */
function notifyCanceled_(client, b) {
  const first = String(b.name || '').split(' ')[0] || 'there';
  const when = b.slotLabel ? 'your estimate visit on <b>' + esc_(String(b.slotLabel)) + '</b>' : 'your estimate visit';
  const rebook = client.site ? '<p><a href="' + esc_(String(client.site)) + '">Pick a new time here</a>' + (client.phone ? ', or call or text ' + esc_(String(client.phone)) + '.' : '.') + '</p>'
                             : (client.phone ? '<p>Call or text ' + esc_(String(client.phone)) + ' to pick a new time.</p>' : '');
  sendMail_({
    to: String(b.email), name: client.name, replyTo: client.ownerEmail || undefined,
    subject: 'Your estimate visit was canceled - ' + client.name,
    htmlBody: '<div style="font-family:system-ui,sans-serif;font-size:15px;color:#121a14"><p>Hi ' + esc_(first) + ',</p>' +
      '<p>We’re sorry, we had to cancel ' + when + (b.service ? ' for ' + esc_(String(b.service).toLowerCase()) : '') + '.</p>' + rebook +
      '<p>' + esc_(client.name) + '</p></div>'
  });
}


/* ------------------------------------------------------------------ owner actions from the inbox */

/** Finds one of this client's bookings. Returns { sh, r (0-based row in the data), H, b (the row as an object) } or null. */
function bookingRow_(client, id) {
  const sh = sheet_().getSheetByName('Bookings'), rows = sh.getDataRange().getValues(), H = rows[0];
  const iId = H.indexOf('id'), iC = H.indexOf('client');
  for (let r = 1; r < rows.length; r++) {
    if (rows[r][iId] === id && rows[r][iC] === client.id) { const b = {}; H.forEach((k, i) => b[k] = rows[r][i]); return { sh: sh, r: r, H: H, b: b }; }
  }
  return null;
}
function setCells_(row, values) {
  Object.keys(values).forEach(k => {
    let c = row.H.indexOf(k);
    if (c < 0) { c = row.H.length; row.H.push(k); row.sh.getRange(1, c + 1).setValue(k).setFontWeight('bold'); }
    row.sh.getRange(row.r + 1, c + 1).setValue(cell_(values[k]));
  });
}
/** A time the owner may put a booking on: one of their normal start times, in the future, with nothing else on it. No minimum notice (it is their own schedule). */
function ownerSlotOk_(client, start, ignoreEventId) {
  const now = new Date();
  if (isNaN(start) || start.getTime() <= now.getTime()) return false;
  if (!candidates_(client, now).some(s => s.getTime() === start.getTime())) return false;
  const a = start.getTime(), z = a + Number(client.slotMinutes || 60) * 60000, list = [];
  const cal = client.calendarId && CalendarApp.getCalendarById(client.calendarId);
  if (cal) cal.getEvents(new Date(a - 86400000), new Date(z + 86400000)).forEach(ev => { if (ev.getId() !== ignoreEventId) list.push([ev.getStartTime().getTime(), ev.getEndTime().getTime()]); });
  const ext = googleBusy_(client, new Date(a - 86400000), new Date(z + 86400000)).concat(icsBusy_(client, new Date(a - 86400000), new Date(z + 86400000)));
  return !list.concat(ext).some(x => x[0] < z && x[1] > a);
}
function eventText_(b) {
  const range = b.estimateLow ? '$' + fmt_(b.estimateLow) + ' to $' + fmt_(b.estimateHigh) : '';
  return [String(b.service || '') + (range ? ' (' + range + ')' : ''), b.details, 'Customer: ' + b.name + (b.phone ? ', ' + b.phone : '') + (b.email ? ', ' + b.email : ''), b.notes ? 'Notes: ' + b.notes : '', 'Booking ' + b.id + ' via PriceWink'].filter(String).join('\n');
}

/** Owner moves a booking to another open time. The calendar event moves with it and the customer is emailed the new time. */
function reschedule_(client, d) {
  const row = bookingRow_(client, d.id); if (!row) return { ok: false, error: 'not_found' };
  const b = row.b, start = new Date(d.slotStart);
  if (!ownerSlotOk_(client, start, String(b.eventId || ''))) return { ok: false, error: 'slot_taken' };
  const end = new Date(start.getTime() + Number(client.slotMinutes || 60) * 60000), was = String(b.slotLabel || '');
  let eventId = String(b.eventId || '');
  const cal = client.calendarId && CalendarApp.getCalendarById(client.calendarId);
  if (cal) {
    const ev = eventId && cal.getEventById(eventId);
    if (ev) ev.setTime(start, end);
    else eventId = cal.createEvent('Estimate: ' + (b.service || 'Visit') + ' - ' + b.name, start, end, { location: String(b.address || ''), description: eventText_(b) }).getId();
  }
  const status = (b.status === 'Canceled' || b.status === 'Done' || b.status === 'New') ? 'Confirmed' : String(b.status);
  setCells_(row, { slotStart: start.toISOString(), slotLabel: label_(start), eventId: eventId, status: status, urgent: '', reminded: '' });
  let emailed = false;
  if (b.email) {
    try {
      sendMail_({
        to: String(b.email), name: client.name, replyTo: client.ownerEmail || undefined,
        subject: 'New time for your estimate visit: ' + label_(start) + ' - ' + client.name,
        htmlBody: '<div style="font-family:system-ui,sans-serif;font-size:15px;color:#121a14"><p>Hi ' + esc_(String(b.name).split(' ')[0]) + ',</p>' +
          '<p>We moved your estimate visit' + (was ? ' from ' + esc_(was) : '') + ' to <b>' + esc_(label_(start)) + '</b>.</p>' +
          (client.phone ? '<p>If that doesn’t work, call or text ' + esc_(String(client.phone)) + ' and we’ll find another time.</p>' : '') +
          '<p>' + esc_(client.name) + '</p></div>'
      }); emailed = true;
    } catch (err) {}
  }
  let texted = false;
  if (b.confirmTexted && textOn_(client, 'confirm')) {
    try { texted = sendSms_(client, b.phone, 'Hi ' + (String(b.name).split(' ')[0] || 'there') + ', ' + client.name + ' moved your visit' + (was ? ' from ' + was : '') + ' to ' + label_(start) + '.' + changeLine_(client), 'moved').ok; } catch (err) {}
  }
  return { ok: true, slotStart: start.toISOString(), slotLabel: label_(start), status: status, emailed: emailed, texted: texted };
}

const SOURCES = ['Phone call', 'Text', 'Referral', 'Facebook', 'Website', 'Repeat customer', 'Google', 'Other'];

/**
 * + New Job: the owner enters a job a customer called or texted about. It's a normal booking from then on
 * (call, text, directions, move, cancel, review request, won/lost). Confirmed right away, holds the time online.
 * d: name, phone, email?, address, job, slotStart, anyTime? (a time outside their usual hours), force? (book over
 *    something already on the calendar), price?, notes?, source, notify? (email the customer a confirmation)
 */
function addByOwner_(client, d) {
  const name = clean_(d.name, 80), phone = clean_(d.phone, 30), address = clean_(d.address, 160), job = clean_(d.job, 60);
  if (name.length < 2 || phone.replace(/\D/g, '').length < 10 || address.length < 3 || !job) return { ok: false, error: 'missing_fields' };
  const email = clean_(d.email, 120);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: 'bad_email' };
  const start = new Date(d.slotStart);
  const why = ownerTimeProblem_(client, start, '', !!d.anyTime, !!d.force);
  if (why) return { ok: false, error: why };
  const price = Math.round(Number(String(d.price == null ? '' : d.price).replace(/[^\d.]/g, '')));
  const source = SOURCES.indexOf(String(d.source)) >= 0 ? String(d.source) : 'Phone call';
  const id = 'B' + Utilities.formatDate(new Date(), TZ, 'yyMMdd') + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
  const b = { id: id, created: new Date(), client: client.id, status: 'Confirmed', slotStart: start.toISOString(), slotLabel: label_(start),
    service: job, details: 'Added by you', estimateLow: price > 0 && price < 10000000 ? price : '', estimateHigh: price > 0 && price < 10000000 ? price : '',
    urgent: '', name: name, phone: phone, email: email, address: address, notes: clean_(d.notes, 600), eventId: '', photos: '', outcome: '', jobValue: '', reminded: '', source: source, smsOk: d.textOk === true ? 'Yes' : '' };
  const cal = client.calendarId && CalendarApp.getCalendarById(client.calendarId);
  if (cal) b.eventId = cal.createEvent(b.service + ' - ' + name, start, new Date(start.getTime() + Number(client.slotMinutes || 60) * 60000), { location: b.address, description: eventText_(b) }).getId();
  appendBooking_(b);
  let emailed = false;
  if (email && d.notify) { try { notifyCustomer_(client, b); emailed = true; } catch (err) {} }
  let texted = false;
  if (b.smsOk === 'Yes') { try { texted = confirmText_(client, b); } catch (err) { console.error(err); } }
  const out = {}; BOOKING_COLS.forEach(k => { if (k !== 'eventId') out[k] = b[k] instanceof Date ? b[k].toISOString() : b[k]; });
  if (texted) out.confirmTexted = 'yes';
  return { ok: true, booking: out, emailed: emailed, texted: texted };
}
/** '' if the owner may put a job at this time, else why not: bad_time (past or invalid), slot_taken (not one of their usual times), busy (something's on the calendar). */
function ownerTimeProblem_(client, start, ignoreEventId, anyTime, force) {
  if (isNaN(start) || start.getTime() <= Date.now() - 5 * 60000 || start.getTime() > Date.now() + 400 * 86400000) return 'bad_time';
  if (!anyTime && !candidates_(client, new Date()).some(s => s.getTime() === start.getTime())) return 'slot_taken';
  if (force) return '';
  const a = start.getTime(), z = a + Number(client.slotMinutes || 60) * 60000, list = [];
  const cal = client.calendarId && CalendarApp.getCalendarById(client.calendarId);
  if (cal) cal.getEvents(new Date(a - 86400000), new Date(z + 86400000)).forEach(ev => { if (ev.getId() !== ignoreEventId) list.push([ev.getStartTime().getTime(), ev.getEndTime().getTime()]); });
  const ext = googleBusy_(client, new Date(a - 86400000), new Date(z + 86400000)).concat(icsBusy_(client, new Date(a - 86400000), new Date(z + 86400000)));
  return list.concat(ext).some(x => x[0] < z && x[1] > a) ? 'busy' : '';
}
/** Adds a booking row by column name, adding any missing column headers first (so older sheets never get misaligned). */
function appendBooking_(b) {
  const sh = sheet_().getSheetByName('Bookings'), H = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0].map(String);
  BOOKING_COLS.forEach(k => { if (H.indexOf(k) < 0) { sh.getRange(1, H.length + 1).setValue(k).setFontWeight('bold'); H.push(k); } });
  sh.appendRow(H.map(k => b[k] === undefined || b[k] === null ? '' : cell_(b[k])));
}

/** Owner records how the estimate turned out: 'Won' (with what the job sold for, optional), 'Lost', or '' to clear it. */
function outcome_(client, d) {
  const o = String(d.outcome || ''); if (['Won', 'Lost', ''].indexOf(o) < 0) return { ok: false, error: 'bad_outcome' };
  const row = bookingRow_(client, d.id); if (!row) return { ok: false, error: 'not_found' };
  const v = Math.round(Number(String(d.jobValue == null ? '' : d.jobValue).replace(/[^\d.]/g, '')));
  setCells_(row, { outcome: o, jobValue: o === 'Won' && v > 0 && v < 10000000 ? v : '' });
  return { ok: true };
}

/* ------------------------------------------------------------------ incomplete leads + quote-tool counts */
/*
 * A lead is saved only after the customer has typed their name and phone into the quote tool, under a notice that says
 * the business may follow up about this quote. Visitors who never type their contact info are only counted (visit / start),
 * with no identifier of any kind. Leads are deleted after LEAD_DAYS without activity, or when the customer asks.
 */
const TRACK_EVENTS = ['visit', 'start', 'quote', 'contact', 'call'];   // quote = saw a price, call = tapped a Call button

function track_(client, d) {
  const ev = String(d.event || ''); if (TRACK_EVENTS.indexOf(ev) < 0) return { ok: false, error: 'bad_event' };
  if (!bump_(CacheService.getScriptCache(), 'trk_' + client.id + '_' + Math.floor(Date.now() / 60000), 300, 120)) return { ok: true };   // flood guard
  tab_('Events', EVENT_COLS).appendRow([Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'), client.id, ev, cell_(cleanSource_(d.source))]);
  return { ok: true };
}
function cleanSource_(s) { s = clean_(s, 40); return s || 'Website'; }

/** Customer side: create or update their unfinished quote. Returns { id, key } (the key is their private resume token). */
function saveLead_(client, d) {
  if (d.website) return { ok: true, id: 'ignored', key: '' };                               // honeypot = bot
  const name = clean_(d.name, 80), phone = clean_(d.phone, 30), digits = phone.replace(/\D/g, '');
  if (name.length < 2 || digits.length < 10) return { ok: false, error: 'missing_fields' };
  const cache = CacheService.getScriptCache();
  if (!bump_(cache, 'lead_' + client.id, 60, 600) || !bump_(cache, 'leadp_' + client.id + digits, 30, 600)) return { ok: false, error: 'slow_down' };
  const email = clean_(d.email, 120), now = new Date();
  const fields = { updated: now, status: 'Open', step: clean_(d.step, 40), name: name, phone: phone, email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '',
    address: clean_(d.address, 160), service: clean_(d.service, 60), details: clean_(d.details, 600), estimateLow: Number(d.estimateLow) || '', estimateHigh: Number(d.estimateHigh) || '',
    slotLabel: clean_(d.slotLabel, 60), source: cleanSource_(d.source), smsOk: d.smsOk === true ? 'Yes' : d.smsOk === false ? 'No' : '', state: d.state ? clean_(typeof d.state === 'string' ? d.state : JSON.stringify(d.state), 2000) : '' };
  const sh = tab_('Leads', LEAD_COLS), rows = sh.getDataRange().getValues(), H = rows[0];
  let found = -1, keyOk = false;
  const kh = d.key ? sha_(String(d.key)) : '';
  for (let r = rows.length - 1; r >= 1; r--) {
    const o = rowObj_(H, rows[r]); if (String(o.client) !== client.id || o.status !== 'Open') continue;
    if (kh && safeEq_(String(o.resumeHash), kh) && String(o.id) === String(d.id || '')) { found = r; keyOk = true; break; }
    if (found < 0 && String(o.phone).replace(/\D/g, '') === digits && now - new Date(o.updated) < 14 * 86400000) found = r;
  }
  let key = keyOk ? String(d.key) : randToken_(), id;
  const hashCols = { resumeHash: sha_(key), resumeExpires: new Date(now.getTime() + RESUME_DAYS * 86400000) };
  if (found > 0) {
    const o = rowObj_(H, rows[found]); id = String(o.id);
    if (String(o.optOut) === 'Yes') return { ok: true, id: id, key: '' };   // asked not to be contacted: keep it that way, store nothing new
    // Without the key, this is someone typing the same phone number: replace everything (never merge someone else's saved info) and issue a new key.
    if (keyOk) Object.keys(fields).forEach(k => { if (fields[k] === '') delete fields[k]; });   // their own later save: only fill in what's new
    const row = Object.assign(keyOk ? o : { id: id, client: client.id, created: o.created, bookingId: '', contactedAt: '', optOut: '' }, fields, keyOk ? {} : hashCols);
    sh.getRange(found + 1, 1, 1, H.length).setValues([H.map(h => cell_(row[h] === undefined ? '' : row[h]))]);
  } else {
    id = 'L' + Utilities.formatDate(now, TZ, 'yyMMdd') + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
    const row = Object.assign({ id: id, client: client.id, created: now, bookingId: '', contactedAt: '', optOut: '' }, fields, hashCols);
    appendRowByHeader_(sh, LEAD_COLS, row);
  }
  if (d.emailMe && fields.email && client.site && !keyOk) {   // "Save this price": email them their own link back (once per key)
    try {
      sendMail_({ to: fields.email, name: client.name, replyTo: client.ownerEmail || undefined,
        subject: 'Your ' + (fields.service || 'quote') + ' price from ' + client.name,
        htmlBody: '<div style="font-family:system-ui,sans-serif;font-size:15px;color:#121a14"><p>Hi ' + esc_(name.split(' ')[0]) + ',</p>' +
          '<p>Here’s the ' + esc_((fields.service || 'quote').toLowerCase()) + ' price you saved' + (fields.estimateLow ? ': <b>$' + fmt_(fields.estimateLow) + (fields.estimateHigh && fields.estimateHigh !== fields.estimateLow ? ' to $' + fmt_(fields.estimateHigh) : '') + '</b>' : '') + '.</p>' +
          '<p><a href="' + esc_(resumeUrl_(client, key)) + '">Pick a time when you’re ready</a> (this link works for ' + RESUME_DAYS + ' days).</p>' +
          '<p>' + esc_(client.name) + (client.phone ? ' · ' + esc_(String(client.phone)) : '') + '</p>' +
          '<p style="color:#8a8f86;font-size:12px">You got this because you saved a quote on our website. Don’t want us to follow up? <a href="' + esc_(resumeUrl_(client, key) + '&forget=1') + '">Delete my info</a>.</p></div>' });
    } catch (err) { console.error(err); }
  }
  return { ok: true, id: id, key: key };
}
function resumeUrl_(client, key) { const s = String(client.site || ''); return s + (s.indexOf('?') < 0 ? '?' : '&') + 'resume=' + key; }

/** Customer side: their own saved quote, by their private link. */
function resumeLead_(client, t) {
  if (t.length < 40) return { ok: false, error: 'not_found' };
  const row = leadByKey_(client, t); if (!row) return { ok: false, error: 'not_found' };
  const o = row.o;
  return { ok: true, lead: { id: o.id, name: o.name, phone: o.phone, email: o.email, address: o.address, service: o.service, details: o.details, step: o.step, state: String(o.state || '') } };
}
/** Customer side: "Delete my info". Wipes their contact details and marks them as not to be contacted. */
function forgetLead_(client, d) {
  const row = leadByKey_(client, String(d.t || '')); if (!row) return { ok: true };
  wipeLead_(row.sh, row.r, row.H, 'Deleted'); return { ok: true };
}
function leadByKey_(client, t) {
  if (!t || t.length < 40) return null;
  const h = sha_(t), sh = tab_('Leads', LEAD_COLS), rows = sh.getDataRange().getValues(), H = rows[0], now = new Date();
  for (let r = 1; r < rows.length; r++) {
    const o = rowObj_(H, rows[r]);
    if (String(o.client) === client.id && o.status === 'Open' && safeEq_(String(o.resumeHash), h) && new Date(o.resumeExpires) > now) return { sh: sh, r: r, H: H, o: o };
  }
  return null;
}
function wipeLead_(sh, r, H, status) {
  const keep = { id: 1, client: 1, created: 1, source: 1, bookingId: 1 }, row = sh.getRange(r + 1, 1, 1, H.length).getValues()[0];
  sh.getRange(r + 1, 1, 1, H.length).setValues([H.map((h, i) => keep[h] ? row[i] : h === 'status' ? status : h === 'updated' ? new Date() : h === 'optOut' && status === 'Deleted' ? 'Yes' : '')]);
}
/** A booking finishes any open lead with the same phone (and the one whose key came with the booking). */
function completeLeads_(clientId, phone, bookingId, key) {
  const digits = String(phone || '').replace(/\D/g, ''), kh = key ? sha_(key) : '';
  const sh = tab_('Leads', LEAD_COLS), rows = sh.getDataRange().getValues(), H = rows[0];
  for (let r = 1; r < rows.length; r++) {
    const o = rowObj_(H, rows[r]);
    if (String(o.client) !== clientId || o.status !== 'Open') continue;
    if ((digits && String(o.phone).replace(/\D/g, '') === digits) || (kh && safeEq_(String(o.resumeHash), kh))) {
      const set = { status: 'Completed', bookingId: bookingId, updated: new Date(), resumeHash: '' };
      Object.keys(set).forEach(k => sh.getRange(r + 1, H.indexOf(k) + 1).setValue(set[k]));
    }
  }
}
/** Owner side: open leads that have gone quiet for ABANDON_MINUTES. */
function leadsFor_(clientId) {
  const rows = tab_('Leads', LEAD_COLS).getDataRange().getValues(), H = rows[0], cut = Date.now() - ABANDON_MINUTES * 60000, out = [];
  for (let r = 1; r < rows.length; r++) {
    const o = rowObj_(H, rows[r]);
    if (String(o.client) !== clientId || o.status !== 'Open' || new Date(o.updated).getTime() > cut) continue;
    out.push({ id: o.id, created: iso_(o.created), updated: iso_(o.updated), step: o.step, name: o.name, phone: String(o.optOut) === 'Yes' ? '' : o.phone, email: String(o.optOut) === 'Yes' ? '' : o.email,
      address: o.address, service: o.service, details: o.details, estimateLow: o.estimateLow, estimateHigh: o.estimateHigh, slotLabel: o.slotLabel, source: o.source,
      contactedAt: iso_(o.contactedAt), textedAt: iso_(o.textedAt), optOut: String(o.optOut) === 'Yes' });
  }
  return out.sort((a, b) => new Date(b.updated) - new Date(a.updated));
}
/** Owner side: contacted | dnc (don't contact) | delete | link (fresh "pick up where you left off" link for a follow-up message). */
function leadOp_(client, d) {
  const sh = tab_('Leads', LEAD_COLS), rows = sh.getDataRange().getValues(), H = rows[0];
  for (let r = 1; r < rows.length; r++) {
    const o = rowObj_(H, rows[r]);
    if (String(o.id) !== String(d.id) || String(o.client) !== client.id || o.status !== 'Open') continue;
    const put = (k, v) => sh.getRange(r + 1, H.indexOf(k) + 1).setValue(v);
    if (d.op === 'contacted') { put('contactedAt', new Date()); return { ok: true }; }
    if (d.op === 'dnc') { put('optOut', 'Yes'); put('resumeHash', ''); return { ok: true }; }
    if (d.op === 'delete') { wipeLead_(sh, r, H, 'Deleted'); return { ok: true }; }
    if (d.op === 'link') {
      if (String(o.optOut) === 'Yes') return { ok: false, error: 'opted_out' };
      if (!client.site) return { ok: true, url: '' };
      const key = randToken_(); put('resumeHash', sha_(key)); put('resumeExpires', new Date(Date.now() + RESUME_DAYS * 86400000));
      return { ok: true, url: resumeUrl_(client, key) };
    }
    return { ok: false, error: 'bad_op' };
  }
  return { ok: false, error: 'not_found' };
}
function followupText_(client) {
  return String(client.followupText || '') || 'Hi {first}, this is {business}. I saw you started a quote for {service} on our website. Want me to get you on the schedule? You can pick up where you left off here: {link}  (Reply STOP and we won’t text again.)';
}
/** Last 30 days: quote-tool funnel and where bookings came from. Counts only, no personal info. */
function stats_(clientId, bookings) {
  const since = Utilities.formatDate(new Date(Date.now() - 29 * 86400000), TZ, 'yyyy-MM-dd'), sinceT = zoned_(since, 0).getTime();
  const c = { visit: 0, start: 0, quote: 0, contact: 0, call: 0 }, rows = tab_('Events', EVENT_COLS).getDataRange().getValues(), H = rows[0];
  const iD = H.indexOf('date'), iC = H.indexOf('client'), iE = H.indexOf('event');
  for (let r = 1; r < rows.length; r++) {
    const dt = rows[r][iD] instanceof Date ? Utilities.formatDate(rows[r][iD], TZ, 'yyyy-MM-dd') : String(rows[r][iD]);
    if (rows[r][iC] === clientId && dt >= since && c[rows[r][iE]] !== undefined) c[rows[r][iE]]++;
  }
  const recent = bookings.filter(b => new Date(b.created).getTime() >= sinceT && b.status !== 'Canceled');
  const by = {};
  recent.forEach(b => { const s = String(b.source || (b.details === 'Added by you' ? 'Phone call' : 'Website')); by[s] = by[s] || { source: s, bookings: 0, won: 0, wonValue: 0 }; by[s].bookings++;
    if (b.outcome === 'Won') { by[s].won++; by[s].wonValue += Number(b.jobValue) || 0; } });
  const online = recent.filter(b => b.details !== 'Added by you').length;
  return { days: 30, visits: c.visit, started: c.start, quoted: c.quote, contact: c.contact, calls: c.call, bookedOnline: online, bySource: Object.keys(by).map(k => by[k]).sort((a, b) => b.bookings - a.bookings) };
}
/** Nightly: delete incomplete leads after LEAD_DAYS quiet, and wipe contact info off finished ones after 7 days (it lives on the booking). */
function purgeLeads_() {
  const sh = tab_('Leads', LEAD_COLS); if (!sh) return;
  const rows = sh.getDataRange().getValues(), H = rows[0], now = Date.now();
  for (let r = 1; r < rows.length; r++) {
    const o = rowObj_(H, rows[r]), age = now - new Date(o.updated).getTime();
    if (o.status === 'Open' && age > LEAD_DAYS * 86400000) wipeLead_(sh, r, H, 'Expired');
    else if (o.status === 'Completed' && o.name && age > 7 * 86400000) wipeLead_(sh, r, H, 'Completed');
  }
}
function purgeEvents_() {
  const sh = tab_('Events', EVENT_COLS); if (!sh) return;
  const rows = sh.getDataRange().getValues(), cut = Utilities.formatDate(new Date(Date.now() - EVENT_DAYS * 86400000), TZ, 'yyyy-MM-dd');
  let n = 0; for (let r = 1; r < rows.length; r++) { const dt = rows[r][0] instanceof Date ? Utilities.formatDate(rows[r][0], TZ, 'yyyy-MM-dd') : String(rows[r][0]); if (dt < cut) n = r; else break; }
  if (n > 0) sh.deleteRows(2, n);   // rows are in date order, so the old ones are all at the top
}
/** A tab by name, created with its headers if it doesn't exist yet (so forgetting to re-run setup() never breaks anything). */
function tab_(name, cols) {
  const ss = sheet_(); let sh = ss.getSheetByName(name);
  if (!sh) {   // take the script lock unless this run already holds it (releasing it here would free the caller's lock too)
    const l = LockService.getScriptLock(), mine = !l.hasLock();
    if (mine) { try { l.waitLock(10000); } catch (e) {} }
    try { sh = ss.getSheetByName(name) || ensureSheet_(ss, name, cols); } finally { if (mine) { try { l.releaseLock(); } catch (e) {} } }
  }
  return sh;
}
function appendRowByHeader_(sh, cols, obj) {
  const H = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0].map(String);
  cols.forEach(k => { if (H.indexOf(k) < 0) { sh.getRange(1, H.length + 1).setValue(k).setFontWeight('bold'); H.push(k); } });
  sh.appendRow(H.map(k => obj[k] === undefined || obj[k] === null ? '' : cell_(obj[k])));
}
function iso_(v) { return v instanceof Date ? v.toISOString() : String(v || ''); }

/* ------------------------------------------------------------------ job photos from the customer */

/** Saves up to 3 photos sent with a booking (data URLs, already shrunk in the browser) to a private Drive folder. Returns their file ids. */
function savePhotos_(client, bookingId, photos) {
  if (!photos || !photos.length) return [];
  const root = DriveApp.getFoldersByName('PriceWink job photos'), folder = root.hasNext() ? root.next() : DriveApp.createFolder('PriceWink job photos');
  const ids = [];
  photos.slice(0, 3).forEach((p, i) => {
    const m = String(p || '').match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
    if (!m || m[2].length > 1400000) return;   // about 1 MB each at most
    const blob = Utilities.newBlob(Utilities.base64Decode(m[2]), m[1], client.id + '-' + bookingId + '-' + (i + 1) + '.' + m[1].split('/')[1].replace('jpeg', 'jpg'));
    ids.push(folder.createFile(blob).getId());
  });
  return ids;
}
/** Only photos listed on one of this client's own bookings can be read, so a file id alone opens nothing. */
function photo_(client, id) {
  if (!id || !bookingsFor_(client.id).some(b => String(b.photos || '').split(',').indexOf(id) >= 0)) return { ok: false, error: 'not_found' };
  const blob = DriveApp.getFileById(id).getBlob();
  return { ok: true, data: 'data:' + blob.getContentType() + ';base64,' + Utilities.base64Encode(blob.getBytes()) };
}

/* ------------------------------------------------------------------ availability */

/** Every candidate start time in the window, minus anything already on the client's calendar. */
function openSlots_(client) {
  const now = new Date(), earliest = new Date(now.getTime() + Number(client.leadHours || 12) * 3600000);
  const busy = busy_(client, now, new Date(now.getTime() + (DAYS_AHEAD + 1) * 86400000));
  const out = [];
  candidates_(client, now).forEach(s => {
    if (s < earliest || overlaps_(s, client, busy)) return;
    const key = Utilities.formatDate(s, TZ, 'yyyy-MM-dd');
    let day = out[out.length - 1];
    if (!day || day.date !== key) { day = { date: key, label: Utilities.formatDate(s, TZ, 'EEE MMM d'), times: [] }; out.push(day); }
    day.times.push({ start: s.toISOString(), label: Utilities.formatDate(s, TZ, 'h:mm a') });
  });
  return out;
}

function slotIsOpen_(client, start) {
  const now = new Date();
  if (start.getTime() < now.getTime() + Number(client.leadHours || 12) * 3600000) return false;
  if (!candidates_(client, now).some(s => s.getTime() === start.getTime())) return false;
  return !overlaps_(start, client, busy_(client, new Date(start.getTime() - 86400000), new Date(start.getTime() + 86400000), true));
}

function candidates_(client, now) {
  const days = String(client.days || 'Mon,Tue,Wed,Thu,Fri').split(',').map(s => s.trim().slice(0, 3));
  const step = Number(client.slotMinutes || 60), a = hm_(client.start || '08:00'), b = hm_(client.end || '17:00'), out = [];
  for (let i = 0; i <= DAYS_AHEAD; i++) {
    const ymd = Utilities.formatDate(new Date(now.getTime() + i * 86400000), TZ, 'yyyy-MM-dd');
    const dow = DOW[new Date(ymd + 'T12:00:00Z').getUTCDay()];
    if (days.indexOf(dow) < 0) continue;
    for (let m = a; m <= b; m += step) out.push(zoned_(ymd, m));
  }
  return out;
}

function busy_(client, from, to, fresh) {
  const list = [];
  const cal = client.calendarId && CalendarApp.getCalendarById(client.calendarId);
  if (cal) cal.getEvents(from, to).forEach(ev => list.push([ev.getStartTime().getTime(), ev.getEndTime().getTime()]));
  // the owner's own calendars: cached for 5 minutes when listing times, always fresh when booking
  const key = 'ext_' + client.id + '_' + syncVer_(client) + '_' + Math.floor(from.getTime() / 3600000) + '_' + Math.floor(to.getTime() / 3600000);
  const cache = CacheService.getScriptCache(); let ext = !fresh && cache.get(key);
  if (ext) ext = JSON.parse(ext);
  else { ext = googleBusy_(client, from, to).concat(icsBusy_(client, from, to)); try { cache.put(key, JSON.stringify(ext), 300); } catch (e) {} }
  return list.concat(ext);
}

/** Free/busy from the owner's Google calendars that are shared with this account ("See only free/busy" is enough). */
function googleBusy_(client, from, to) {
  const ids = String(client.busyCalendars || '').split(',').map(x => x.trim()).filter(String), out = [];
  if (!ids.length) return out;
  try {   // Advanced Calendar service (enabled in appsscript.json): works with free/busy-only sharing
    const r = Calendar.Freebusy.query({ timeMin: from.toISOString(), timeMax: to.toISOString(), items: ids.map(id => ({ id: id })) });
    Object.keys(r.calendars || {}).forEach(id => (r.calendars[id].busy || []).forEach(b => out.push([new Date(b.start).getTime(), new Date(b.end).getTime()])));
    return out;
  } catch (err) {   // fallback: calendars shared with full details
    ids.forEach(id => { const c = CalendarApp.getCalendarById(id); if (c) c.getEvents(from, to).forEach(ev => out.push([ev.getStartTime().getTime(), ev.getEndTime().getTime()])); });
    return out;
  }
}

/** Busy times from private calendar links (iPhone/iCloud "Public Calendar", Outlook "Publish calendar" .ics). */
function icsBusy_(client, from, to) {
  const urls = String(client.busyIcs || '').split(/[\s,]+/).filter(String), out = [];
  urls.forEach(u => {
    try {
      const res = UrlFetchApp.fetch(u.replace(/^webcal:/i, 'https:'), { muteHttpExceptions: true, followRedirects: true });
      if (res.getResponseCode() >= 300) return;
      parseIcs_(res.getContentText(), from.getTime(), to.getTime()).forEach(x => out.push(x));
    } catch (err) {}
  });
  return out;
}

function parseIcs_(text, a, b) {
  const lines = String(text).replace(/\r?\n[ \t]/g, '').split(/\r?\n/), out = [];
  let ev = null;
  lines.forEach(line => {
    if (line === 'BEGIN:VEVENT') { ev = { ex: [] }; return; }
    if (line === 'END:VEVENT') { if (ev) expand_(ev, a, b).forEach(x => out.push(x)); ev = null; return; }
    if (!ev) return;
    const m = line.match(/^([A-Z-]+)((?:;[^:]*)?):(.*)$/); if (!m) return;
    const name = m[1], params = m[2], val = m[3];
    if (name === 'DTSTART') ev.start = icsDate_(val, params);
    else if (name === 'DTEND') ev.end = icsDate_(val, params);
    else if (name === 'DURATION') ev.dur = icsDur_(val);
    else if (name === 'RRULE') ev.rrule = val;
    else if (name === 'EXDATE') val.split(',').forEach(v => ev.ex.push(icsDate_(v, params).t));
    else if (name === 'STATUS') ev.cancelled = /CANCELLED/i.test(val);
    else if (name === 'TRANSP') ev.free = /TRANSPARENT/i.test(val);
  });
  return out;
}
function icsDate_(val, params) {
  const allDay = /VALUE=DATE(?!-)/.test(params) || /^\d{8}$/.test(val);
  const m = val.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?/); if (!m) return { t: NaN };
  const ymd = m[1] + '-' + m[2] + '-' + m[3];
  if (allDay) return { t: zoned_(ymd, 0).getTime(), allDay: true };
  if (m[7]) return { t: Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) };
  const tz = (params.match(/TZID=([^;:]+)/) || [])[1];
  return { t: zonedIn_(ymd, +m[4] * 60 + +m[5], tz || TZ).getTime() };   // floating times are read as the business's time zone
}
function icsDur_(v) { const m = v.match(/P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?/) || []; return ((+m[1] || 0) * 604800 + (+m[2] || 0) * 86400 + (+m[3] || 0) * 3600 + (+m[4] || 0) * 60 + (+m[5] || 0)) * 1000; }
function expand_(ev, a, b) {
  if (!ev.start || isNaN(ev.start.t) || ev.cancelled || ev.free) return [];
  const len = ev.end && !isNaN(ev.end.t) ? ev.end.t - ev.start.t : (ev.dur || (ev.start.allDay ? 86400000 : 3600000));
  const hit = t => (t < b && t + len > a && ev.ex.indexOf(t) < 0) ? [[t, t + len]] : [];
  if (!ev.rrule) return hit(ev.start.t);
  const r = {}; ev.rrule.split(';').forEach(kv => { const p = kv.split('='); r[p[0]] = p[1]; });
  const step = { DAILY: 86400000, WEEKLY: 604800000 }[r.FREQ]; if (!step) return hit(ev.start.t);   // monthly/yearly: first occurrence only
  const interval = (+r.INTERVAL || 1) * step, until = r.UNTIL ? icsDate_(r.UNTIL, '').t : Infinity, count = +r.COUNT || Infinity;
  const days = r.FREQ === 'WEEKLY' && r.BYDAY ? r.BYDAY.split(',').map(d => ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'].indexOf(d.slice(-2))) : null;
  const out = []; let n = 0;
  for (let base = ev.start.t; base <= Math.min(b, until) && n < count; base += interval) {
    const starts = days ? days.map(dw => base + ((dw - dayOf_(base) + 7) % 7) * 86400000).sort() : [base];
    for (const t of starts) { if (t < ev.start.t || t > until || n >= count) continue; n++; hit(t).forEach(x => out.push(x)); }
  }
  return out;
}
function dayOf_(t) { return DOW.indexOf(Utilities.formatDate(new Date(t), TZ, 'EEE')); }
function zonedIn_(ymd, minutes, tz) {
  const hh = ('0' + Math.floor(minutes / 60)).slice(-2), mm = ('0' + minutes % 60).slice(-2);
  let t = new Date(ymd + 'T' + hh + ':' + mm + ':00Z');
  for (let k = 0; k < 2; k++) { const shown = Utilities.formatDate(t, tz, "yyyy-MM-dd'T'HH:mm"); t = new Date(t.getTime() - (new Date(shown + ':00Z').getTime() - new Date(ymd + 'T' + hh + ':' + mm + ':00Z').getTime())); }
  return t;
}
function syncedSources_(client) {
  return { google: String(client.busyCalendars || '').split(',').filter(x => x.trim()).length, links: String(client.busyIcs || '').split(/[\s,]+/).filter(String).length };
}

/* ------------------------------------------------------------------ bookings in the owner's own calendar app */

/** Read-only token for the calendar feed, derived from the client's internal inboxKey (no longer a login). Changing inboxKey changes the feed link. */
function feedToken_(client) {
  const d = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'feed:' + client.inboxKey);
  return d.map(b => ('0' + (b & 255).toString(16)).slice(-2)).join('').slice(0, 24);
}
/** Everything on the client's bookings calendar (bookings, blocked time, jobs they added) from a week ago to 60 days out, as an .ics feed. */
function feed_(client) {
  const cal = client.calendarId && CalendarApp.getCalendarById(client.calendarId), now = new Date();
  const evs = cal ? cal.getEvents(new Date(now.getTime() - 7 * 86400000), new Date(now.getTime() + 60 * 86400000)) : [];
  const t = d => Utilities.formatDate(d, 'UTC', "yyyyMMdd'T'HHmmss'Z'");
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//PriceWink//Bookings//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'X-WR-CALNAME:' + icsText_(client.name + ' bookings'), 'X-WR-TIMEZONE:' + TZ, 'REFRESH-INTERVAL;VALUE=DURATION:PT15M', 'X-PUBLISHED-TTL:PT15M'];
  evs.forEach(ev => {
    const title = ev.getTitle(), loc = ev.getLocation ? ev.getLocation() : '', desc = ev.getDescription ? ev.getDescription() : '';
    L.push('BEGIN:VEVENT', 'UID:' + icsText_(ev.getId()), 'DTSTAMP:' + t(now), 'DTSTART:' + t(ev.getStartTime()), 'DTEND:' + t(ev.getEndTime()),
      'SUMMARY:' + icsText_(title));
    if (loc) L.push('LOCATION:' + icsText_(loc));
    if (desc) L.push('DESCRIPTION:' + icsText_(desc));
    if (title.indexOf(BLOCK_PREFIX) !== 0) L.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsText_(title), 'TRIGGER:-PT60M', 'END:VALARM');
    L.push('END:VEVENT');
  });
  L.push('END:VCALENDAR');
  return L.map(icsFold_).join('\r\n') + '\r\n';
}
function icsText_(s) { return String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n'); }
function icsFold_(line) { let out = '', n = 0; for (const ch of line) { const w = encodeURIComponent(ch).replace(/%[0-9A-F]{2}/g, '.').length; if (n + w > 74) { out += '\r\n '; n = 1; } out += ch; n += w; } return out; }

/* ------------------------------------------------------------------ connect the owner's calendar (from the inbox) */

function sources_(client) {
  const g = String(client.busyCalendars || '').split(',').map(x => x.trim()).filter(String)
    .map(id => ({ type: 'google', id: id, label: 'Google Calendar', detail: id }));
  const l = String(client.busyIcs || '').split(/[\s,]+/).filter(String)
    .map(u => ({ type: 'ics', id: u, label: /icloud\.com/i.test(u) ? 'iPhone calendar' : /outlook|office365|live\.com|hotmail/i.test(u) ? 'Outlook calendar' : 'Calendar link', detail: '' }));
  return g.concat(l);
}
/** Google: the Connect app has already shared the owner's calendar (free/busy) with this account; check we can really read it, then save it. iPhone/Outlook: check the link is a real calendar, then save it. */
function connect_(client, d) {
  if (d.calendarId) {
    const id = clean_(d.calendarId, 200).toLowerCase();
    if (!/^[^\s@,]+@[^\s@,]+$/.test(id)) return { ok: false, error: 'bad_calendar' };
    const now = new Date();
    try {
      const r = Calendar.Freebusy.query({ timeMin: now.toISOString(), timeMax: new Date(now.getTime() + 86400000).toISOString(), items: [{ id: id }] });
      const c = (r.calendars || {})[id];
      if (!c || (c.errors && c.errors.length)) return { ok: false, error: 'not_shared' };
    } catch (err) { return { ok: false, error: 'not_shared' }; }
    addSource_(client, 'busyCalendars', id);
  } else if (d.ics) {
    const url = clean_(d.ics, 600).replace(/^webcal:/i, 'https:');
    if (!/^https:\/\/[^\s,]+$/i.test(url)) return { ok: false, error: 'bad_link' };
    let ok = false;
    try { const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true }); ok = res.getResponseCode() < 300 && /BEGIN:VCALENDAR/.test(res.getContentText().slice(0, 2000)); } catch (err) {}
    if (!ok) return { ok: false, error: 'bad_link' };
    addSource_(client, 'busyIcs', url);
  } else return { ok: false, error: 'missing' };
  const fresh = findClient_(client.id);
  return { ok: true, synced: syncedSources_(fresh), sources: sources_(fresh) };
}
function disconnect_(client, d) {
  const col = d.type === 'google' ? 'busyCalendars' : d.type === 'ics' ? 'busyIcs' : '';
  if (!col) return { ok: false, error: 'missing' };
  const list = String(client[col] || '').split(/[\s,]+/).filter(String), keep = list.filter(x => x.toLowerCase() !== String(d.id || '').toLowerCase());
  if (keep.length === list.length) return { ok: false, error: 'not_found' };
  setClientField_(client.id, col, keep.join(','));
  const fresh = findClient_(client.id);
  return { ok: true, synced: syncedSources_(fresh), sources: sources_(fresh) };
}
function addSource_(client, col, value) {
  const list = String(client[col] || '').split(/[\s,]+/).filter(String);
  if (!list.some(x => x.toLowerCase() === value.toLowerCase())) list.push(value);
  setClientField_(client.id, col, list.join(','));
}
function setClientField_(id, col, value) {
  const sh = sheet_().getSheetByName('Clients'), rows = sh.getDataRange().getValues(), H = rows[0];
  let c = H.indexOf(col);
  if (c < 0) { c = H.length; sh.getRange(1, c + 1).setValue(col); }
  for (let r = 1; r < rows.length; r++) if (String(rows[r][0]) === String(id)) { sh.getRange(r + 1, c + 1).setValue(cell_(value)); break; }
  const p = PropertiesService.getScriptProperties();   // new version number = the 5-minute busy cache starts fresh
  p.setProperty('sync_' + id, String(Number(p.getProperty('sync_' + id) || 0) + 1));
}
function syncVer_(client) { return PropertiesService.getScriptProperties().getProperty('sync_' + client.id) || '0'; }

/* ------------------------------------------------------------------ owner blocks (phone jobs, days off) */

function block_(client, d) {
  const start = new Date(d.start), end = new Date(d.end);
  if (isNaN(start) || isNaN(end) || end <= start || end - start > 14 * 86400000) return { ok: false, error: 'bad_time' };
  const cal = client.calendarId && CalendarApp.getCalendarById(client.calendarId); if (!cal) return { ok: false, error: 'no_calendar' };
  const ev = cal.createEvent(BLOCK_PREFIX + (clean_(d.label, 80) || 'Busy'), start, end, { description: 'Blocked from the PriceWink inbox' });
  return { ok: true, id: ev.getId() };
}
function unblock_(client, d) {
  const cal = client.calendarId && CalendarApp.getCalendarById(client.calendarId), ev = cal && cal.getEventById(String(d.eventId || ''));
  if (!ev || ev.getTitle().indexOf(BLOCK_PREFIX) !== 0) return { ok: false, error: 'not_found' };
  ev.deleteEvent(); return { ok: true };
}
function blocksFor_(client) {
  const cal = client.calendarId && CalendarApp.getCalendarById(client.calendarId); if (!cal) return [];
  const now = new Date();
  return cal.getEvents(new Date(now.getTime() - 86400000), new Date(now.getTime() + (DAYS_AHEAD + 1) * 86400000))
    .filter(ev => ev.getTitle().indexOf(BLOCK_PREFIX) === 0)
    .map(ev => ({ id: ev.getId(), label: ev.getTitle().slice(BLOCK_PREFIX.length), start: ev.getStartTime().toISOString(), end: ev.getEndTime().toISOString() }));
}

/* ------------------------------------------------------------------ evening digest */

/** Run once from the editor. Every evening at 7pm Eastern: customers with a visit tomorrow get a reminder, and each owner gets tomorrow's schedule. */
function installTriggers() {
  ScriptApp.getProjectTriggers().filter(t => ['sendDigests', 'setupNewClients', 'runAutoTexts'].indexOf(t.getHandlerFunction()) >= 0).forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('setupNewClients').timeBased().everyMinutes(10).create();
  ScriptApp.newTrigger('runAutoTexts').timeBased().everyMinutes(15).create();   // does nothing until texting is turned on
  ScriptApp.newTrigger('sendDigests').timeBased().atHour(19).everyDays(1).inTimezone(TZ).create();
}
function sendDigests() {
  try { purgeLeads_(); purgeEvents_(); } catch (err) { console.error(err); }
  try { aiPurge_(); } catch (err) { console.error(err); }
  const rows = sheet_().getSheetByName('Clients').getDataRange().getValues(), H = rows[0];
  for (let r = 1; r < rows.length; r++) {
    const c = {}; H.forEach((h, i) => c[h] = rows[r][i]); if (!isOn_(c.active)) continue;
    try { remind_(c); } catch (err) {}
    if (c.ownerEmail && c.digest !== false && !/^(FALSE|NO|OFF)$/i.test(String(c.digest).trim())) { try { digest_(c); } catch (err) {} }
  }
}
/** Day-before reminder to each customer with a visit tomorrow who left an email. Sent once per booking time. */
function remind_(client) {
  const now = new Date(), tomorrow = Utilities.formatDate(new Date(now.getTime() + 86400000), TZ, 'yyyy-MM-dd');
  const dayStart = zoned_(tomorrow, 0), dayEnd = new Date(dayStart.getTime() + 86400000);
  bookingsFor_(client.id).forEach(b => {
    const byText = !!b.confirmTexted && textOn_(client, 'confirm');
    if ((!b.email && !byText) || b.reminded || b.status === 'Canceled' || b.status === 'Done' || !b.slotStart) return;
    const t = new Date(b.slotStart); if (t < dayStart || t >= dayEnd) return;
    if (byText) { try { sendSms_(client, b.phone, 'Reminder: ' + client.name + ' will be out tomorrow at ' + Utilities.formatDate(t, TZ, 'h:mm a') + (b.address ? ' to ' + b.address : '') + '.' + changeLine_(client), 'reminder'); } catch (err) {} }
    if (b.email) sendMail_({
      to: String(b.email), name: client.name, replyTo: client.ownerEmail || undefined,
      subject: 'Reminder: your estimate visit is tomorrow at ' + Utilities.formatDate(t, TZ, 'h:mm a') + ' - ' + client.name,
      htmlBody: '<div style="font-family:system-ui,sans-serif;font-size:15px;color:#121a14"><p>Hi ' + esc_(String(b.name).split(' ')[0]) + ',</p>' +
        '<p>Just a reminder that we’ll be out <b>' + esc_(label_(t)) + '</b> for your free ' + esc_(String(b.service || 'estimate').toLowerCase()) + ' estimate' + (b.address ? ' at ' + esc_(String(b.address)) : '') + '.</p>' +
        (client.phone ? '<p>Need to change it? Call or text ' + esc_(String(client.phone)) + '.</p>' : '') + '<p>' + esc_(client.name) + '</p></div>'
    });
    const row = bookingRow_(client, b.id); if (row) setCells_(row, { reminded: tomorrow });
  });
}
function digest_(client) {
  const now = new Date(), tomorrow = Utilities.formatDate(new Date(now.getTime() + 86400000), TZ, 'yyyy-MM-dd');
  const dayStart = zoned_(tomorrow, 0), dayEnd = new Date(dayStart.getTime() + 86400000);
  const booked = bookingsFor_(client.id).filter(b => b.status !== 'Canceled' && b.slotStart && new Date(b.slotStart) >= dayStart && new Date(b.slotStart) < dayEnd)
    .sort((x, y) => new Date(x.slotStart) - new Date(y.slotStart));
  const blocks = blocksFor_(client).filter(b => new Date(b.start) < dayEnd && new Date(b.end) > dayStart);
  const open = (openSlots_(client).filter(d => d.date === tomorrow)[0] || { times: [] }).times.map(t => t.label);
  const label = Utilities.formatDate(dayStart, TZ, 'EEEE, MMM d'), inbox = ownerLink_(client);
  const li = (t, x) => '<li style="margin:4px 0"><b>' + esc_(t) + '</b> ' + esc_(x) + '</li>';
  const html = '<div style="font-family:system-ui,sans-serif;font-size:15px;color:#121a14"><h2 style="margin:0 0 6px">Tomorrow: ' + esc_(label) + '</h2>' +
    (booked.length ? '<p style="margin:12px 0 4px"><b>Booked estimates</b></p><ul style="padding-left:18px;margin:0">' + booked.map(b => li(Utilities.formatDate(new Date(b.slotStart), TZ, 'h:mm a'), b.name + ', ' + b.service + ', ' + b.address)).join('') + '</ul>' : '<p>No estimates booked yet.</p>') +
    (blocks.length ? '<p style="margin:12px 0 4px"><b>Blocked</b></p><ul style="padding-left:18px;margin:0">' + blocks.map(b => li(Utilities.formatDate(new Date(b.start), TZ, 'h:mm a'), b.label)).join('') + '</ul>' : '') +
    '<p style="margin:12px 0 4px"><b>Still open to customers</b></p><p style="margin:0">' + (open.length ? esc_(open.join(', ')) : 'Nothing, the day is full.') + '</p>' +
    '<p style="margin:16px 0"><a href="' + inbox + '" style="background:#f5b70f;color:#1a1203;padding:10px 16px;border-radius:999px;text-decoration:none;font-weight:700">Booked something by phone? Block it here</a></p>' +
    '<p style="color:#8a8f86;font-size:12px">PriceWink sends this every evening. Anything on your calendar is already blocked automatically.</p></div>';
  sendMail_({ to: client.ownerEmail, subject: 'Tomorrow: ' + booked.length + ' booked, ' + open.length + ' open', htmlBody: html, name: 'PriceWink bookings' });
}


function overlaps_(s, client, busy) {
  const a = s.getTime(), b = a + Number(client.slotMinutes || 60) * 60000;
  return busy.some(x => x[0] < b && x[1] > a);
}

/* ------------------------------------------------------------------ automatic texts (Twilio) */
/*
 * Everything here stays OFF until all of these are true:
 *   1. Script properties TWILIO_SID and TWILIO_TOKEN are set, and TEXTING = on   (run textingSetup() for the rest)
 *   2. The client's row has smsNumber (their own Twilio number, approved for texting)
 *   3. The client's autoTexts column lists the feature: alerts, missed, incomplete, review (comma-separated)
 * Optional script property TEXT_TEST_TO: every text goes to that number instead (marked with who it was for). Use it while testing.
 *
 *   alerts      text the owner (ownerCell) for every new booking, voicemail and customer reply
 *   confirm     text the customer when they book online (or the owner adds them and ticks "OK with texts"), when the visit is
 *               moved or canceled, and the evening before
 *   missed      a call that rings out on the owner's phone forwards to the Twilio number: the caller gets a text with the quote link,
 *               then hears a short voicemail greeting; the voicemail is emailed to the owner
 *   incomplete  a customer who ticked "text me about my quote" and stopped before booking gets the follow-up message once, 30+ min later
 *   review      a customer who ticked the box gets the review request 30 minutes after the owner marks the job Done
 *               (in the inbox, or by texting "done" / "done Sarah" to the Twilio number from his cell, see ownerText_)
 * Customers' replies to the Twilio number are forwarded to the owner. Twilio handles STOP / HELP itself.
 * "Reply STOP to opt out" is only added to the first text each customer gets from a business (see sendSms_).
 * Customer texts (incomplete, review) only go out 9 AM to 8 PM Eastern.
 */
const TWILIO_HOOKS = ['voice', 'voice_done', 'recording', 'sms_in'];
const TEXT_FEATURES = ['alerts', 'confirm', 'missed', 'incomplete', 'review', 'assistant'];   // assistant: see Assistant.gs
const REVIEW_DELAY_HOURS = 0.5;   // 30 minutes after the job is marked Done (sent on the next 15-minute check)
const MISSED_REPEAT_HOURS = 12;   // the same caller gets the missed-call text at most once in this window
const DEFAULT_MISSED = 'Hi, this is {business}. Sorry we missed your call! We’ll call you back soon. Want a price now? Get one here: {link}  (Reply STOP to opt out.)';
const DEFAULT_REVIEW = 'Hi {first}, thanks for choosing {business}! If you were happy with the work, would you leave us a quick Google review? It really helps: {link}  (Reply STOP to opt out.)';

/** With a client, their own testTo number (Clients tab) puts just that client in test mode. */
function smsCfg_(client) {
  const p = PropertiesService.getScriptProperties();
  const sid = p.getProperty('TWILIO_SID'), token = p.getProperty('TWILIO_TOKEN');
  if (!sid || !token || String(p.getProperty('TEXTING') || '').toLowerCase() !== 'on') return null;
  return { sid: sid, token: token, testTo: e164_((client && client.testTo) || p.getProperty('TEXT_TEST_TO') || ''), hookKey: p.getProperty('TWILIO_HOOK_KEY') || '' };
}
function textOn_(client, feature) {
  if (!smsCfg_() || !e164_(client.smsNumber)) return false;
  return String(client.autoTexts || '').toLowerCase().split(/[\s,]+/).indexOf(feature) >= 0;
}
/** US numbers only: "(865) 555-0123" -> "+18655550123". Anything else -> ''. */
function e164_(v) { const d = String(v || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''); return d.length === 10 ? '+1' + d : ''; }
function last4_(v) { const d = String(v || '').replace(/\D/g, ''); return d ? '…' + d.slice(-4) : ''; }
function prettyPhone_(v) { const d = String(v || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''); return d.length === 10 ? '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6) : String(v || ''); }

/** Sends one text from the client's own number. Never throws for Twilio errors; returns { ok, sid?, error? } and logs it on the Texts tab. */
function sendSms_(client, to, body, kind, media) {
  const cfg = smsCfg_(client), dest = e164_(to), from = e164_(client.smsNumber);
  const log = (status, detail) => { try { tab_('Texts', TEXT_COLS).appendRow([new Date(), client.id, last4_(dest || to), kind, status, cell_(clean_(detail, 200))]); } catch (err) {} };
  if (!cfg || !from) { log('skipped', 'texting is off'); return { ok: false, error: 'off' }; }
  if (!dest) { log('skipped', 'not a US mobile number'); return { ok: false, error: 'bad_number' }; }
  // "Reply STOP to opt out" goes only in the first text each customer gets from this business; later texts leave it off.
  const STOP_RE = /\s*\(?\s*Reply STOP to opt out\.?\s*\)?/i, props = PropertiesService.getScriptProperties(), seenKey = 'stopsent_' + client.id + '_' + dest;
  const hasStop = STOP_RE.test(String(body)), seen = hasStop && !!props.getProperty(seenKey);
  if (seen) body = String(body).replace(STOP_RE, '').trim();
  const text = (cfg.testTo ? (media && media.length ? '[TEST] ' : '[TEST for ' + prettyPhone_(dest) + '] ') : '') + String(body).slice(0, 640);
  const res = UrlFetchApp.fetch('https://api.twilio.com/2010-04-01/Accounts/' + cfg.sid + '/Messages.json', {
    method: 'post', muteHttpExceptions: true,
    payload: media && media.length   // several MediaUrl fields need a hand-built form body
      ? [['To', cfg.testTo || dest], ['From', from], ['Body', text]].concat(media.map(u => ['MediaUrl', u])).map(kv => kv[0] + '=' + encodeURIComponent(kv[1])).join('&')
      : { To: cfg.testTo || dest, From: from, Body: text },
    headers: { Authorization: 'Basic ' + Utilities.base64Encode(cfg.sid + ':' + cfg.token) }
  });
  let j = {}; try { j = JSON.parse(res.getContentText()); } catch (err) {}
  if (res.getResponseCode() >= 300) { log('failed', (j.code ? j.code + ': ' : '') + (j.message || res.getResponseCode())); return { ok: false, error: j.code === 21610 ? 'opted_out' : 'twilio', code: j.code }; }
  if (hasStop && !seen) { try { props.setProperty(seenKey, new Date().toISOString()); } catch (err) {} }
  log('sent', j.sid || ''); return { ok: true, sid: j.sid };
}

/** Fills {first} {business} {service} {price} {link} in a message template. */
function fillText_(tpl, client, o, link) {
  const lo = Number(o.estimateLow) || 0, hi = Number(o.estimateHigh) || 0;
  const price = lo ? '$' + fmt_(lo) + (hi && hi !== lo ? ' to $' + fmt_(hi) : '') : '';
  return String(tpl).replace(/\{first\}/g, String(o.name || '').trim().split(' ')[0] || 'there').replace(/\{business\}/g, String(client.name || ''))
    .replace(/\{service\}/g, String(o.service || 'your project').toLowerCase()).replace(/\{price\}/g, price).replace(/\{link\}/g, link || String(client.site || ''))
    .replace(/\s+\(Reply/, ' (Reply').replace(/[ \t]{2,}/g, ' ').trim();
}
function siteLink_(client, src) { const s = String(client.site || ''); return s ? s + (s.indexOf('?') < 0 ? '?' : '&') + 'src=' + src : ''; }

/* ---------- booking confirmations ---------- */

function changeLine_(client) { return client.phone ? ' Need to change it? Call or text ' + client.phone + '.' : ''; }
/** Texts the customer their booking. Online bookings always (they asked for the visit); owner-added ones only when marked OK with texts. Returns true if sent. */
function confirmText_(client, b) {
  if (!textOn_(client, 'confirm')) return false;
  const first = String(b.name || '').split(' ')[0] || 'there';
  const quote = !b.slotStart && /^Quote request:/.test(String(b.details || '')), owner = String(client.ownerName || '').trim();
  const msg = quote
    ? 'Hi ' + first + ', it\'s ' + client.name + '. We got your quote request and ' + (owner ? owner + ' will' : 'we\'ll') + ' get back to you soon with a price.' + (client.phone ? ' Questions? Call or text ' + client.phone + '.' : '') + ' (Reply STOP to opt out.)'
    : b.slotStart
    ? 'Hi ' + first + ', you’re booked with ' + client.name + ' for ' + b.slotLabel + (b.address ? ' at ' + b.address : '') + '.' + changeLine_(client) + ' (Reply STOP to opt out.)'
    : 'Hi ' + first + ', ' + client.name + ' got your request' + (b.service ? ' for ' + String(b.service).toLowerCase() : '') + ' and will reach out soon to set a time.' + (client.phone ? ' Questions? Call ' + client.phone + '.' : '') + ' (Reply STOP to opt out.)';
  const res = sendSms_(client, b.phone, msg, 'confirm');
  if (res.ok) { const row = bookingRow_(client, b.id); if (row) setCells_(row, { confirmTexted: new Date().toISOString() }); }
  return res.ok;
}

/* ---------- Twilio webhooks: missed calls, voicemail, customer replies ---------- */

function twiml_(xml) { return ContentService.createTextOutput('<?xml version="1.0" encoding="UTF-8"?><Response>' + xml + '</Response>').setMimeType(ContentService.MimeType.XML); }
function hookUrl_(action, client, extra) {
  const cfg = smsCfg_(); let url = ScriptApp.getService().getUrl() + '?action=' + action + '&client=' + encodeURIComponent(client.id) + '&k=' + encodeURIComponent(cfg ? cfg.hookKey : '');
  Object.keys(extra || {}).forEach(k => url += '&' + k + '=' + encodeURIComponent(extra[k]));
  return url;
}

function twilioHook_(p) {
  try {
    const cfg = smsCfg_(), client = findClient_(String(p.client || ''));
    if (!cfg || !cfg.hookKey || !safeEq_(String(p.k || ''), cfg.hookKey) || !client || !isOn_(client.active)) return twiml_('');
    if (p.action === 'voice') return missedCall_(client, p);
    if (p.action === 'voice_done') return twiml_('<Hangup/>');
    if (p.action === 'recording') { voicemail_(client, p); return twiml_(''); }
    if (p.action === 'sms_in') { reply_(client, p); return twiml_(''); }
  } catch (err) { console.error(err); }
  return twiml_('');
}

/** A call the owner didn't pick up (his phone forwards unanswered calls here). Text the caller first, then take a voicemail. */
function missedCall_(client, p) {
  const caller = e164_(p.From), owner = e164_(client.ownerCell);
  let texted = false;
  if (caller && caller !== owner && textOn_(client, 'missed')) {
    const cache = CacheService.getScriptCache(), key = 'missed_' + client.id + '_' + caller;
    if (!cache.get(key)) {
      cache.put(key, '1', MISSED_REPEAT_HOURS * 3600);
      texted = sendSms_(client, caller, fillText_(client.missedText || DEFAULT_MISSED, client, {}, siteLink_(client, 'missed')), 'missed').ok;
    } else texted = true;   // already texted them recently
  }
  const say = 'Thanks for calling ' + client.name + '. Sorry we missed you. Please leave your name and what you need after the tone, and we will call you back.' +
    (texted ? ' We also just sent you a text with a link to get a price.' : '');
  return twiml_('<Say voice="Polly.Joanna">' + esc_(say) + '</Say>' +
    '<Record maxLength="120" timeout="5" playBeep="true" trim="trim-silence" action="' + esc_(hookUrl_('voice_done', client)) + '"' +
    ' recordingStatusCallback="' + esc_(hookUrl_('recording', client, { from: caller || String(p.From || '') })) + '" recordingStatusCallbackEvent="completed"/>');
}

/**
 * Voicemail text to the owner: who called and how long, then the recording itself in a second text he can play.
 * Same rules as photos: a temporary Drive copy is open by link only for the send, then closePhotos_ locks it, deletes Twilio's copy and trashes the file.
 */
const VOICEMAIL_TEXT_BYTES = 1000000;   // carriers often refuse bigger attachments; 2 minutes is about half this
function voicemailText_(client, from, len, audio) {
  sendSms_(client, client.ownerCell, 'Voicemail from ' + from + ' (' + len + ')', 'alert');
  let res = { ok: false }, open = null;
  try {
    if (audio && audio.getBytes().length <= VOICEMAIL_TEXT_BYTES) {
      const id = tempFolder_().createFile(audio).getId();
      open = { key: 'photos_vm-' + id, ids: [id], urls: [], trash: true };
      PropertiesService.getScriptProperties().setProperty(open.key, JSON.stringify({ ids: open.ids, t: Date.now(), trash: true }));   // before it is opened
      DriveApp.getFileById(id).setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      const url = 'https://drive.google.com/uc?export=download&id=' + id, t = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
      if (t.getResponseCode() === 200 && /^audio\//i.test(String(t.getHeaders()['Content-Type'] || ''))) { open.urls.push(url); res = sendSms_(client, client.ownerCell, 'Tap to listen', 'voicemail', open.urls); }
    }
  } catch (err) { console.error(err); }
  if (open) photosSent_(open, res.ok ? res.sid : '');
  if (!res.ok) sendSms_(client, client.ownerCell, 'The recording is in your email.', 'alert');
  return res;
}
function tempFolder_() { const n = 'PriceWink temporary', f = DriveApp.getFoldersByName(n); return f.hasNext() ? f.next() : DriveApp.createFolder(n); }

/** Voicemail finished: email it to the owner as an audio file, and text it too if alerts are on. */
function voicemail_(client, p) {
  if (!p.RecordingUrl || Number(p.RecordingDuration || 0) < 2) return;
  const cfg = smsCfg_(), from = prettyPhone_(p.from), secs = Number(p.RecordingDuration || 0), len = Math.floor(secs / 60) + ':' + ('0' + secs % 60).slice(-2);
  let audio = null;
  try {
    const r = UrlFetchApp.fetch(String(p.RecordingUrl) + '.mp3', { muteHttpExceptions: true, headers: { Authorization: 'Basic ' + Utilities.base64Encode(cfg.sid + ':' + cfg.token) } });
    if (r.getResponseCode() === 200) audio = r.getBlob().setName('voicemail-' + String(p.from || '').replace(/\D/g, '').slice(-10) + '.mp3');
  } catch (err) { console.error(err); }
  const tel = String(p.from || '').replace(/[^\d+]/g, '');
  if (client.ownerEmail) {
    const o = { to: ownerMail_(client, p.from), name: 'PriceWink bookings', subject: 'Voicemail from ' + from + ' (' + len + ')',
      htmlBody: '<div style="font-family:system-ui,sans-serif;font-size:15px;color:#121a14"><h2 style="margin:0 0 12px">New voicemail from ' + esc_(from) + '</h2>' +
        '<p>' + (audio ? 'The message is attached. Tap it to listen.' : 'Couldn’t attach the recording. Call them back.') + '</p>' +
        '<p><a href="tel:' + esc_(tel) + '">Call ' + esc_(from) + '</a></p><p style="color:#8a8f86;font-size:12px">Missed call to ' + esc_(client.name) + ' · sent by PriceWink</p></div>' };
    if (audio) o.attachments = [audio];
    sendMail_(o);
  }
  if (textOn_(client, 'alerts') && client.ownerCell) voicemailText_(client, from, len, audio);
}

/** A customer texted the business number (usually replying to one of our texts): pass it on to the owner. */
function reply_(client, p) {
  const body = clean_(p.Body, 1000), from = prettyPhone_(p.From);
  const owner = isOwnerCell_(client, p.From), testing = owner && e164_(client.testTo) === e164_(p.From) && !!aiProfile_(client);
  if (owner && body && aiOwnerCommand_(client, p, body)) return;
  if ((!owner || (testing && !/^done\b/i.test(body))) && aiReply_(client, p, body)) return;   // in test mode your phone plays the customer
  if (!body || /^(stop|stopall|unsubscribe|cancel|end|quit|start|unstop|yes|help|info)$/i.test(body)) return;   // Twilio answers these itself
  if (isOwnerCell_(client, p.From)) { ownerText_(client, p, body); return; }
  if (client.ownerEmail) sendMail_({ to: client.ownerEmail, name: 'PriceWink bookings', subject: 'Text from ' + from,
    htmlBody: '<div style="font-family:system-ui,sans-serif;font-size:15px;color:#121a14"><p><b>' + esc_(from) + '</b> texted ' + esc_(client.name) + ':</p>' +
      '<p style="padding:12px 14px;background:#f3f4f1;border-radius:12px">' + esc_(body) + '</p>' +
      '<p><a href="sms:' + esc_(String(p.From || '').replace(/[^\d+]/g, '')) + '">Text back</a> · <a href="tel:' + esc_(String(p.From || '').replace(/[^\d+]/g, '')) + '">Call</a></p></div>' });
  if (textOn_(client, 'alerts') && client.ownerCell) sendSms_(client, client.ownerCell, 'Text from ' + from + ': ' + body.slice(0, 300), 'alert');
}

/** The owner's own cell. In test mode (TEXT_TEST_TO) your test phone counts too, so you can try owner commands. */
function isOwnerCell_(client, num) {
  const n = e164_(num), cfg = smsCfg_(client);
  return !!n && (n === e164_(client.ownerCell) || !!(cfg && cfg.testTo && n === cfg.testTo));
}

/**
 * The owner texts "done", "done Sarah" or "done 0123" (last 4 of their number) to his business number after a website job:
 * the request is marked Done, and the customer gets the review text REVIEW_DELAY_HOURS later (see reviewTexts_).
 * Any other text from the owner is ignored.
 */
const DONE_LOOKBACK_DAYS = 60;
function ownerText_(client, p, body) {
  const m = /^done\b[\s:,.!-]*(.*)$/i.exec(body.replace(/\s+/g, ' ').trim());
  if (!m || !textOn_(client, 'review')) return;
  const say = msg => sendSms_(client, p.From, msg, 'owner');
  const first = b => String(b.name || '').trim().split(' ')[0] || 'them';
  const label = b => String(b.name || 'No name').trim() + ' (' + last4_(b.phone).slice(1) + ')';
  const key = v => String(v).toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').trim();
  const who = key(m[1]);
  locked_(() => {
    const recent = bookingsFor_(client.id).filter(b => b.status !== 'Canceled' && Date.now() - new Date(b.created).getTime() < DONE_LOOKBACK_DAYS * 86400000);
    const hit = b => /^\d{4,}$/.test(who.replace(/ /g, '')) ? String(b.phone || '').replace(/\D/g, '').endsWith(who.replace(/ /g, '').slice(-10))
      : (' ' + key(b.name)).indexOf(' ' + who) >= 0;
    const open = recent.filter(b => b.status !== 'Done'), found = who ? open.filter(hit) : open;
    if (!found.length) {
      if (who && recent.some(b => b.status === 'Done' && hit(b))) return say('That one\'s already marked done.');
      return say(who ? 'I couldn\'t find an open website request for "' + m[1].trim().slice(0, 40) + '".' + (open.length ? ' Open ones: ' + open.slice(-5).map(label).join(', ') + '.' : '')
        : 'There aren\'t any open website requests right now.');
    }
    if (found.length > 1) return say('Which one? Text "done" and the last 4 of their number: ' + found.slice(-5).map(label).join(', '));
    const b = found[0];
    if (!setStatus_(client, { id: b.id, status: 'Done' }).ok) return say('Something went wrong marking that done. Try again in a minute.');
    if (b.smsOk !== 'Yes') return say('Got it, ' + first(b) + ' is marked done. They didn\'t OK texts, so I won\'t send a review request.');
    const sendHour = Number(Utilities.formatDate(new Date(Date.now() + REVIEW_DELAY_HOURS * 3600000), TZ, 'H'));   // texts go out 9 AM to 8 PM
    say('Got it! I\'ll text ' + first(b) + ' for a review ' + (sendHour >= 9 && sendHour < 20 ? 'in about ' + (REVIEW_DELAY_HOURS < 1 ? Math.round(REVIEW_DELAY_HOURS * 60) + ' minutes.' : REVIEW_DELAY_HOURS + (REVIEW_DELAY_HOURS === 1 ? ' hour.' : ' hours.')) : 'in the morning.'));
  });
}

/* ---------- scheduled texts (every 15 minutes) ---------- */

function runAutoTexts() {
  try { closePhotos_(); } catch (err) { console.error(err); }       // any hour, even with texting off
  if (!smsCfg_()) return;
  try { aiRun_(); } catch (err) { console.error(err); }             // the assistant keeps each client's own hours
  const h = Number(Utilities.formatDate(new Date(), TZ, 'H'));
  if (h < 9 || h >= 20) return;                                     // customers only get texts 9 AM to 8 PM Eastern
  const rows = sheet_().getSheetByName('Clients').getDataRange().getValues(), H = rows[0];
  for (let r = 1; r < rows.length; r++) {
    const c = rowObj_(H, rows[r]); if (!isOn_(c.active)) continue;
    try { if (textOn_(c, 'incomplete')) locked_(() => incompleteTexts_(c)); } catch (err) { console.error(err); }
    try { if (textOn_(c, 'review')) locked_(() => reviewTexts_(c)); } catch (err) { console.error(err); }
  }
}

/** One follow-up text per unfinished quote, for customers who ticked "text me about my quote". */
function incompleteTexts_(client) {
  const sh = tab_('Leads', LEAD_COLS), rows = sh.getDataRange().getValues(), H = rows[0], now = Date.now();
  const col = k => { let i = H.indexOf(k); if (i < 0) { i = H.length; H.push(k); sh.getRange(1, i + 1).setValue(k).setFontWeight('bold'); } return i + 1; };
  let sent = 0;
  for (let r = 1; r < rows.length && sent < 20; r++) {
    const o = rowObj_(H, rows[r]), age = now - new Date(o.updated).getTime();
    if (String(o.client) !== client.id || o.status !== 'Open' || o.smsOk !== 'Yes' || String(o.optOut) === 'Yes' || o.textedAt) continue;
    if (age < ABANDON_MINUTES * 60000 || age > 24 * 3600000) continue;
    let link = String(client.site || '');
    if (link) { const key = randToken_(); sh.getRange(r + 1, col('resumeHash')).setValue(sha_(key)); sh.getRange(r + 1, col('resumeExpires')).setValue(new Date(now + RESUME_DAYS * 86400000)); link = resumeUrl_(client, key); }
    sh.getRange(r + 1, col('textedAt')).setValue(new Date());      // marked first, so a Twilio hiccup never means a second text
    const res = sendSms_(client, o.phone, fillText_(followupText_(client), client, o, link), 'incomplete');
    if (res.error === 'opted_out') sh.getRange(r + 1, col('optOut')).setValue('Yes');
    sent++;
  }
}

/** Review request, REVIEW_DELAY_HOURS after the owner marks a job Done (customers who ticked the box only). */
function reviewTexts_(client) {
  const now = Date.now(), link = reviewUrl_(client) || 'https://www.google.com/search?q=' + encodeURIComponent(client.name + ' reviews');
  bookingsFor_(client.id).forEach(b => {
    if (b.status !== 'Done' || b.smsOk !== 'Yes' || b.reviewTexted || !b.doneAt) return;
    const age = now - new Date(b.doneAt).getTime(); if (age < REVIEW_DELAY_HOURS * 3600000 || age > 3 * 86400000) return;
    const row = bookingRow_(client, b.id); if (!row) return;
    setCells_(row, { reviewTexted: new Date().toISOString() });
    sendSms_(client, b.phone, fillText_(client.reviewText || DEFAULT_REVIEW, client, b, link), 'review');
  });
}

/* ---------- editor helpers ---------- */

const LIVE_EXEC = 'https://script.google.com/macros/s/AKfycbww8DaHkg0HBFO2qj8nyTtBNJ5dvN88JHFE4XZw2IWC4CAggCfk7-50oCYd2MLJjKm1rA/exec';
/**
 * Run once after adding TWILIO_SID and TWILIO_TOKEN in Project Settings > Script properties.
 * Makes the webhook key, then logs the two links to paste into each client's Twilio number
 * ("A call comes in" and "A message comes in"). Texting is still off until you set TEXTING = on.
 */
function textingSetup() {
  const p = PropertiesService.getScriptProperties();
  if (!p.getProperty('TWILIO_HOOK_KEY')) p.setProperty('TWILIO_HOOK_KEY', randToken_());
  if (!p.getProperty('TEXTING')) p.setProperty('TEXTING', 'off');
  ensureSheet_(sheet_(), 'Texts', TEXT_COLS);
  const key = p.getProperty('TWILIO_HOOK_KEY'), base = p.getProperty('LIVE_URL') || LIVE_EXEC; // the live web app (getUrl() gives the editor-only /dev link when run here)
  const rows = sheet_().getSheetByName('Clients').getDataRange().getValues(), H = rows[0], out = [];
  for (let r = 1; r < rows.length; r++) {
    const c = rowObj_(H, rows[r]); if (!isOn_(c.active)) continue;
    const q = '&client=' + encodeURIComponent(c.id) + '&k=' + key;
    out.push(c.name + (c.smsNumber ? ' (' + c.smsNumber + ')' : ' (no smsNumber yet)') + '\n  A call comes in (Webhook, HTTP POST):    ' + base + '?action=voice' + q + '\n  A message comes in (Webhook, HTTP POST): ' + base + '?action=sms_in' + q);
  }
  Logger.log('Texting is ' + (p.getProperty('TEXTING') || 'off') + (p.getProperty('TEXT_TEST_TO') ? ', test mode: every text goes to ' + p.getProperty('TEXT_TEST_TO') : '') + '.\n\n' + out.join('\n\n'));
}

/**
 * Points each active client's Twilio number at this backend (calls and messages), so nothing has to be pasted into Twilio.
 * Run from the editor. Only changes a link that is different, and logs Twilio's own reason if it refuses. Never logs the links.
 */
function connectNumbers() {
  const p = PropertiesService.getScriptProperties(), sid = p.getProperty('TWILIO_SID'), token = p.getProperty('TWILIO_TOKEN'), key = p.getProperty('TWILIO_HOOK_KEY');
  if (!sid || !token || !key) throw new Error('Add TWILIO_SID and TWILIO_TOKEN, then run textingSetup() first.');
  const live = p.getProperty('LIVE_URL') || LIVE_EXEC, api = 'https://api.twilio.com/2010-04-01/Accounts/' + sid + '/IncomingPhoneNumbers';
  const call = (url, o) => { const r = UrlFetchApp.fetch(url, Object.assign({ muteHttpExceptions: true, headers: { Authorization: 'Basic ' + Utilities.base64Encode(sid + ':' + token) } }, o || {})); let j = {}; try { j = JSON.parse(r.getContentText()); } catch (err) {} return { code: r.getResponseCode(), j: j }; };
  const rows = sheet_().getSheetByName('Clients').getDataRange().getValues(), H = rows[0];
  for (let r = 1; r < rows.length; r++) {
    const c = rowObj_(H, rows[r]), num = e164_(c.smsNumber); if (!isOn_(c.active) || !num) continue;
    const found = call(api + '.json?PhoneNumber=' + encodeURIComponent(num)), n = (found.j.incoming_phone_numbers || [])[0];
    if (!n) { Logger.log(c.name + ': number not found in Twilio (' + found.code + (found.j.message ? ', ' + found.j.message : '') + ')'); continue; }
    const link = a => live + '?action=' + a + '&client=' + encodeURIComponent(c.id) + '&k=' + key, set = {};
    if (n.voice_url !== link('voice') || n.voice_method !== 'POST') { set.VoiceUrl = link('voice'); set.VoiceMethod = 'POST'; }
    if (n.sms_url !== link('sms_in') || n.sms_method !== 'POST') { set.SmsUrl = link('sms_in'); set.SmsMethod = 'POST'; }
    if (!Object.keys(set).length) { Logger.log(c.name + ': already connected'); continue; }
    const res = call(api + '/' + n.sid + '.json', { method: 'post', payload: set });
    Logger.log(c.name + ': ' + (res.code < 300 && (!set.VoiceUrl || res.j.voice_url === set.VoiceUrl) ? 'connected (' + Object.keys(set).filter(k => /Url$/.test(k)).join(', ') + ')' : 'Twilio said no (' + res.code + '): ' + (res.j.message || '') + (n.trunk_sid ? ' [number is on a trunk]' : '') + (n.voice_application_sid ? ' [number uses a voice app]' : '')));
  }
}

/** Sends one test text from a client's number. Set the id below, then Run. */
function testText() {
  const c = findClient_('abc-fence'); if (!c) throw new Error('No client with that id.');
  const to = PropertiesService.getScriptProperties().getProperty('TEXT_TEST_TO') || c.ownerCell;
  Logger.log(JSON.stringify(sendSms_(c, to, 'PriceWink test from ' + c.name + '. If you got this, texting works.', 'test')));
}

/* ------------------------------------------------------------------ helpers */

function sheet_() {
  const id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  if (!id) throw new Error('Run setup() first.');
  return SpreadsheetApp.openById(id);
}
function ensureSheet_(ss, name, cols) {
  const sh = ss.getSheetByName(name) || ss.insertSheet(name);
  if (sh.getLastRow() === 0) { sh.appendRow(cols); sh.setFrozenRows(1); sh.getRange(1, 1, 1, cols.length).setFontWeight('bold'); return sh; }
  const H = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0];   // an existing sheet: add any missing columns at the end
  cols.filter(c => H.indexOf(c) < 0).forEach(c => sh.getRange(1, sh.getLastColumn() + 1).setValue(c).setFontWeight('bold'));
  return sh;
}
function findClient_(id) {
  if (!id) return null;
  const rows = sheet_().getSheetByName('Clients').getDataRange().getValues(), H = rows[0];
  for (let r = 1; r < rows.length; r++) if (String(rows[r][0]) === String(id)) { const o = {}; H.forEach((h, i) => o[h] = rows[r][i]); return o; }
  return null;
}
function bookingsFor_(clientId) {
  const rows = sheet_().getSheetByName('Bookings').getDataRange().getValues(), H = rows[0], out = [];
  for (let r = 1; r < rows.length; r++) {
    if (rows[r][H.indexOf('client')] !== clientId) continue;
    const o = {}; H.forEach((h, i) => { o[h] = rows[r][i] instanceof Date ? rows[r][i].toISOString() : rows[r][i]; }); delete o.eventId; out.push(o);
  }
  return out;
}
/** Wall-clock time in TZ (e.g. 9:00 AM Eastern) as a real Date, correct across daylight-saving changes. */
function zoned_(ymd, minutes) {
  const hh = ('0' + Math.floor(minutes / 60)).slice(-2), mm = ('0' + minutes % 60).slice(-2);
  let t = new Date(ymd + 'T' + hh + ':' + mm + ':00Z');
  for (let k = 0; k < 2; k++) {
    const shown = Utilities.formatDate(t, TZ, "yyyy-MM-dd'T'HH:mm"), want = ymd + 'T' + hh + ':' + mm;
    t = new Date(t.getTime() - (new Date(shown + ':00Z').getTime() - new Date(want + ':00Z').getTime()));
  }
  return t;
}
function hm_(s) {
  if (s instanceof Date) return Number(Utilities.formatDate(s, TZ, 'H')) * 60 + Number(Utilities.formatDate(s, TZ, 'm'));   // a cell Sheets turned into a time
  const m = String(s).match(/(\d{1,2}):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : 480; }
function label_(d) { return Utilities.formatDate(d, TZ, "EEE, MMM d 'at' h:mm a"); }
function isOn_(v) { return v === true || String(v).toUpperCase() === 'TRUE' || v === 1; }
function clean_(v, n) { return String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n); }
function fmt_(n) { return Number(n).toLocaleString('en-US'); }
function esc_(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
/** Sends an email from MAIL_FROM when Gmail allows it, otherwise from the Gmail account itself. o: { to, subject, htmlBody?, body?, name?, replyTo? } */
function sendMail_(o) {
  const body = o.body || String(o.htmlBody || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').trim();
  if (MAIL_FROM && typeof GmailApp !== 'undefined' && canSendAs_(MAIL_FROM)) {
    try {
      const opt = { from: MAIL_FROM, name: o.name || 'PriceWink' };
      if (o.htmlBody) opt.htmlBody = o.htmlBody;
      if (o.replyTo) opt.replyTo = o.replyTo;
      if (o.inlineImages) opt.inlineImages = o.inlineImages;
      if (o.attachments) opt.attachments = o.attachments;
      GmailApp.sendEmail(o.to, o.subject || '', body, opt);
      return;
    } catch (err) { console.error('send-as failed, using the Gmail address: ' + err); }
  }
  MailApp.sendEmail(o);
}
function canSendAs_(addr) {
  const cache = CacheService.getScriptCache(), hit = cache.get('sendas_' + addr);
  if (hit) return hit === '1';
  let ok = false;
  try { ok = GmailApp.getAliases().map(a => String(a).toLowerCase()).indexOf(addr.toLowerCase()) >= 0; } catch (err) {}
  cache.put('sendas_' + addr, ok ? '1' : '0', 21600);
  return ok;
}
/** Text a customer typed can't become a spreadsheet formula (e.g. a "name" starting with =). */
function cell_(v) { return typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? "'" + v : v; }
function sha_(s) { return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8).map(b => ('0' + (b & 255).toString(16)).slice(-2)).join(''); }
/** 64 hex characters from two random UUIDs (about 244 random bits). */
function randToken_() { return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''); }
function safeEq_(a, b) { a = String(a); b = String(b); if (a.length !== b.length) return false; let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i); return x === 0; }
function normEmail_(e) { return String(e == null ? '' : e).trim().toLowerCase(); }
function rowObj_(H, row) { const o = {}; H.forEach((h, i) => o[h] = row[i]); return o; }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/** Run once from the editor: grants Gmail send-as access and clears the cached check. */
function authorizeMail() {
  CacheService.getScriptCache().remove('sendas_' + MAIL_FROM);
  console.log('Aliases: ' + GmailApp.getAliases().join(', ') + ' | can send as ' + MAIL_FROM + ': ' + canSendAs_(MAIL_FROM));
}
