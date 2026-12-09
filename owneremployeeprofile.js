/* GTG Fitness – Employee profile (owner only). Same layout as the trainer profile page.
   Opened from Employee Management:
     owneremployeeprofile.html?id=<employeeid>   edit an existing employee
     owneremployeeprofile.html?new=1             add a new employee
   Left: the profile form.  Right: calendar built from the employee's usual working days,
   hire date and status (updates live as the form changes).
   Saved in Supabase (run setups/supabase-employee-management.sql first):
     tbl_employee  name, phone, photo, position, status, bio, shift, working days, date hired
     tbl_user      login email (Admins and Trainers; created through register_employee_account)
   Adding an Admin or a Trainer asks for a login email and password and creates their account.
   Front Desk staff are saved as an employee record only (no login).
   Below the form: that employee's personal Check in and out Log (profile-attendance.js).
   Nothing is stored in localStorage and there is no sample data. */
(function () {
  'use strict';

  // Fail closed: nothing is built unless the signed-in role is allowed
  if (!window.GTGAuth || !GTGAuth.guard({ page: 'Employee Management', min: 'owner' })) return;

  var BUCKET = 'profile-images';
  var BACK = 'owneremployeemanagement.html';
  var TRAINERS_PAGE = 'ownertrainermanagement.html';   // trainers are listed there, not in Employee Management
  var POSITIONS = ['Front Desk', 'Admin', 'Trainer'];
  var LOGIN_POSITIONS = ['Admin', 'Trainer'];          // these get a login account when added
  var STATUSES = ['Active', 'On leave', 'Inactive'];
  var DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var DAY_NAMES_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
                'August', 'September', 'October', 'November', 'December'];
  var COLORS = ['#16324f', '#1f6f8b', '#2fae48', '#7a4fb5', '#c4243a', '#b7791f'];

  var root = document.getElementById('tp-root');
  var params = new URLSearchParams(window.location.search);
  var isNew = params.get('new') === '1';

  /* ---------- helpers ---------- */

  function needsLogin(position) { return LOGIN_POSITIONS.indexOf(position) !== -1; }

  // Builds elements without innerHTML, so typed text can never inject markup.
  function h(tag, props, kids) {
    var n = document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) {
      var v = props[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k === 'value' || k === 'checked') n[k] = v;
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : v);
    });
    (kids || []).forEach(function (c) {
      if (c === null || c === undefined) return;
      n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return n;
  }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function dateKey(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function fmtTime(t) {
    if (!t) return '';
    var p = t.split(':'), hr = +p[0];
    return (((hr + 11) % 12) + 1) + ':' + p[1] + ' ' + (hr < 12 ? 'AM' : 'PM');
  }
  function initials(e) { return ((e.first || '').charAt(0) + (e.last || '').charAt(0)).toUpperCase() || '?'; }
  function avatarSrc(e) {
    var n = 0, key = e.id || ((e.last || '') + (e.first || ''));
    for (var i = 0; i < key.length; i++) n = (n + key.charCodeAt(i)) % COLORS.length;
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><rect width="400" height="400" fill="' + COLORS[n] + '"/>' +
      '<text x="200" y="200" fill="#fff" font-family="Arial,sans-serif" font-size="150" font-weight="700" text-anchor="middle" dominant-baseline="central">' +
      initials(e).replace(/[<>&]/g, '') + '</text></svg>';
    return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
  }

  /* ---------- data (Supabase) ---------- */

  var COLS = 'employeeid,userid,firstname,lastname,phonenumber,address,profile_image_url,position,status,bio,' +
    'shift_start,shift_end,work_days,hire_date,tbl_user(email),tbl_trainer(trainerid),tbl_admin(adminid),tbl_owner(ownerid)';
  function one(x) { return Array.isArray(x) ? x[0] : x; }
  function hhmm(t) { return t ? String(t).slice(0, 5) : ''; }

  function client() {
    return Promise.resolve(window.GTG_AUTH_READY).then(function (a) {
      if (a && a.client) return a.client;
      if (window.GTG_SUPABASE_READY) return window.GTG_SUPABASE_READY;
      throw new Error('The Supabase client is not loaded on this page.');
    });
  }
  function need(res, what) {
    if (res.error) throw res.error;
    if (!res.data) throw new Error(what + ' could not be saved (no permission or not found).');
    return res.data;
  }

  function fromRow(r) {
    var user = one(r.tbl_user) || {};
    return {
      id: String(r.employeeid), employeeId: r.employeeid, hasLogin: !!r.userid,
      trainerId: one(r.tbl_trainer) ? one(r.tbl_trainer).trainerid : null, isOwner: !!one(r.tbl_owner),
      first: r.firstname || '', last: r.lastname || '',
      position: one(r.tbl_admin) ? 'Admin' : (r.position || 'Front Desk'),
      status: r.status || 'Active', email: user.email || '', phone: r.phonenumber || '',
      start: hhmm(r.shift_start), end: hhmm(r.shift_end), hired: r.hire_date || '',
      days: Array.isArray(r.work_days) ? r.work_days : [1, 2, 3, 4, 5],
      bio: r.bio || '', photo: r.profile_image_url || ''
    };
  }

  // data: URL (a freshly chosen photo) -> upload and return its public URL. Links and '' pass through.
  function uploadPhoto(c, photo) {
    if (!photo || photo.indexOf('data:') !== 0) return Promise.resolve(photo || '');
    var path = 'employees/' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7) + '.jpg';
    return fetch(photo).then(function (r) { return r.blob(); }).then(function (blob) {
      return c.storage.from(BUCKET).upload(path, blob, { cacheControl: '3600', contentType: 'image/jpeg', upsert: false });
    }).then(function (res) {
      if (res.error) throw res.error;
      return c.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
    });
  }

  // A second client that never stores a session, so creating the new login
  // does not sign the owner out of this tab.
  function signupClient() {
    var cfg = window.GTG_SUPABASE_CONFIG || {};
    return window.supabase.createClient(cfg.url, cfg.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'gtg-signup-' + Date.now() }
    });
  }

  function saveEmployee(values, password) {
    return client().then(async function (c) {
      var photoUrl = await uploadPhoto(c, values.photo);
      var row = {
        firstname: values.first, lastname: values.last, phonenumber: values.phone || null,
        status: values.status, bio: values.bio || null,
        shift_start: values.start || null, shift_end: values.end || null,
        work_days: values.days, hire_date: values.hired || null, profile_image_url: photoUrl || null
      };
      var id = emp.employeeId;

      if (isNew && needsLogin(values.position)) {
        // Admin or Trainer: create the login, then turn it into a staff account
        var signup = await signupClient().auth.signUp({
          email: values.email, password: password,
          options: { data: { username: (values.first + ' ' + values.last).trim() } }
        });
        if (signup.error) throw signup.error;
        var u = signup.data && signup.data.user;
        if (!u || (Array.isArray(u.identities) && u.identities.length === 0)) throw new Error('That email already has an account.');
        var reg = await c.rpc('register_employee_account', {
          p_auth_id: u.id, p_email: values.email, p_role: values.position.toLowerCase(), p_first: values.first, p_last: values.last,
          p_phone: values.phone || null, p_address: null, p_shift_start: values.start || null, p_shift_end: values.end || null
        });
        if (reg.error) throw reg.error;
        id = reg.data;
        row.position = values.position;
      } else if (isNew) {
        row.position = values.position;
        id = need(await c.from('tbl_employee').insert(row).select('employeeid').maybeSingle(), 'The employee').employeeid;
        return id;
      }
      need(await c.from('tbl_employee').update(row).eq('employeeid', id).select('employeeid').maybeSingle(), 'The profile');
      return id;
    });
  }

  function removeEmployee() {
    return client().then(function (c) {
      return c.rpc('remove_employee', { p_employee_id: emp.employeeId });
    }).then(function (res) { if (res.error) throw res.error; });
  }

  var today = new Date();
  var todayKey = dateKey(today);
  var emp = null;

  function notFound(msg) { root.appendChild(h('p', { class: 'trainers-empty', text: msg })); }

  if (isNew) {
    emp = { id: null, employeeId: null, hasLogin: false, first: '', last: '', position: 'Front Desk', status: 'Active',
            email: '', phone: '', start: '', end: '', hired: '', days: [], bio: '', photo: '' };   // new employee: nothing filled in yet
    start();
  } else {
    var wantedId = parseInt(params.get('id'), 10);
    if (!isFinite(wantedId)) notFound('That employee could not be found.');
    else client().then(function (c) {
      return c.from('tbl_employee').select(COLS).eq('employeeid', wantedId).maybeSingle();
    }).then(function (res) {
      if (res.error) throw res.error;
      if (!res.data) { notFound('That employee could not be found.'); return; }
      var e = fromRow(res.data);
      if (e.trainerId) { notFound('This person is a trainer. Trainers are managed in Trainer Management.'); return; }
      if (e.isOwner) { notFound('The owner profile is edited from Edit Profile in the settings menu.'); return; }
      emp = e;
      start();
    }).catch(function (err) {
      console.error('Could not load the employee:', err);
      notFound('The employee could not be loaded right now. If you just set up the project, run setups/supabase-employee-management.sql.');
    });
  }

  function start() {
  var title = document.getElementById('tp-title');
  title.textContent = isNew ? 'Add Employee' : 'Edit Employee Profile';
  document.title = title.textContent + ' · GTG Fitness';

  var startDays = Array.isArray(emp.days) ? emp.days : (isNew ? [] : [1, 2, 3, 4, 5]);   // older records have no working days yet
  var state = { year: today.getFullYear(), month: today.getMonth(), selected: todayKey };

  /* ---------- form (left) ---------- */

  var draftPhoto = emp.photo || '';
  var passIn, pass2In, emailField, passField, pass2Field, noteField, loginNote, firstIn, bioIn, fileIn, removeBtn, lastIn, posSel, statusSel, emailIn, phoneIn, startIn, endIn, hiredIn, dayBox, preview, nameLine, errorP;

  function current() {
    return {
      first: firstIn.value.trim(), last: lastIn.value.trim(), position: posSel.value, status: statusSel.value,
      start: startIn.value, end: endIn.value, hired: hiredIn.value,
      days: Array.prototype.map.call(dayBox.querySelectorAll('input:checked'), function (i) { return DAY_NAMES.indexOf(i.value); })
    };
  }
  function refresh() {
    var c = current();
    preview.src = draftPhoto || avatarSrc({ id: emp.id, first: c.first, last: c.last });
    if (removeBtn) removeBtn.hidden = !draftPhoto;
    nameLine.textContent = (c.first || c.last) ? (c.first + ' ' + c.last).trim() : 'New employee';
    drawCalendar();
  }

  function field(label, control, wide, forId) {
    return h('div', { class: 'tm-field' + (wide ? ' tm-field--wide' : '') }, [
      h('label', { 'for': forId, text: label }), control
    ]);
  }

  function buildForm() {
    firstIn = h('input', { class: 'tm-input', id: 'ep-first', type: 'text', maxlength: '40', autocomplete: 'off', value: emp.first });
    lastIn = h('input', { class: 'tm-input', id: 'ep-last', type: 'text', maxlength: '40', autocomplete: 'off', value: emp.last });
    posSel = h('select', { class: 'tm-input', id: 'ep-position' }, POSITIONS.map(function (p) { return h('option', { value: p, text: p }); }));
    posSel.value = emp.position;
    if (!isNew) posSel.disabled = true;   // logins are created on add; existing roles are not switched here
    statusSel = h('select', { class: 'tm-input', id: 'ep-status' }, STATUSES.map(function (s) { return h('option', { value: s, text: s }); }));
    statusSel.value = emp.status;
    emailIn = h('input', { class: 'tm-input', id: 'ep-email', type: 'email', maxlength: '80', autocomplete: 'off', value: emp.email || '', readonly: !isNew });
    passIn = h('input', { class: 'tm-input', id: 'ep-pass', type: 'password', minlength: '8', autocomplete: 'new-password' });
    pass2In = h('input', { class: 'tm-input', id: 'ep-pass2', type: 'password', minlength: '8', autocomplete: 'new-password' });
    phoneIn = h('input', { class: 'tm-input', id: 'ep-phone', type: 'tel', maxlength: '20', autocomplete: 'off', placeholder: '09XX XXX XXXX', value: emp.phone || '' });
    startIn = h('input', { class: 'tm-input', id: 'ep-start', type: 'time', value: emp.start || '' });
    endIn = h('input', { class: 'tm-input', id: 'ep-end', type: 'time', value: emp.end || '' });
    hiredIn = h('input', { class: 'tm-input', id: 'ep-hired', type: 'date', value: emp.hired || '' });

    dayBox = h('div', { class: 'tm-chips', role: 'group', 'aria-label': 'Usual working days' }, DAY_NAMES.map(function (d, idx) {
      return h('label', { class: 'tm-pick' }, [
        h('input', { type: 'checkbox', value: d, checked: startDays.indexOf(idx) !== -1 }),
        h('span', { text: d })
      ]);
    }));

    bioIn = h('textarea', { class: 'tm-input', id: 'ep-bio', maxlength: '300', rows: '4', placeholder: 'A short line about them (shown on their card)', text: emp.bio || '' });

    preview = h('img', { class: 'tp-preview', alt: '', src: draftPhoto || avatarSrc(emp) });
    fileIn = h('input', { type: 'file', accept: 'image/*', hidden: true, 'aria-label': 'Choose a photo' });
    fileIn.addEventListener('change', function () {
      var file = fileIn.files && fileIn.files[0];
      fileIn.value = '';
      if (!file) return;
      if (!/^image\//.test(file.type)) { showError('Please choose an image file.'); return; }
      if (file.size > 10 * 1024 * 1024) { showError('That picture is too big. Choose one under 10 MB.'); return; }
      shrinkPhoto(file).then(function (url) { draftPhoto = url; errorP.hidden = true; refresh(); })
        .catch(function () { showError('That picture could not be read. Try another one.'); });
    });
    removeBtn = h('button', { type: 'button', class: 'tm-btn tm-btn--ghost', text: 'Remove photo', onclick: function () { draftPhoto = ''; refresh(); } });
    nameLine = h('p', { class: 'ep-name', text: '' });
    errorP = h('p', { class: 'tm-popup__error', role: 'alert', hidden: true });

    loginNote = h('p', { class: 'ab-hint', text: 'Front Desk staff are saved without a login. Choose Admin or Trainer to create an account with the email and password above.' });
    var actions = [];
    if (!isNew) actions.push(h('button', { type: 'button', class: 'tm-btn tm-btn--danger', text: 'Delete', onclick: askDelete }));
    actions.push(h('a', { class: 'tm-btn tm-btn--ghost', href: BACK, text: 'Cancel' }));
    actions.push(h('button', { type: 'submit', class: 'tm-btn tm-btn--primary', text: 'Save changes' }));

    var form = h('form', { class: 'tp-card tp-form', novalidate: true }, [
      h('h2', { class: 'tm-panel__title', text: 'Profile' }),
      h('div', { class: 'tp-photo' }, [
        preview,
        h('div', { class: 'tp-photo__ctl' }, [
          nameLine,
          h('div', { class: 'ep-photo-btns' }, [
            h('button', { type: 'button', class: 'tm-btn tm-btn--ghost', text: 'Upload photo', onclick: function () { fileIn.click(); } }),
            removeBtn
          ]),
          fileIn
        ])
      ]),
      field('First name', firstIn, false, 'ep-first'),
      field('Last name', lastIn, false, 'ep-last'),
      field('Position', posSel, false, 'ep-position'),
      field('Status', statusSel, false, 'ep-status'),
      field('Bio', bioIn, true, 'ep-bio'),
      (emailField = field('Login email', emailIn, false, 'ep-email')),
      (passField = field('Password', passIn, false, 'ep-pass')),
      (pass2Field = field('Confirm password', pass2In, false, 'ep-pass2')),
      (noteField = h('div', { class: 'tm-field tm-field--wide' }, [loginNote])),
      field('Phone', phoneIn, false, 'ep-phone'),
      field('Shift starts', startIn, false, 'ep-start'),
      field('Shift ends', endIn, false, 'ep-end'),
      field('Date hired', hiredIn, false, 'ep-hired'),
      h('div', { class: 'tm-field tm-field--wide' }, [h('span', { class: 'tm-label', text: 'Usual working days' }), dayBox]),
      errorP,
      h('div', { class: 'tp-actions' }, actions)
    ]);

    [firstIn, lastIn, posSel, statusSel, startIn, endIn, hiredIn].forEach(function (c) {
      c.addEventListener('input', refresh);
      c.addEventListener('change', refresh);
    });
    dayBox.addEventListener('change', refresh);

    // Admin and Trainer get a login (email + password); Front Desk is a record only
    function showLoginFields() {
      var login = needsLogin(posSel.value);
      if (isNew) {
        // the account inputs are always shown when adding; they switch on for Admin and Trainer
        emailField.style.display = passField.style.display = pass2Field.style.display = '';
        [emailIn, passIn, pass2In].forEach(function (i) { i.disabled = !login; });
        noteField.style.display = login ? 'none' : '';
      } else {
        emailField.style.display = emp.email ? '' : 'none';
        passField.style.display = pass2Field.style.display = noteField.style.display = 'none';
      }
    }
    posSel.addEventListener('change', showLoginFields);
    showLoginFields();

    form.addEventListener('submit', onSave);
    return form;
  }

  function showError(msg, focusEl) { errorP.textContent = msg; errorP.hidden = false; if (focusEl) focusEl.focus(); }

  var saving = false;
  function onSave(ev) {
    ev.preventDefault();
    if (saving) return;
    var c = current();
    var email = emailIn.value.trim().toLowerCase(), phone = phoneIn.value.trim();
    c.first = c.first.replace(/\s+/g, ' '); c.last = c.last.replace(/\s+/g, ' ');
    var makeLogin = isNew && needsLogin(c.position);

    if (!c.first) { showError('Please enter a first name.', firstIn); return; }
    if (!c.last) { showError('Please enter a last name.', lastIn); return; }
    if (phone && !/^[0-9+()\-\s]{7,20}$/.test(phone)) { showError('Phone numbers can only use digits, spaces, + ( ) and -.', phoneIn); return; }
    if ((c.start || c.end) && (!c.start || !c.end || c.start === c.end)) { showError('Set both shift times, and make them different.', startIn); return; }
    if (makeLogin) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { showError('Enter a valid login email for this ' + c.position + '.', emailIn); return; }
      if (passIn.value.length < 8) { showError('Password must be at least 8 characters.', passIn); return; }
      if (passIn.value !== pass2In.value) { showError('Passwords do not match.', pass2In); return; }
    }

    var values = {
      first: c.first, last: c.last, position: c.position, status: c.status, email: email, phone: phone,
      start: c.start, end: c.end, hired: c.hired, days: c.days,
      bio: bioIn.value.trim(), photo: draftPhoto
    };
    saving = true;
    errorP.hidden = true;
    var btn = root.querySelector('.tp-actions button[type="submit"]');
    if (btn) { btn.disabled = true; btn.textContent = 'Saving\u2026'; }
    saveEmployee(values, makeLogin ? passIn.value : '').then(function () {
      // trainers are listed on Trainer Management, everyone else on Employee Management
      window.location.href = (isNew && values.position === 'Trainer') ? TRAINERS_PAGE : BACK;
    }).catch(function (err) {
      console.error('Could not save the employee:', err);
      saving = false;
      if (btn) { btn.disabled = false; btn.textContent = 'Save changes'; }
      showError(err && err.message ? err.message : 'Could not save the employee.');
    });
  }

  // resizes the chosen picture to a 400x400 square (centre-cropped) before it is uploaded
  function shrinkPhoto(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = reject;
      reader.onload = function () {
        var img = new Image();
        img.onerror = reject;
        img.onload = function () {
          var size = Math.min(img.width, img.height), SIDE = 400;
          var canvas = document.createElement('canvas');
          canvas.width = SIDE; canvas.height = SIDE;
          var ctx = canvas.getContext('2d');
          ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, SIDE, SIDE);
          ctx.drawImage(img, (img.width - size) / 2, (img.height - size) / 2, size, size, 0, 0, SIDE, SIDE);
          resolve(canvas.toDataURL('image/jpeg', 0.85));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  /* ---------- delete ---------- */

  var confirmModal = document.getElementById('confirm-modal');
  function askDelete() {
    var c = current();
    document.getElementById('confirm-title').textContent = 'Delete ' + ((c.first + ' ' + c.last).trim() || 'this employee') + '?';
    document.getElementById('confirm-msg').textContent = 'This removes them from the employee list and turns any login back into a Member account. This can’t be undone.';
    confirmModal.showModal();
  }
  document.getElementById('confirm-ok').addEventListener('click', function () {
    var okBtn = this;
    okBtn.disabled = true;
    removeEmployee().then(function () {
      confirmModal.close();
      window.location.href = BACK;
    }).catch(function (err) {
      console.error('Could not delete the employee:', err);
      okBtn.disabled = false;
      confirmModal.close();
      showError(err && err.message ? err.message : 'Could not delete the employee.');
    });
  });
  document.getElementById('confirm-cancel').addEventListener('click', function () { confirmModal.close(); });
  confirmModal.addEventListener('click', function (ev) { if (ev.target === confirmModal) confirmModal.close(); });

  /* ---------- availability calendar (right) ---------- */

  var calHost = h('div', { class: 'ab-cal' });
  var detailHost = h('div', { class: 'ab-detail', 'aria-live': 'polite' });
  var calCard = h('section', { class: 'tp-card', 'aria-label': 'Employee availability' }, [
    h('h2', { class: 'tm-panel__title', text: 'Availability' }),
    calHost,
    detailHost
  ]);
  root.appendChild(h('div', { class: 'tp-layout' }, [buildForm(), calCard]));
  refresh();

  // Personal Check in and out Log for this employee
  if (!isNew && emp.employeeId && window.GTGProfileAttendance) {
    GTGProfileAttendance.mount(root, { employeeId: emp.employeeId });
  }

  // what a given day looks like for the employee as the form currently stands
  function dayInfo(key, c) {
    var p = key.split('-');
    var dow = new Date(+p[0], +p[1] - 1, +p[2]).getDay();
    // new employee with no hire date and no working days picked yet: leave the calendar blank
    if (isNew && !c.hired && !c.days.length) return { kind: 'none', label: '', note: 'No availability yet. Pick the working days and the date hired.' };
    if (c.hired && key < c.hired) return { kind: 'off', label: 'Not hired', note: 'Not hired yet on this day.' };
    if (c.days.indexOf(dow) === -1) return { kind: 'off', label: 'Day off', note: 'Usual day off.' };
    if (c.status !== 'Active' && key >= todayKey) return { kind: 'away', label: c.status, note: c.status + ' — not available to work.' };
    var shift = c.start && c.end ? ' Shift ' + fmtTime(c.start) + ' – ' + fmtTime(c.end) + '.' : '';
    return { kind: 'free', label: '', note: 'Available.' + shift };
  }

  function drawCalendar() {
    if (!calHost) return;
    var c = current();
    clear(calHost);
    var y = state.year, m = state.month;

    var monthSel = h('select', { class: 'ab-select', 'aria-label': 'Month' }, MONTHS.map(function (name, i) {
      var o = h('option', { value: String(i), text: name });
      if (i === m) o.selected = true;
      return o;
    }));
    var yearSel = h('select', { class: 'ab-select', 'aria-label': 'Year' }, [-1, 0, 1, 2].map(function (d) {
      var yr = today.getFullYear() + d;
      var o = h('option', { value: String(yr), text: String(yr) });
      if (yr === y) o.selected = true;
      return o;
    }));
    monthSel.addEventListener('change', function () { state.month = +monthSel.value; drawCalendar(); });
    yearSel.addEventListener('change', function () { state.year = +yearSel.value; drawCalendar(); });
    calHost.appendChild(h('div', { class: 'ab-pick' }, [monthSel, yearSel]));

    var grid = h('div', { class: 'ab-grid' });
    ['Sun', 'Mon', 'Tue', 'Wed', 'Thurs', 'Fri', 'Sat'].forEach(function (d) {
      grid.appendChild(h('div', { class: 'ab-dow', text: d }));
    });
    var first = new Date(y, m, 1).getDay();
    for (var b = 0; b < first; b++) grid.appendChild(h('div', { class: 'ab-cell ab-cell--blank', 'aria-hidden': 'true' }));

    var total = new Date(y, m + 1, 0).getDate();
    for (var d = 1; d <= total; d++) {
      (function (day) {
        var key = y + '-' + pad(m + 1) + '-' + pad(day);
        var info = dayInfo(key, c);
        var cls = 'ab-cell' + (info.kind === 'none' ? '' : info.kind === 'away' ? ' is-absent' : info.kind === 'free' ? ' is-free' : ' is-off') +
          (key === state.selected ? ' is-selected' : '') + (key === todayKey ? ' is-today' : '');
        var kids = [h('span', { class: 'ab-num', text: String(day) })];
        if (info.kind === 'away') kids.push(h('span', { class: 'ab-badge', text: info.label }));
        else if (info.kind === 'off') kids.push(h('span', { class: 'ab-dayoff', text: info.label }));
        grid.appendChild(h('button', {
          type: 'button', class: cls,
          'aria-label': MONTHS[m] + ' ' + day + ', ' + info.note,
          onclick: function () { state.selected = key; drawCalendar(); }
        }, kids));
      })(d);
    }
    calHost.appendChild(grid);

    calHost.appendChild(h('div', { class: 'ab-legend' }, [
      h('span', { class: 'ab-legend__item ab-legend__item--free', text: 'Available' }),
      h('span', { class: 'ab-legend__item ab-legend__item--absent', text: 'On leave / inactive' }),
      h('span', { class: 'ab-legend__item ab-legend__item--off', text: 'Usual day off' })
    ]));
    calHost.appendChild(h('p', { class: 'ab-hint', text: 'Press a date to see the details.' }));
    drawDetail(c);
  }

  function drawDetail(c) {
    clear(detailHost);
    var p = state.selected.split('-');
    var dt = new Date(+p[0], +p[1] - 1, +p[2]);
    detailHost.appendChild(h('p', { class: 'ab-detail__date',
      text: DAY_NAMES_LONG[dt.getDay()] + ', ' + MONTHS[dt.getMonth()] + ' ' + dt.getDate() + ', ' + dt.getFullYear() }));
    detailHost.appendChild(h('p', { class: 'ab-detail__none', text: dayInfo(state.selected, c).note }));
  }

  }   // end of start()

  // Close the settings menu when clicking elsewhere (same as the other pages)
  document.addEventListener('click', function (e) {
    document.querySelectorAll('details.settings-menu[open]').forEach(function (d) {
      if (!d.contains(e.target)) d.removeAttribute('open');
    });
  });
})();
