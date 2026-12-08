/*
 * Hodsden's site counts for PriceWink: visits, quote-tool starts, requests sent, and taps on call or text.
 * Counts only. No cookies, no IDs, no personal info. Each count happens at most once per visit (browser tab).
 */
(function () {
  'use strict';
  var ENDPOINT = 'https://script.google.com/macros/s/AKfycbww8DaHkg0HBFO2qj8nyTtBNJ5dvN88JHFE4XZw2IWC4CAggCfk7-50oCYd2MLJjKm1rA/exec';
  var CLIENT = 'hodsden';
  var NAMES = { sms: 'Text', text: 'Text', fb: 'Facebook', facebook: 'Facebook', ig: 'Instagram', instagram: 'Instagram', email: 'Email',
    gbp: 'Google', google: 'Google', share: 'Shared link', qr: 'QR code', nextdoor: 'Nextdoor', yelp: 'Yelp', flyer: 'Flyer', truck: 'Truck sign' };
  function ss(k, v) { try { if (v === undefined) return sessionStorage.getItem(k); sessionStorage.setItem(k, v); } catch (e) { return null; } }
  if (!ss('hjr_src')) {
    var q = new URLSearchParams(location.search), s = q.get('src') || q.get('utm_source') || '', h = '';
    if (s) s = NAMES[s.toLowerCase()] || s.slice(0, 30);
    else {
      try { h = new URL(document.referrer).hostname; } catch (e) {}
      if (h && h !== location.hostname) s = /facebook|fb\.|messenger/.test(h) ? 'Facebook' : /instagram/.test(h) ? 'Instagram'
        : /google\./.test(h) ? 'Google' : /bing|yahoo|duckduckgo/.test(h) ? 'Search' : /nextdoor/.test(h) ? 'Nextdoor' : /yelp/.test(h) ? 'Yelp' : 'Website';
    }
    ss('hjr_src', s || 'Direct');
  }
  function track(ev) {
    if (ss('hjr_t_' + ev)) return;
    ss('hjr_t_' + ev, '1');
    var body = JSON.stringify({ action: 'track', client: CLIENT, event: ev, source: ss('hjr_src') || 'Direct' });
    try { if (navigator.sendBeacon && navigator.sendBeacon(ENDPOINT, new Blob([body], { type: 'text/plain;charset=utf-8' }))) return; } catch (e) {}
    try { fetch(ENDPOINT, { method: 'POST', mode: 'no-cors', keepalive: true, headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: body }); } catch (e) {}
  }
  track('visit');
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href^="tel:"],a[href^="sms:"],#svcPick .opt');
    if (!a) return;
    var h = a.getAttribute('href') || '';
    track(h.indexOf('tel:') === 0 ? 'call' : h.indexOf('sms:') === 0 ? 'contact' : 'start');
  }, true);
})();
