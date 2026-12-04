// mylomanegames.com accounts: sign in (Google or an email code), wishlist hearts, itch.io linking.
// Talks to the site server (Store Draft\site-api). Until MMG_API below is filled in, sign-in shows
// "opening soon" and wishlist hearts are saved on this device only.
var MMG_API = '';   // e.g. 'https://mmg-site-api.<account>.workers.dev' once the server is deployed

(function () {
  var api = MMG_API;
  try { if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && localStorage.getItem('mmg_api')) api = localStorage.getItem('mmg_api'); } catch (e) {}
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} },
  };
  var token = store.get('mmg_token');
  var state = { user: null, wishlist: [], config: null, ready: false };
  var listeners = [];

  function call(path, opts) {
    opts = opts || {};
    var h = { 'Content-Type': 'application/json' };
    if (token) h.Authorization = 'Bearer ' + token;
    return fetch(api + path, { method: opts.method || 'GET', headers: h, body: opts.body ? JSON.stringify(opts.body) : undefined })
      .then(function (r) { return r.json().then(function (d) { d._status = r.status; return d; }); })
      .catch(function () { return { error: "Can't reach the server. Please try again.", _status: 0 }; });
  }
  function emit() { listeners.forEach(function (f) { f(state); }); paintNav(); paintHearts(); }
  function setSession(d) {
    token = d.token; store.set('mmg_token', token);
    state.user = d.user;
    return refresh().then(function () {
      var pending = store.get('mmg_pending_wish');
      if (pending) { store.set('mmg_pending_wish', null); return toggleWish(pending, true); }
    });
  }
  function refresh() {
    if (!api || !token) { state.ready = true; localWishlist(); emit(); return Promise.resolve(); }
    return call('/me').then(function (d) {
      if (d.user) { state.user = d.user; state.wishlist = (d.wishlist || []).map(function (w) { return w.game; }); }
      else if (d._status === 401) { token = null; store.set('mmg_token', null); state.user = null; localWishlist(); }
      state.ready = true; emit();
    });
  }
  function localWishlist() { try { state.wishlist = JSON.parse(store.get('mmg_wishlist_local') || '[]'); } catch (e) { state.wishlist = []; } }

  // ---------- wishlist ----------
  function toggleWish(slug, forceOn) {
    var on = state.wishlist.indexOf(slug) >= 0;
    var want = forceOn === true ? true : !on;
    if (!api) {   // no server yet: remember on this device
      state.wishlist = state.wishlist.filter(function (s) { return s !== slug; });
      if (want) state.wishlist.unshift(slug);
      store.set('mmg_wishlist_local', JSON.stringify(state.wishlist));
      emit(); if (want) toast('Saved to your wishlist on this device.');
      return Promise.resolve();
    }
    if (!state.user) { store.set('mmg_pending_wish', slug); openAuth('Sign in to save games to your wishlist. We\'ll email you once when they come out.'); return Promise.resolve(); }
    var req = want ? call('/wishlist', { method: 'POST', body: { game: slug, notify: true } }) : call('/wishlist?game=' + encodeURIComponent(slug), { method: 'DELETE' });
    return req.then(function (d) {
      if (d.error) { toast(d.error); return; }
      state.wishlist = state.wishlist.filter(function (s) { return s !== slug; });
      if (want) state.wishlist.unshift(slug);
      emit(); toast(want ? 'Wishlisted! We\'ll email you the day it comes out.' : 'Removed from your wishlist.');
    });
  }
  function paintHearts() {
    document.querySelectorAll('[data-wishlist]').forEach(function (b) {
      var on = state.wishlist.indexOf(b.getAttribute('data-wishlist')) >= 0;
      b.classList.toggle('wished', on);
      b.setAttribute('aria-pressed', on);
      var label = b.querySelector('.wl-label');
      if (label) label.textContent = on ? (b.getAttribute('data-on') || 'On your wishlist') : (b.getAttribute('data-off') || 'Wishlist');
    });
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-wishlist]');
    if (b) { e.preventDefault(); toggleWish(b.getAttribute('data-wishlist')); }
  });

  // ---------- nav ----------
  function paintNav() {
    var nav = document.querySelector('.nav nav');
    if (!nav) return;
    var a = document.getElementById('nav-account');
    if (!a) { a = document.createElement('a'); a.id = 'nav-account'; a.className = 'acct'; nav.appendChild(a); }
    if (state.user) { a.href = '/account.html'; a.textContent = 'My games'; a.onclick = null; }
    else if (!api && state.wishlist.length) { a.href = '/account.html'; a.textContent = 'Wishlist (' + state.wishlist.length + ')'; a.onclick = null; }
    else { a.href = '#'; a.textContent = 'Sign in'; a.onclick = function (e) { e.preventDefault(); openAuth(); }; }
  }

  // ---------- sign-in window ----------
  var modal;
  function el(html) { var d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstChild; }
  function buildModal() {
    modal = el(
      '<div class="auth-wrap" id="auth" role="dialog" aria-modal="true" aria-labelledby="auth-title" hidden>' +
      '<div class="auth-box">' +
      '<button class="auth-x" aria-label="Close">&times;</button>' +
      '<h2 id="auth-title">Sign in</h2>' +
      '<p class="auth-why" id="auth-why">Keep a wishlist, get an email when games come out, and review the games you own.</p>' +
      '<div id="auth-live">' +
      '<div id="g-btn" class="g-btn"></div>' +
      '<div class="auth-or" id="auth-or"><span>or use your email</span></div>' +
      '<form id="auth-email"><input type="email" id="auth-addr" placeholder="you@example.com" autocomplete="email" required><button class="btn primary" type="submit">Email me a code</button></form>' +
      '<form id="auth-code" hidden><p class="auth-note" id="auth-sent"></p><input id="auth-digits" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="6-digit code" required><button class="btn primary" type="submit">Sign in</button><button type="button" class="linkish" id="auth-back">Use a different email</button></form>' +
      '</div>' +
      '<p class="auth-soon" id="auth-soon" hidden>Accounts are opening soon. Your wishlist hearts are saved on this device until then, and the email list below tells you when games launch.</p>' +
      '<p class="auth-msg" id="auth-msg" role="alert"></p>' +
      '<p class="auth-fine">No password needed. We use your email only to sign you in and for the game emails you ask for. New here? This creates your account.</p>' +
      '</div></div>');
    document.body.appendChild(modal);
    var $ = function (id) { return document.getElementById(id); };
    modal.querySelector('.auth-x').onclick = closeAuth;
    modal.addEventListener('click', function (e) { if (e.target === modal) closeAuth(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !modal.hidden) closeAuth(); });
    var email = '';
    $('auth-email').onsubmit = function (e) {
      e.preventDefault(); msg('');
      email = $('auth-addr').value.trim();
      var btn = this.querySelector('button'); btn.disabled = true;
      call('/auth/email/start', { method: 'POST', body: { email: email } }).then(function (d) {
        btn.disabled = false;
        if (d.error) return msg(d.error);
        $('auth-email').hidden = true; $('auth-code').hidden = false;
        $('auth-sent').textContent = 'We sent a 6-digit code to ' + email + '. It works for 10 minutes.' + (d.devCode ? ' (test code: ' + d.devCode + ')' : '');
        $('auth-digits').value = ''; $('auth-digits').focus();
      });
    };
    $('auth-code').onsubmit = function (e) {
      e.preventDefault(); msg('');
      var btn = this.querySelector('button'); btn.disabled = true;
      call('/auth/email/verify', { method: 'POST', body: { email: email, code: $('auth-digits').value } }).then(function (d) {
        btn.disabled = false;
        if (d.error) return msg(d.error);
        done(d);
      });
    };
    $('auth-back').onclick = function () { $('auth-code').hidden = true; $('auth-email').hidden = false; msg(''); };
  }
  function msg(t) { document.getElementById('auth-msg').textContent = t; }
  function done(d) { setSession(d).then(function () { closeAuth(); toast('Signed in as ' + (d.user.name || d.user.email) + '.'); }); }
  var lastFocus;
  function openAuth(why) {
    if (!modal) buildModal();
    lastFocus = document.activeElement;
    document.getElementById('auth-why').textContent = why || 'Keep a wishlist, get an email when games come out, and review the games you own.';
    document.getElementById('auth-live').hidden = !api;
    document.getElementById('auth-soon').hidden = !!api;
    document.getElementById('auth-email').hidden = false; document.getElementById('auth-code').hidden = true; msg('');
    modal.hidden = false;
    document.body.classList.add('auth-open');
    if (api) loadGoogle();
    setTimeout(function () { var f = modal.querySelector(api ? '#auth-addr' : '.auth-x'); if (f) f.focus(); }, 30);
  }
  function closeAuth() { if (!modal) return; modal.hidden = true; document.body.classList.remove('auth-open'); store.set('mmg_pending_wish', null); if (lastFocus) lastFocus.focus(); }

  function getConfig() {
    if (state.config) return Promise.resolve(state.config);
    return call('/config').then(function (c) { state.config = c; return c; });
  }
  function loadGoogle() {
    getConfig().then(function (c) {
      var box = document.getElementById('g-btn');
      document.getElementById('auth-or').hidden = !c.googleClientId;
      box.hidden = !c.googleClientId;
      if (!c.googleClientId || box.dataset.done) return;
      var s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
      s.onload = function () {
        google.accounts.id.initialize({ client_id: c.googleClientId, callback: function (r) {
          call('/auth/google', { method: 'POST', body: { credential: r.credential } }).then(function (d) { if (d.error) msg(d.error); else done(d); });
        } });
        google.accounts.id.renderButton(box, { theme: 'filled_black', size: 'large', shape: 'pill', text: 'continue_with', width: 300 });
        box.dataset.done = '1';
      };
      document.head.appendChild(s);
    });
  }

  // ---------- itch.io link (so purchases made with another email count for reviews) ----------
  var b64url = function (buf) { return btoa(String.fromCharCode.apply(null, new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  function linkItch() {
    getConfig().then(function (c) {
      if (!c.itchClientId) return toast('itch.io linking opens when the store does.');
      var verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
      crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)).then(function (h) {
        var st = b64url(crypto.getRandomValues(new Uint8Array(12)));
        var back = location.origin + location.pathname;
        sessionStorage.setItem('mmg_itch', JSON.stringify({ verifier: verifier, state: st, back: back }));
        location.href = 'https://itch.io/user/oauth?client_id=' + encodeURIComponent(c.itchClientId) + '&scope=profile%3Ame&response_type=code' +
          '&redirect_uri=' + encodeURIComponent(back) + '&code_challenge=' + b64url(h) + '&code_challenge_method=S256&state=' + st;
      });
    });
  }
  function finishItch() {
    var q = new URLSearchParams(location.search);
    if (!q.get('code') || !q.get('state')) return Promise.resolve();
    var saved = {}; try { saved = JSON.parse(sessionStorage.getItem('mmg_itch') || '{}'); } catch (e) {}
    history.replaceState(null, '', location.pathname + location.hash);
    if (saved.state !== q.get('state')) return Promise.resolve();
    return call('/auth/itch', { method: 'POST', body: { code: q.get('code'), verifier: saved.verifier, redirect_uri: saved.back } }).then(function (d) {
      if (d.error) return toast(d.error);
      if (d.token) return setSession(d).then(function () { toast('Signed in with itch.io.'); });
      state.user = d.user; emit(); toast('itch.io account linked.');
    });
  }

  // ---------- toast ----------
  var toastEl, toastT;
  function toast(t) {
    if (!toastEl) { toastEl = el('<div class="toast" role="status" aria-live="polite"></div>'); document.body.appendChild(toastEl); }
    toastEl.textContent = t; toastEl.classList.add('on');
    clearTimeout(toastT); toastT = setTimeout(function () { toastEl.classList.remove('on'); }, 3600);
  }

  window.MMG = {
    api: api, state: state, call: call, openAuth: openAuth, toggleWish: toggleWish, linkItch: linkItch, toast: toast, refresh: refresh,
    onChange: function (f) { listeners.push(f); if (state.ready) f(state); },
    signOut: function () { return call('/logout', { method: 'POST' }).then(function () { token = null; store.set('mmg_token', null); state.user = null; localWishlist(); emit(); }); },
    deleteAccount: function () { return call('/me', { method: 'DELETE' }).then(function (d) { if (d.ok) { token = null; store.set('mmg_token', null); state.user = null; state.wishlist = []; emit(); } return d; }); },
    rename: function (n) { return call('/me', { method: 'POST', body: { name: n } }).then(function (d) { if (d.user) { state.user = d.user; emit(); } return d; }); },
  };
  var start = function () { paintNav(); finishItch().then(refresh); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
