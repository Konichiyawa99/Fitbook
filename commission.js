/* Commission channel (trainer + employee): members who want to book a class.
   Also puts the "waiting" count on the Commission link in the side menu.
   Trainer: can accept or reject. Employee (admin): sees every trainer's requests, view only. */
(function () {
  'use strict';
  var link = document.querySelector('.app-nav a[href$="commission.html"]');
  if (!link) return;
  var isTrainer = link.getAttribute('href') === 'trainercommission.html';
  var box = document.querySelector('[data-commission-channel]');
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var rows = [], tab = 'pending', busy = false;

  var badge = document.createElement('span');
  badge.className = 'cms-badge';
  badge.hidden = true;
  link.appendChild(badge);

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function clock(t) {   // '14:00:00' -> '2:00 PM'
    var h = Number(String(t).slice(0, 2));
    return (h % 12 || 12) + String(t).slice(2, 5) + (h >= 12 ? ' PM' : ' AM');
  }
  function dateText(d) {
    var p = String(d).split('-');
    return MONTHS[Number(p[1]) - 1] + ' ' + Number(p[2]) + ', ' + p[0];
  }
  function statusOf(r) {   // a request nobody answered before the class started can no longer be answered
    if (r.status === 'pending' && new Date(r.session_day + 'T' + r.starts + '+08:00') <= new Date()) return 'expired';
    return r.status;
  }

  // auth.js may already be loading supabase-client.js: wait for it instead of loading it twice.
  function client() {
    if (window.GTG_SUPABASE_READY) return window.GTG_SUPABASE_READY;
    return new Promise(function (resolve, reject) {
      var s = document.querySelector('script[src^="supabase-client.js"]');
      if (!s) {
        s = document.createElement('script');
        s.src = 'supabase-client.js';
        document.head.appendChild(s);
      }
      s.addEventListener('load', function () { resolve(window.GTG_SUPABASE_READY); });
      s.addEventListener('error', function () { reject(new Error('Could not connect.')); });
    });
  }

  function card(r) {
    var st = statusOf(r);
    var label = { pending: 'Waiting', confirmed: 'Accepted', rejected: 'Rejected', expired: 'Expired' }[st];
    return '<article class="cms-card">' +
      '<div class="cms-card__info">' +
        '<p class="cms-card__title"><strong>' + esc(r.member_name) + '</strong> wants to book ' +
          (isTrainer ? 'a class with you' : 'a class with <strong>' + esc(r.trainer_name) + '</strong>') + '</p>' +
        '<p>' + esc(dateText(r.session_day)) + ' \u00B7 ' + esc(clock(r.starts)) + '</p>' +
        '<p class="cms-card__sub">' + esc(r.class_name) + ' \u00B7 ' + esc(r.session_type) + ' \u00B7 ' + esc(r.difficulty) + '</p>' +
      '</div>' +
      (isTrainer && st === 'pending'
        ? '<div class="cms-card__actions">' +
            '<button type="button" class="cms-btn" data-decide="confirmed" data-b="' + esc(r.booking_id) + '" data-d="' + esc(r.session_day) + '">Accept</button>' +
            '<button type="button" class="cms-btn cms-btn--reject" data-decide="rejected" data-b="' + esc(r.booking_id) + '" data-d="' + esc(r.session_day) + '">Reject</button>' +
          '</div>'
        : '<span class="cms-chip cms-chip--' + st + '">' + label + '</span>') +
    '</article>';
  }

  function render() {
    var waiting = rows.filter(function (r) { return statusOf(r) === 'pending'; });
    badge.textContent = waiting.length > 99 ? '99+' : waiting.length;
    badge.hidden = !waiting.length;
    badge.setAttribute('aria-label', waiting.length + ' requests waiting');
    if (!box) return;
    var answered = rows.filter(function (r) { return statusOf(r) !== 'pending'; });
    var list = tab === 'pending' ? waiting : answered;
    function tabButton(key, text, n) {
      return '<button type="button" class="cms-tab" data-tab="' + key + '" aria-pressed="' + (tab === key) + '">' + text + ' (' + n + ')</button>';
    }
    box.innerHTML = '<div class="cms-tabs">' + tabButton('pending', 'New requests', waiting.length) + tabButton('answered', 'History', answered.length) + '</div>' +
      (list.length ? list.map(card).join('')
        : '<p class="cms-empty">' + (tab === 'pending' ? 'No new booking requests.' : 'No past requests for upcoming dates.') + '</p>');
  }

  async function load() {
    if (busy) return;
    try {
      var db = await client();
      var res = await db.rpc(isTrainer ? 'trainer_session_requests' : 'staff_session_requests');
      if (res.error) throw res.error;
      rows = res.data || [];
      render();
    } catch (err) {
      badge.hidden = true;
      if (box) box.innerHTML = '<p class="cms-empty cms-empty--error" role="alert">' + esc(err.code === 'PGRST202'
        ? 'Commission is not set up yet. Run ' + (isTrainer ? 'supabase-session-review.sql' : 'supabase-commission.sql') + ' in Supabase.'
        : (err.message || 'Could not load requests.')) + '</p>';
    }
  }

  if (box) box.addEventListener('click', async function (e) {
    var t = e.target.closest('[data-tab]');
    if (t) { tab = t.getAttribute('data-tab'); render(); return; }
    var btn = e.target.closest('[data-decide]');
    if (!btn || busy) return;
    var decision = btn.getAttribute('data-decide');
    if (!window.confirm((decision === 'confirmed' ? 'Accept' : 'Reject') + ' this booking? This cannot be undone.')) return;
    busy = true;
    box.querySelectorAll('.cms-btn').forEach(function (b) { b.disabled = true; });
    try {
      var db = await client();
      var res = await db.rpc('review_package_session', { p_booking: Number(btn.getAttribute('data-b')), p_day: btn.getAttribute('data-d'), p_decision: decision });
      if (res.error) throw res.error;
    } catch (err) {
      window.alert(err.message || 'Could not save your decision.');
    }
    busy = false;
    load();
  });

  load();
  setInterval(function () { if (!document.hidden) load(); }, 30000);
})();
