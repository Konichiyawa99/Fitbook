(function () {
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var trainerCache = {};   // class|date|payment -> trainers with free times (Supabase: booking_trainers)
  var LOCK_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"></rect><path d="M8 11V8a4 4 0 0 1 8 0v3"></path></svg>';
  var LEVELS = ['Beginner', 'Intermediate', 'Advanced'];

  var now = new Date();
  var year = now.getFullYear();
  var startOfToday = new Date(year, now.getMonth(), now.getDate());
  var startOfTomorrow = new Date(year, now.getMonth(), now.getDate() + 1);   // no same-day booking: earliest date is tomorrow

  var monthSelect = document.getElementById('sched-month');
  var grid = document.getElementById('sched-grid');
  var aside = document.getElementById('sched-aside');
  document.getElementById('sched-year').textContent = year;

  // ---- enrollments (saved by the Classes page after payment) ----
  var enrollments = [];
  var Pay = window.GTG_PAYMENTS;
  var activeId = new URLSearchParams(location.search).get('pay');
  var lastSnapshot;

  // ---- draft order: the member picked a class + package on classes.html but has NOT paid yet.
  // Flow: pick a class -> track progress -> pick a date (this page) -> payment.
  var DRAFT_KEY = 'gtg_booking_draft';
  var draft = null, draftEnr = null;
  if (new URLSearchParams(location.search).get('draft') === '1') {
    try { draft = JSON.parse(sessionStorage.getItem(DRAFT_KEY)); } catch (e) { draft = null; }
    if (draft && draft.order) {
      draftEnr = { id: 'draft', paymentId: null, classKey: draft.classKey, className: draft.className,
        variantLabel: draft.variantLabel, pkgLabel: draft.pkgLabel, total: draft.total,
        unit: draft.unit, units: draft.units, booked: draft.booked || {} };
    } else { draft = null; }
  }
  function saveDraft() {
    try { draft.booked = draftEnr.booked; sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft)); } catch (e) { /* keep in memory */ }
  }
  function iso(month, day) { return year + '-' + String(month+1).padStart(2,'0') + '-' + String(day).padStart(2,'0'); }
  async function refresh() {
    await Pay.refresh(false);
    var snapshot = JSON.stringify(Pay.list().filter(p => p.enrollment).map(p => [p.status,p.enrollment]));
    if (snapshot === lastSnapshot) return;
    lastSnapshot = snapshot;
    enrollments = Pay.list().filter(p => p.enrollment).map(p => p.enrollment);
    if (draftEnr) enrollments.unshift(draftEnr);
    if (focusDate && /^\d{4}-\d{2}-\d{2}$/.test(focusDate) && active() && active().booked[focusDate]) {
      var fp = focusDate.split('-');
      monthSelect.value = String(Number(fp[1]) - 1);
      selectedDate = { month: Number(fp[1]) - 1, day: Number(fp[2]) };
      focusDate = null;
    }
    renderBanner(); renderGrid(); renderAside(false);
  }
  async function persist(enr,key,session,replaceKey) {
    if (enr === draftEnr) {   // not paid yet: keep the picked dates in this browser until payment
      if (session) enr.booked[key] = session;
      else delete enr.booked[key];
      saveDraft();
      return true;
    }
    try {
      await Pay.rpc('save_package_session',{p_id:Number(enr.paymentId),p_day:key,p_session:session,p_replace:replaceKey || null});
      if (replaceKey) delete enr.booked[replaceKey];
      if (session) enr.booked[key] = Object.assign({ status: 'pending' }, session);   // a new / changed session waits for the trainer again
      else delete enr.booked[key];
      return true;
    } catch (err) { window.alert(err.message || 'Session could not be saved.'); return false; }
  }
  function active() {
    if (draftEnr) return draftEnr;
    return enrollments.filter(function (x) { return x.id === activeId; })[0] || (!activeId && enrollments[0]) || null;
  }

  // ---- payment status of the active enrollment (owner verifies it in ownerpayments.html) ----
  var banner = document.getElementById('pay-banner');
  function payOf(enr) { return (enr && enr.paymentId && Pay) ? Pay.get(enr.paymentId) : null; }
  function payRejected() { var p = payOf(active()); return !!p && p.status === 'rejected'; }
  function renderMyScheduleButton() {
    var wrap = document.getElementById('my-schedule-wrap');
    if (!wrap) return;
    var paid = !draftEnr && Pay.list().some(function (p) { return p.enrollment && p.status !== 'rejected'; });
    wrap.hidden = !paid;
    var enr = active();
    document.getElementById('my-schedule-btn').href = 'myschedule.html' + (enr && enr.paymentId ? '?pay=' + encodeURIComponent(enr.paymentId) : '');
  }
  function renderBanner() {
    renderMyScheduleButton();
    if (!banner) return;
    if (draftEnr) {
      var picked = bookedCount(draftEnr);
      var need = draftEnr.total === null ? 'any number of sessions' : picked + '/' + draftEnr.total + ' sessions picked';
      banner.hidden = false;
      banner.className = 'pay-banner pay-banner--pending';
      banner.innerHTML = '<strong>Step 3 of 4: pick your date.</strong><span>' + escapeHtml(need) +
        '. Nothing is charged until you continue to payment.</span> ';
      var go = document.createElement('button');
      go.type = 'button';
      go.className = 'pay-banner__btn';
      go.style.cssText = 'border:0;cursor:pointer;font:inherit;';
      go.textContent = 'Continue to payment';
      go.disabled = picked === 0;
      if (go.disabled) go.style.opacity = '0.5';
      go.addEventListener('click', startPayment);
      banner.appendChild(go);
      return;
    }
    var p = payOf(active());
    banner.hidden = !p;
    if (!p) return;
    var text = {
      pending:  ['Payment pending verification.', 'You can pick your session dates now. They are confirmed once the owner verifies your payment.'],
      verified: ['Payment verified.', 'Your sessions are confirmed.'],
      rejected: ['Payment rejected.', 'The owner could not verify your payment, so sessions cannot be booked. Please visit the front desk.']
    }[p.status] || ['', ''];
    banner.className = 'pay-banner pay-banner--' + p.status;
    banner.innerHTML = '<strong>' + text[0] + '</strong><span>' + text[1] + '</span> ' +
      '<a class="pay-banner__btn" href="payments.html">View payment status</a>';
  }

  var selectedDate = null;
  var replacing = null;      // key of a REJECTED session the member is moving to a different date
  var focusDate = new URLSearchParams(location.search).get('date');   // from My Schedule
  var menuKey = null;
  var longPressTimer = null;
  var suppressClick = false;

  var STATUS_TEXT = {
    pending:   ['Waiting for trainer',  'Your trainer has not answered yet. You can still edit or cancel this session until they confirm it.'],
    confirmed: ['Confirmed by trainer', 'Your trainer accepted this session. It can no longer be edited or refunded.'],
    rejected:  ['Rejected by trainer',  'Your trainer could not take this session. It cannot be cancelled, but you can change it or pick a different date.']
  };
  function statusOf(sess) { return sess && STATUS_TEXT[sess.status] ? sess.status : null; }   // drafts have no status
  function statusHtml(sess) {
    var st = statusOf(sess);
    if (!st) return '';
    return '<p><span class="ms-chip ms-chip--' + st + '">' + STATUS_TEXT[st][0] + '</span></p><p class="ms-note">' + STATUS_TEXT[st][1] + '</p>';
  }
  function bookedOf(enr) { return enr ? enr.booked : {}; }
  function bookedCount(enr) { return Object.keys(bookedOf(enr)).length; }
  function sessionsLeft(enr) { return enr.total === null ? Infinity : enr.total - bookedCount(enr); }
  function counterText(enr) {
    return enr.total === null ? 'Unlimited sessions' : sessionsLeft(enr) + '/' + enr.total + ' Sessions Left';
  }
  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);
  }
  function enrLabel(enr) {
    return escapeHtml(enr.className + ' · ' + enr.pkgLabel);
  }
  function sessionTypesFor(key) {
    if (key === 'boxing') return ['Group Class', 'Personal Training', 'Buddy Training'];
    if (key === 'gym') return ['Gym Use', 'Group Class'];
    return ['Group Class', 'Private Session'];
  }
  function selectHtml(id, label, list, chosen) {
    return '<select class="select-native" id="' + id + '" aria-label="' + label + '">' +
      '<option value="" disabled' + (chosen ? '' : ' selected') + '>' + label + '</option>' +
      list.map(function (o) { return '<option' + (o === chosen ? ' selected' : '') + '>' + o + '</option>'; }).join('') +
      '</select>';
  }

  // Bulleted session details (used after booking and when viewing a booked date)
  function detailsHtml(dateText, time, enr, type, level, trainer) {
    function row(label, value, strong) {
      return '<li' + (strong ? ' class="sched-details__strong"' : '') + '>' +
        '<span class="sched-details__label">' + label + '</span>' +
        '<span class="sched-details__value">' + escapeHtml(value) + '</span></li>';
    }
    return '<ul class="sched-details">' +
      row('Date:', dateText, true) +
      row('Time:', time, true) +
      row('Class:', enr.className + ' \u00B7 ' + type) +
      row('Class Difficulty:', level) +
      row('Trainer:', trainer) +
    '</ul>';
  }

  // ---- right-click / long-press menu ----
  var menu = document.createElement('div');
  menu.className = 'sched-menu';
  menu.hidden = true;
  menu.innerHTML = '<button type="button" data-act="edit">Edit session</button><button type="button" data-act="cancel">Cancel session</button>';
  document.body.appendChild(menu);

  function hideMenu() { menu.hidden = true; menuKey = null; }
  function openMenu(key, x, y) {
    var sess = bookedOf(active())[key];
    if (statusOf(sess) === 'confirmed') return;   // accepted by the trainer: no edit, no refund
    menuKey = key;
    menu.querySelector('[data-act="cancel"]').hidden = statusOf(sess) === 'rejected';   // rejected: change only
    menu.hidden = false;
    menu.style.left = Math.min(x, window.innerWidth - 170) + 'px';
    menu.style.top = Math.min(y, window.innerHeight - 100) + 'px';
  }

  // ---- calendar ----
  monthSelect.innerHTML = MONTHS.map(function (m, i) {
    return '<option value="' + i + '"' + (i === now.getMonth() ? ' selected' : '') + '>' + m + '</option>';
  }).join('');

  function lastPickable() {   // monthly memberships: dates must fall inside the membership period
    if (!draftEnr || draftEnr.unit !== 'month' || !draftEnr.units) return null;
    return new Date(year, now.getMonth() + draftEnr.units, now.getDate());
  }
  function renderGrid() {
    renderBanner();
    var enr = active();
    var booked = bookedOf(enr);
    var month = parseInt(monthSelect.value, 10);
    grid.querySelectorAll('.big-calendar__cell').forEach(function (c) { c.remove(); });
    var first = new Date(year, month, 1).getDay();
    var total = new Date(year, month + 1, 0).getDate();
    var i;
    function blank() {
      var b = document.createElement('span');
      b.className = 'big-calendar__cell big-calendar__cell--blank';
      grid.appendChild(b);
    }
    for (i = 0; i < first; i++) blank();
    for (var day = 1; day <= total; day++) {
      (function (day) {
        var key = iso(month, day);
        var btn = document.createElement('button');
        var date = new Date(year, month, day);
        btn.type = 'button';
        btn.className = 'big-calendar__cell';
        btn.textContent = day;
        // past dates, no enrollment, or every enrolled session already scheduled -> can't pick a free date
        var limit = lastPickable();
        if (limit && date >= limit) btn.disabled = true;
        if ((date < startOfTomorrow && !booked[key]) || !enr || payRejected() || (!booked[key] && sessionsLeft(enr) <= 0 && !replacing)) btn.disabled = true;
        if (date.getTime() === startOfToday.getTime()) btn.classList.add('is-today');
        if (selectedDate && selectedDate.month === month && selectedDate.day === day) btn.classList.add('is-selected');
        if (booked[key]) btn.classList.add('has-booking');
        if (statusOf(booked[key])) btn.classList.add('has-booking--' + statusOf(booked[key]));

        btn.addEventListener('click', function () {
          if (suppressClick) { suppressClick = false; return; }
          if (booked[key]) replacing = null;
          selectedDate = { month: month, day: day };
          trainerCache = {};   // always fetch fresh availability for a newly pressed date
          renderGrid();
          renderAside(false);
        });
        if (booked[key]) {
          btn.addEventListener('contextmenu', function (e) {
            e.preventDefault();
            openMenu(key, e.clientX, e.clientY);
          });
          btn.addEventListener('touchstart', function (e) {
            var t = e.touches[0];
            longPressTimer = setTimeout(function () {
              suppressClick = true;
              openMenu(key, t.clientX, t.clientY);
            }, 550);
          }, { passive: true });
          ['touchend', 'touchmove', 'touchcancel'].forEach(function (ev) {
            btn.addEventListener(ev, function () { clearTimeout(longPressTimer); }, { passive: true });
          });
        }
        grid.appendChild(btn);
      })(day);
    }
    var trailing = (7 - ((first + total) % 7)) % 7;
    for (i = 0; i < trailing; i++) blank();
  }

  // ---- side panel ----
  function renderAside(editing) {
    var enr = active();
    if (!enr) {
      aside.innerHTML = '<p class="sched-empty">No class enrolled yet</p><a class="sched-link" href="classes.html">Go to Classes</a>';
      return;
    }
    var booked = bookedOf(enr);

    if (payRejected()) {
      aside.innerHTML = '<p class="sched-empty">Payment not verified</p><a class="sched-link" href="payments.html">View payment status</a>';
      return;
    }

    if (!selectedDate && replacing) {
      var rp = replacing.split('-');
      aside.innerHTML = '<p class="sched-empty">Pick a new date</p>' +
        '<p class="sched-left sched-left--center">Replacing your rejected session on ' + MONTHS[Number(rp[1]) - 1] + ' ' + Number(rp[2]) + '<br>' + counterText(enr) + '</p>' +
        '<div class="sched-row"><button type="button" class="sched-apply sched-apply--ghost" id="sched-stop-replace" style="color:#163050">Never mind</button></div>';
      document.getElementById('sched-stop-replace').addEventListener('click', function () { replacing = null; renderGrid(); renderAside(false); });
      return;
    }

    if (!selectedDate) {
      aside.innerHTML = '<p class="sched-empty">' + (sessionsLeft(enr) <= 0 ? 'All sessions scheduled' : 'Select a Date') + '</p>' +
        '<p class="sched-left sched-left--center">' + enrLabel(enr) + '<br>' + counterText(enr) + '</p>';
      return;
    }

    var key = iso(selectedDate.month, selectedDate.day);
    var existing = booked[key];
    var dateText = MONTHS[selectedDate.month] + ' ' + selectedDate.day + ', ' + year;

    var exStatus = statusOf(existing);
    if (existing && exStatus === 'confirmed') editing = false;   // accepted by the trainer: read only

    if (existing && !editing) {
      var buttons = '';
      if (exStatus === 'confirmed') buttons = '';
      else if (exStatus === 'rejected') {
        buttons = '<div class="sched-row">' +
          '<button type="button" class="sched-apply" id="sched-move">Pick a different date</button>' +
          '<button type="button" class="sched-apply sched-apply--ghost" id="sched-edit" style="color:#163050">Change time / trainer</button>' +
        '</div>';
      } else {
        buttons = '<div class="sched-row">' +
          '<button type="button" class="sched-apply" id="sched-edit">Edit</button>' +
          '<button type="button" class="sched-apply sched-apply--ghost" id="sched-cancel">Cancel session</button>' +
        '</div>';
      }
      aside.innerHTML =
        '<h2 class="sched-date-title">Booked Session</h2>' +
        detailsHtml(dateText, existing.time, enr, existing.type, existing.level, existing.trainer) +
        statusHtml(existing) +
        '<p class="sched-left sched-left--center">' + counterText(enr) + '</p>' + buttons;
      var editBtn = document.getElementById('sched-edit');
      if (editBtn) editBtn.addEventListener('click', function () { renderAside(true); });
      var cancelBtn = document.getElementById('sched-cancel');
      if (cancelBtn) cancelBtn.addEventListener('click', function () { cancelSession(key); });
      var moveBtn = document.getElementById('sched-move');
      if (moveBtn) moveBtn.addEventListener('click', function () { replacing = key; selectedDate = null; renderGrid(); renderAside(false); });
      return;
    }

    var pickedTime = existing ? existing.time : '';
    var pickedTrainer = existing ? existing.trainer : '';
    var fixedType = enr.variantLabel || '';   // chosen when they enrolled, so it cannot be changed here
    var chosenType = existing ? existing.type : fixedType;
    var dateObj = new Date(year, selectedDate.month, selectedDate.day);

    // times the member is already busy with another class on this date
    var busy = [];
    enrollments.forEach(function (x) {
      var payment = payOf(x);
      var b = x.id !== enr.id && payment && payment.status !== 'rejected' && x.booked[key];
      if (b) busy.push(b.time);
    });

    // trainers of this class and their free times (shift, working days, absences, other bookings)
    var cacheKey = enr.classKey + '|' + key + '|' + (enr.paymentId || '');
    var found = trainerCache[cacheKey];
    var title = '<h2 class="sched-date-title">' + dateText + '</h2>';
    if (!found) {
      aside.innerHTML = title + '<p class="sched-times-note sched-times-note--center">Loading trainers\u2026</p>';
      var cache = trainerCache;
      Pay.rpc('booking_trainers', { p_class: enr.classKey, p_day: key, p_payment: enr.paymentId ? Number(enr.paymentId) : null })
        .then(function (rows) {
          cache[cacheKey] = rows || [];
          if (cache === trainerCache && selectedDate && iso(selectedDate.month, selectedDate.day) === key && active() &&
              active().id === enr.id && aside.textContent.indexOf('Loading trainers') !== -1) renderAside(editing);
        })
        .catch(function (err) {
          console.error('Could not load the trainers:', err);
          aside.innerHTML = title + '<p class="sched-times-note sched-times-note--center">Trainers could not be loaded. Press the date again to retry.</p>';
        });
      return;
    }
    function timesOf(coach) {
      var t = found.filter(function (x) { return x.name === coach; })[0];
      return t ? t.times.map(Pay.clockTime).filter(function (x) { return busy.indexOf(x) === -1; }) : [];
    }
    var coachList = found.filter(function (t) { return timesOf(t.name).length > 0; });
    if (!coachList.some(function (t) { return t.name === pickedTrainer; })) { pickedTrainer = ''; pickedTime = ''; }

    if (!coachList.length) {
      aside.innerHTML = title +
        '<p class="sched-times-note sched-times-note--center">No ' + escapeHtml(enr.className) + ' trainers are available on this date. Please choose another date.</p>' +
        '<p class="sched-left sched-left--center">' + counterText(enr) + '</p>';
      return;
    }

    function coachRow(t) {
      var on = t.name === pickedTrainer;
      var pic = t.photo ? '<img src="' + escapeHtml(t.photo) + '" alt="" />'
        : '<span aria-hidden="true">' + escapeHtml(t.name.replace(/^Coach /, '').charAt(0)) + '</span>';
      return '<button type="button" class="coach-row' + (on ? ' is-selected' : '') + '" aria-pressed="' + on + '" data-coach="' + escapeHtml(t.name) + '">' +
        '<span class="coach-row__pic">' + pic + '</span><span>' + escapeHtml(t.name) + '</span></button>';
    }

    aside.innerHTML =
      '<h2 class="sched-date-title">' + dateText + '</h2>' +
      '<div class="sched-form">' +
        '<div class="sched-fixed" title="Your class was chosen when you enrolled" aria-label="Your class (cannot be changed)">' +
          '<span>' + enrLabel(enr) + '</span>' + LOCK_SVG +
        '</div>' +
        '<p class="sched-left">' + counterText(enr) + '</p>' +
        (fixedType ? '' : selectHtml('sched-type', 'Session Type', sessionTypesFor(enr.classKey), chosenType)) +
        selectHtml('sched-level', 'Class Difficulty', LEVELS, existing ? existing.level : '') +
        '<div class="coach-dd">' +
          '<button type="button" class="select-native coach-dd__toggle" id="coach-toggle" aria-expanded="false" aria-controls="coach-list">' + escapeHtml(pickedTrainer || 'Trainer') + '</button>' +
          '<div class="coach-list" id="coach-list" role="group" aria-label="Trainer" hidden>' + coachList.map(coachRow).join('') + '</div>' +
        '</div>' +
        '<p class="sched-label">Time Available:</p>' +
        '<div id="sched-times"></div>' +
        '<p class="sched-error" id="sched-error" hidden>Please choose a ' + (fixedType ? '' : 'session type, ') + 'difficulty, trainer and time.</p>' +
        '<button type="button" class="sched-apply" id="sched-apply">' + (existing ? 'Update Session' : 'Apply Session') + '</button>' +
        '<p class="sched-note">Please be informed that all class session schedules are fixed and strictly followed. Clients are expected to arrive on time and be present for the full duration of their scheduled session.</p>' +
      '</div>';

    // the time buttons depend on the chosen trainer
    var timesEl = document.getElementById('sched-times');
    function renderTimes() {
      if (!pickedTrainer) {
        timesEl.innerHTML = '<p class="sched-times-note">Select a trainer to see their available times.</p>';
        return;
      }
      var list = timesOf(pickedTrainer);
      if (list.indexOf(pickedTime) === -1) pickedTime = '';
      if (!list.length) {
        timesEl.innerHTML = '<p class="sched-times-note">' + escapeHtml(pickedTrainer) + ' has no available times on this date.</p>';
        return;
      }
      timesEl.innerHTML = '<div class="sched-times">' +
        list.map(function (t) { return '<button type="button" class="sched-time' + (t === pickedTime ? ' is-selected' : '') + '">' + t + '</button>'; }).join('') +
        '</div>';
      timesEl.querySelectorAll('.sched-time').forEach(function (b) {
        b.addEventListener('click', function () {
          timesEl.querySelectorAll('.sched-time').forEach(function (x) { x.classList.remove('is-selected'); });
          b.classList.add('is-selected');
          pickedTime = b.textContent;
        });
      });
    }
    renderTimes();

    var coachButtons = aside.querySelectorAll('.coach-row');
    var coachBox = aside.querySelector('.coach-dd'), coachToggle = document.getElementById('coach-toggle'), coachMenu = document.getElementById('coach-list');
    function openCoaches(open) { coachMenu.hidden = !open; coachToggle.setAttribute('aria-expanded', String(open)); }
    coachToggle.addEventListener('click', function () { openCoaches(coachMenu.hidden); });
    coachBox.addEventListener('keydown', function (e) { if (e.key === 'Escape') { openCoaches(false); coachToggle.focus(); } });
    coachBox.addEventListener('focusout', function (e) { if (e.relatedTarget && !coachBox.contains(e.relatedTarget)) openCoaches(false); });
    coachButtons.forEach(function (b) {
      b.addEventListener('click', function () {
        coachButtons.forEach(function (x) { x.classList.toggle('is-selected', x === b); x.setAttribute('aria-pressed', String(x === b)); });
        pickedTrainer = b.getAttribute('data-coach');
        pickedTime = '';
        coachToggle.textContent = pickedTrainer;
        openCoaches(false);
        coachToggle.focus();
        renderTimes();
      });
    });

    document.getElementById('sched-apply').addEventListener('click', async function () {
      var typeEl = document.getElementById('sched-type');
      var type = fixedType || (typeEl ? typeEl.value : '');
      var level = document.getElementById('sched-level').value;
      if (!type || !level || !pickedTrainer || !pickedTime) {
        document.getElementById('sched-error').hidden = false;
        return;
      }
      if (!existing && sessionsLeft(enr) <= 0 && !replacing) return;   // no sessions left
      this.disabled = true;
      var saved = await persist(enr,key,{type:type,level:level,time:pickedTime,trainer:pickedTrainer},existing ? null : replacing);
      this.disabled = false;
      trainerCache = {};
      if (!saved) return;
      replacing = null;
      renderGrid();
      aside.innerHTML =
        '<h2 class="sched-date-title">' + (existing ? 'Session updated!' : (draftEnr ? 'Date added!' : 'Session booked!')) + '</h2>' +
        detailsHtml(dateText, pickedTime, enr, type, level, pickedTrainer) +
        '<p class="sched-left sched-left--center">' + counterText(enr) + '</p>' +
        (sessionsLeft(enr) > 0 ? '<button type="button" class="sched-apply" id="sched-another">Book another date</button>' : '') +
        (draftEnr ? '<p class="sched-note">When you have picked your dates, press Continue to payment at the top of the page.</p>'
                  : '<a class="sched-link" href="classes.html">Back to Classes</a>');
      var another = document.getElementById('sched-another');
      if (another) another.addEventListener('click', function () {
        selectedDate = null;
        renderGrid();
        renderAside(false);
      });
    });
  }

  // ---- last step: payment. The order is only created now, then the picked dates are saved onto it.
  function startPayment() {
    if (!draftEnr || !bookedCount(draftEnr)) return;
    var picked = Object.assign({}, draftEnr.booked);   // locals: the follow-up popups use these after the dialogs close
    var saving = null;
    GTGCheckout.open(Object.assign({}, draft.order, {
      onConfirm: function (payment) {
        saving = (async function () {
          var failed = [];
          for (var key of Object.keys(picked)) {
            try { await Pay.rpc('save_package_session', { p_id: Number(payment.id), p_day: key, p_session: picked[key] }); }
            catch (err) { failed.push(key + ': ' + (err.message || 'could not be saved')); }
          }
          return failed;
        })();
        try { sessionStorage.removeItem(DRAFT_KEY); } catch (e) { /* ignore */ }
        var d = document.getElementById('checkout-modal');
        d.addEventListener('close', function onClose() {
          d.removeEventListener('close', onClose);
          function finish() {
            saving.then(function (failed) {
              if (failed.length) {
                window.alert('Your payment was sent, but some dates could not be saved:\n' + failed.join('\n') + '\nPlease pick them again.');
                window.location.href = 'booking.html?pay=' + encodeURIComponent(payment.id);
              } else {
                window.location.href = 'booking.html?pay=' + encodeURIComponent(payment.id);
              }
            });
          }
          if (window.GTG_PAYMENT_STATUS) {
            window.GTG_PAYMENT_STATUS.open({
              payment: payment,
              className: draftEnr.className + (draftEnr.variantLabel ? ' \u00B7 ' + draftEnr.variantLabel : ''),
              pkg: draftEnr.pkgLabel,
              note: 'Your session dates are saved and will be confirmed once the owner verifies your payment.',
              okLabel: 'Continue',
              onClose: finish
            });
          } else { finish(); }
        });
      }
    }));
  }

  async function cancelSession(key) {
    var enr = active();
    if (statusOf(bookedOf(enr)[key]) === 'rejected' || statusOf(bookedOf(enr)[key]) === 'confirmed') return;   // no cancelling / refunds after the trainer answered
    var parts = key.split('-');
    var label = MONTHS[Number(parts[1])-1] + ' ' + parts[2] + ', ' + year;
    if (!window.confirm('Cancel your ' + enr.className + ' session on ' + label + '?')) return;
    if (!await persist(enr,key,null)) return;
    selectedDate = null;
    renderGrid();
    renderAside(false);
  }

  menu.addEventListener('click', function (e) {
    var act = e.target.getAttribute('data-act');
    var key = menuKey;
    hideMenu();
    if (!act || !key) return;
    var parts = key.split('-');
    if (act === 'edit') {
      selectedDate = { month: Number(parts[1])-1, day: Number(parts[2]) };
      renderGrid();
      renderAside(true);
    } else {
      cancelSession(key);
    }
  });
  document.addEventListener('click', function (e) { if (!menu.contains(e.target)) hideMenu(); });
  document.addEventListener('scroll', hideMenu, true);
  // a click outside the trainer dropdown closes it
  document.addEventListener('click', function (e) {
    var list = document.getElementById('coach-list');
    if (list && !e.target.closest('.coach-dd')) { list.hidden = true; document.getElementById('coach-toggle').setAttribute('aria-expanded', 'false'); }
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') hideMenu(); });

  monthSelect.addEventListener('change', function () {
    selectedDate = null;
    hideMenu();
    renderGrid();
    renderAside(false);
  });

  Pay.watch(refresh,function (err) {
    lastSnapshot = undefined;
    enrollments = draftEnr ? [draftEnr] : [];
    renderBanner();
    renderGrid();
    aside.textContent = err.message || 'Could not load bookings.';
  });
})();
