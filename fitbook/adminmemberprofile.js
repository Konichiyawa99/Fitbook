/* GTG Fitness – Member Profile (admin + owner)
   Opened from a class's member list: adminmemberprofile.html?class=<classId>&member=<memberId>
   One page that brings together everything about a member:
     - their details and combined attendance logs (all classes, filterable by class and type)
     - Subscribed Classes (press one to see that class's session plan)
     - Measurements (what the member sent from their dashboard) and the session Focus/Goal plan with progress
     - Trainer notes (shared with the trainer's Member Progress page, key "gtg_member_notes")
   Member records come from memberdata.js. */
(function () {
  'use strict';

  var M = window.GTG_MEMBERS;
  var root = document.querySelector('.mp');
  if (!M || !root) return;

  var params = new URLSearchParams(window.location.search);
  var ctxClass = (params.get('class') || '').toLowerCase();
  var memberId = params.get('member') || '';
  var backPage = root.getAttribute('data-back-page');
  var listPage = root.getAttribute('data-list-page');

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;   // textContent keeps typed text from injecting markup
    return n;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function ordinal(n) { return n + (n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'); }
  function readJSON(key, fb) { try { var v = JSON.parse(localStorage.getItem(key)); return v === null || v === undefined ? fb : v; } catch (e) { return fb; } }

  var toastEl = $('mp-toast'), toastTimer;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.hidden = true; }, 2600);
  }

  /* ---------- find the member ---------- */
  var store = M.load();
  var base = null;
  (function find() {
    var list = store[ctxClass] || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === memberId) { base = list[i]; return; }
    Object.keys(store).forEach(function (cid) {        // opened without (or with the wrong) class: look everywhere
      (store[cid] || []).forEach(function (e) { if (!base && e.id === memberId) { base = e; ctxClass = cid; } });
    });
  })();

  $('mp-back').href = ctxClass ? backPage + '?class=' + encodeURIComponent(ctxClass) : listPage;

  if (!base) {
    $('mp-missing').hidden = false;
    document.title = 'Member not found \u00B7 GTG Fitness';
    return;
  }
  $('mp-card').hidden = false;
  $('mp-aside').hidden = false;
  $('mp-actions').hidden = false;

  var state = { sel: ctxClass, logClass: 'all', logType: 'all' };
  function subs() { return M.memberships(store, base); }
  function subOf(classId) {
    var all = subs();
    for (var i = 0; i < all.length; i++) if (all[i].classId === classId) return all[i];
    return null;
  }
  if (!subOf(state.sel) && subs().length) state.sel = subs()[0].classId;

  /* ---------- header card ---------- */
  function renderHeader() {
    var photo = $('mp-photo');
    clear(photo);
    if (base.photo) {
      var img = el('img');
      img.alt = '';
      img.src = base.photo;
      img.addEventListener('error', function () { clear(photo); photo.textContent = M.initials(base); });
      photo.appendChild(img);
    } else {
      photo.textContent = M.initials(base);
    }
    $('mp-name').textContent = M.fullName(base);
    $('mp-age').textContent = base.age || '\u2014';
    $('mp-gender').textContent = base.gender || '\u2014';
    $('mp-contact').textContent = base.contact || '\u2014';
    $('mp-email').textContent = base.email || '\u2014';
    document.title = M.fullName(base) + ' \u00B7 Member Profile \u00B7 GTG Fitness';
  }

  /* ---------- attendance logs (all of the member's classes together) ---------- */
  var logClassEl = $('log-class'), logTypeEl = $('log-type');

  function fillClassFilter() {
    clear(logClassEl);
    var all = el('option', '', 'All Classes'); all.value = 'all'; logClassEl.appendChild(all);
    subs().forEach(function (s) {
      var o = el('option', '', M.className(s.classId)); o.value = s.classId; logClassEl.appendChild(o);
    });
    logClassEl.value = state.logClass;
    if (logClassEl.value !== state.logClass) { state.logClass = 'all'; logClassEl.value = 'all'; }
  }

  function allLogs() {
    var rows = [];
    subs().forEach(function (s) {
      var own = (s.entry.attended || []).slice().sort(function (a, b) { return (a.date + a.from).localeCompare(b.date + b.from); });
      own.forEach(function (a, i) { rows.push({ n: i + 1, classId: s.classId, entry: s.entry, a: a }); });   // session number within its class
    });
    rows.sort(function (x, y) { return (y.a.date + y.a.from).localeCompare(x.a.date + x.a.from); });          // newest first
    return rows;
  }

  function renderLogs() {
    var rows = allLogs().filter(function (r) {
      return (state.logClass === 'all' || r.classId === state.logClass) &&
             (state.logType === 'all' || (r.a.type || '') === state.logType);
    });
    var body = $('log-body');
    clear(body);
    rows.forEach(function (r) {
      var tr = el('tr');
      tr.appendChild(el('td', 'mp-num', String(r.n)));
      tr.appendChild(el('td', '', M.className(r.classId)));
      tr.appendChild(el('td', '', r.a.type || '--'));
      tr.appendChild(el('td', '', M.usDate(r.a.date)));
      tr.appendChild(el('td', '', M.fmtTime(r.a.from)));
      tr.appendChild(el('td', '', M.fmtTime(r.a.to)));

      var cell = el('td');
      var x = el('button', 'mp-x');
      x.type = 'button';
      x.setAttribute('aria-label', 'Remove ' + M.className(r.classId) + ' attendance on ' + M.usDate(r.a.date));
      x.title = 'Remove this entry';
      x.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18"></path><path d="m6 6 12 12"></path></svg>';   // fixed markup, no user text
      x.addEventListener('click', function () {
        r.entry.attended = r.entry.attended.filter(function (e) { return e.id !== r.a.id; });
        M.save(store);
        renderAll();
        toast('Attendance entry removed');
      });
      cell.appendChild(x);
      tr.appendChild(cell);
      body.appendChild(tr);
    });
    $('log-empty').hidden = rows.length > 0;
    $('log-scroll').hidden = rows.length === 0;
    $('log-empty').textContent = allLogs().length ? 'No attendance matches these filters.' : 'No attendance logged yet.';
  }

  logClassEl.addEventListener('change', function () { state.logClass = logClassEl.value; renderLogs(); });
  logTypeEl.addEventListener('change', function () { state.logType = logTypeEl.value; renderLogs(); });

  /* ---------- trainer notes ---------- */
  function renderNotes() {
    var notes = (readJSON('gtg_member_notes', {})[M.slug(base)]) || [];
    $('notes-wrap').hidden = notes.length === 0;
    var ul = $('notes-list');
    clear(ul);
    notes.slice().reverse().forEach(function (n) {
      var li = el('li');
      li.appendChild(el('time', '', n.date));
      li.appendChild(el('p', '', n.text));
      ul.appendChild(li);
    });
  }

  /* ---------- aside: subscribed classes ---------- */
  function line(label, value) {
    var s = el('span', 'mp-sub__line');
    s.appendChild(el('strong', '', label + ' '));
    s.appendChild(document.createTextNode(value));
    return s;
  }

  function renderSubs() {
    var ul = $('mp-subs');
    clear(ul);
    var all = subs();
    if (!all.length) { ul.appendChild(el('li', 'mp-empty mp-empty--small', 'Not subscribed to any class.')); return; }

    all.forEach(function (s) {
      var info = M.subscription(s.entry, s.classId);
      var selected = s.classId === state.sel;
      var b = el('button', 'mp-sub' + (selected ? ' is-selected' : ''));
      b.type = 'button';
      b.setAttribute('aria-pressed', selected ? 'true' : 'false');
      b.setAttribute('aria-label', M.className(s.classId) + ': show session plan');

      b.appendChild(el('span', 'mp-sub__name', M.className(s.classId)));
      b.appendChild(el('span', 'mp-sub__kind', info.label));
      b.appendChild(line('Trainer:', info.trainer));
      if (info.sessions === null) {
        b.appendChild(el('span', 'mp-sub__strong', info.done + (info.done === 1 ? ' Visit' : ' Visits') + ' Logged'));
      } else {
        b.appendChild(el('span', 'mp-sub__strong', info.done + ' Completed Sessions'));
        b.appendChild(el('span', 'mp-sub__strong', info.remaining + ' Remaining Sessions'));
      }
      b.appendChild(line('Start:', M.longDate(info.start)));
      b.appendChild(line('End:', info.end ? M.longDate(info.end) : '\u2014'));
      if (info.note) b.appendChild(el('span', 'mp-sub__note mp-sub__note--' + info.noteLevel, info.note));

      b.addEventListener('click', function () { state.sel = s.classId; renderSubs(); renderPlan(); });
      var li = el('li');
      li.appendChild(b);
      ul.appendChild(li);
    });
  }

  /* ---------- aside: measurements ---------- */
  function renderMeasurements() {
    var d = M.measurements(base);
    var body = $('meas-body');
    clear(body);

    var gr = el('tr', 'mp-goal-row');
    gr.appendChild(el('th', '', 'Goal'));
    var gc = el('td');
    gc.colSpan = 3;
    gc.appendChild(el('span', 'mp-goal mp-goal--' + (d.goal ? d.goal.toLowerCase() : 'none'), d.goal || 'Not set'));
    gr.appendChild(gc);
    body.appendChild(gr);

    if (!d.rows.length) {
      var tr = el('tr');
      var td = el('td', '', 'No measurements sent yet.');
      td.colSpan = 4;
      tr.appendChild(td);
      body.appendChild(tr);
    }
    d.rows.forEach(function (r) {
      var tr = el('tr');
      tr.appendChild(el('th', '', r[0]));
      for (var i = 1; i < 4; i++) tr.appendChild(el('td', '', r[i]));
      body.appendChild(tr);
    });
    $('meas-note').textContent = d.updated
      ? 'Sent by the member on ' + new Date(d.updated).toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' }) + '. Change = since their previous update.'
      : (d.rows.length ? 'Sample figures until the member sends their own from their dashboard.' : '');
  }

  /* ---------- aside: session plan for the selected class ---------- */
  function renderPlan() {
    var s = subOf(state.sel);
    var body = $('focus-body');
    clear(body);
    if (!s) { $('plan-title').textContent = 'Session plan'; $('mp-enrolled').textContent = ''; $('mp-attended').textContent = '\u2014'; $('plan-empty').hidden = false; return; }

    var info = M.subscription(s.entry, s.classId);
    var plan = M.FOCUS[s.classId] || [];
    $('plan-title').textContent = M.className(s.classId) + ' sessions';
    $('mp-enrolled').textContent = info.sessions === null ? info.label : 'Enrolled ' + info.sessions + ' Sessions';

    plan.forEach(function (focus, i) {
      var tr = el('tr', i < info.done ? 'is-done' : '');
      var th = el('th', '', ordinal(i + 1));
      th.scope = 'row';
      if (i < info.done) th.appendChild(el('span', 'visually-hidden', ' (attended)'));
      tr.appendChild(th);
      tr.appendChild(el('td', '', focus));
      body.appendChild(tr);
    });
    $('plan-empty').hidden = plan.length > 0;
    $('mp-attended').textContent = info.sessions === null ? String(info.done) : info.done + '/' + info.sessions;
  }

  function renderAll() {
    renderHeader();
    fillClassFilter();
    renderLogs();
    renderNotes();
    renderSubs();
    renderMeasurements();
    renderPlan();
  }

  /* ---------- add note ---------- */
  var noteDlg = $('note-dialog');
  $('mp-add-note').addEventListener('click', function () {
    $('note-for').textContent = M.fullName(base);
    $('note-text').value = '';
    $('note-error').hidden = true;
    noteDlg.showModal();
    $('note-text').focus();
  });
  $('note-close').addEventListener('click', function () { noteDlg.close(); });
  $('note-cancel').addEventListener('click', function () { noteDlg.close(); });
  $('note-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var text = $('note-text').value.trim();
    if (!text) { $('note-error').textContent = 'Please write a note first.'; $('note-error').hidden = false; return; }
    var all = readJSON('gtg_member_notes', {}), key = M.slug(base);
    (all[key] = all[key] || []).push({ text: text, date: new Date().toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' }) });
    try { localStorage.setItem('gtg_member_notes', JSON.stringify(all)); } catch (err) {
      $('note-error').textContent = 'Could not save. Browser storage may be full.'; $('note-error').hidden = false; return;
    }
    noteDlg.close();
    renderNotes();
    toast('Note added');
  });

  /* ---------- edit details ---------- */
  var memberDlg = $('member-modal'), memberForm = $('member-form'), memberError = $('member-error');
  var photoFile = $('member-photo-file'), photoPreview = $('member-photo-preview');
  var photoImg = photoPreview.querySelector('img'), photoPick = $('member-photo-pick'), photoClear = $('member-photo-clear');
  var f = {
    last: $('member-last'), first: $('member-first'), age: $('member-age'), gender: $('member-gender'),
    contact: $('member-contact'), email: $('member-email'), start: $('member-start'), end: $('member-end')
  };
  var draftPhoto = '';

  function setPhoto(url) {
    draftPhoto = url || '';
    photoImg.hidden = !draftPhoto;
    photoClear.hidden = !draftPhoto;
    if (draftPhoto) photoImg.src = draftPhoto; else photoImg.removeAttribute('src');
  }
  function showMemberError(msg, focusEl) {
    memberError.textContent = msg;
    memberError.hidden = false;
    if (focusEl) focusEl.focus();
  }

  $('mp-edit').addEventListener('click', function () {
    var s = subOf(state.sel);
    memberForm.reset();
    memberError.hidden = true;
    f.last.value = base.last || ''; f.first.value = base.first || ''; f.age.value = base.age || ''; f.gender.value = base.gender || '';
    f.contact.value = base.contact || ''; f.email.value = base.email || '';
    f.start.value = s ? s.entry.start || '' : ''; f.end.value = s ? s.entry.end || '' : '';
    f.start.disabled = f.end.disabled = !s;
    var cn = s ? M.className(s.classId) : '';
    $('member-start-label').textContent = cn ? cn + ' start' : 'Start';
    $('member-end-label').textContent = cn ? cn + ' end' : 'End';
    $('member-dates-hint').textContent = cn ? 'The dates apply to the ' + cn + ' subscription (the one selected on the right). Details above apply to every class.' : '';
    setPhoto(base.photo);
    memberDlg.showModal();
    f.last.focus();
  });
  $('member-close').addEventListener('click', function () { memberDlg.close(); });
  $('member-cancel').addEventListener('click', function () { memberDlg.close(); });
  photoPick.addEventListener('click', function () { photoFile.click(); });
  photoClear.addEventListener('click', function () { photoFile.value = ''; setPhoto(''); });

  // Photos are shrunk to 300px so they fit comfortably in browser storage
  photoFile.addEventListener('change', function () {
    var file = photoFile.files[0];
    if (!file) return;
    if (!/^image\//.test(file.type)) { showMemberError('Please choose an image file.'); photoFile.value = ''; return; }
    if (file.size > 5 * 1024 * 1024) { showMemberError('That photo is over 5 MB. Please choose a smaller one.'); photoFile.value = ''; return; }
    var reader = new FileReader();
    reader.onload = function () {
      var img = new Image();
      img.onload = function () {
        var scale = Math.min(1, 300 / Math.max(img.width, img.height));
        var c = document.createElement('canvas');
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        setPhoto(c.toDataURL('image/jpeg', 0.85));
        memberError.hidden = true;
      };
      img.onerror = function () { showMemberError('That image could not be read.'); };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });

  memberForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var last = f.last.value.trim().replace(/\s+/g, ' '), first = f.first.value.trim().replace(/\s+/g, ' '), age = f.age.value.trim();
    if (!last) { showMemberError('Please enter a last name.', f.last); return; }
    if (!first) { showMemberError('Please enter a first name.', f.first); return; }
    if (age !== '' && !(/^\d+$/.test(age) && +age >= 1 && +age <= 120)) { showMemberError('Age must be a whole number between 1 and 120.', f.age); return; }
    if (f.start.value && f.end.value && f.end.value < f.start.value) { showMemberError('The end date can\u2019t be before the start date.', f.end); return; }

    var oldSlug = M.slug(base);
    var targets = subs().map(function (s) { return s.entry; });
    var before = targets.map(function (t) { return JSON.stringify(t); });
    var s = subOf(state.sel);

    targets.forEach(function (t) {             // personal details are the same in every class the member is in
      t.last = last; t.first = first; t.photo = draftPhoto; t.age = age;
      t.gender = f.gender.value; t.contact = f.contact.value.trim(); t.email = f.email.value.trim();
    });
    if (s) { s.entry.start = f.start.value; s.entry.end = f.end.value; }

    if (!M.save(store)) {
      targets.forEach(function (t, i) { Object.assign(t, JSON.parse(before[i])); });
      showMemberError('Could not save. Browser storage may be full; try a smaller photo.');
      return;
    }

    var newSlug = M.slug(base);                // notes follow the member if their name changed
    if (newSlug !== oldSlug) {
      try {
        var notes = readJSON('gtg_member_notes', {});
        if (notes[oldSlug]) { notes[newSlug] = (notes[newSlug] || []).concat(notes[oldSlug]); delete notes[oldSlug]; localStorage.setItem('gtg_member_notes', JSON.stringify(notes)); }
      } catch (err) { /* notes stay under the old name */ }
    }
    memberDlg.close();
    renderAll();
    toast('Changes saved');
  });

  /* ---------- log attendance ---------- */
  var logDlg = $('log-modal'), logForm = $('log-form'), logError = $('log-error');
  $('mp-log-btn').addEventListener('click', function () {
    var all = subs();
    if (!all.length) { toast('This member has no subscribed class to log against.'); return; }
    logForm.reset();
    logError.hidden = true;
    var pick = $('log-class-pick');
    clear(pick);
    all.forEach(function (s) { var o = el('option', '', M.className(s.classId)); o.value = s.classId; pick.appendChild(o); });
    pick.value = state.sel;
    $('log-date').value = M.todayISO();
    $('log-from').value = '17:00';
    $('log-to').value = '18:00';
    logDlg.showModal();
  });
  $('log-close').addEventListener('click', function () { logDlg.close(); });
  $('log-cancel').addEventListener('click', function () { logDlg.close(); });
  logForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var s = subOf($('log-class-pick').value);
    var date = $('log-date').value, from = $('log-from').value, to = $('log-to').value;
    function fail(msg) { logError.textContent = msg; logError.hidden = false; }
    if (!s) { logDlg.close(); return; }
    if (!date || !from || !to) { fail('Please fill in the date and both times.'); return; }
    if (to <= from) { fail('The time-out must be after the time-in.'); return; }

    s.entry.attended = s.entry.attended || [];
    var entry = { id: 'a' + Date.now(), date: date, from: from, to: to, type: $('log-type-pick').value };
    var prevActive = s.entry.lastActive;
    s.entry.attended.push(entry);
    if (!s.entry.lastActive || date > s.entry.lastActive) s.entry.lastActive = date;
    if (!M.save(store)) {
      s.entry.attended.pop();
      s.entry.lastActive = prevActive;
      fail('Could not save. Browser storage may be full.');
      return;
    }
    logDlg.close();
    renderAll();
    toast('Attendance logged');
  });

  /* ---------- page wiring ---------- */
  [noteDlg, memberDlg, logDlg].forEach(function (d) {
    d.addEventListener('click', function (e) { if (e.target === d) d.close(); });   // the dimmed backdrop closes a modal
  });

  // Measurements the member sends from their dashboard show up without a manual refresh
  window.addEventListener('storage', function (ev) {
    if (window.GTG_MEASUREMENTS && ev.key === window.GTG_MEASUREMENTS.KEY) renderMeasurements();
  });

  document.addEventListener('click', function (e) {
    document.querySelectorAll('details.settings-menu[open]').forEach(function (d) {
      if (!d.contains(e.target)) d.removeAttribute('open');
    });
  });

  renderAll();
})();
