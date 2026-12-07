/* GTG Fitness - Class schedule + live "On-going Class" card.
 *
 * Admin / owner set the class timetable (Edit button, top right of the On-going Class card).
 * The class dropdown lists the classes from Class Management ("gtg_class_catalog").
 * When the clock reaches a class's start time, every dashboard shows it as the on-going class
 * until it ends (start time + 60 minutes). The timetable is kept in this browser's localStorage
 * ("gtg_class_schedule_v1") until the backend is ready, and syncs across open tabs.
 *
 * Markup:
 *   <div data-ongoing="edit"></div>   admin / owner: shows the class + the Edit button
 *   <div data-ongoing="view"></div>   member: shows the class only
 *   <p  data-ongoing-attendees></p>   (optional) today's check-ins for the on-going class
 *   <ul data-today-classes></ul>      today's timetable (Done / Now / Upcoming) - on every dashboard
 *
 * Public API: GTG_SCHEDULE.list(), .ongoing(date), .next(date)
 */
(function () {
  'use strict';

  var KEY = 'gtg_class_schedule_v1';
  var AUDIT_KEY = 'gtg_audit_v1';
  var CATALOG_KEY = 'gtg_class_catalog';          // written by Class Management
  var FALLBACK_CLASSES = ['Boxing', 'Muay Thai', 'Taekwondo', 'Zumba', 'Yoga'];   // until Class Management has been opened once
  var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var DEFAULT_DUR = 60;                            // every class runs 60 minutes

  // Starting timetable (used until an admin saves their own)
  var DEFAULTS = [
    { cls: 'Yoga',      days: [], start: '08:00', dur: 60 },
    { cls: 'Zumba',     days: [], start: '09:00', dur: 60 },
    { cls: 'Muay Thai', days: [], start: '11:00', dur: 60 },
    { cls: 'Taekwondo', days: [], start: '13:00', dur: 60 },
    { cls: 'Boxing',    days: [], start: '15:00', dur: 60 },
    { cls: 'Yoga',      days: [], start: '17:00', dur: 60 }
  ];

  /* ---------- storage ---------- */
  function uid() { return 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function read() {
    try {
      var s = JSON.parse(localStorage.getItem(KEY));
      if (Array.isArray(s)) return s;
    } catch (e) { /* fall through */ }
    return DEFAULTS.map(function (r) { return Object.assign({ id: uid() }, r); });
  }
  function write(rows) {
    try { localStorage.setItem(KEY, JSON.stringify(rows)); } catch (e) { /* storage blocked */ }
  }

  /* ---------- classes from Class Management ---------- */
  function catalog() {
    try {
      var c = JSON.parse(localStorage.getItem(CATALOG_KEY));
      if (Array.isArray(c) && c.length) return c;
    } catch (e) { /* fall through */ }
    return FALLBACK_CLASSES.slice();
  }
  function classExists(name) {
    var n = String(name).toLowerCase();
    return catalog().some(function (c) { return String(c).toLowerCase() === n; });
  }

  /* ---------- time helpers ---------- */
  function minutes(hhmm) {
    var p = String(hhmm).split(':');
    return parseInt(p[0], 10) * 60 + parseInt(p[1], 10);
  }
  function label(min) {
    min = ((min % 1440) + 1440) % 1440;
    var h = Math.floor(min / 60), m = min % 60;
    return (h % 12 || 12) + ':' + (m < 10 ? '0' : '') + m + ' ' + (h < 12 ? 'AM' : 'PM');
  }
  function runsToday(row, date) {
    return !row.days || !row.days.length || row.days.indexOf(date.getDay()) !== -1;
  }

  function list() { return read().slice().sort(function (a, b) { return minutes(a.start) - minutes(b.start); }); }

  function ongoing(date) {
    date = date || new Date();
    var now = date.getHours() * 60 + date.getMinutes();
    return list().filter(function (r) {
      var s = minutes(r.start);
      return classExists(r.cls) && runsToday(r, date) && now >= s && now < s + (r.dur || DEFAULT_DUR);
    });
  }
  function next(date) {
    date = date || new Date();
    var now = date.getHours() * 60 + date.getMinutes();
    return list().filter(function (r) { return classExists(r.cls) && runsToday(r, date) && minutes(r.start) > now; })[0] || null;
  }

  window.GTG_SCHEDULE = { list: list, ongoing: ongoing, next: next, label: label };

  /* ---------- DOM helpers ---------- */
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  /* ---------- the card ---------- */
  var slots = Array.prototype.slice.call(document.querySelectorAll('[data-ongoing]'));
  var todaySlots = Array.prototype.slice.call(document.querySelectorAll('[data-today-classes]'));
  if (!slots.length && !todaySlots.length) return;

  function attendeesFor(cls) {
    try {
      var store = JSON.parse(localStorage.getItem(AUDIT_KEY));
      if (!store || store.day !== new Date().toDateString()) return 0;
      return store.events.filter(function (e) {
        return e.action === 'login' && (e.role === 'member' || e.role === 'nonmember') &&
          String(e.cls || '').toLowerCase() === cls.toLowerCase();
      }).length;
    } catch (e) { return 0; }
  }

  /* ---------- Today's Classes (schedule log) ---------- */
  function renderToday(now) {
    var nowMin = now.getHours() * 60 + now.getMinutes();
    var rows = list().filter(function (r) { return classExists(r.cls) && runsToday(r, now); });
    todaySlots.forEach(function (slot) {
      slot.textContent = '';
      if (!rows.length) {
        var empty = el('li', 'sched-today__empty', 'Nothing scheduled today.');
        slot.appendChild(empty);
        return;
      }
      rows.forEach(function (r) {
        var start = minutes(r.start), end = start + (r.dur || DEFAULT_DUR);
        var state = nowMin >= end ? 'is-done' : (nowMin >= start ? 'is-now' : 'is-upcoming');
        var li = el('li', 'sched-today__item ' + state);
        li.appendChild(el('span', 'sched-today__time', label(start)));
        var mid = el('span', 'sched-today__main');
        mid.appendChild(el('strong', '', r.cls));
        mid.appendChild(el('span', 'sched-today__meta', label(start) + ' \u2013 ' + label(end)));
        li.appendChild(mid);
        li.appendChild(el('span', 'sched-today__status', state === 'is-done' ? 'Done' : state === 'is-now' ? 'Now' : 'Upcoming'));
        slot.appendChild(li);
      });
    });
  }

  function render() {
    var now = new Date();
    var live = ongoing(now);
    var up = next(now);
    renderToday(now);

    slots.forEach(function (slot) {
      slot.textContent = '';
      slot.classList.add('ongoing');
      if (live.length) {
        var pills = el('div', 'ongoing__pills');
        live.forEach(function (r) {
          var p = el('span', 'class-pill', r.cls.toUpperCase());
          pills.appendChild(p);
        });
        slot.appendChild(pills);
        var end = Math.min.apply(null, live.map(function (r) { return minutes(r.start) + (r.dur || DEFAULT_DUR); }));
        slot.appendChild(el('p', 'ongoing__note', 'Until ' + label(end)));
      } else {
        slot.appendChild(el('p', 'ongoing__empty', 'No class right now'));
        if (up) slot.appendChild(el('p', 'ongoing__note', 'Next: ' + up.cls + ' at ' + label(minutes(up.start))));
      }
    });

    document.querySelectorAll('[data-ongoing-attendees]').forEach(function (n) {
      n.textContent = live.length ? live.reduce(function (t, r) { return t + attendeesFor(r.cls); }, 0) : 0;
    });
  }

  render();
  // refresh on the minute so a class appears exactly when it starts
  (function tick() {
    var wait = 60000 - (Date.now() % 60000) + 250;
    setTimeout(function () { render(); tick(); }, wait);
  })();
  window.addEventListener('storage', function (e) { if (e.key === KEY || e.key === AUDIT_KEY || e.key === CATALOG_KEY) render(); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) render(); });

  /* ---------- editor (admin / owner only) ---------- */
  var editSlot = document.querySelector('[data-ongoing="edit"]');
  if (!editSlot) return;

  var host = editSlot.closest('.split-card, .card') || editSlot.parentNode;
  host.classList.add('has-schedule-edit');

  var openBtn = el('button', 'sched-edit-btn');
  openBtn.type = 'button';
  openBtn.setAttribute('aria-label', 'Edit class schedule');
  openBtn.innerHTML =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M12 20h9"></path><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"></path></svg><span>Edit</span>';
  host.appendChild(openBtn);

  var dlg = el('dialog', 'sched-dlg');
  dlg.setAttribute('aria-labelledby', 'sched-title');
  dlg.innerHTML =
    '<form method="dialog" class="sched-dlg__box" novalidate>' +
      '<div class="sched-dlg__head"><h2 id="sched-title">Class Schedule</h2>' +
      '<button type="button" class="sched-dlg__x" aria-label="Close" data-close>&#10005;</button></div>' +
      '<p class="sched-dlg__hint">Classes come from Class Management. When the time hits, that class shows as the on-going class for everyone.</p>' +
      '<div class="sd-rows" id="sched-rows"></div>' +
      '<button type="button" class="sched-dlg__add" id="sched-add">+ Add class</button>' +
      '<p class="sched-dlg__err" id="sched-err" role="alert" hidden></p>' +
      '<div class="sched-dlg__foot"><button type="button" class="sched-dlg__reset" id="sched-reset">Reset to default</button>' +
      '<button type="button" class="btn btn-navy" id="sched-save">Save schedule</button></div>' +
    '</form>';
  document.body.appendChild(dlg);

  var rowsEl = dlg.querySelector('#sched-rows');
  var errEl = dlg.querySelector('#sched-err');

  function option(value, text, selected) {
    var o = el('option', '', text);
    o.value = value;
    if (selected) o.selected = true;
    return o;
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function field(label, node) {
    var w = el('div', 'sd-field');
    w.appendChild(el('span', 'sd-lbl', label));
    w.appendChild(node);
    return w;
  }

  /* time picker: hour : minute  AM | PM  (replaces the browser's native time box) */
  function buildTime(value) {
    var m = minutes(value || '16:00');
    var h24 = Math.floor(m / 60), min = m % 60;
    var pm = h24 >= 12;
    var h12 = h24 % 12 || 12;

    var box = el('div', 'sd-time');
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', 'Start time');

    var hh = el('select', 'sd-sel sd-sel--num');
    hh.setAttribute('aria-label', 'Hour');
    for (var h = 1; h <= 12; h++) hh.appendChild(option(String(h), pad(h), h === h12));

    var mm = el('select', 'sd-sel sd-sel--num');
    mm.setAttribute('aria-label', 'Minute');
    var mins = [];
    for (var q = 0; q < 60; q += 5) mins.push(q);
    if (mins.indexOf(min) === -1) { mins.push(min); mins.sort(function (a, b) { return a - b; }); }   // keep odd saved times
    mins.forEach(function (q) { mm.appendChild(option(String(q), pad(q), q === min)); });

    var ap = el('div', 'sd-ampm');
    ap.setAttribute('role', 'radiogroup');
    ap.setAttribute('aria-label', 'AM or PM');
    ap.setAttribute('data-pm', pm ? '1' : '0');
    ['AM', 'PM'].forEach(function (t, idx) {
      var b = el('button', 'sd-ampm__btn', t);
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', (idx === 1) === pm ? 'true' : 'false');
      b.addEventListener('click', function () {
        ap.setAttribute('data-pm', idx ? '1' : '0');
        Array.prototype.forEach.call(ap.children, function (c, j) { c.setAttribute('aria-checked', j === idx ? 'true' : 'false'); });
      });
      ap.appendChild(b);
    });

    box.appendChild(hh);
    box.appendChild(el('span', 'sd-time__colon', ':'));
    box.appendChild(mm);
    box.appendChild(ap);
    box.getValue = function () {
      var h = parseInt(hh.value, 10) % 12 + (ap.getAttribute('data-pm') === '1' ? 12 : 0);
      return pad(h) + ':' + pad(parseInt(mm.value, 10));
    };
    return box;
  }

  /* day toggles: tap the days a class runs on */
  function buildDays(days) {
    var on = (days && days.length) ? days : [0, 1, 2, 3, 4, 5, 6];   // empty = every day
    var wrap = el('div', 'sd-days');
    wrap.setAttribute('role', 'group');
    wrap.setAttribute('aria-label', 'Days this class runs');
    DAYS.forEach(function (d, i) {
      var b = el('button', 'sd-day', d);
      b.type = 'button';
      b.setAttribute('data-d', i);
      b.setAttribute('aria-label', DAY_NAMES[i]);
      b.setAttribute('aria-pressed', on.indexOf(i) !== -1 ? 'true' : 'false');
      b.addEventListener('click', function () {
        b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') === 'true' ? 'false' : 'true');
      });
      wrap.appendChild(b);
    });
    wrap.getValue = function () {
      return Array.prototype.filter.call(wrap.children, function (b) { return b.getAttribute('aria-pressed') === 'true'; })
        .map(function (b) { return parseInt(b.getAttribute('data-d'), 10); });
    };
    return wrap;
  }

  function addRow(r) {
    r = r || { cls: catalog()[0], days: [], start: '16:00', dur: DEFAULT_DUR };
    var row = el('div', 'sd-row');
    row.setAttribute('data-id', r.id || uid());
    row.setAttribute('data-dur', r.dur || DEFAULT_DUR);

    // Class: exactly what Class Management has (a class deleted there stays visible, flagged, so it can be changed)
    var cls = el('select', 'sd-sel sd-sel--cls');
    cls.setAttribute('aria-label', 'Class');
    var names = catalog();
    names.forEach(function (c) { cls.appendChild(option(c, c, String(c).toLowerCase() === String(r.cls).toLowerCase())); });
    if (!classExists(r.cls)) cls.insertBefore(option(r.cls, r.cls + ' (deleted)', true), cls.firstChild);

    var time = buildTime(r.start);
    var days = buildDays(r.days);

    var del = el('button', 'sd-row__del');
    del.type = 'button'; del.setAttribute('aria-label', 'Remove this class'); del.innerHTML = '&#10005;';
    del.addEventListener('click', function () { row.remove(); });

    row.appendChild(field('Class', cls));
    row.appendChild(field('Starts', time));
    row.appendChild(del);
    var dayField = field('Days', days);
    dayField.classList.add('sd-field--days');
    row.appendChild(dayField);

    row._get = { cls: cls, time: time, days: days };
    rowsEl.appendChild(row);
  }

  function fill() {
    rowsEl.textContent = '';
    errEl.hidden = true;
    list().forEach(addRow);
  }

  function collect() {
    var out = [];
    var rows = rowsEl.querySelectorAll('.sd-row');
    for (var i = 0; i < rows.length; i++) {
      var g = rows[i]._get;
      var days = g.days.getValue();
      if (!days.length) return { error: 'Row ' + (i + 1) + ': pick at least one day.' };
      out.push({
        id: rows[i].getAttribute('data-id'),
        cls: g.cls.value,
        days: days.length === 7 ? [] : days,      // all seven days = every day
        start: g.time.getValue(),
        dur: parseInt(rows[i].getAttribute('data-dur'), 10) || DEFAULT_DUR
      });
    }
    return { rows: out };
  }

  openBtn.addEventListener('click', function () { fill(); dlg.showModal(); });
  dlg.addEventListener('click', function (e) {
    if (e.target === dlg || e.target.closest('[data-close]')) dlg.close();
  });
  dlg.querySelector('#sched-add').addEventListener('click', function () {
    addRow();
    rowsEl.scrollTop = rowsEl.scrollHeight;
  });
  dlg.querySelector('#sched-reset').addEventListener('click', function () {
    rowsEl.textContent = '';
    DEFAULTS.forEach(function (r) { addRow(Object.assign({ id: uid() }, r)); });
  });
  dlg.querySelector('#sched-save').addEventListener('click', function () {
    var res = collect();
    if (res.error) { errEl.textContent = res.error; errEl.hidden = false; return; }
    write(res.rows);
    dlg.close();
    render();
  });
})();
