/*
 * ABC Fence site counts for PriceWink: visits, quote-tool starts, prices shown, and taps on a call button.
 * Counts only. No cookies, no IDs, no personal info. Each count happens at most once per visit (browser tab).
 * Saved to the PriceWink backend's Events tab, so they show in the 30-day stats.
 */
(function () {
  'use strict';
  var ENDPOINT = 'https://script.google.com/macros/s/AKfycbww8DaHkg0HBFO2qj8nyTtBNJ5dvN88JHFE4XZw2IWC4CAggCfk7-50oCYd2MLJjKm1rA/exec';
  var CLIENT = 'abc-fence';
  var NAMES = { sms: 'Text', text: 'Text', fb: 'Facebook', facebook: 'Facebook', ig: 'Instagram', instagram: 'Instagram', email: 'Email',
    gbp: 'Google', google: 'Google', share: 'Shared link', qr: 'QR code', nextdoor: 'Nextdoor', yelp: 'Yelp', flyer: 'Flyer', truck: 'Truck sign' };

  function ss(k, v) { try { if (v === undefined) return sessionStorage.getItem(k); sessionStorage.setItem(k, v); } catch (e) { return null; } }

  // Where this visit came from: ?src= on a shared link, an ad's utm_source, or the site that sent them. First one wins.
  if (!ss('abc_src')) {
    var q = new URLSearchParams(location.search), s = q.get('src') || q.get('utm_source') || '', h = '';
    if (s) s = NAMES[s.toLowerCase()] || s.slice(0, 30);
    else {
      try { h = new URL(document.referrer).hostname; } catch (e) {}
      if (h && h !== location.hostname) s = /facebook|fb\.|messenger/.test(h) ? 'Facebook' : /instagram/.test(h) ? 'Instagram'
        : /google\./.test(h) ? 'Google' : /bing|yahoo|duckduckgo/.test(h) ? 'Search' : /nextdoor/.test(h) ? 'Nextdoor' : /yelp/.test(h) ? 'Yelp' : 'Website';
    }
    ss('abc_src', s || 'Direct');
  }

  function track(ev) {
    if (ss('abc_t_' + ev)) return;   // once per visit
    ss('abc_t_' + ev, '1');
    var body = JSON.stringify({ action: 'track', client: CLIENT, event: ev, source: ss('abc_src') || 'Direct' });
    try {
      if (navigator.sendBeacon && navigator.sendBeacon(ENDPOINT, new Blob([body], { type: 'text/plain;charset=utf-8' }))) return;
    } catch (e) {}
    try { fetch(ENDPOINT, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: body }).catch(function () {}); } catch (e) {}
  }

  track('visit');
  // Any "Call" link on any page: counted before the phone app opens.
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest && e.target.closest('a[href^="tel:"]');
    if (a) track('call');
  }, true);
  // The quote tool on the home page sends these.
  window.addEventListener('pw:start', function () { track('start'); });
  window.addEventListener('pw:quote', function () { track('quote'); });
})();
