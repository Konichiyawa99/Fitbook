/* Trainer: accept or reject the session dates members picked.
   Accepted -> the member can no longer edit or refund it.
   Rejected -> the member must change it or pick a different date. */
(function () {
  var box = document.getElementById('session-requests');
  if (!box) return;
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var busy = false;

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
  async function client() {
    var db = await window.GTG_SUPABASE_READY;
    if (!db) throw new Error('Could not connect.');
    return db;
  }

  function render(rows) {
    var pending = rows.filter(function (r) { return r.status === 'pending'; });
    var decided = rows.filter(function (r) { return r.status !== 'pending'; });
    function item(r) {
      var st = r.status;
      return '<div class="req-item">' +
        '<div class="req-item__top"><strong>' + esc(r.member_name) + '</strong>' +
          (st === 'pending' ? '' : '<span class="ms-chip ms-chip--' + st + '">' + (st === 'confirmed' ? 'Accepted' : 'Rejected') + '</span>') + '</div>' +
        '<div>' + esc(dateText(r.session_day)) + ' \u00B7 ' + esc(clock(r.starts)) + '</div>' +
        '<div>' + esc(r.class_name) + ' \u00B7 ' + esc(r.session_type) + ' \u00B7 ' + esc(r.difficulty) + '</div>' +
        (st === 'pending'
          ? '<div class="req-item__actions">' +
              '<button type="button" class="req-btn" data-decide="confirmed" data-b="' + r.booking_id + '" data-d="' + esc(r.session_day) + '">Accept</button>' +
              '<button type="button" class="req-btn req-btn--reject" data-decide="rejected" data-b="' + r.booking_id + '" data-d="' + esc(r.session_day) + '">Reject</button>' +
            '</div>' : '') +
      '</div>';
    }
    box.innerHTML = '<div class="req-panel"><h3>Session requests</h3>' +
      (pending.length ? pending.map(item).join('') : '<p class="req-empty">No requests waiting for you.</p>') +
      (decided.length ? '<h3 style="margin-top:1rem">Answered</h3>' + decided.map(item).join('') : '') + '</div>';
  }

  async function load() {
    if (busy) return;
    try {
      var db = await client();
      var res = await db.rpc('trainer_session_requests');
      if (res.error) throw res.error;
      render(res.data || []);
    } catch (err) {
      box.innerHTML = '<div class="req-panel"><h3>Session requests</h3><p class="req-error">' +
        esc(err.code === 'PGRST202' ? 'Session requests are not set up yet. Run supabase-session-review.sql.' : (err.message || 'Could not load requests.')) + '</p></div>';
    }
  }

  box.addEventListener('click', async function (e) {
    var btn = e.target.closest('[data-decide]');
    if (!btn || busy) return;
    var decision = btn.getAttribute('data-decide');
    if (!window.confirm((decision === 'confirmed' ? 'Accept' : 'Reject') + ' this session? This cannot be undone.')) return;
    busy = true;
    box.querySelectorAll('.req-btn').forEach(function (b) { b.disabled = true; });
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
