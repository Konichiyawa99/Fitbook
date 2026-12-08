/* GTG Fitness – Employee Management (owner only)
   Add, edit and delete employees; search and filter the list.
   Employees are stored in localStorage under "gtg_employees". */
(function () {
  'use strict';

  // Fail closed: nothing is built unless the signed-in role is allowed
  if (!window.GTGAuth || !GTGAuth.guard({ page: 'Employee Management', min: 'owner' })) return;
  document.getElementById('op-skeleton').hidden = true;
  document.getElementById('op-content').hidden = false;

  var KEY = 'gtg_employees';
  var POSITIONS = ['Admin', 'Front Desk', 'Maintenance', 'Cleaner', 'Sales', 'Other'];

  function $(id) { return document.getElementById(id); }
  var emptyEl = $('emp-empty'), toastEl = $('op-toast');
  var searchEl = $('emp-search'), posFilter = $('emp-position-filter'), statusFilter = $('emp-status-filter');
  var modal = $('emp-modal'), form = $('emp-form'), errorEl = $('emp-error'), confirmModal = $('confirm-modal');
  var f = {
    last: $('emp-last'), first: $('emp-first'), position: $('emp-position'), status: $('emp-status'),
    email: $('emp-email'), phone: $('emp-phone'), start: $('emp-start'), end: $('emp-end'), hired: $('emp-hired')
  };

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
    toastTimer = setTimeout(function () { toastEl.hidden = true; }, 2600);
  }

  /* ---------- data ---------- */
  function seed() {
    function e(id, last, first, position, start, end, hired, status) {
      return { id: id, last: last, first: first, position: position, email: '', phone: '',
               start: start, end: end, hired: hired, status: status };
    }
    // Sample staff so the page isn't empty. Edit or delete them freely.
    return [
      e('e1', 'Santos', 'Rue', 'Admin', '08:00', '17:00', '2025-01-06', 'Active'),
      e('e2', 'Reyes', 'Marco', 'Front Desk', '06:00', '14:00', '2025-03-17', 'Active'),
      e('e3', 'Dela Cruz', 'Anna', 'Front Desk', '14:00', '22:00', '2025-06-02', 'Active'),
      e('e4', 'Bautista', 'Joel', 'Maintenance', '09:00', '18:00', '2025-08-11', 'On leave'),
      e('e5', 'Lim', 'Carla', 'Cleaner', '05:00', '13:00', '2026-01-12', 'Active')
    ];
  }
  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw !== null) { var list = JSON.parse(raw); if (Array.isArray(list)) return list; }
    } catch (err) { /* use the sample staff */ }
    return seed();
  }
  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify(employees)); return true; } catch (err) { return false; }
  }
  var employees = load();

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
    var panel = el('div', 'tm-panel tm-details');
    var top = el('div', 'tm-details__top');
    top.appendChild(statusChip(e.status));
    panel.appendChild(top);

    var dl = el('dl', 'tm-facts');
    fact(dl, 'Position', e.position);
    fact(dl, 'Shift', e.start && e.end ? fmtTime(e.start) + ' \u2013 ' + fmtTime(e.end) : '\u2014');
    fact(dl, 'Hired', fmtDate(e.hired));
    fact(dl, 'Email', e.email || '\u2014');
    fact(dl, 'Phone', e.phone || '\u2014');
    panel.appendChild(dl);

    var actions = el('div', 'tm-details__actions');
    var edit = el('button', 'tm-btn tm-btn--primary', 'Edit details');
    edit.type = 'button';
    edit.addEventListener('click', function () { openForm(e); });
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
    img.src = avatarSrc(e); img.alt = fullName(e) + ' initials';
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

  function buildAddCard() {
    var a = el('a', 'trainer-card tm-card tm-add-card');
    a.href = '#'; a.setAttribute('role', 'button'); a.setAttribute('aria-label', 'Add a new employee');
    a.appendChild(el('span', 'tm-add-card__plus', '+'));
    a.addEventListener('click', function (ev) { ev.preventDefault(); openForm(null); });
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

  /* ---------- add / edit ---------- */
  POSITIONS.forEach(function (p) {
    f.position.appendChild(el('option', '', p));
    posFilter.appendChild(el('option', '', p));
  });

  var editing = null;
  function showError(msg, focusEl) { errorEl.textContent = msg; errorEl.hidden = false; if (focusEl) focusEl.focus(); }

  function openForm(e) {
    editing = e || null;
    form.reset();
    errorEl.hidden = true;
    $('emp-modal-title').textContent = e ? 'Edit Employee' : 'Add Employee';
    $('emp-save').textContent = e ? 'Save changes' : 'Add employee';
    $('emp-delete').style.display = e ? '' : 'none';   // Delete only shows when editing an existing employee
    if (e) {
      f.last.value = e.last; f.first.value = e.first; f.position.value = e.position; f.status.value = e.status;
      f.email.value = e.email; f.phone.value = e.phone; f.start.value = e.start; f.end.value = e.end; f.hired.value = e.hired;
    } else {
      f.position.value = 'Front Desk'; f.status.value = 'Active';
    }
    modal.showModal();
    f.last.focus();
  }

  $('emp-close').addEventListener('click', function () { modal.close(); });
  $('emp-cancel').addEventListener('click', function () { modal.close(); });
  $('emp-delete').addEventListener('click', function () {
    var target = editing;
    if (!target) return;
    modal.close();
    confirmDelete(target);
  });

  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var last = f.last.value.trim().replace(/\s+/g, ' ');
    var first = f.first.value.trim().replace(/\s+/g, ' ');
    var email = f.email.value.trim();
    var phone = f.phone.value.trim();

    if (!last) { showError('Please enter a last name.', f.last); return; }
    if (!first) { showError('Please enter a first name.', f.first); return; }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { showError('That email address doesn\u2019t look right.', f.email); return; }
    if (phone && !/^[0-9+()\-\s]{7,20}$/.test(phone)) { showError('Phone numbers can only use digits, spaces, + ( ) and -.', f.phone); return; }
    if ((f.start.value || f.end.value) && (!f.start.value || !f.end.value || f.start.value === f.end.value)) {
      showError('Set both shift times, and make them different.', f.start); return;
    }

    var values = {
      last: last, first: first, position: f.position.value, status: f.status.value,
      email: email, phone: phone, start: f.start.value, end: f.end.value, hired: f.hired.value
    };

    if (editing) {
      var before = {};
      Object.keys(values).forEach(function (k) { before[k] = editing[k]; });
      Object.assign(editing, values);
      if (!persist()) { Object.assign(editing, before); showError('Could not save. Browser storage may be full.'); return; }
      toast('Changes saved');
    } else {
      var fresh = Object.assign({ id: 'e' + Date.now() }, values);
      employees.push(fresh);
      if (!persist()) { employees.pop(); showError('Could not save. Browser storage may be full.'); return; }
      toast(fullName(fresh) + ' added');
    }
    modal.close();
    render();
  });

  /* ---------- delete ---------- */
  var pendingConfirm = null;
  function confirmDelete(e) {
    $('confirm-title').textContent = 'Delete ' + fullName(e) + '?';
    $('confirm-msg').textContent = 'This removes them from the employee list. This can\u2019t be undone.';
    pendingConfirm = function () {
      employees = employees.filter(function (x) { return x.id !== e.id; });
      persist();
      if (openId === e.id) openId = null;
      render();
      toast(fullName(e) + ' deleted');
    };
    confirmModal.showModal();
  }
  $('confirm-ok').addEventListener('click', function () {
    var run = pendingConfirm; pendingConfirm = null; confirmModal.close(); if (run) run();
  });
  $('confirm-cancel').addEventListener('click', function () { pendingConfirm = null; confirmModal.close(); });

  /* ---------- wiring ---------- */
  [searchEl, posFilter, statusFilter].forEach(function (c) { c.addEventListener('input', render); });
  [modal, confirmModal].forEach(function (d) {
    d.addEventListener('click', function (ev) { if (ev.target === d) d.close(); });
  });
  document.addEventListener('click', function (ev) {
    document.querySelectorAll('details.settings-menu[open]').forEach(function (d) {
      if (!d.contains(ev.target)) d.removeAttribute('open');
    });
  });

  render();
})();
