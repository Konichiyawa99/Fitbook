/* GTG Fitness – Employee Management (owner only)
   Lists every employee from Supabase (no sample data, nothing in localStorage); search and filter the list.
   Employees only (Admin and Front Desk); trainers are managed on the Trainer Management page.
   Adding and editing happen on owneremployeeprofile.html (the + card and each card's Edit details). */
(function () {
  'use strict';

  // Fail closed: nothing is built unless the signed-in role is allowed
  if (!window.GTGAuth || !GTGAuth.guard({ page: 'Employee Management', min: 'owner' })) return;
  document.getElementById('op-skeleton').hidden = true;
  document.getElementById('op-content').hidden = false;

  var POSITIONS = ['Front Desk', 'Admin'];   // listed here; trainers are in Trainer Management
  var DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  function $(id) { return document.getElementById(id); }
  var emptyEl = $('emp-empty'), toastEl = $('op-toast');
  var searchEl = $('emp-search'), posFilter = $('emp-position-filter'), statusFilter = $('emp-status-filter');

  /* ---------- helpers ---------- */
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;   // textContent keeps typed text from injecting markup
    return n;
  }
  function fmtTime(t) {
    if (!t) return '\u2014';
    var p = t.split(':'), h = +p[0];
    return (((h + 11) % 12) + 1) + ':' + p[1] + ' ' + (h < 12 ? 'AM' : 'PM');
  }
  function fmtDate(iso) {
    if (!iso) return '\u2014';
    var p = iso.split('-');
    return new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' });
  }
  function fullName(e) { return e.last + ', ' + e.first; }
  function initials(e) { return ((e.first || '').charAt(0) + (e.last || '').charAt(0)).toUpperCase() || '?'; }

  var toastTimer;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.hidden = true; }, 4200);
  }

  /* ---------- data (Supabase) ----------
     tbl_employee + its login (tbl_user) + role rows (tbl_trainer / tbl_admin / tbl_owner).
     Owners are not listed. Run setups/supabase-employee-management.sql once first. */
  var COLS = 'employeeid,userid,firstname,lastname,phonenumber,profile_image_url,position,status,bio,' +
    'shift_start,shift_end,work_days,hire_date,tbl_user(email),' +
    'tbl_trainer(trainerid),tbl_admin(adminid),tbl_owner(ownerid)';

  function one(x) { return Array.isArray(x) ? x[0] : x; }
  function hhmm(t) { return t ? String(t).slice(0, 5) : ''; }

  function fromRow(r) {
    var ad = one(r.tbl_admin), user = one(r.tbl_user) || {};
    var position = ad ? 'Admin' : (r.position || 'Front Desk');
    var src = r;
    return {
      id: String(r.employeeid), employeeId: r.employeeid, isTrainer: !!one(r.tbl_trainer),
      first: r.firstname || '', last: r.lastname || '', position: position,
      status: r.status || 'Active', email: user.email || '', phone: r.phonenumber || '',
      photo: r.profile_image_url || '', bio: r.bio || '',
      start: hhmm(src.shift_start), end: hhmm(src.shift_end),
      days: Array.isArray(src.work_days) ? src.work_days : [1, 2, 3, 4, 5], hired: r.hire_date || '',
      isOwner: !!one(r.tbl_owner)
    };
  }

  function client() {
    return Promise.resolve(window.GTG_AUTH_READY).then(function (a) {
      if (a && a.client) return a.client;
      if (window.GTG_SUPABASE_READY) return window.GTG_SUPABASE_READY;
      throw new Error('The Supabase client is not loaded on this page.');
    });
  }

  function loadEmployees() {
    return client().then(function (c) {
      return c.from('tbl_employee').select(COLS).order('lastname', { ascending: true });
    }).then(function (res) {
      if (res.error) throw res.error;
      // Employees only: owners and trainers are not listed here
      return (res.data || []).map(fromRow).filter(function (e) {
        return !e.isOwner && !e.isTrainer && e.position !== 'Trainer';
      });
    });
  }

  var employees = [];

  /* ---------- rendering (same card + arrow design as Trainer Management) ---------- */
  var grid = $('emp-grid');
  var openId = null;
  var COLORS = ['#16324f', '#1f6f8b', '#2fae48', '#7a4fb5', '#c4243a', '#b7791f'];

  // initials tile used in the photo slot (employees have no photo yet)
  function avatarSrc(e) {
    var n = 0, key = e.id || fullName(e);
    for (var i = 0; i < key.length; i++) n = (n + key.charCodeAt(i)) % COLORS.length;
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><rect width="400" height="400" fill="' + COLORS[n] + '"/>' +
      '<text x="200" y="200" fill="#fff" font-family="Arial,sans-serif" font-size="150" font-weight="700" text-anchor="middle" dominant-baseline="central">' +
      initials(e).replace(/[<>&]/g, '') + '</text></svg>';
    return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
  }

  function chevron() {
    var s = el('span');
    s.setAttribute('aria-hidden', 'true');
    s.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"></path></svg>';
    return s;
  }

  function statusChip(s) {
    return el('span', 'tm-chip ' + (s === 'Active' ? 'tm-chip--ok' : s === 'On leave' ? 'tm-chip--warn' : 'tm-chip--bad'), s);
  }

  function fact(dl, label, value) { dl.appendChild(el('dt', '', label)); dl.appendChild(el('dd', '', value)); }

  function buildDetails(e) {
    // same structure as the trainer card: status chip top right, bio, facts, Edit details bottom right
    var panel = el('div', 'tm-panel tm-details');
    var top = el('div', 'tm-details__top');
    var chip = statusChip(e.status);
    chip.style.marginLeft = 'auto';
    top.appendChild(chip);
    panel.appendChild(top);
    panel.appendChild(el('p', 'tm-bio', e.bio || 'No bio yet.'));

    var days = Array.isArray(e.days) ? e.days : [1, 2, 3, 4, 5];
    var works = days.length === 7 ? 'Every day'
      : (days.length ? days.slice().sort().map(function (d) { return DAY_NAMES[d]; }).join(', ') : 'No set days');
    var dl = el('dl', 'tm-facts');
    fact(dl, 'Shift', e.start && e.end ? fmtTime(e.start) + ' \u2013 ' + fmtTime(e.end) : '\u2014');
    fact(dl, 'Works', works);
    fact(dl, 'Email', e.email || '\u2014');
    fact(dl, 'Phone number', e.phone || '\u2014');
    panel.appendChild(dl);

    var actions = el('div', 'tm-details__actions');
    var edit = el('a', 'tm-btn tm-btn--primary', 'Edit details');
    edit.href = 'owneremployeeprofile.html?id=' + encodeURIComponent(e.employeeId);
    actions.appendChild(edit);
    panel.appendChild(actions);
    return panel;
  }

  function buildCard(e) {
    var isOpen = openId === e.id;
    var card = el('article', 'trainer-card tm-card' + (isOpen ? ' is-open' : ''));
    var row = el('div', 'tm-card__row');
    var main = el('div', 'tm-card__main');
    main.appendChild(el('h2', 'trainer-card__name', e.first + ' ' + e.last));

    var wrap = el('div', 'tm-card__photo-wrap');
    var img = el('img', 'trainer-card__photo');
    img.src = e.photo || avatarSrc(e); img.alt = fullName(e) + (e.photo ? ' photo' : ' initials');
    var toggle = el('button', 'tm-card__toggle');
    toggle.type = 'button';
    toggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    toggle.setAttribute('aria-label', (isOpen ? 'Hide details for ' : 'Show details for ') + fullName(e));
    toggle.appendChild(chevron());
    toggle.addEventListener('click', function () { openId = isOpen ? null : e.id; render(); });
    wrap.appendChild(img); wrap.appendChild(toggle);
    main.appendChild(wrap);

    var tags = el('ul', 'tag-list');
    tags.appendChild(el('li', 'tag tag--emp', e.position));
    main.appendChild(tags);

    row.appendChild(main);
    if (isOpen) row.appendChild(buildDetails(e));
    card.appendChild(row);
    return card;
  }

  // the + card opens the full Add Employee page (profile form + availability calendar)
  function buildAddCard() {
    var a = el('a', 'trainer-card tm-card tm-add-card');
    a.href = 'owneremployeeprofile.html?new=1'; a.setAttribute('aria-label', 'Add a new employee');
    a.appendChild(el('span', 'tm-add-card__plus', '+'));
    return a;
  }

  function render() {
    var q = searchEl.value.trim().toLowerCase();
    var shown = employees.filter(function (e) {
      if (posFilter.value && e.position !== posFilter.value) return false;
      if (statusFilter.value && e.status !== statusFilter.value) return false;
      if (!q) return true;
      return [fullName(e), e.email, e.phone, e.position].join(' ').toLowerCase().indexOf(q) !== -1;
    }).sort(function (a, b) { return fullName(a).localeCompare(fullName(b)); });

    grid.innerHTML = '';
    shown.forEach(function (e) { grid.appendChild(buildCard(e)); });
    grid.appendChild(buildAddCard());

    emptyEl.hidden = shown.length !== 0 || !employees.length && !q && !posFilter.value && !statusFilter.value;
    if (!shown.length && employees.length) emptyEl.textContent = 'No employees match your search or filters.';
  }

  POSITIONS.forEach(function (p) { posFilter.appendChild(el('option', '', p)); });

  /* ---------- wiring ---------- */
  [searchEl, posFilter, statusFilter].forEach(function (c) { c.addEventListener('input', render); });
  document.addEventListener('click', function (ev) {
    document.querySelectorAll('details.settings-menu[open]').forEach(function (d) {
      if (!d.contains(ev.target)) d.removeAttribute('open');
    });
  });

  function showLoading(msg) {
    grid.innerHTML = '';
    emptyEl.hidden = false;
    emptyEl.textContent = msg;
  }

  showLoading('Loading employees\u2026');
  loadEmployees().then(function (list) {
    employees = list;
    render();
    if (!employees.length) { emptyEl.hidden = false; emptyEl.textContent = 'No employees yet. Press + to add one.'; }
  }).catch(function (err) {
    console.error('Could not load employees:', err);
    var msg = err && /column|position|status|hire_date|work_days/i.test(err.message || '')
      ? 'Employees could not be loaded. Run setups/supabase-employee-management.sql in Supabase, then reload.'
      : 'Employees could not be loaded right now. Please try again later.';
    showLoading(msg);
  });
})();
