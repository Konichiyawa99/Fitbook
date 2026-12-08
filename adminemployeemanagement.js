/* GTG Fitness – Employee Management (owner only)
   Add, edit and delete employees; search and filter the list.
   Adding happens in a popup (Admins also get an account, see accounts.js); editing is on the profile page.
   Employees are stored in localStorage under "gtg_employees". */
(function () {
  'use strict';

  // Fail closed: nothing is built unless the signed-in role is allowed
  if (!window.GTGAuth || !GTGAuth.guard({ page: 'Employee Management', min: 'owner' })) return;
  document.getElementById('op-skeleton').hidden = true;
  document.getElementById('op-content').hidden = false;

  var KEY = 'gtg_employees';
  var POSITIONS = ['Front Desk', 'Admin', 'Trainer'];   // the roles employees can have
  var DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  function $(id) { return document.getElementById(id); }
  var emptyEl = $('emp-empty'), toastEl = $('op-toast');
  var searchEl = $('emp-search'), posFilter = $('emp-position-filter'), statusFilter = $('emp-status-filter');
  var confirmModal = $('confirm-modal');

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
      e('e4', 'Bautista', 'Joel', 'Front Desk', '09:00', '18:00', '2025-08-11', 'On leave'),
      e('e5', 'Lim', 'Carla', 'Front Desk', '05:00', '13:00', '2026-01-12', 'Active')
    ];
  }
  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw !== null) {
        var list = JSON.parse(raw);
        if (Array.isArray(list)) {
          // older records may use roles that no longer exist: they become Front Desk
          list.forEach(function (x) { if (POSITIONS.indexOf(x.position) === -1) x.position = 'Front Desk'; });
          return list;
        }
      }
    } catch (err) { /* use the sample staff */ }
    return seed();
  }
  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify(employees)); return true; } catch (err) { return false; }
  }
  var employees = load();
  if (localStorage.getItem(KEY) === null) persist();   // save the sample staff so the profile page can open them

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
    edit.href = 'owneremployeeprofile.html?id=' + encodeURIComponent(e.id);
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

  function buildAddCard() {
    var a = el('a', 'trainer-card tm-card tm-add-card');
    a.href = '#'; a.setAttribute('role', 'button'); a.setAttribute('aria-label', 'Add a new employee');
    a.appendChild(el('span', 'tm-add-card__plus', '+'));
    a.addEventListener('click', function (ev) { ev.preventDefault(); openForm(); });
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

  /* ---------- add (popup) ---------- */
  var LOGIN_POSITIONS = ['Admin', 'Trainer'];   // positions that get an employee account
  var modal = $('emp-modal'), form = $('emp-form'), errorEl = $('emp-error'), saveBtn = $('emp-save');
  var position = $('emp-position');

  POSITIONS.forEach(function (p) {
    posFilter.appendChild(el('option', '', p));
    position.appendChild(el('option', '', p));
  });

  function showError(msg, id) { errorEl.textContent = msg; errorEl.hidden = false; if (id) $(id).focus(); }
  function val(id) { return $(id).value.trim().replace(/\s+/g, ' '); }
  function needsAccount() { return LOGIN_POSITIONS.indexOf(position.value) !== -1; }
  function setPasswordType(type) { $('emp-pass').type = type; $('emp-pass2').type = type; }

  function showAccountSection() {
    var show = needsAccount();
    Array.prototype.forEach.call(form.querySelectorAll('[data-login]'), function (n) { n.style.display = show ? '' : 'none'; });
  }

  function openForm() {
    form.reset();
    errorEl.hidden = true;
    saveBtn.disabled = false;
    setPasswordType('password');
    position.value = 'Admin';
    $('emp-login-hint').textContent = 'The employee will sign in with this email and password.';
    showAccountSection();
    modal.showModal();
    $('emp-first').focus();
  }

  position.addEventListener('change', showAccountSection);
  // numbers only: anything else typed or pasted is removed
  $('emp-phone').addEventListener('input', function () { this.value = this.value.replace(/\D/g, ''); });
  $('emp-show').addEventListener('change', function () { setPasswordType(this.checked ? 'text' : 'password'); });
  $('emp-close').addEventListener('click', function () { modal.close(); });
  $('emp-cancel').addEventListener('click', function () { modal.close(); });

  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    if (saveBtn.disabled) return;
    if (!window.GTG_ACCOUNTS) { showError('accounts.js did not load. Put it in the same folder as this page.'); return; }

    var account = needsAccount();
    var pass = $('emp-pass').value;
    var values = {
      first: val('emp-first'), middle: val('emp-middle'), last: val('emp-last'), phone: val('emp-phone'),
      address: val('emp-address'), credentials: val('emp-creds'), position: position.value, status: $('emp-status').value,
      email: account ? val('emp-email') : '', start: $('emp-start').value, end: $('emp-end').value, hired: $('emp-hired').value
    };

    if (!values.first) return showError('Please enter a first name.', 'emp-first');
    if (!values.last) return showError('Please enter a last name.', 'emp-last');
    if (values.phone && !/^\d{7,15}$/.test(values.phone)) return showError('Phone number must be 7 to 15 digits.', 'emp-phone');
    if ((values.start || values.end) && (!values.start || !values.end || values.start === values.end)) {
      return showError('Set both shift times, and make them different.', 'emp-start');
    }
    if (account) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) return showError('Enter a valid email address.', 'emp-email');
      if (pass.length < 8) return showError('Password must be at least 8 characters.', 'emp-pass');
      if (pass !== $('emp-pass2').value) return showError('Passwords do not match.', 'emp-pass2');
    }

    errorEl.hidden = true;
    saveBtn.disabled = true;
    var work = account ? GTG_ACCOUNTS.create({
      role: values.position.toLowerCase(), first: values.first, middle: values.middle, last: values.last,
      email: values.email, phone: values.phone, active: values.status !== 'Inactive'
    }, pass) : Promise.resolve(null);

    work.then(function (saved) {
      var fresh = Object.assign({ id: 'e' + Date.now() }, values);
      if (saved) fresh.accountId = saved.id;
      employees.push(fresh);
      if (!persist()) {
        employees.pop();
        if (saved) GTG_ACCOUNTS.remove(saved.id);
        throw new Error('Could not save. Browser storage may be full.');
      }
      // clear the filters so the new card is visible
      searchEl.value = ''; posFilter.value = ''; statusFilter.value = '';
      modal.close();
      render();
      toast(fullName(fresh) + ' added');
    }).catch(function (err) {
      showError(err.message);
      saveBtn.disabled = false;
    });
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
