/* =========================================================
   calendar-classes.js - the shared calendar -> classes -> payment -> status flow.
   Used on the member, trainer, admin and owner calendar pages.

   1. Pick a date on the calendar  -> that day's classes show in the side panel
      (time, class, trainer, difficulty, slots filled, Book Class).
   2. Member presses "Book Class"  -> the payment popup opens (checkout.js).
   3. Payment sent                 -> the button becomes a STATUS button
      (Pending / Booked! / Rejected, from payment-store.js).
   4. Press the status button      -> payments.html?pay=<id> shows that payment's status.

   Needs on the page: calendar.js (or the role's own calendar script), schedule.js (GTG_SCHEDULE),
   payment-store.js (GTG_PAYMENTS) and, for members, checkout.js (GTGCheckout).

   Mode comes from <body data-calendar-role="member|trainer|admin|owner"> (default: member).
   Only members book. The other roles see the same list with the slots filled, no payment.
   Where the list goes: <div id="day-classes"> if the page has one, otherwise
   the page's ".schedule-card__body" (member) or right under the panel title (other roles).
   ========================================================= */
(function () {
  'use strict';

  var ROLE = (document.body.getAttribute('data-calendar-role') || 'member').toLowerCase();
  var CAN_BOOK = ROLE === 'member';
  var BOOKINGS_KEY = 'gtg_calendar_bookings';
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
                'August', 'September', 'October', 'November', 'December'];

  // Trainer, difficulty, capacity and single-session price per class.
  // TODO: when Class Management stores these in the backend, read them from there instead.
  var INFO = {
    'yoga':      { trainer: 'Coach Ryan',   level: 'Advanced',     cap: 20, price: 300 },
    'zumba':     { trainer: 'Coach Irene',  level: 'Advanced',     cap: 25, price: 200 },
    'boxing':    { trainer: 'Coach Kyroll', level: 'Beginner',     cap: 5,  price: 400 },
    'muay thai': { trainer: 'Coach Jun',    level: 'Intermediate', cap: 15, price: 400 },
    'taekwondo': { trainer: 'Coach Ken',    level: 'Intermediate', cap: 25, price: 300 }
  };
  function infoOf(cls) {
    return INFO[String(cls).toLowerCase()] || { trainer: 'Coach TBA', level: 'All levels', cap: 20, price: 300 };
  }

  /* ---------- small helpers ---------- */
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function dateKey(y, m, d) { return y + '-' + pad(m + 1) + '-' + pad(d); }
  function peso(n) { return '\u20B1' + Number(n).toLocaleString('en-PH'); }

  function readBookings() {
    try { var b = JSON.parse(localStorage.getItem(BOOKINGS_KEY)); if (Array.isArray(b)) return b; } catch (e) { /* ignore */ }
    return [];
  }
  function writeBookings(b) {
    try { localStorage.setItem(BOOKINGS_KEY, JSON.stringify(b)); } catch (e) { /* storage blocked */ }
  }
  // The signed-in member, "Last, First" (member-session.js) - same name payment-store.js uses
  function memberName() { return (window.GTG_MEMBER && window.GTG_MEMBER.name) || 'Member'; }

  // Same slot count for the same class and date every time you look (until real bookings come from the backend)
  function seeded(str) {
    var h = 0;
    for (var i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
    return h;
  }
  // stable id of one class on one day (the timetable rows' own ids change until an admin saves a timetable)
  function slotId(key, row) { return key + '|' + row.cls + '@' + row.start; }
  function filledSlots(row, key, cap) {
    var base = seeded(row.cls + key + row.start) % (Math.floor(cap * 0.85) + 1);   // demo numbers: never starts full
    var real = readBookings().filter(function (b) { return b.key === slotId(key, row); }).length;
    return Math.min(cap, base + real);
  }

  /* ---------- which date is picked ---------- */
  var monthSelect = document.getElementById('month-select');
  var yearLabel = document.getElementById('calendar-year');
  var picked = null;   // { y, m, d }

  function currentYear() {
    var y = parseInt(yearLabel && yearLabel.textContent, 10);
    return isNaN(y) ? new Date().getFullYear() : y;
  }

  function pickedFromCell(cell) {
    var d = parseInt(cell.textContent, 10);
    if (isNaN(d) || !monthSelect) return null;
    return { y: currentYear(), m: parseInt(monthSelect.value, 10), d: d };
  }

  /* ---------- where the list goes ---------- */
  var host = document.getElementById('day-classes');
  function ensureHost() {
    if (host) return host;
    var aside = document.querySelector('.app-aside--schedule');
    if (!aside) return null;
    host = el('div', 'day-classes');
    host.id = 'day-classes';
    var body = aside.querySelector('.schedule-card__body');
    var form = aside.querySelector('#event-form');
    if (CAN_BOOK && body) {
      body.appendChild(host);
    } else if (form) {
      // admin / owner: the Event form (Event Type, Class, Trainer, times, Save Event) comes first,
      // the available classes for the picked day go underneath it
      form.insertAdjacentElement('afterend', host);
    } else {
      var title = aside.querySelector('.schedule-card__title');
      if (title && title.nextSibling) aside.insertBefore(host, title.nextSibling);
      else aside.appendChild(host);
    }
    return host;
  }

  /* ---------- rows that run on a date ---------- */
  function rowsFor(date) {
    if (!window.GTG_SCHEDULE) return [];
    var seen = {};
    return window.GTG_SCHEDULE.list().filter(function (r) {
      return !r.days || !r.days.length || r.days.indexOf(date.getDay()) !== -1;
    }).filter(function (r) {
      var id = r.cls + '@' + r.start;
      if (seen[id]) return false;
      seen[id] = true;
      return true;
    });
  }

  function endOfClass(date, row) {
    var p = String(row.start).split(':');
    var end = new Date(date.getFullYear(), date.getMonth(), date.getDate(), +p[0], +p[1] + (row.dur || 60));
    return end;
  }

  /* ---------- status button ---------- */
  var STATUS_LABEL = { pending: 'Pending', verified: 'Booked!', rejected: 'Rejected' };

  function statusButton(booking) {
    var pay = window.GTG_PAYMENTS && window.GTG_PAYMENTS.get(booking.paymentId);
    var status = pay ? pay.status : 'pending';
    var a = el('a', 'cls-card__status cls-card__status--' + status, STATUS_LABEL[status] || 'Booked!');
    a.href = 'payments.html?pay=' + encodeURIComponent(booking.paymentId);
    a.title = 'See the payment status';
    return a;
  }

  /* ---------- the cards ---------- */
  function render() {
    var box = ensureHost();
    if (!box) return;
    box.textContent = '';
    if (!picked) {
      box.appendChild(el('p', 'day-classes__empty', 'Pick a date to see the available classes.'));
      return;
    }
    var date = new Date(picked.y, picked.m, picked.d);
    var key = dateKey(picked.y, picked.m, picked.d);
    var rows = rowsFor(date);
    var title = document.getElementById('schedule-title');
    if (title && CAN_BOOK) {
      var t = new Date();
      title.textContent = (picked.y === t.getFullYear() && picked.m === t.getMonth() && picked.d === t.getDate())
        ? "Today's Schedule" : MONTHS[picked.m] + ' ' + picked.d + "'s Schedule";
    }
    if (!rows.length) {
      box.appendChild(el('p', 'day-classes__empty', 'No classes on this day.'));
      return;
    }
    var bookings = readBookings();
    var now = new Date();

    rows.forEach(function (row) {
      var info = infoOf(row.cls);
      var slotKey = slotId(key, row);
      var filled = filledSlots(row, key, info.cap);
      var full = filled >= info.cap;
      var over = endOfClass(date, row) <= now;
      var mine = bookings.filter(function (b) { return b.key === slotKey && b.member === memberName(); })[0];

      var card = el('article', 'cls-card');
      var time = window.GTG_SCHEDULE.label(parseInt(row.start.split(':')[0], 10) * 60 + parseInt(row.start.split(':')[1], 10));
      card.appendChild(el('h3', 'cls-card__title', time + ' \u2013 ' + row.cls));
      card.appendChild(el('p', 'cls-card__meta', 'Trainer: ' + info.trainer));
      card.appendChild(el('p', 'cls-card__meta', 'Difficulty: ' + info.level));
      if (window.GTG_CLASS_IMAGES) card.appendChild(window.GTG_CLASS_IMAGES.element(row.cls, row.cls));

      var slots = el('div', 'cls-card__slots');
      slots.appendChild(el('span', 'cls-card__meta', filled + '/' + info.cap + ' slots filled'));
      var bar = el('span', 'cls-card__bar');
      var fill = el('span', 'cls-card__bar-fill');
      fill.style.width = Math.round((filled / info.cap) * 100) + '%';
      bar.appendChild(fill);
      slots.appendChild(bar);
      card.appendChild(slots);

      if (CAN_BOOK) {
        if (mine) {
          card.appendChild(statusButton(mine));
        } else {
          var btn = el('button', 'cls-card__book', over ? 'Class ended' : full ? 'Full' : 'Book Class');
          btn.type = 'button';
          if (over || full) btn.disabled = true;
          else btn.addEventListener('click', function () { book(row, info, date, slotKey, time); });
          card.appendChild(btn);
        }
      } else if (full) {
        card.appendChild(el('span', 'cls-card__tag', 'Full'));
      }
      box.appendChild(card);
    });
  }

  /* ---------- Book Class -> payment popup ---------- */
  function book(row, info, date, slotKey, time) {
    if (!window.GTGCheckout) { window.alert('The payment popup is not loaded on this page.'); return; }
    var when = MONTHS[date.getMonth()] + ' ' + date.getDate() + ', ' + date.getFullYear() + ' (' + time + ')';
    window.GTGCheckout.open({
      ref: row.cls + '-' + slotKey,
      lines: [{ label: row.cls + ' \u00B7 ' + when, amount: info.price }],
      total: info.price,
      what: '1 session of ' + row.cls + ' on ' + when,
      kind: 'class',
      className: row.cls,
      category: '1 Session \u00B7 ' + MONTHS[date.getMonth()].slice(0, 3) + ' ' + date.getDate(),
      sessions: 1,
      doneLabel: 'Done',
      onConfirm: function (payment) {
        var list = readBookings();
        list.push({ id: 'b' + Date.now(), key: slotKey, paymentId: payment.id, member: memberName(), cls: row.cls, date: dateKey(date.getFullYear(), date.getMonth(), date.getDate()) });
        writeBookings(list);
        // when the receipt closes, the card turns into the status button
        var d = document.getElementById('checkout-modal');
        var done = function () { if (d) d.removeEventListener('close', done); render(); markBookedDays(); };
        if (d) d.addEventListener('close', done);
        render();
        markBookedDays();
      }
    });
  }

  /* ---------- blue dot on days the member booked ---------- */
  function markBookedDays() {
    if (!CAN_BOOK || !monthSelect) return;
    var y = currentYear(), m = parseInt(monthSelect.value, 10);
    var days = {};
    readBookings().forEach(function (b) {
      if (b.member !== memberName()) return;
      var p = String(b.date).split('-');
      if (+p[0] === y && +p[1] - 1 === m) days[+p[2]] = true;
    });
    document.querySelectorAll('.big-calendar__cell').forEach(function (c) {
      var d = parseInt(c.textContent, 10);
      c.classList.toggle('has-booking', !isNaN(d) && !!days[d]);
    });
  }

  /* ---------- listen to the calendar (works with every role's calendar script) ---------- */
  document.addEventListener('click', function (e) {
    var cell = e.target.closest && e.target.closest('.big-calendar__cell');
    if (!cell || cell.classList.contains('big-calendar__cell--blank')) return;
    var p = pickedFromCell(cell);
    if (!p) return;
    picked = p;
    render();
  });
  if (monthSelect) {
    monthSelect.addEventListener('change', function () {
      // the calendar script rebuilds the cells first (its listener was added earlier)
      setTimeout(function () {
        var sel = document.querySelector('.big-calendar__cell.is-selected, .big-calendar__cell.selected');
        picked = sel ? pickedFromCell(sel) : null;
        render(); markBookedDays();
      }, 0);
    });
  }
  // the owner verifies in another tab: refresh the status buttons
  window.addEventListener('storage', function (e) {
    if (e.key === 'gtg_payments' || e.key === BOOKINGS_KEY) render();
  });

  function start() {
    var sel = document.querySelector('.big-calendar__cell.is-selected, .big-calendar__cell.selected, .big-calendar__cell.is-today');
    picked = sel ? pickedFromCell(sel) : null;
    render();
    markBookedDays();
  }
  // once Supabase says who is signed in, show that member's bookings
  window.addEventListener('load', function () {
    if (window.GTG_MEMBER) window.GTG_MEMBER.ready.then(function () { render(); markBookedDays(); });
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(start, 0); });
  else setTimeout(start, 0);
})();