/* GTG Fitness - Member attendance log.
 * Fills the "Attendance Log" table on the member dashboard and marks the attended days on the
 * "Attended Classes" calendar.
 *
 * Every check-in is ONE small record: { id, date: 'YYYY-MM-DD', cls, timeIn: 'HH:MM', timeOut: 'HH:MM' | null }.
 * Call  GTG_ATTENDANCE.log({ cls: 'Yoga' })            when the member checks in
 *       GTG_ATTENDANCE.checkOut()                      when they leave (closes today's open record)
 * Records are kept in this browser's localStorage ("gtg_attendance_v2") until the backend is ready.
 */
(function () {
  'use strict';

  var KEY = 'gtg_attendance_v2';   // v2: the old demo rows (v1) are no longer shown
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function isoOf(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function hhmm(d) { return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function uid() { return 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  /* ---------- storage ---------- */
  function read() {
    try {
      var s = JSON.parse(localStorage.getItem(KEY));
      if (Array.isArray(s)) return s;
    } catch (e) { /* fall through */ }
    return null;
  }
  function write(rows) {
    try { localStorage.setItem(KEY, JSON.stringify(rows)); } catch (e) { /* storage blocked */ }
  }

  function all() {
    return read() || [];     // empty until check-ins are saved (database / GTG_ATTENDANCE.log)
  }

  function log(entry) {
    var now = new Date(), rows = all();
    var rec = { id: uid(), date: isoOf(now), cls: entry.cls, timeIn: entry.timeIn || hhmm(now), timeOut: null };
    rows.push(rec);
    write(rows);
    renderAll();
    // also post it to the shared attendance channel (trainer / admin / owner see it there)
    if (window.GTG_ATTENDANCE_CHANNEL) window.GTG_ATTENDANCE_CHANNEL.checkIn({ actor: 'member', cls: rec.cls, timeIn: rec.timeIn });
    return rec;
  }
  function checkOut() {
    var rows = all(), today = isoOf(new Date());
    for (var i = rows.length - 1; i >= 0; i--) {
      if (rows[i].date === today && !rows[i].timeOut) { rows[i].timeOut = hhmm(new Date()); break; }
    }
    write(rows);
    renderAll();
    if (window.GTG_ATTENDANCE_CHANNEL) window.GTG_ATTENDANCE_CHANNEL.checkOut({ actor: 'member' });
  }

  window.GTG_ATTENDANCE = { list: all, log: log, checkOut: checkOut };

  /* ---------- table ---------- */
  var body = document.getElementById('att-body');
  var monthSel = document.getElementById('att-month');
  var classSel = document.getElementById('att-class');
  var emptyEl = document.getElementById('att-empty');
  var countEl = document.getElementById('att-count');

  function time12(t) {
    if (!t) return '—';
    var p = t.split(':'), h = parseInt(p[0], 10);
    return (h % 12 || 12) + ':' + p[1] + ' ' + (h < 12 ? 'AM' : 'PM');
  }
  function dateLabel(iso) {
    var p = iso.split('-');
    return MONTHS[parseInt(p[1], 10) - 1].slice(0, 3) + ' ' + parseInt(p[2], 10) + ', ' + p[0];
  }
  function td(tr, text) { var c = document.createElement('td'); c.textContent = text; tr.appendChild(c); return c; }

  function fillFilters() {
    if (!monthSel || !classSel) return;
    var rows = all(), keepM = monthSel.value || 'all', keepC = classSel.value || 'all';
    var months = {}, classes = {};
    rows.forEach(function (r) { months[r.date.slice(0, 7)] = true; classes[r.cls] = true; });

    monthSel.textContent = '';
    monthSel.appendChild(new Option('All months', 'all'));
    Object.keys(months).sort().reverse().forEach(function (ym) {
      var p = ym.split('-');
      monthSel.appendChild(new Option(MONTHS[parseInt(p[1], 10) - 1] + ' ' + p[0], ym));
    });
    classSel.textContent = '';
    classSel.appendChild(new Option('All classes', 'all'));
    Object.keys(classes).sort().forEach(function (c) { classSel.appendChild(new Option(c, c)); });

    monthSel.value = months[keepM] || keepM === 'all' ? keepM : 'all';
    classSel.value = classes[keepC] || keepC === 'all' ? keepC : 'all';
  }

  function renderTable() {
    if (!body) return;
    var m = monthSel ? monthSel.value : 'all', c = classSel ? classSel.value : 'all';
    var rows = all().slice().sort(function (a, b) {
      return (b.date + b.timeIn).localeCompare(a.date + a.timeIn);     // newest first
    }).filter(function (r) {
      return (m === 'all' || r.date.slice(0, 7) === m) && (c === 'all' || r.cls === c);
    });

    var frag = document.createDocumentFragment();
    rows.forEach(function (r, i) {
      var tr = document.createElement('tr');
      td(tr, rows.length - i);
      td(tr, dateLabel(r.date));
      td(tr, r.cls);
      td(tr, time12(r.timeIn));
      td(tr, time12(r.timeOut));
      var st = td(tr, '');
      var pill = document.createElement('span');
      var inside = !r.timeOut && r.date === isoOf(new Date());
      pill.className = 'att-pill ' + (inside ? 'att-pill--in' : 'att-pill--done');
      pill.textContent = inside ? 'In gym' : 'Attended';
      st.appendChild(pill);
      frag.appendChild(tr);
    });
    body.replaceChildren(frag);
    if (emptyEl) {
      emptyEl.hidden = rows.length !== 0;
      emptyEl.textContent = all().length ? 'No attendance for this filter.' : 'No attendance recorded yet.';
    }
    if (countEl) countEl.textContent = rows.length;
  }

  /* ---------- "Attended Classes" calendar ---------- */
  function markCalendar() {
    var cal = document.getElementById('dash-big-calendar');
    var sel = document.getElementById('dash-month-select');
    var yearEl = document.getElementById('dash-calendar-year');
    if (!cal || !sel || !yearEl) return;
    var ym = yearEl.textContent.trim() + '-' + pad(parseInt(sel.value, 10) + 1);
    var days = {};
    all().forEach(function (r) { if (r.date.slice(0, 7) === ym) days[parseInt(r.date.slice(8), 10)] = true; });
    cal.querySelectorAll('button.big-calendar__cell').forEach(function (cell) {
      cell.classList.toggle('is-attended', !!days[parseInt(cell.textContent, 10)]);
    });
  }

  function renderAll() { fillFilters(); renderTable(); markCalendar(); }

  if (monthSel) monthSel.addEventListener('change', renderTable);
  if (classSel) classSel.addEventListener('change', renderTable);
  var calSel = document.getElementById('dash-month-select');
  if (calSel) calSel.addEventListener('change', markCalendar);
  window.addEventListener('storage', function (e) { if (e.key === KEY) renderAll(); });

  renderAll();
  // the calendar is drawn by dashboard.js after the page loads: mark it once it exists
  document.addEventListener('DOMContentLoaded', markCalendar);
})();