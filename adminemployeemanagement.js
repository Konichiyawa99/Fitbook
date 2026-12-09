/* GTG Fitness – Employee Management (owner only)
   Lists every employee from Supabase (no sample data, nothing in localStorage); search and filter the list.
   Employees only (Admin and Front Desk); trainers are managed on the Trainer Management page.
   The + card opens an "Add Employee" pop-up on this page:
     Admin / Trainer  -> asks for email + password and creates their login account
     Front Desk       -> saved as an employee record only (no login)
   Editing an existing employee still happens on owneremployeeprofile.html. */
(function () {
  'use strict';

  // Fail closed: nothing is built unless the signed-in role is allowed
  if (!window.GTGAuth || !GTGAuth.guard({ page: 'Employee Management', min: 'owner' })) return;
  document.getElementById('op-skeleton').hidden = true;
  document.getElementById('op-content').hidden = false;

  var POSITIONS = ['Front Desk', 'Admin'];   // listed here; trainers are in Trainer Management
  var LOGIN_POSITIONS = ['Admin', 'Trainer'];   // these get a login account when added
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

  // the + card keeps its look (it is still a link); clicking it opens the Add Employee pop-up
  function buildAddCard() {
    var a = el('a', 'trainer-card tm-card tm-add-card');
    a.setAttribute('aria-label', 'Add a new employee');
    if (addModal) {
      a.href = '#add-employee';
      a.setAttribute('role', 'button');
      a.addEventListener('click', function (ev) { ev.preventDefault(); openAdd(); });
    } else {
      a.href = 'owneremployeeprofile.html?new=1';   // fallback if the pop-up markup is not on the page
    }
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

  /* ---------- add employee pop-up (opened by the + card) ---------- */
  var addModal = $('emp-add-modal');
  var addForm = $('emp-add-form'), addErr = $('emp-add-error'), addSave = $('emp-add-save'), loginBox = $('emp-add-login');
  var f = {};
  ['first', 'last', 'position', 'status', 'phone', 'start', 'end', 'hired', 'email', 'pass', 'pass2'].forEach(function (k) { f[k] = $('add-' + k); });

  function needsLogin() { return LOGIN_POSITIONS.indexOf(f.position.value) !== -1; }
  function addError(msg, focusEl) { addErr.textContent = msg; addErr.hidden = !msg; if (msg && focusEl) focusEl.focus(); }
  function syncLogin() {
    loginBox.hidden = !needsLogin();
    addSave.textContent = needsLogin() ? 'Create account' : 'Add employee';
  }

  function openAdd() {
    addForm.reset();
    addError('');
    syncLogin();
    addModal.showModal();
    f.first.focus();
  }
  function closeAdd() { if (addModal.open) addModal.close(); }

  // A second client that never stores a session, so creating the new login
  // does not sign the owner out of this tab.
  function signupClient() {
    var cfg = window.GTG_SUPABASE_CONFIG || {};
    if (!window.supabase || typeof window.supabase.createClient !== 'function') {
      throw new Error('The sign-up tool did not load. Refresh the page and try again.');
    }
    return window.supabase.createClient(cfg.url, cfg.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'gtg-signup-' + Date.now() }
    });
  }

  async function createEmployee(v) {
    var c = await client();
    var details = { status: v.status, shift_start: v.start || null, shift_end: v.end || null };
    if (v.hired) details.hire_date = v.hired;   // left out when empty so the database default (today) is used

    if (v.login) {
      var signup = await signupClient().auth.signUp({
        email: v.email, password: v.password,
        options: { data: { username: (v.first + ' ' + v.last).trim() } }
      });
      if (signup.error) throw signup.error;
      var u = signup.data && signup.data.user;
      if (!u || (Array.isArray(u.identities) && u.identities.length === 0)) throw new Error('That email already has an account.');
      var reg = await c.rpc('register_employee_account', {
        p_auth_id: u.id, p_email: v.email, p_role: v.position.toLowerCase(), p_first: v.first, p_last: v.last,
        p_phone: v.phone || null, p_address: null, p_shift_start: v.start || null, p_shift_end: v.end || null
      });
      if (reg.error) throw reg.error;
      var upd = await c.from('tbl_employee').update(Object.assign({ position: v.position }, details)).eq('employeeid', reg.data);
      if (upd.error) throw upd.error;
      return reg.data;
    }

    // Front Desk: an employee record only, no login
    var ins = await c.from('tbl_employee').insert(Object.assign({
      firstname: v.first, lastname: v.last, phonenumber: v.phone || null, position: v.position
    }, details)).select('employeeid').maybeSingle();
    if (ins.error) throw ins.error;
    if (!ins.data) throw new Error('The employee could not be saved (no permission).');
    return ins.data.employeeid;
  }

  var adding = false;
  if (addModal) {
    f.position.addEventListener('change', syncLogin);
    $('emp-add-close').addEventListener('click', closeAdd);
    $('emp-add-cancel').addEventListener('click', closeAdd);
    addModal.addEventListener('click', function (ev) { if (ev.target === addModal) closeAdd(); });

    addForm.addEventListener('submit', async function (ev) {
      ev.preventDefault();
      if (adding) return;
      var first = f.first.value.trim().replace(/\s+/g, ' '), last = f.last.value.trim().replace(/\s+/g, ' ');
      var phone = f.phone.value.trim(), email = f.email.value.trim().toLowerCase();
      var login = needsLogin();

      if (!first) return addError('Please enter a first name.', f.first);
      if (!last) return addError('Please enter a last name.', f.last);
      if (phone && !/^[0-9+()\-\s]{7,20}$/.test(phone)) return addError('Phone numbers can only use digits, spaces, + ( ) and -.', f.phone);
      if ((f.start.value || f.end.value) && (!f.start.value || !f.end.value || f.start.value === f.end.value)) {
        return addError('Set both shift times, and make them different.', f.start);
      }
      if (login) {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return addError('Enter a valid login email for this ' + f.position.value + '.', f.email);
        if (f.pass.value.length < 8) return addError('Password must be at least 8 characters.', f.pass);
        if (f.pass.value !== f.pass2.value) return addError('Passwords do not match.', f.pass2);
      }

      var values = {
        first: first, last: last, position: f.position.value, phone: phone,
        status: f.status.value, hired: f.hired.value,
        start: f.start.value, end: f.end.value, login: login, email: email, password: f.pass.value
      };
      adding = true;
      addSave.disabled = true;
      var label = addSave.textContent;
      addSave.textContent = 'Saving\u2026';
      addError('');
      try {
        await createEmployee(values);
        f.pass.value = ''; f.pass2.value = '';
        closeAdd();
        toast(values.position === 'Trainer'
          ? first + ' ' + last + ' was added as a trainer. You can find them in Trainer Management.'
          : first + ' ' + last + ' was added' + (login ? ' and can now log in.' : '.'));
        loadEmployees().then(function (list) { employees = list; render(); }).catch(function () { /* the list refreshes on the next visit */ });
      } catch (err) {
        console.error('Could not add the employee:', err);
        addError(err && err.message ? err.message : 'Could not add the employee.');
      } finally {
        adding = false;
        addSave.disabled = false;
        addSave.textContent = label;
      }
    });
  }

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
