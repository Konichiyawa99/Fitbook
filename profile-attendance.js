/* GTG Fitness - personal Check in and out Log for a staff profile (owner and admin pages).
   Shown under the profile form + availability calendar on:
     ownertrainerprofile.html / admintrainerprofile.html   (admintrainerprofile.js)
     owneremployeeprofile.html                              (owneremployeeprofile.js)
   Reads ONLY that person's rows from tbl_employeeattendance (by employeeid). Nothing is hard-coded
   and nothing is stored in localStorage. Uses the same look as the Attendance page
   (attendance-channel.css: .ac-card, .ac-table, .ac-pill).
   Usage:  GTGProfileAttendance.mount(containerEl, { employeeId: 12 }) */
(function () {
  'use strict';

  var TZ = 'Asia/Manila';
  var REFRESH_MS = 60000;
  var RANGES = [
    ['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['all', 'All time']
  ];
  var STATUSES = [['all', 'All Statuses'], ['in', 'In gym'], ['left', 'Left'], ['other', 'Other']];

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }
  function option(sel, label, value) {
    var o = el('option', null, label); o.value = value; sel.appendChild(o);
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }

  // yyyy-mm-dd for a Date, in Philippine time
  function manilaKey(d) {
    var p = {};
    new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(d).forEach(function (x) { p[x.type] = x.value; });
    return p.year + '-' + p.month + '-' + p.day;
  }
  function shiftKey(key, days) {
    var p = key.split('-');
    var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + days));
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  }
  function rangeStart(range) {
    var today = manilaKey(new Date());
    if (range === 'today') return today;
    if (range === 'week') {
      var p = today.split('-');
      var dow = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay();
      return shiftKey(today, -dow);                    // week starts on Sunday
    }
    if (range === 'month') return today.slice(0, 8) + '01';
    return null;
  }
  function fmtTime(t) {
    if (!t) return '\u2014';
    var p = String(t).split(':'), hr = +p[0];
    return (((hr + 11) % 12) + 1) + ':' + p[1] + ' ' + (hr < 12 ? 'AM' : 'PM');
  }
  function fmtDate(key) {
    if (!key) return '\u2014';
    var p = String(key).slice(0, 10).split('-');
    return new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
  }
  function minutes(t) { var p = String(t).split(':'); return (+p[0]) * 60 + (+p[1]); }
  function hours(a, b) {
    if (!a || !b) return '\u2014';
    var m = minutes(b) - minutes(a);
    if (m < 0) m += 24 * 60;                           // shift that passed midnight
    return Math.floor(m / 60) + 'h ' + pad(m % 60) + 'm';
  }
  function kindOf(r, today) {
    if (r.timein && !r.timeout && String(r.attendancedate).slice(0, 10) === today) return 'in';
    if (r.timeout) return 'left';
    return 'other';
  }

  function client() {
    var ready = window.GTG_AUTH_READY
      ? Promise.resolve(window.GTG_AUTH_READY).then(function (a) { return a && a.client ? a.client : window.GTG_SUPABASE_READY; })
      : window.GTG_SUPABASE_READY;
    if (!ready) return Promise.reject(new Error('The Supabase client is not loaded on this page.'));
    return Promise.resolve(ready);
  }

  function mount(container, opts) {
    var employeeId = opts && opts.employeeId;
    if (!container || !employeeId) return null;

    var card = el('section', 'card ac-card');
    card.style.marginTop = '1.5rem';
    card.setAttribute('aria-labelledby', 'pa-title');
    var head = el('div', 'ac-head');
    var title = el('h2', 'ac-title', "Today's Check in and out Log");
    title.id = 'pa-title';
    var filters = el('div', 'ac-filters');
    var rangeSel = el('select', 'select-native'); rangeSel.setAttribute('aria-label', 'Date range');
    RANGES.forEach(function (r) { option(rangeSel, r[1], r[0]); });
    var statusSel = el('select', 'select-native'); statusSel.setAttribute('aria-label', 'Status');
    STATUSES.forEach(function (s) { option(statusSel, s[1], s[0]); });
    filters.appendChild(rangeSel); filters.appendChild(statusSel);
    head.appendChild(title); head.appendChild(filters);

    var scroll = el('div', 'ac-scroll');
    var table = el('table', 'ac-table');
    var thead = el('thead'), htr = el('tr');
    ['#', 'Date', 'Time-in', 'Time-out', 'Hours', 'Status'].forEach(function (c) {
      var th = el('th', null, c); th.scope = 'col'; htr.appendChild(th);
    });
    thead.appendChild(htr); table.appendChild(thead);
    var tbody = el('tbody'); table.appendChild(tbody);
    scroll.appendChild(table);
    // same as the Attendance page: the blue header always shows, the message sits under it
    var empty = el('p', 'ac-empty', 'Loading attendance\u2026');
    scroll.appendChild(empty);

    card.appendChild(head); card.appendChild(scroll);
    container.appendChild(card);

    var rows = [];
    var busy = false;

    function draw() {
      var range = rangeSel.value, want = statusSel.value, today = manilaKey(new Date());
      title.textContent = range === 'today' ? "Today's Check in and out Log"
        : range === 'week' ? "This Week's Check in and out Log"
        : range === 'month' ? "This Month's Check in and out Log" : 'Check in and out Log';
      var shown = rows.filter(function (r) { return want === 'all' || kindOf(r, today) === want; });
      tbody.textContent = '';
      shown.forEach(function (r, i) {
        var tr = el('tr');
        tr.appendChild(el('td', null, String(shown.length - i)));
        tr.appendChild(el('td', null, fmtDate(r.attendancedate)));
        tr.appendChild(el('td', null, fmtTime(r.timein)));
        tr.appendChild(el('td', null, fmtTime(r.timeout)));
        tr.appendChild(el('td', null, hours(r.timein, r.timeout)));
        var st = el('td'), k = kindOf(r, today);
        st.appendChild(el('span', 'ac-pill ' + (k === 'in' ? 'ac-pill--in' : 'ac-pill--left'),
          k === 'in' ? 'In gym' : k === 'left' ? 'Left' : (r.status || 'No time-out')));
        tr.appendChild(st);
        tbody.appendChild(tr);
      });
      empty.hidden = !!shown.length;
      if (!shown.length) empty.textContent = 'No attendance recorded for this period.';
    }

    function load() {
      if (busy) return Promise.resolve();
      busy = true;
      return client().then(function (c) {
        var q = c.from('tbl_employeeattendance')
          .select('employeeattendanceid,attendancedate,timein,timeout,status')
          .eq('employeeid', employeeId)
          .order('attendancedate', { ascending: false })
          .order('timein', { ascending: false })
          .limit(500);
        var from = rangeStart(rangeSel.value);
        if (from) q = q.gte('attendancedate', from);
        return q;
      }).then(function (res) {
        if (res.error) throw res.error;
        rows = res.data || [];
        draw();
      }).catch(function (err) {
        console.error('Could not load the attendance log:', err);
        rows = []; tbody.textContent = ''; empty.hidden = false;
        empty.textContent = 'The attendance log could not be loaded right now.';
      }).then(function () { busy = false; });
    }

    rangeSel.addEventListener('change', load);
    statusSel.addEventListener('change', draw);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) load(); });
    var timer = setInterval(load, REFRESH_MS);
    window.addEventListener('beforeunload', function () { clearInterval(timer); });
    load();
    return { reload: load };
  }

  window.GTGProfileAttendance = { mount: mount };
})();
