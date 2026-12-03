// Store page script: screenshot lightbox, itch.io buy button, verified-buyer reviews.
(function () {
  var cfg = JSON.parse(document.getElementById('game-config').textContent);
  var $ = function (id) { return document.getElementById(id); };

  // --- lightbox ---
  var lb = $('lightbox');
  document.querySelectorAll('.thumbs img').forEach(function (img) {
    img.addEventListener('click', function () { lb.querySelector('img').src = img.src; lb.classList.add('on'); });
  });
  lb.addEventListener('click', function () { lb.classList.remove('on'); });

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
