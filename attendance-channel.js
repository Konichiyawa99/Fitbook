/* GTG Fitness - Attendance channel (member, trainer, admin, owner).
 *
 * Check-ins / check-outs come from the ATTENDANCE QR scan (no manual buttons on the page).
 * The scanner calls GTG_ATTENDANCE_CHANNEL.checkIn / checkOut (see Public API below).
 *
 * ONE shared "Today's Check in and out Log" that every role writes to and reads from:
 *   - Member  : sees only their own records
 *   - Trainer : sees members + non-members + their own
 *   - Admin   : sees everyone, can log walk-ins and check people out
 *   - Owner   : same as admin
 *
 * Every check-in is ONE small record:
 *   { id, actor: 'member'|'nonmember'|'trainer'|'admin'|'owner', userId, first, last, name,
 *     cls, date: 'YYYY-MM-DD', timeIn: 'HH:MM', timeOut: 'HH:MM' | null }
 *
 * Records are kept in this browser's localStorage ("gtg_attendance_channel_v1") until the backend is
 * ready, and every open tab / dashboard updates live (BroadcastChannel + storage event).
 * Older records that only have "name" still work (first / last are worked out from it).
 *
 * Add to a page (styles live in attendance-channel.css):
 *   <section data-attendance-channel data-full data-actor="admin"></section>
 *   <script src="attendance-channel.js?v=3"></script>
 * Optional: data-label="Admin" changes the role badge shown next to the name (useful when an admin
 * page also shows a member-style block for the admin's own attendance).
 * The person's name is read from the settings menu (.settings-panel__profile-name).
 *
 * Public API (for the QR scanner / backend later):
 *   GTG_ATTENDANCE_CHANNEL.checkIn({ actor, first, last, name, userId, cls })
 *   GTG_ATTENDANCE_CHANNEL.checkOut({ actor, name, userId })   GTG_ATTENDANCE_CHANNEL.checkOutId(id)
 *   GTG_ATTENDANCE_CHANNEL.list()      GTG_ATTENDANCE_CHANNEL.subscribe(fn)
 */
(function () {
  'use strict';

  var KEY = 'gtg_attendance_channel_v1';
  var CATALOG_KEY = 'gtg_class_catalog';                       // written by Class Management
  var FALLBACK_CLASSES = ['Gym use', 'Boxing', 'Muay Thai', 'Taekwondo', 'Zumba', 'Yoga'];
  var ACTORS = ['member', 'trainer', 'admin', 'owner'];                       // who can be signed in on a page
  var ROLES = ['member', 'nonmember', 'trainer', 'admin', 'owner'];            // who can appear in the log
  var LABEL = { member: 'Member', nonmember: 'NonMember', trainer: 'Trainer', admin: 'Admin', owner: 'Owner' };
  var MAX_ROWS = 500;
  var mountCount = 0;                                                          // gives each block on a page its own ids

  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function isoOf(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function hhmm(d) { return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function uid() { return 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function slug(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''); }
  function clean(s) { return String(s || '').replace(/\s+/g, ' ').trim().slice(0, 40); }

  /* ---------- storage ---------- */
  function read() {
    try {
      var s = JSON.parse(localStorage.getItem(KEY));
      if (Array.isArray(s)) return s;
    } catch (e) { /* fall through */ }
    return [];
  }
  function write(rows) {
    if (rows.length > MAX_ROWS) rows = rows.slice(-MAX_ROWS);
    try { localStorage.setItem(KEY, JSON.stringify(rows)); } catch (e) { /* storage blocked */ }
    notify();
  }

  /* ---------- live updates (other tabs + this page) ---------- */
  var listeners = [];
  var trainerRows = null;
  var bc = null;
  try { if (window.BroadcastChannel) bc = new BroadcastChannel('gtg-attendance-channel'); } catch (e) { bc = null; }
  function fire() { listeners.forEach(function (fn) { try { fn(); } catch (e) { /* keep going */ } }); }
  function notify() {
    fire();
    if (bc) { try { bc.postMessage('changed'); } catch (e) { /* ignore */ } }
  }
  function subscribe(fn) { listeners.push(fn); }
  if (bc) bc.onmessage = fire;
  window.addEventListener('storage', function (e) { if (e.key === KEY) fire(); });

  /* ---------- who is using this page ---------- */
  function splitName(full) {
    full = clean(full);
    if (full.indexOf(',') > -1) {                                // "Santos, Rue" -> first Rue, last Santos
      var p = full.split(',');
      return { first: clean(p[1]), last: clean(p[0]) };
    }
    var w = full.split(' ');
    if (w.length === 1) return { first: w[0], last: '' };
    return { first: w.slice(0, -1).join(' '), last: w[w.length - 1] };
  }
  function pageName() {
    var el = document.querySelector('.settings-panel__profile-name');
    var name = clean(el ? el.textContent : '');
    return name && !/^(loading|profile unavailable)/i.test(name) ? name : 'Unknown';
  }
  function pageActor() {
    var host = document.querySelector('[data-attendance-channel]');
    var a = host && host.getAttribute('data-actor');
    if (a && ACTORS.indexOf(a) > -1) return a;
    if (window.GTGAuth && ACTORS.indexOf(window.GTGAuth.role) > -1) return window.GTGAuth.role;
    return 'member';
  }
  function identity(e) {
    e = e || {};
    var actor = ROLES.indexOf(e.actor) > -1 ? e.actor : pageActor();
    var profile = actor === pageActor() && !e.userId && !e.first && !e.last && !e.name
      ? (actor === 'admin' ? window.GTG_ADMIN_PROFILE : actor === 'owner' ? window.GTG_OWNER_PROFILE
        : actor === 'trainer' ? window.GTG_TRAINER_PROFILE : null) : null;
    var nm = profile ? { first: clean(profile.first), last: clean(profile.last) }
      : (e.first || e.last) ? { first: clean(e.first), last: clean(e.last) } : splitName(e.name || pageName());
    var name = (nm.first + ' ' + nm.last).trim();
    return { actor: actor, first: nm.first, last: nm.last, name: name,
      userId: e.userId || (profile ? String(profile.userid) : actor + '-' + slug(name)) };
  }
  // first / last of any stored record (older records only have "name")
  function namesOf(r) {
    if (r.first != null || r.last != null) return { first: r.first || '', last: r.last || '' };
    return splitName(r.name);
  }

  /* ---------- write API ---------- */
  function openRecord(rows, who) {
    var today = isoOf(new Date());
    for (var i = rows.length - 1; i >= 0; i--) {
      if (rows[i].userId === who.userId && rows[i].date === today && !rows[i].timeOut) return rows[i];
    }
    return null;
  }
  function checkIn(entry) {
    entry = entry || {};
    var who = identity(entry), rows = read(), now = new Date();
    var existing = openRecord(rows, who);
    if (existing) return existing;                                // already inside: never double check-in
    var rec = {
      id: uid(), actor: who.actor, userId: who.userId, first: who.first, last: who.last, name: who.name,
      cls: entry.cls || 'Gym use', date: isoOf(now), timeIn: entry.timeIn || hhmm(now), timeOut: null
    };
    rows.push(rec);
    write(rows);
    return rec;
  }
  function checkOut(entry) {
    var who = identity(entry), rows = read();
    var rec = openRecord(rows, who);
    if (rec) { rec.timeOut = hhmm(new Date()); write(rows); }
    return rec;
  }
  function checkOutId(id) {
    var rows = read(), hit = null;
    rows.forEach(function (r) { if (r.id === id && !r.timeOut) { r.timeOut = hhmm(new Date()); hit = r; } });
    if (hit) write(rows);
    return hit;
  }

  window.GTG_ATTENDANCE_CHANNEL = {
    list: read, checkIn: checkIn, checkOut: checkOut, checkOutId: checkOutId,
    subscribe: subscribe, actors: ACTORS, identity: identity,
    replaceRows: write,
    setTrainerRows: function (rows) { trainerRows = rows; fire(); }
  };

  /* ---------- widget ---------- */
  function time12(t) {
    if (!t) return '—';
    var p = t.split(':'), h = parseInt(p[0], 10);
    return (h % 12 || 12) + ':' + p[1] + ' ' + (h < 12 ? 'AM' : 'PM');
  }
  function classes() {
    try {
      var c = JSON.parse(localStorage.getItem(CATALOG_KEY));
      if (Array.isArray(c) && c.length) return c.map(function (x) { return typeof x === 'string' ? x : (x && x.name) || ''; }).filter(Boolean);
    } catch (e) { /* fall through */ }
    return FALLBACK_CLASSES.slice();
  }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function option(sel, label, value) { sel.appendChild(new Option(label, value)); }
  function weekStart() {                                          // Monday of this week
    var d = new Date(); d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return isoOf(d);
  }

  // who may see which records
  function canSee(viewer, rec) {
    if (viewer.actor === 'admin' || viewer.actor === 'owner') return true;
    if (viewer.actor === 'trainer') return rec.actor !== 'admin' && rec.actor !== 'owner' || rec.userId === viewer.userId;
    return rec.userId === viewer.userId;                          // member: own records only
  }

  function qrCard() {
    var sec = el('section', 'card qr-card');
    sec.setAttribute('aria-labelledby', 'qr-heading');
    sec.innerHTML =
      '<h2 id="qr-heading" class="card-heading">Attendance QR</h2>' +
      '<p class="qr-card__hint" id="qr-hint">Generate your QR code and show it at the gym to log your attendance.</p>' +
      '<div class="qr-box" id="qr-box" aria-live="polite">' +
        '<div class="qr-box__placeholder" id="qr-placeholder">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">' +
            '<rect x="3" y="3" width="7" height="7" rx="1"></rect><rect x="14" y="3" width="7" height="7" rx="1"></rect>' +
            '<rect x="3" y="14" width="7" height="7" rx="1"></rect><path d="M14 14h3v3h-3zM20 14v1M14 20h1M18 18h3v3h-3z"></path>' +
          '</svg><span>No QR yet</span>' +
        '</div>' +
        '<img id="qr-img" class="qr-box__img" alt="Your attendance QR code" hidden />' +
      '</div>' +
      '<p class="qr-card__code" id="qr-code" hidden></p>' +
      '<p class="qr-card__timer" id="qr-timer" hidden></p>' +
      '<button type="button" class="btn btn-navy qr-card__btn" id="qr-generate">Generate QR</button>';
    return sec;
  }

  // Staff pages with data-scanner-side: a card beside the log that holds the "Scan attendance" button
  // (the button itself is added by attendance-scanner.js into the element marked data-scan-slot).
  function scannerCard() {
    var sec = el('section', 'card qr-card');
    sec.setAttribute('aria-labelledby', 'scan-heading');
    sec.setAttribute('data-scan-slot', '');
    sec.innerHTML =
      '<h2 id="scan-heading" class="card-heading">QR Scanner</h2>' +
      '<p class="qr-card__hint">Scan a member\u2019s Attendance QR to check them in or out.</p>' +
      '<div class="qr-box">' +
        '<div class="qr-box__placeholder">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">' +
            '<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"></path>' +
            '<path d="M4 12h16"></path>' +
          '</svg><span>Ready to scan</span>' +
        '</div>' +
      '</div>';
    return sec;
  }

  function mount(host) {
    if (host.__acMounted) return;
    host.__acMounted = true;
    var n = ++mountCount;                                          // 1 for the first block, 2 for the next, ...
    var suffix = n > 1 ? '-' + n : '';

    var me = identity({ actor: host.getAttribute('data-actor') });
    var seesOthers = me.actor !== 'member';
    var only = host.getAttribute('data-roles');                    // management pages: show one role only
    var isStaff = seesOthers && me.actor !== 'trainer';
    var roleLabel = host.getAttribute('data-label') || LABEL[me.actor];   // optional badge text, e.g. data-label="Admin"

    host.classList.add('ac-page');
    var heading = host.getAttribute('data-heading') || 'Attendance';

    /* --- top strip: who am I + check in / out --- */
    var bar = el('div', 'ac-bar');
    var barL = el('div', 'ac-bar__who');
    barL.appendChild(el('span', 'ac-bar__name', me.name));
    barL.appendChild(el('span', 'ac-role ac-role--' + me.actor, roleLabel));
    var live = el('span', 'ac-live', '0 in the gym now');
    barL.appendChild(live);
    var barR = el('div', 'ac-bar__actions');
    var walkBtn = null;
    if (isStaff) { walkBtn = el('button', 'btn ac-btn-ghost', '+ Log visitor'); walkBtn.type = 'button'; barR.appendChild(walkBtn); }
    bar.appendChild(barL); bar.appendChild(barR);

    /* --- log card --- */
    var card = el('section', 'card ac-card');
    var titleId = 'ac-title' + suffix;
    card.setAttribute('aria-labelledby', titleId);
    var head = el('div', 'ac-head');
    var title = el('h2', 'ac-title', "Today's Check in and out Log");
    title.id = titleId;
    var filters = el('div', 'ac-filters');
    var rangeSel = el('select', 'select-native'); rangeSel.setAttribute('aria-label', 'Date');
    option(rangeSel, 'Today', 'today'); option(rangeSel, 'This week', 'week'); option(rangeSel, 'All time', 'all');
    var roleSel = el('select', 'select-native'); roleSel.setAttribute('aria-label', 'Role');
    var clsFilter = el('select', 'select-native'); clsFilter.setAttribute('aria-label', 'Class filter');
    filters.appendChild(rangeSel);
    if (seesOthers && !only && me.actor !== 'trainer') filters.appendChild(roleSel);
    filters.appendChild(clsFilter);
    head.appendChild(title); head.appendChild(filters);

    var scroll = el('div', 'ac-scroll');
    var table = el('table', 'ac-table');
    var cols = ['#', 'First name', 'Last name', 'Time-in', 'Time-out', 'Type', 'Status'];
    var thead = el('thead'), htr = el('tr');
    cols.forEach(function (t) { var th = el('th', null, t); th.scope = 'col'; htr.appendChild(th); });
    thead.appendChild(htr); table.appendChild(thead);
    var tbody = el('tbody'); tbody.setAttribute('aria-live', 'polite'); table.appendChild(tbody);
    scroll.appendChild(table);
    var empty = el('p', 'ac-empty', 'No attendance recorded yet.');
    empty.hidden = true;
    scroll.appendChild(empty);
    card.appendChild(head); card.appendChild(scroll);

    if (!only) host.appendChild(bar);
    if (me.actor === 'member' || me.actor === 'trainer') {
      // Members and trainers show their own QR beside the attendance log.
      var layout = el('div', 'ac-layout');
      layout.appendChild(card);
      layout.appendChild(qrCard());
      host.appendChild(layout);
    } else if (isStaff && host.hasAttribute('data-scanner-side')) {
      // Admin / owner with data-scanner-side: the log with the QR Scanner card on its right
      var staffLayout = el('div', 'ac-layout');
      staffLayout.appendChild(card);
      staffLayout.appendChild(scannerCard());
      host.appendChild(staffLayout);
    } else {
      host.appendChild(card);
    }

    /* --- "Log visitor" dialog (staff only) --- */
    var dlg = null, dFirst, dLast, dType, dCls, dErr;
    if (isStaff) {
      dlg = el('dialog', 'ac-modal');
      var modalTitleId = 'ac-modal-title' + suffix;
      dlg.setAttribute('aria-labelledby', modalTitleId);
      var form = el('form', 'ac-form'); form.noValidate = true;
      var h = el('h3', 'ac-form__title', 'Log a visitor'); h.id = modalTitleId;
      function field(label, node) {
        var l = el('label', 'ac-field'); l.appendChild(el('span', null, label)); l.appendChild(node); return l;
      }
      dFirst = el('input', 'ac-input'); dFirst.type = 'text'; dFirst.maxLength = 40; dFirst.autocomplete = 'off';
      dLast = el('input', 'ac-input'); dLast.type = 'text'; dLast.maxLength = 40; dLast.autocomplete = 'off';
      dType = el('select', 'select-native'); option(dType, 'NonMember (walk-in)', 'nonmember'); option(dType, 'Member', 'member');
      dCls = el('select', 'select-native');
      dErr = el('p', 'ac-form__err'); dErr.hidden = true;
      var acts = el('div', 'ac-form__actions');
      var cancel = el('button', 'btn ac-btn-ghost', 'Cancel'); cancel.type = 'button';
      var ok = el('button', 'btn btn-navy', 'Check in'); ok.type = 'submit';
      acts.appendChild(cancel); acts.appendChild(ok);
      var row = el('div', 'ac-form__row');
      row.appendChild(field('First name', dFirst)); row.appendChild(field('Last name', dLast));
      form.appendChild(h); form.appendChild(row); form.appendChild(field('Type', dType));
      form.appendChild(field('Class', dCls)); form.appendChild(dErr); form.appendChild(acts);
      dlg.appendChild(form); host.appendChild(dlg);

      walkBtn.addEventListener('click', function () {
        dFirst.value = ''; dLast.value = ''; dErr.hidden = true; dType.value = 'nonmember';
        if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
        dFirst.focus();
      });
      cancel.addEventListener('click', function () { dlg.close ? dlg.close() : dlg.removeAttribute('open'); });
      dlg.addEventListener('click', function (e) { if (e.target === dlg && dlg.close) dlg.close(); });
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var f = clean(dFirst.value), l = clean(dLast.value);
        if (!f || !l) { dErr.textContent = 'Please enter a first and last name.'; dErr.hidden = false; return; }
        checkIn({ actor: dType.value, first: f, last: l, cls: dCls.value || 'Gym use' });
        dlg.close ? dlg.close() : dlg.removeAttribute('open');
      });
    }

    function fillClassLists() {
      var list = me.actor === 'trainer' ? [...new Set((trainerRows || []).map(function (r) { return r.cls; }).filter(Boolean))] : classes();
      var keepF = clsFilter.value || 'all';
      clsFilter.textContent = '';
      if (dCls) dCls.textContent = '';
      option(clsFilter, 'All Classes', 'all');
      list.forEach(function (c) { option(clsFilter, c, c); if (dCls) option(dCls, c, c); });
      clsFilter.value = list.indexOf(keepF) > -1 ? keepF : 'all';
    }
    function fillRoleList() {
      var keep = roleSel.value || 'all';
      roleSel.textContent = '';
      option(roleSel, 'All Role', 'all');
      ROLES.filter(function (r) { return me.actor !== 'trainer' || (r !== 'admin' && r !== 'owner'); })
        .forEach(function (r) { option(roleSel, LABEL[r], r); });
      roleSel.value = keep;
      if (roleSel.value !== keep) roleSel.value = 'all';
    }

    function render() {
      var today = isoOf(new Date()), wk = weekStart();
      var all = me.actor === 'trainer' ? (trainerRows || []) : read();
      var visible = all.filter(function (r) { return canSee(me, r) && (!only || r.actor === only); });

      live.textContent = visible.filter(function (r) { return !r.timeOut && r.date === today; }).length + ' in the gym now';

      title.textContent = rangeSel.value === 'today' ? "Today's Check in and out Log"
        : rangeSel.value === 'week' ? "This Week's Check in and out Log" : 'Check in and out Log';

      var rows = visible.filter(function (r) {
        return (rangeSel.value === 'all' || (rangeSel.value === 'week' ? r.date >= wk : r.date === today)) &&
               (!seesOthers || roleSel.value === 'all' || r.actor === roleSel.value) &&
               (clsFilter.value === 'all' || r.cls === clsFilter.value);
      }).sort(function (a, b) { return (b.date + b.timeIn).localeCompare(a.date + a.timeIn); });   // newest first

      var frag = document.createDocumentFragment();
      rows.forEach(function (r, i) {
        var tr = document.createElement('tr');
        function cell(t) { var c = document.createElement('td'); if (t != null) c.textContent = t; tr.appendChild(c); return c; }
        var nm = namesOf(r);
        cell(rows.length - i); cell(nm.first); cell(nm.last || '—'); cell(time12(r.timeIn)); cell(time12(r.timeOut));
        cell(LABEL[r.actor] || r.actor);
        var st = cell();
        var isIn = !r.timeOut && r.date === today;
        st.appendChild(el('span', 'ac-pill ' + (isIn ? 'ac-pill--in' : 'ac-pill--left'), isIn ? 'In gym' : 'Left'));
        if (isIn && isStaff) {
          var b = el('button', 'ac-link', 'Check out'); b.type = 'button';
          b.setAttribute('aria-label', 'Check out ' + (nm.first + ' ' + nm.last).trim());
          b.addEventListener('click', function () { checkOutId(r.id); });
          st.appendChild(b);
        }
        frag.appendChild(tr);
      });
      tbody.replaceChildren(frag);
      empty.hidden = rows.length !== 0;
      empty.textContent = visible.length ? 'No attendance for this filter.' : 'No attendance recorded yet.';
    }

    [rangeSel, roleSel, clsFilter].forEach(function (s) { s.addEventListener('change', render); });

    fillClassLists(); fillRoleList(); render();
    subscribe(function () { fillClassLists(); render(); });
    setInterval(render, 60000);                                   // keeps "in the gym now" correct past midnight
    host.dispatchEvent(new CustomEvent('gtg-attendance-ready', { bubbles: true }));
  }

  function init() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-attendance-channel]'), mount);
  }
  function start() {
    var ready = pageActor() === 'admin' ? window.GTG_ADMIN_PROFILE_READY : window.GTG_TRAINER_PROFILE_READY;
    if (ready && ready.then) ready.then(init, init); else init();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
