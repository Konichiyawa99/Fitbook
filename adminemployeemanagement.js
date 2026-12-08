/* GTG Fitness – Employee Management (owner only)
   Add, edit and delete employees and their login accounts; search and filter the list.
   Employees are stored in localStorage under "gtg_employees", logins in "gtg_accounts" (accounts.js). */
(function () {
  'use strict';

  // Fail closed: nothing is built unless the signed-in role is allowed
  if (!window.GTGAuth || !GTGAuth.guard({ page: 'Employee Management', min: 'owner' })) return;
  document.getElementById('op-skeleton').hidden = true;
  document.getElementById('op-content').hidden = false;

  var KEY = 'gtg_employees';
  var POSITIONS = ['Admin', 'Front Desk', 'Trainer', 'Cleaner'];
  var ROLES = { 'Admin': 'admin', 'Trainer': 'trainer' };
  var LOGIN_POSITIONS = ['Trainer', 'Admin'];   // only these get a login account
  var DEFAULT_POSITION = 'Front Desk';   // used for new employees and for old saved entries with a removed position

  function $(id) { return document.getElementById(id); }
  var body = $('emp-body'), emptyEl = $('emp-empty'), toastEl = $('op-toast');
  var searchEl = $('emp-search'), posFilter = $('emp-position-filter'), statusFilter = $('emp-status-filter');
  var modal = $('emp-modal'), form = $('emp-form'), errorEl = $('emp-error'), confirmModal = $('confirm-modal');
  var saveBtn = $('emp-save');
  var f = {
    last: $('emp-last'), first: $('emp-first'), middle: $('emp-middle'),
    address: $('emp-address'), creds: $('emp-creds'), position: $('emp-position'), status: $('emp-status'),
    email: $('emp-email'), phone: $('emp-phone'), start: $('emp-start'), end: $('emp-end'), hired: $('emp-hired'),
    pass: $('emp-pass'), pass2: $('emp-pass2')
  };

  /* ---------- helpers ---------- */
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;   // textContent keeps typed text from injecting markup
    return n;
  }
  function fmtTime(t) {
    if (!t) return '—';
    var p = t.split(':'), h = +p[0];
    return (((h + 11) % 12) + 1) + ':' + p[1] + ' ' + (h < 12 ? 'AM' : 'PM');
  }
  function fmtDate(iso) {
    if (!iso) return '—';
    var p = iso.split('-');
    return new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' });
  }
  function fullName(e) { return e.last + ', ' + e.first + (e.middle ? ' ' + e.middle.charAt(0).toUpperCase() + '.' : ''); }
  function initials(e) { return ((e.first || '').charAt(0) + (e.last || '').charAt(0)).toUpperCase() || '?'; }
  function accountOf(e) { return e && e.accountId ? GTG_ACCOUNTS.findById(e.accountId) : null; }

  async function registerStaff(values, password) {
    var owner = await window.GTG_SUPABASE_READY;
    var config = window.GTG_SUPABASE_CONFIG;
    // This isolated client never replaces the owner's tab session.
    var signup = window.supabase.createClient(config.url, config.anonKey, {
      auth: { storageKey: 'gtg-employee-signup-' + Date.now() + '-' + Math.random().toString(36).slice(2),
        persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
    });
    var created = await signup.auth.signUp({
      email: values.email, password: password,
      options: { data: { first_name: values.first, last_name: values.last,
        username: values.first + ' ' + values.last } }
    });
    if (created.error) throw created.error;
    if (!created.data || !created.data.user) throw new Error('Supabase did not create a login.');
    var registered = await owner.rpc('register_employee_account', {
      p_auth_id: created.data.user.id, p_email: values.email,
      p_role: ROLES[values.position], p_first: values.first, p_last: values.last,
      p_phone: values.phone || null, p_address: values.address || null,
      p_shift_start: values.start || null, p_shift_end: values.end || null
    });
    if (registered.error) {
      throw new Error('Login created, but the employee record could not be linked: ' + registered.error.message);
    }
    return { id: created.data.user.id, employeeId: registered.data };
  }
  async function changeStaffRole(employeeId, position) {
    var client = await window.GTG_SUPABASE_READY;
    var result = await client.rpc('change_employee_role', {
      p_employee_id: employeeId, p_role: ROLES[position]
    });
    if (result.error) throw new Error('Could not change the database role: ' + result.error.message);
    return null;
  }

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
      e('e4', 'Bautista', 'Joel', 'Trainer', '09:00', '18:00', '2025-08-11', 'On leave'),
      e('e5', 'Lim', 'Carla', 'Trainer', '05:00', '13:00', '2026-01-12', 'Active')
    ];
  }

  // Old saved lists may still use positions that no longer exist (Maintenance, Sales, Other).
  // Those are moved to the default position so every employee matches the dropdown and the filter.
  function fixPositions(list) {
    var changed = false;
    list.forEach(function (e) {
      if (POSITIONS.indexOf(e.position) === -1) { e.position = DEFAULT_POSITION; changed = true; }
    });
    return changed;
  }

  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw !== null) {
        var list = JSON.parse(raw);
        if (Array.isArray(list)) {
          if (fixPositions(list)) {
            try { localStorage.setItem(KEY, JSON.stringify(list)); } catch (err2) { /* ignore */ }
          }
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

  /* ---------- rendering ---------- */
  var ICON_EDIT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"></path><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"></path></svg>';
  var ICON_TRASH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"></path><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path></svg>';

  function statusChip(s) {
    return el('span', 'op-chip ' + (s === 'Active' ? 'op-chip--ok' : s === 'On leave' ? 'op-chip--warn' : 'op-chip--bad'), s);
  }

  function buildRow(e) {
    var tr = el('tr');

    var who = el('td');
    var person = el('div', 'op-person');
    var av = el('span', 'op-avatar', initials(e));
    av.setAttribute('aria-hidden', 'true');
    var txt = el('div');
    txt.appendChild(el('strong', '', fullName(e)));
    txt.appendChild(el('span', '', (e.email || 'No email') + (e.accountId ? ' · has login' : '')));
    person.appendChild(av);
    person.appendChild(txt);
    who.appendChild(person);
    tr.appendChild(who);

    var pos = el('td'); pos.appendChild(el('span', 'op-chip', e.position)); tr.appendChild(pos);
    tr.appendChild(el('td', '', e.start && e.end ? fmtTime(e.start) + ' – ' + fmtTime(e.end) : '—'));
    tr.appendChild(el('td', '', e.phone || '—'));
    tr.appendChild(el('td', '', fmtDate(e.hired)));
    var st = el('td'); st.appendChild(statusChip(e.status)); tr.appendChild(st);

    var actions = el('td');
    var wrap = el('div', 'op-actions');
    var edit = el('button', 'op-icon-btn');
    edit.type = 'button'; edit.title = 'Edit'; edit.innerHTML = ICON_EDIT;
    edit.setAttribute('aria-label', 'Edit ' + fullName(e));
    edit.addEventListener('click', function () { openForm(e); });
    var del = el('button', 'op-icon-btn op-icon-btn--danger');
    del.type = 'button'; del.title = 'Delete'; del.innerHTML = ICON_TRASH;
    del.setAttribute('aria-label', 'Delete ' + fullName(e));
    del.addEventListener('click', function () { confirmDelete(e); });
    wrap.appendChild(edit); wrap.appendChild(del);
    actions.appendChild(wrap);
    tr.appendChild(actions);
    return tr;
  }

  function render() {
    var q = searchEl.value.trim().toLowerCase();
    var shown = employees.filter(function (e) {
      if (posFilter.value && e.position !== posFilter.value) return false;
      if (statusFilter.value && e.status !== statusFilter.value) return false;
      if (!q) return true;
      return [fullName(e), e.email, e.phone, e.position].join(' ').toLowerCase().indexOf(q) !== -1;
    }).sort(function (a, b) { return fullName(a).localeCompare(fullName(b)); });

    body.innerHTML = '';
    shown.forEach(function (e) { body.appendChild(buildRow(e)); });

    $('stat-total').textContent = employees.length;
    $('stat-active').textContent = employees.filter(function (e) { return e.status === 'Active'; }).length;
    $('stat-leave').textContent = employees.filter(function (e) { return e.status === 'On leave'; }).length;

    emptyEl.hidden = shown.length !== 0;
    if (!shown.length) {
      emptyEl.textContent = employees.length ? 'No employees match your search or filters.'
                                              : 'No employees yet. Click “Add Employee” to add the first one.';
    }
  }

  /* ---------- add / edit ---------- */
  POSITIONS.forEach(function (p) {
    f.position.appendChild(el('option', '', p));
    posFilter.appendChild(el('option', '', p));
  });

  var editing = null;
  function showError(msg, focusEl) { errorEl.textContent = msg; errorEl.hidden = false; if (focusEl) focusEl.focus(); }
  function setPasswordType(type) { f.pass.type = type; f.pass2.type = type; }

  // The login section only appears for positions that get an account
  function showLoginSection() {
    var show = LOGIN_POSITIONS.indexOf(f.position.value) !== -1;
    Array.prototype.forEach.call(form.querySelectorAll('[data-login]'), function (n) { n.style.display = show ? '' : 'none'; });
    $('emp-login-hint').textContent = editing && editing.accountId && !accountOf(editing)
      ? 'Position changes update this Supabase account. Email and password changes require Supabase Auth.'
      : accountOf(editing) ? 'Leave the password blank to keep the current one.'
      : editing ? 'No Account yet. Enter an email and password to create one.'
      : 'The employee will sign in with this email and password.';
  }

  function openForm(e) {
    editing = e || null;
    form.reset();
    errorEl.hidden = true;
    saveBtn.disabled = false;
    setPasswordType('password');
    $('emp-modal-title').textContent = e ? 'Edit Employee' : 'Add Employee';
    saveBtn.textContent = e ? 'Save changes' : 'Add employee';
    if (e) {
      ['last', 'first', 'middle', 'address', 'position', 'status', 'email', 'phone', 'start', 'end', 'hired']
        .forEach(function (k) { f[k].value = e[k] || ''; });
      f.creds.value = e.credentials || '';
    } else {
      f.position.value = 'Trainer'; f.status.value = 'Active';
    }
    showLoginSection();
    modal.showModal();
    f.first.focus();
  }

  $('add-employee-btn').addEventListener('click', function () { openForm(null); });
  $('emp-close').addEventListener('click', function () { modal.close(); });
  $('emp-cancel').addEventListener('click', function () { modal.close(); });
  $('emp-show').addEventListener('change', function () { setPasswordType(this.checked ? 'text' : 'password'); });
  f.position.addEventListener('change', showLoginSection);

  function tidy(input) { return input.value.trim().replace(/\s+/g, ' '); }

  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    if (saveBtn.disabled) return;
    if (!window.GTG_ACCOUNTS) { showError('accounts.js did not load. Put it in the same folder as this page.'); return; }
    var target = editing;
    var account = accountOf(target);
    var pass = f.pass.value;
    var values = {
      first: tidy(f.first), middle: tidy(f.middle), last: tidy(f.last), phone: f.phone.value.trim(),
      address: tidy(f.address), credentials: tidy(f.creds),
      position: f.position.value, status: f.status.value, email: f.email.value.trim(),
      start: f.start.value, end: f.end.value, hired: f.hired.value
    };
    var loginAllowed = LOGIN_POSITIONS.indexOf(values.position) !== -1;
    if (target && target.employeeId && (pass || f.pass2.value || values.email !== target.email)) {
      showError('This login is registered in Supabase. Email and password changes need a separate account update.', f.email);
      return;
    }
    if (target && target.employeeId && !ROLES[values.position]) {
      showError('A registered Admin or Trainer account must keep one of those positions.', f.position);
      return;
    }
    if (!loginAllowed) values.email = (target && target.email) || '';   // ignore anything left in the hidden field
    // Moving someone out of Trainer/Admin removes their login
    var dropLogin = !!account && !loginAllowed;
    var needsLogin = loginAllowed && (!target || !!account || !!pass || !!f.pass2.value);

    if (!values.first) { showError('Please enter a first name.', f.first); return; }
    if (!values.last) { showError('Please enter a last name.', f.last); return; }
    if (values.phone && !/^[0-9+()\-\s]{7,20}$/.test(values.phone)) { showError('Phone numbers can only use digits, spaces, + ( ) and -.', f.phone); return; }
    if ((values.start || values.end) && (!values.start || !values.end || values.start === values.end)) {
      showError('Set both shift times, and make them different.', f.start); return;
    }
    if (needsLogin && !values.email) { showError('Enter an email for the login account.', f.email); return; }
    if (values.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) { showError('That email address doesn’t look right.', f.email); return; }
    if (needsLogin && (!account || pass || f.pass2.value)) {
      if (pass.length < 8) { showError('Password must be at least 8 characters.', f.pass); return; }
      if (pass !== f.pass2.value) { showError('Passwords do not match.', f.pass2); return; }
    }

    errorEl.hidden = true;
    saveBtn.disabled = true;

    var login = {
      role: ROLES[values.position], first: values.first, middle: values.middle, last: values.last,
      email: values.email, phone: values.phone, active: values.status !== 'Inactive'
    };
    var work = target && target.employeeId && values.position !== target.position
      ? changeStaffRole(target.employeeId, values.position)
      : !target && loginAllowed ? registerStaff(values, pass)
      : !needsLogin ? Promise.resolve(null)
      : account ? GTG_ACCOUNTS.update(account.id, login, pass)
      : GTG_ACCOUNTS.create(login, pass);

    work.then(function (saved) {
      var record = Object.assign({ id: 'e' + Date.now() }, target, values);
      if (saved) record.accountId = saved.id;
      if (saved && saved.employeeId) record.employeeId = saved.employeeId;
      if (dropLogin) delete record.accountId;

      var previous = employees;
      employees = target ? employees.map(function (x) { return x.id === target.id ? record : x; })
                         : employees.concat(record);
      if (!persist()) {
        employees = previous;
        if (saved && !account && !saved.employeeId) GTG_ACCOUNTS.remove(saved.id);
        throw new Error('Could not save. Browser storage may be full.');
      }
      if (dropLogin) GTG_ACCOUNTS.remove(account.id);
      modal.close();
      render();
      toast(target ? 'Changes saved' : fullName(record) + ' added');
    }).catch(function (err) {
      showError(err.message);
      saveBtn.disabled = false;
    });
  });

  /* ---------- delete ---------- */
  var pendingConfirm = null;
  function confirmDelete(e) {
    if (e.employeeId) {
      toast('Supabase accounts must be removed by an administrator in Supabase.');
      return;
    }
    $('confirm-title').textContent = 'Delete ' + fullName(e) + '?';
    $('confirm-msg').textContent = 'This removes them from the employee list' + (e.accountId ? ' and deletes their login' : '') + '. This can’t be undone.';
    pendingConfirm = function () {
      employees = employees.filter(function (x) { return x.id !== e.id; });
      if (persist() && e.accountId) GTG_ACCOUNTS.remove(e.accountId);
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
