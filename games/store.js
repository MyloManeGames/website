// Store page script: media carousel (gamepad/keys/swipe), itch.io buy button, verified-buyer reviews.
(function () {
  var cfg = JSON.parse(document.getElementById('game-config').textContent);
  var $ = function (id) { return document.getElementById(id); };

  // --- media carousel: trailer + screenshots in one row ---
  // Move with the gamepad D-pad or left stick, arrow keys, swipe, the arrow buttons or the thumbnails.
  var stage = $('stage'), track = $('track'), strip = $('strip'), lb = $('lightbox');
  var slides = track ? [].slice.call(track.children) : [];
  var thumbs = strip ? [].slice.call(strip.children) : [];
  var cur = 0;
  function load(i) {
    var img = slides[i] && slides[i].querySelector('img[data-src]');
    if (img) { img.src = img.getAttribute('data-src'); img.removeAttribute('data-src'); }
  }
  function go(i) {
    if (!slides.length) return;
    var n = slides.length;
    i = (i + n) % n;
    var v = slides[cur].querySelector('video');
    if (v && i !== cur) v.pause();
    cur = i;
    load(i); load((i + 1) % n); load((i - 1 + n) % n);
    track.style.transform = 'translateX(' + (-100 * i) + '%)';
    thumbs.forEach(function (t, k) { t.classList.toggle('on', k === i); t.setAttribute('aria-current', k === i); });
    $('count').textContent = (i + 1) + ' / ' + n;
    stage.classList.toggle('on-video', !!slides[i].querySelector('video'));
    var t = thumbs[i];
    if (t) strip.scrollTo({ left: t.offsetLeft - (strip.clientWidth - t.offsetWidth) / 2, behavior: 'smooth' });
    if (lb.classList.contains('on')) showLb();
  }
  function showLb() {
    var img = slides[cur].querySelector('img');
    if (!img) { lb.classList.remove('on'); return; }
    lb.querySelector('img').src = img.src || img.getAttribute('data-src');
    lb.classList.add('on');
  }
  if (slides.length) {
    thumbs.forEach(function (t, k) { t.addEventListener('click', function () { go(k); }); });
    $('prev').addEventListener('click', function () { go(cur - 1); });
    $('next').addEventListener('click', function () { go(cur + 1); });
    $('lb-prev').addEventListener('click', function (e) { e.stopPropagation(); go(cur - 1); });
    $('lb-next').addEventListener('click', function (e) { e.stopPropagation(); go(cur + 1); });
    slides.forEach(function (s) { var img = s.querySelector('img'); if (img) img.addEventListener('click', showLb); });
    lb.addEventListener('click', function () { lb.classList.remove('on'); });

    // keyboard: arrows move (skipped while typing a review), Esc closes the big view
    document.addEventListener('keydown', function (e) {
      var tag = (e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.key === 'ArrowRight') { e.preventDefault(); go(cur + 1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); go(cur - 1); }
      else if (e.key === 'Escape') lb.classList.remove('on');
    });

    // swipe on phones
    var sx = null, sy = null;
    stage.addEventListener('touchstart', function (e) { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
    stage.addEventListener('touchend', function (e) {
      if (sx === null) return;
      var dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
      if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) go(cur + (dx < 0 ? 1 : -1));
      sx = null;
    });

    // gamepad: D-pad / left stick left-right moves, A plays or pauses the trailer or opens a picture, B closes it.
    // Polls only while a pad is connected.
    var held = {}, repeatAt = {}, polling = false;
    function press(name, on, now, fn, repeat) {
      if (on && !held[name]) { fn(); repeatAt[name] = now + 450; }
      else if (on && repeat && now >= repeatAt[name]) { fn(); repeatAt[name] = now + 220; }
      held[name] = on;
    }
    function poll(now) {
      var pads = navigator.getGamepads ? navigator.getGamepads() : [];
      var any = false, L = false, R = false, A = false, B = false;
      for (var k = 0; k < pads.length; k++) {
        var p = pads[k]; if (!p) continue; any = true;
        var bt = function (n) { return p.buttons[n] && p.buttons[n].pressed; };
        var ax = p.axes[0] || 0;
        L = L || bt(14) || ax < -0.6; R = R || bt(15) || ax > 0.6; A = A || bt(0); B = B || bt(1);
      }
      if (!any) { polling = false; stage.classList.remove('pad'); return; }
      press('L', L, now, function () { go(cur - 1); }, true);
      press('R', R, now, function () { go(cur + 1); }, true);
      press('A', A, now, function () {
        var v = slides[cur].querySelector('video');
        if (v) { if (v.paused) v.play(); else v.pause(); } else showLb();
      });
      press('B', B, now, function () { lb.classList.remove('on'); });
      requestAnimationFrame(poll);
    }
    window.addEventListener('gamepadconnected', function () {
      stage.classList.add('pad');
      if (!polling) { polling = true; requestAnimationFrame(poll); }
    });
    go(0);
  }

  // --- buy button ---
  // itch.io's own script opens its checkout in a pop-up on our page.
  // The game must use "Collected by itch.io" payments so itch.io is the merchant of record.
  var buy = $('buy');
  if (cfg.itchUser && cfg.itchGame) {
    var s = document.createElement('script');
    s.src = 'https://static.itch.io/api.js';
    s.onload = function () {
      Itch.attachBuyButton(buy, { user: cfg.itchUser, game: cfg.itchGame, width: 700, height: 520 });
      Itch.getGameData({ user: cfg.itchUser, game: cfg.itchGame, onComplete: function (g) {
        if (g && g.price) $('price').innerHTML = g.price + '<small>USD</small>';
      } });
    };
    document.head.appendChild(s);
  } else {
    $('price').hidden = true;
    buy.textContent = 'Coming soon: get notified';
    buy.addEventListener('click', function () { location.hash = 'join'; });
    $('buy-fine').textContent = 'Not on sale yet. Join the email list and we\'ll tell you the day it launches.';
  }

  // --- reviews ---
  // Reviews live on a small Cloudflare Worker (reviews-worker/). Without it, the section shows a note only.
  var api = cfg.reviewsApi;
  var esc = function (t) { var d = document.createElement('div'); d.textContent = t; return d.innerHTML; };
  var stars = function (n) { return '★★★★★'.slice(0, n) + '☆☆☆☆☆'.slice(0, 5 - n); };

  function render(data) {
    var list = data.reviews || [];
    if (!list.length) { $('rv-list').innerHTML = '<p class="rv-note">No reviews yet. Be the first.</p>'; return; }
    var avg = list.reduce(function (a, r) { return a + r.rating; }, 0) / list.length;
    $('rv-avg').textContent = avg.toFixed(1);
    $('rv-stars').textContent = stars(Math.round(avg));
    $('rv-count').textContent = list.length + (list.length === 1 ? ' review' : ' reviews') + ' from verified buyers';
    $('meta-reviews').innerHTML = '<span class="stars">' + stars(Math.round(avg)) + '</span> (' + list.length + ')';
    $('rv-list').innerHTML = list.map(function (r) {
      return '<div class="review"><span class="stars">' + stars(r.rating) + '</span><br><span class="who">' + esc(r.username) +
        '</span><span class="badge">Verified buyer</span><span class="when">' + new Date(r.created_at).toLocaleDateString() +
        '</span><p>' + esc(r.body) + '</p></div>';
    }).join('');
  }

  if (!api) {
    $('rv-list').innerHTML = '';
    $('rv-avg').hidden = true;
    $('rv-count').textContent = 'Reviews open when the game goes on sale. Only people who bought it can post one.';
    $('rv-form').hidden = true;
    return;
  }

  fetch(api + '/reviews?game=' + encodeURIComponent(cfg.slug)).then(function (r) { return r.json(); }).then(render)
    .catch(function () { $('rv-list').innerHTML = '<p class="rv-note">Reviews could not load right now.</p>'; });

  // "Log in with itch.io" uses OAuth with PKCE: no secret in the page.
  var b64url = function (buf) { return btoa(String.fromCharCode.apply(null, new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  var redirect = location.origin + location.pathname;

  $('rv-login').addEventListener('click', async function () {
    var verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
    var challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    var state = b64url(crypto.getRandomValues(new Uint8Array(12)));
    sessionStorage.setItem('rv_pkce', JSON.stringify({ verifier: verifier, state: state }));
    var cfgRes = await fetch(api + '/config').then(function (r) { return r.json(); });
    location.href = 'https://itch.io/user/oauth?client_id=' + encodeURIComponent(cfgRes.clientId) +
      '&scope=profile%3Ame&response_type=code&redirect_uri=' + encodeURIComponent(redirect) +
      '&code_challenge=' + challenge + '&code_challenge_method=S256&state=' + state;
  });

  var ticket = sessionStorage.getItem('rv_ticket_' + cfg.slug);
  var q = new URLSearchParams(location.search);
  if (q.get('code')) {
    var saved = JSON.parse(sessionStorage.getItem('rv_pkce') || '{}');
    history.replaceState(null, '', redirect + '#reviews');
    if (saved.state !== q.get('state')) { $('rv-status').textContent = 'Login failed. Please try again.'; return; }
    $('rv-status').textContent = 'Checking your purchase…';
    fetch(api + '/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ game: cfg.slug, code: q.get('code'), verifier: saved.verifier, redirect_uri: redirect }) })
      .then(function (r) { return r.json(); }).then(function (res) {
        if (res.ticket) { sessionStorage.setItem('rv_ticket_' + cfg.slug, res.ticket); showForm(res.username); }
        else $('rv-status').textContent = res.error || 'We could not find a purchase on that itch.io account.';
      });
  } else if (ticket) showForm();

  function showForm(name) {
    $('rv-login').hidden = true;
    $('rv-write').hidden = false;
    $('rv-status').textContent = name ? 'Thanks for buying, ' + name + '! Your review shows with a Verified buyer badge.' : 'You can post or update your review.';
  }

  $('rv-write').addEventListener('submit', function (e) {
    e.preventDefault();
    fetch(api + '/reviews', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticket: sessionStorage.getItem('rv_ticket_' + cfg.slug), rating: +$('rv-rating').value, body: $('rv-text').value }) })
      .then(function (r) { return r.json(); }).then(function (res) {
        if (res.ok) { $('rv-status').textContent = 'Posted. Thank you!'; $('rv-write').hidden = true;
          fetch(api + '/reviews?game=' + encodeURIComponent(cfg.slug)).then(function (r) { return r.json(); }).then(render); }
        else $('rv-status').textContent = res.error || 'Could not post. Please try again.';
      });
  });
})();
