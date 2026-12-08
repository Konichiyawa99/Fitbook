/* GTG Fitness – Employee profile (owner only). Same layout as the trainer profile page.
   Opened from Employee Management:
     owneremployeeprofile.html?id=<employeeid>   edit an existing employee
     owneremployeeprofile.html?new=1             add a new employee
   Left: the profile form.  Right: calendar built from the employee's usual working days,
   hire date and status (updates live as the form changes).
   Employees are stored in localStorage "gtg_employees" (same list as the Employee Management page). */
(function () {
  'use strict';

  // Fail closed: nothing is built unless the signed-in role is allowed
  if (!window.GTGAuth || !GTGAuth.guard({ page: 'Employee Management', min: 'owner' })) return;

  var KEY = 'gtg_employees';
  var BACK = 'owneremployeemanagement.html';
  var POSITIONS = ['Front Desk', 'Admin'];   // the only two roles employees can have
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

  /* ---------- data ---------- */

  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw !== null) { var list = JSON.parse(raw); if (Array.isArray(list)) return list; }
    } catch (err) { /* fall through */ }
    return [];
  }
  function persist(list) {
    try { localStorage.setItem(KEY, JSON.stringify(list)); return true; } catch (err) { return false; }
  }

  var today = new Date();
  var todayKey = dateKey(today);
  var employees = load();
  var emp = null;

  if (isNew) {
    emp = { id: null, first: '', last: '', position: 'Front Desk', status: 'Active', email: '', phone: '',
            start: '09:00', end: '17:00', hired: todayKey, days: [1, 2, 3, 4, 5] };
  } else {
    var wantedId = params.get('id');
    for (var i = 0; i < employees.length; i++) if (employees[i].id === wantedId) emp = employees[i];
    if (emp && POSITIONS.indexOf(emp.position) === -1) emp.position = 'Front Desk';
  }

  function notFound(msg) { root.appendChild(h('p', { class: 'trainers-empty', text: msg })); }
  if (!emp) { notFound('That employee could not be found.'); return; }

  var title = document.getElementById('tp-title');
  title.textContent = isNew ? 'Add Employee' : 'Edit Employee Profile';
  document.title = title.textContent + ' · GTG Fitness';

  var startDays = Array.isArray(emp.days) ? emp.days : [1, 2, 3, 4, 5];   // older records have no working days yet
  var state = { year: today.getFullYear(), month: today.getMonth(), selected: todayKey };

  /* ---------- form (left) ---------- */

  var draftPhoto = emp.photo || '';
  var firstIn, bioIn, fileIn, removeBtn, lastIn, posSel, statusSel, emailIn, phoneIn, startIn, endIn, hiredIn, dayBox, preview, nameLine, errorP;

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
    statusSel = h('select', { class: 'tm-input', id: 'ep-status' }, STATUSES.map(function (s) { return h('option', { value: s, text: s }); }));
    statusSel.value = emp.status;
    emailIn = h('input', { class: 'tm-input', id: 'ep-email', type: 'email', maxlength: '80', autocomplete: 'off', value: emp.email || '' });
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
      field('Email', emailIn, false, 'ep-email'),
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

    form.addEventListener('submit', onSave);
    return form;
  }

  function showError(msg, focusEl) { errorP.textContent = msg; errorP.hidden = false; if (focusEl) focusEl.focus(); }

  function onSave(ev) {
    ev.preventDefault();
    var c = current();
    var email = emailIn.value.trim(), phone = phoneIn.value.trim();
    c.first = c.first.replace(/\s+/g, ' '); c.last = c.last.replace(/\s+/g, ' ');

    if (!c.first) { showError('Please enter a first name.', firstIn); return; }
    if (!c.last) { showError('Please enter a last name.', lastIn); return; }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { showError('That email address doesn’t look right.', emailIn); return; }
    if (phone && !/^[0-9+()\-\s]{7,20}$/.test(phone)) { showError('Phone numbers can only use digits, spaces, + ( ) and -.', phoneIn); return; }
    if ((c.start || c.end) && (!c.start || !c.end || c.start === c.end)) { showError('Set both shift times, and make them different.', startIn); return; }

    var values = {
      first: c.first, last: c.last, position: c.position, status: c.status, email: email, phone: phone,
      start: c.start, end: c.end, hired: c.hired, days: c.days,
      bio: bioIn.value.trim(), photo: draftPhoto
    };
    var list = load();
    if (isNew) {
      list.push(Object.assign({ id: 'e' + Date.now() }, values));
    } else {
      var found = false;
      list = list.map(function (x) { if (x.id === emp.id) { found = true; return Object.assign({}, x, values); } return x; });
      if (!found) list.push(Object.assign({ id: emp.id }, values));
    }
    if (!persist(list)) { showError('Could not save. Browser storage may be full.'); return; }
    window.location.href = BACK;
  }

  // resizes the chosen picture to a 400x400 square (centre-cropped) so it stays small in browser storage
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
    document.getElementById('confirm-msg').textContent = 'This removes them from the employee list. This can’t be undone.';
    confirmModal.showModal();
  }
  document.getElementById('confirm-ok').addEventListener('click', function () {
    var list = load().filter(function (x) { return x.id !== emp.id; });
    persist(list);
    confirmModal.close();
    window.location.href = BACK;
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

  // what a given day looks like for the employee as the form currently stands
  function dayInfo(key, c) {
    var p = key.split('-');
    var dow = new Date(+p[0], +p[1] - 1, +p[2]).getDay();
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
        var cls = 'ab-cell' + (info.kind === 'away' ? ' is-absent' : info.kind === 'free' ? ' is-free' : ' is-off') +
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

  // Close the settings menu when clicking elsewhere (same as the other pages)
  document.addEventListener('click', function (e) {
    document.querySelectorAll('details.settings-menu[open]').forEach(function (d) {
      if (!d.contains(e.target)) d.removeAttribute('open');
    });
  });
})();
