/* My Schedule: the member's booked sessions and the trainer's decision on each one.
   Same calendar as the booking page. Tap a marked date to see the session and its status. */
(function () {
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var STATUS = {
    pending:   { chip: 'Waiting for trainer',  note: 'Your trainer has not answered yet. You can still edit or cancel this session until they confirm it.' },
    confirmed: { chip: 'Confirmed by trainer', note: 'Your trainer accepted this session. It can no longer be edited or refunded.' },
    rejected:  { chip: 'Rejected by trainer',  note: 'Your trainer could not take this session. You cannot cancel it, but you can change it or pick a different date.' }
  };
  var Pay = window.GTG_PAYMENTS;
  var now = new Date();
  var year = now.getFullYear();
  var monthSelect = document.getElementById('sched-month');
  var grid = document.getElementById('sched-grid');
  var aside = document.getElementById('sched-aside');
  var selected = null;     // { month, day }
  var byDay = {};          // 'YYYY-MM-DD' -> [{ enr, s }]
  var lastSnapshot;

  document.getElementById('sched-year').textContent = year;
  // Back goes to the booking calendar the member came from
  var payId = new URLSearchParams(location.search).get('pay');
  if (payId) document.getElementById('ms-back').href = 'booking.html?pay=' + encodeURIComponent(payId);

  monthSelect.innerHTML = MONTHS.map(function (m, i) {
    return '<option value="' + i + '"' + (i === now.getMonth() ? ' selected' : '') + '>' + m + '</option>';
  }).join('');

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function iso(month, day) { return year + '-' + String(month + 1).padStart(2, '0') + '-' + String(day).padStart(2, '0'); }
  function statusOf(s) { return STATUS[s.status] ? s.status : 'pending'; }

  function collect() {
    byDay = {};
    Pay.list().forEach(function (p) {
      if (!p.enrollment || p.status === 'rejected') return;   // owner rejected the payment: sessions are not active
      var booked = p.enrollment.booked;
      Object.keys(booked).forEach(function (key) {
        (byDay[key] = byDay[key] || []).push({ enr: p.enrollment, s: booked[key] });
      });
    });
  }
  // one colour per date: rejected wins (needs action), then pending, then confirmed
  function dayStatus(list) {
    var st = list.map(function (x) { return statusOf(x.s); });
    return st.indexOf('rejected') !== -1 ? 'rejected' : st.indexOf('pending') !== -1 ? 'pending' : 'confirmed';
  }

  function renderGrid() {
    var month = parseInt(monthSelect.value, 10);
    grid.querySelectorAll('.big-calendar__cell').forEach(function (c) { c.remove(); });
    var first = new Date(year, month, 1).getDay();
    var total = new Date(year, month + 1, 0).getDate();
    var i;
    function blank() {
      var b = document.createElement('span');
      b.className = 'big-calendar__cell big-calendar__cell--blank';
      grid.appendChild(b);
    }
    for (i = 0; i < first; i++) blank();
    for (var day = 1; day <= total; day++) {
      (function (day) {
        var key = iso(month, day);
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'big-calendar__cell';
        btn.textContent = day;
        if (day === now.getDate() && month === now.getMonth()) btn.classList.add('is-today');
        if (selected && selected.month === month && selected.day === day) btn.classList.add('is-selected');
        if (byDay[key]) btn.classList.add('has-booking', 'has-booking--' + dayStatus(byDay[key]));
        btn.addEventListener('click', function () {
          selected = { month: month, day: day };
          renderGrid();
          renderAside();
        });
        grid.appendChild(btn);
      })(day);
    }
    var trailing = (7 - ((first + total) % 7)) % 7;
    for (i = 0; i < trailing; i++) blank();
  }

  function row(label, value) {
    return '<li><span class="sched-details__label">' + label + '</span><span class="sched-details__value">' + esc(value) + '</span></li>';
  }

  function renderAside() {
    if (!selected) {
      aside.innerHTML = '<p class="sched-empty">Select a Date</p>';
      return;
    }
    var key = iso(selected.month, selected.day);
    var title = MONTHS[selected.month] + ' ' + selected.day + ', ' + year;
    var list = byDay[key];
    if (!list) {
      aside.innerHTML = '<h2 class="sched-date-title">' + title + '</h2><p class="sched-times-note sched-times-note--center">No session booked on this date.</p>';
      return;
    }
    aside.innerHTML = '<h2 class="sched-date-title">' + title + '</h2>' + list.map(function (x) {
      var st = statusOf(x.s);
      var cls = x.enr.className + (x.enr.variantLabel ? ' \u00B7 ' + x.enr.variantLabel : '');
      var link = '';
      if (st !== 'confirmed') {
        var href = 'booking.html?pay=' + encodeURIComponent(x.enr.paymentId) + '&date=' + encodeURIComponent(key);
        link = '<a class="sched-apply" href="' + href + '">' + (st === 'rejected' ? 'Pick a different date' : 'Edit or cancel') + '</a>';
      }
      return '<div class="ms-card">' +
        '<div class="ms-card__head"><strong>' + esc(cls) + '</strong><span class="ms-chip ms-chip--' + st + '">' + STATUS[st].chip + '</span></div>' +
        '<ul class="sched-details">' +
          row('Time:', x.s.time) + row('Session:', x.s.type) + row('Class Difficulty:', x.s.level) + row('Trainer:', x.s.trainer) +
        '</ul>' +
        '<p class="ms-note">' + STATUS[st].note + '</p>' + link +
      '</div>';
    }).join('');
  }

  async function refresh() {
    await Pay.refresh(false);
    var snapshot = JSON.stringify(Pay.list().map(function (p) { return [p.status, p.enrollment]; }));
    if (snapshot === lastSnapshot) return;
    lastSnapshot = snapshot;
    collect();
    renderGrid();
    renderAside();
  }

  monthSelect.addEventListener('change', function () { selected = null; renderGrid(); renderAside(); });
  renderGrid();
  renderAside();
  Pay.watch(refresh, function (err) {
    lastSnapshot = undefined;
    byDay = {};
    renderGrid();
    aside.textContent = err.message || 'Could not load your schedule.';
  });
})();
