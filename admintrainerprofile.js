/* GTG Fitness - Trainer profile (owner and admin).
   Opened from Trainer Management:
     <page>?id=<trainerid>   edit an existing trainer
     <page>?new=1            add a new trainer
   Left: the profile form.  Right: calendar of the days the trainer is NOT available.

   Trainers are saved in Supabase:
     tbl_employee  first/last name, phone, photo
     tbl_trainer   specialties, bio, rating, working days, shift
     tbl_user      the trainer's login (linked by email; gets the Trainer role)
   Photos are uploaded to the "profile-images" bucket (trainers/ folder).
   Run setups/supabase-trainer-migration.sql first.

   Absence requests still come from the trainer's Availability page, which is not on Supabase yet:
   they are read from localStorage "gtg_trainer_absences" and "gtg_trainer_daysoff". */
(function () {
  'use strict';

  var IS_OWNER = /owner/i.test(window.location.pathname.split('/').pop());
  var BACK = IS_OWNER ? 'ownertrainermanagement.html' : 'admintrainermanagement.html';
  var CAN_RATE = IS_OWNER;            // only the owner can set the star rating
  var BUCKET = 'profile-images';
  var CATEGORIES = ['Yoga', 'Zumba', 'Taekwondo', 'Muay Thai', 'Boxing', 'Gym'];
  var DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var DAY_NAMES_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
                'August', 'September', 'October', 'November', 'December'];
  var FIRST_HOUR = 5;   // schedule strip shows 5 AM ...
  var LAST_HOUR = 21;   // ... to 10 PM
  var PLACEHOLDER = 'data:image/svg+xml;utf8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400">' +
    '<rect width="400" height="400" fill="#e5e7eb"/>' +
    '<circle cx="200" cy="155" r="70" fill="#9ca3af"/>' +
    '<path d="M60 400c0-95 62-150 140-150s140 55 140 150z" fill="#9ca3af"/></svg>');

  var root = document.getElementById('tp-root');

  /* ---------- small helpers ---------- */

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
  function parseKey(k) { var p = k.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function toMin(t) { var p = t.split(':'); return (+p[0]) * 60 + (+p[1]); }
  function fmtTime(t) {
    var p = t.split(':'), hr = +p[0];
    return (((hr + 11) % 12) + 1) + ':' + p[1] + ' ' + (hr < 12 ? 'AM' : 'PM');
  }
  function fmtHour(hr) { return (((hr + 11) % 12) + 1) + (hr < 12 ? ' AM' : ' PM'); }
  function catClass(c) { return 'tag tag--' + c.toLowerCase().replace(/\s+/g, ''); }

  /* ---------- data (Supabase) ---------- */

  var KEYS = { 'Yoga': 'yoga', 'Zumba': 'zumba', 'Taekwondo': 'taekwondo', 'Muay Thai': 'muaythai', 'Boxing': 'boxing', 'Gym': 'gym' };
  var LABELS = {};
  Object.keys(KEYS).forEach(function (label) { LABELS[KEYS[label]] = label; });

  var COLS = 'trainerid,specialty,specialties,bio,rating,work_days,shift_start,shift_end,' +
    'tbl_employee(employeeid,userid,firstname,lastname,phonenumber,profile_image_url,tbl_user(email))';

  function getClient() {
    if (!window.GTG_SUPABASE_READY) return Promise.reject(new Error('supabase-client.js is not loaded on this page.'));
    return window.GTG_SUPABASE_READY;
  }

  function hhmm(v, fallback) { return v ? String(v).slice(0, 5) : fallback; }

  function rowToDraft(r) {
    var e = r.tbl_employee || {};
    var u = e.tbl_user || {};
    var keys = Array.isArray(r.specialties) && r.specialties.length ? r.specialties
      : (r.specialty ? [String(r.specialty).toLowerCase().replace(/\s+/g, '')] : []);
    return {
      id: String(r.trainerid), trainerId: r.trainerid, employeeId: e.employeeid,
      first: e.firstname || '', last: e.lastname || '',
      name: 'Coach ' + (e.firstname || '').trim(),     // the absence lists are filed under this name
      photo: e.profile_image_url || '', bio: r.bio || '', rating: Number(r.rating) || 0,
      categories: keys.filter(function (k) { return LABELS[k]; }).map(function (k) { return LABELS[k]; }),
      email: u.email || '', linkedEmail: u.email || '', phone: e.phonenumber || '',
      weekly: Array.isArray(r.work_days) ? r.work_days.map(Number) : [1, 2, 3, 4, 5],
      shift: { start: hhmm(r.shift_start, '09:00'), end: hhmm(r.shift_end, '17:00') },
      overrides: {}
    };
  }

  function fetchTrainer(id) {
    return getClient().then(function (c) {
      return c.from('tbl_trainer').select(COLS).eq('trainerid', id).maybeSingle();
    }).then(function (res) {
      if (res.error) throw res.error;
      return res.data ? rowToDraft(res.data) : null;
    });
  }

  // data: URL (a freshly chosen photo) -> upload and return its public URL. Links and '' pass through.
  function uploadPhoto(c, photo) {
    if (!photo || photo.indexOf('data:') !== 0) return Promise.resolve(photo || '');
    var path = 'trainers/' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7) + '.jpg';
    return fetch(photo).then(function (r) { return r.blob(); }).then(function (blob) {
      return c.storage.from(BUCKET).upload(path, blob, { cacheControl: '3600', contentType: 'image/jpeg', upsert: false });
    }).then(function (res) {
      if (res.error) throw res.error;
      return c.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
    });
  }

  function need(res, what) {
    if (res.error) throw res.error;
    if (!res.data) throw new Error(what + ' was not saved. Only Owner or Admin accounts can edit trainers.');
    return res.data;
  }

  // Link the trainer's login account by email and give it the Trainer role (Owner/Admin keep theirs).
  // Returns a note for the person saving, or '' when everything worked.
  async function linkAccount(c, employeeId, email) {
    var safe = email.replace(/[\\%_]/g, '\\$&');
    var found = await c.from('tbl_user').select('userid,usertypeid').ilike('email', safe).maybeSingle();
    if (found.error) throw found.error;
    if (!found.data) {
      return 'Saved, but no account with the email ' + email + ' exists yet. The trainer needs to sign up on the site first; then open this profile and save again to link the account.';
    }
    var taken = await c.from('tbl_employee').select('employeeid')
      .eq('userid', found.data.userid).neq('employeeid', employeeId).limit(1);
    if (taken.error) throw taken.error;
    if (taken.data && taken.data.length) return 'Saved, but that account is already linked to another employee.';

    need(await c.from('tbl_employee').update({ userid: found.data.userid })
      .eq('employeeid', employeeId).select('employeeid').maybeSingle(), 'The account link');

    var types = await c.from('tbl_usertype').select('usertypeid,typename');
    if (types.error) throw types.error;
    var list = types.data || [];
    var current = list.filter(function (x) { return x.usertypeid === found.data.usertypeid; })[0];
    var trainerType = list.filter(function (x) { return x.typename === 'Trainer'; })[0];
    var keepsRole = current && /^(Owner|Admin|Trainer)$/.test(current.typename);
    if (!keepsRole && trainerType) {
      need(await c.from('tbl_user').update({ usertypeid: trainerType.usertypeid })
        .eq('userid', found.data.userid).select('userid').maybeSingle(), 'The Trainer role');
    }
    return '';
  }

  async function saveTrainer(t, isNew) {
    var c = await getClient();
    var photo = await uploadPhoto(c, t.photo);
    var emp = { firstname: t.first, lastname: t.last, phonenumber: t.phone || null, profile_image_url: photo || null };
    var keys = t.categories.map(function (x) { return KEYS[x]; });
    var tr = {
      specialty: t.categories[0] || null, specialties: keys, bio: t.bio || null,
      work_days: t.weekly, shift_start: t.shift.start, shift_end: t.shift.end
    };
    if (CAN_RATE) tr.rating = t.rating;
    var employeeId = t.employeeId;

    if (isNew) {
      employeeId = need(await c.from('tbl_employee').insert(emp).select('employeeid').maybeSingle(), 'The trainer').employeeid;
      tr.employeeid = employeeId;
      var made = await c.from('tbl_trainer').insert(tr).select('trainerid').maybeSingle();
      if (made.error || !made.data) {
        await c.from('tbl_employee').delete().eq('employeeid', employeeId);   // don't leave a half-made trainer
        need(made, 'The trainer');
      }
    } else {
      need(await c.from('tbl_employee').update(emp).eq('employeeid', employeeId).select('employeeid').maybeSingle(), 'The profile');
      need(await c.from('tbl_trainer').update(tr).eq('trainerid', t.trainerId).select('trainerid').maybeSingle(), 'The trainer details');
    }

    var email = (t.email || '').trim();
    if (email && email.toLowerCase() !== (t.linkedEmail || '').toLowerCase()) return linkAccount(c, employeeId, email);
    return '';
  }

  async function deleteTrainer(t) {
    var c = await getClient();
    var gone = await c.from('tbl_trainer').delete().eq('trainerid', t.trainerId).select('trainerid');
    if (gone.error) {
      if (gone.error.code === '23503') throw new Error('This trainer is assigned to scheduled classes, so they can’t be deleted. Reassign or remove those classes first.');
      throw gone.error;
    }
    if (!gone.data || !gone.data.length) throw new Error('Not deleted. Only Owner or Admin accounts can delete trainers.');
    await c.from('tbl_employee').delete().eq('employeeid', t.employeeId);   // best effort: it may still be referenced elsewhere
  }

  var params = new URLSearchParams(window.location.search);
  var isNew = params.get('new') === '1';
  var today = new Date();

  function blankDraft() {
    return {
      id: 'new', first: '', last: '', name: '', photo: '', bio: '', rating: 0, categories: [],
      email: '', linkedEmail: '', phone: '', weekly: [], shift: { start: '', end: '' }, overrides: {}   // new trainer: nothing filled in yet
    };
  }

  function start(draft) {

  /* ---------- absences (what the trainer filled in on their Availability page) ----------
     localStorage "gtg_trainer_absences" = {
       "Coach Ken": [ {
         date: "2026-11-24",          // yyyy-mm-dd
         allDay: true,                // false = only from..until
         from: "07:00", until: "12:00",   // 24h "HH:MM" or "7:00 AM"
         repeatWeekly: false,         // "Set as default: repeat every <weekday>"
         reason: "Doctor's appointment",
         proof: "data:image/jpeg;base64,..."   // optional picture (data URL or image link)
       } ]
     }
     "gtg_trainer_daysoff" = { "Coach Ken": ["2026-11-20"] }   // older list, no reason */

  var ABSENCE_KEY = 'gtg_trainer_absences';
  var DAYSOFF_KEY = 'gtg_trainer_daysoff';

  function readStore(key) {
    try {
      var v = JSON.parse(localStorage.getItem(key) || '{}');
      return v && typeof v === 'object' ? v : {};
    } catch (e) { return {}; }
  }

  function normalizeAbsence(a) {
    // Trainer Availability page saves: { date, allDay, from, to, reason, image, repeat, weekday }
    return {
      date: a.date,
      allDay: a.allDay !== false,
      from: a.from,
      until: a.until || a.to,
      repeatWeekly: !!(a.repeatWeekly || a.repeat),
      reason: a.reason || '',
      proof: a.proof || a.image || ''
    };
  }

  function readAbsences(t) {
    var out = [];
    var all = readStore(ABSENCE_KEY);
    [t.name, t.id].forEach(function (k) {
      if (k && Array.isArray(all[k])) all[k].forEach(function (a) { if (a && a.date) out.push(normalizeAbsence(a)); });
    });
    var off = readStore(DAYSOFF_KEY);
    [t.name, t.id].forEach(function (k) {
      if (k && Array.isArray(off[k])) off[k].forEach(function (d) {
        out.push({ date: d, allDay: true, reason: '', proof: '' });
      });
    });
    return out;
  }

  var absences = readAbsences(draft);

  // all absence entries that apply to one date (a "repeat every weekday" request covers later weeks too)
  function absencesOn(key) {
    var day = parseKey(key);
    return absences.filter(function (a) {
      if (a.date === key) return true;
      if (!a.repeatWeekly) return false;
      var start = parseKey(a.date);
      return day > start && day.getDay() === start.getDay();
    });
  }

  function timeLabel(v) {
    if (!v) return '';
    if (/AM|PM/i.test(v)) return v.toUpperCase().replace(/^0/, '');
    return /^\d{1,2}:\d{2}$/.test(v) ? fmtTime(v.length === 4 ? '0' + v : v) : v;
  }

  function isWorkingDay(key) { return draft.weekly.indexOf(parseKey(key).getDay()) !== -1; }

  /* ---------- page ---------- */

  var state = {
    year: today.getFullYear(),
    month: today.getMonth(),
    selected: dateKey(today)
  };

  var title = document.getElementById('tp-title');
  title.textContent = isNew ? 'Add Trainer' : 'Edit Trainer Profile';
  document.title = title.textContent + ' \u00B7 GTG Fitness';

  var calHost = h('div', { class: 'ab-cal' });
  var detailHost = h('div', { class: 'ab-detail', 'aria-live': 'polite' });
  var calCard = h('section', { class: 'tp-card', 'aria-label': 'Trainer absences' }, [
    h('h2', { class: 'tm-panel__title', text: 'Availability' }),
    calHost,
    detailHost
  ]);
  root.appendChild(h('div', { class: 'tp-layout' }, [buildForm(), calCard]));
  drawCalendar();

  // this trainer's own Check in and out Log (existing trainers only; a new one has no records yet)
  if (!isNew && draft.employeeId && window.GTGProfileAttendance) {
    GTGProfileAttendance.mount(root, { employeeId: draft.employeeId });
  }

  /* ----- calendar ----- */

  function drawCalendar() {
    clear(calHost);
    var y = state.year, m = state.month;
    var todayKey = dateKey(today);

    // month + year pickers (same look as the member calendar)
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
        var list = absencesOn(key);
        var working = isWorkingDay(key);
        var cls = 'ab-cell' + (isNew ? '' : (list.length ? ' is-absent' : (working ? ' is-free' : ' is-off'))) +
          (key === state.selected ? ' is-selected' : '') + (key === todayKey ? ' is-today' : '');
        var kids = [h('span', { class: 'ab-num', text: String(day) })];
        if (isNew) { /* new trainer: no availability yet, leave the day blank */ }
        else if (list.length) {
          var whole = list.some(function (a) { return a.allDay !== false; });
          kids.push(h('span', { class: 'ab-badge', text: whole ? 'Absent' : 'Part-day' }));
        } else if (!working) {
          kids.push(h('span', { class: 'ab-dayoff', text: 'Day off' }));
        }
        grid.appendChild(h('button', {
          type: 'button', class: cls,
          'aria-label': MONTHS[m] + ' ' + day + (list.length ? ', absent' : (working ? ', available' : ', usual day off')),
          onclick: function () { state.selected = key; drawCalendar(); }
        }, kids));
      })(d);
    }
    calHost.appendChild(grid);

    calHost.appendChild(h('div', { class: 'ab-legend' }, [
      h('span', { class: 'ab-legend__item ab-legend__item--free', text: 'Available' }),
      h('span', { class: 'ab-legend__item ab-legend__item--absent', text: 'Absent' }),
      h('span', { class: 'ab-legend__item ab-legend__item--off', text: 'Usual day off' })
    ]));
    calHost.appendChild(h('p', { class: 'ab-hint', text: 'Press a date to see the reason and proof.' }));
    drawDetail();
  }

  function drawDetail() {
    clear(detailHost);
    var key = state.selected;
    var list = absencesOn(key);
    var label = parseKey(key).toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
    detailHost.appendChild(h('h3', { class: 'ab-detail__date', text: label }));

    if (isNew) {
      detailHost.appendChild(h('p', { class: 'ab-detail__none', text: 'No availability yet. It will show here after the trainer is saved.' }));
      return;
    }

    if (!list.length) {
      detailHost.appendChild(h('p', { class: 'ab-detail__none',
        text: isWorkingDay(key) ? 'Available. No absence was requested for this day.' : 'Usual day off. No absence was requested for this day.' }));
      return;
    }

    list.forEach(function (a) {
      var when = a.allDay !== false ? 'Not available all day'
        : 'Not available ' + timeLabel(a.from) + ' \u2013 ' + timeLabel(a.until);
      var box = h('div', { class: 'ab-req' }, [
        h('p', { class: 'ab-req__when' }, [h('span', { class: 'tm-chip tm-chip--off', text: when })]),
        a.repeatWeekly ? h('p', { class: 'ab-req__meta', text: 'Repeats every ' + DAY_NAMES_LONG[parseKey(a.date).getDay()] }) : null,
        h('p', { class: 'ab-req__label', text: 'Reason' }),
        h('p', { class: 'ab-req__reason', text: a.reason ? a.reason : 'No reason was given.' }),
        h('p', { class: 'ab-req__label', text: 'Proof' })
      ]);
      if (a.proof) {
        var img = h('img', { class: 'ab-proof', src: a.proof, alt: 'Proof uploaded by the trainer', title: 'Click to enlarge',
          onerror: function () { this.replaceWith(h('p', { class: 'ab-req__reason', text: 'The proof image could not be loaded.' })); } });
        img.addEventListener('click', function () { openLightbox(a.proof); });
        box.appendChild(img);
      } else {
        box.appendChild(h('p', { class: 'ab-req__reason', text: 'No picture was uploaded.' }));
      }
      detailHost.appendChild(box);
    });
  }

  function openLightbox(src) {
    var overlay = h('div', { class: 'ab-lightbox', role: 'dialog', 'aria-label': 'Proof image', tabindex: '-1' }, [
      h('img', { src: src, alt: 'Proof, full size' })
    ]);
    function close() { document.removeEventListener('keydown', onKey); overlay.remove(); }
    function onKey(e) { if (e.key === 'Escape') close(); }
    overlay.addEventListener('click', close);
    document.addEventListener('keydown', onKey);
    document.body.appendChild(overlay);
    overlay.focus();
  }

  /* ---------- profile form ---------- */

  function field(labelText, input, wide) {
    return h('div', { class: 'tm-field' + (wide ? ' tm-field--wide' : '') }, [
      h('label', { for: input.id, text: labelText }), input
    ]);
  }

  function pick(name, value, checked) {
    var input = h('input', { type: 'checkbox', name: name, value: value, checked: checked });
    return h('label', { class: 'tm-pick' }, [input, h('span', { text: value })]);
  }

  function buildForm() {
    var uid = 'tp-';
    var t = draft;
    var draftPhoto = t.photo || '';

    var firstIn = h('input', { class: 'tm-input', id: uid + 'first', type: 'text', maxlength: '40', value: t.first, placeholder: 'e.g. Alex' });
    var lastIn = h('input', { class: 'tm-input', id: uid + 'last', type: 'text', maxlength: '40', value: t.last, placeholder: 'e.g. Santos' });
    var urlIn = h('input', {
      class: 'tm-input', id: uid + 'photo', type: 'text',
      value: /^https?:/i.test(draftPhoto) ? draftPhoto : '', placeholder: 'Paste an image link, or upload'
    });
    var fileIn = h('input', { type: 'file', accept: 'image/*', class: 'visually-hidden', id: uid + 'file' });
    var preview = h('img', { class: 'tp-preview', src: draftPhoto || PLACEHOLDER, alt: 'Photo preview',
      onerror: function () { this.onerror = null; this.src = PLACEHOLDER; } });
    var bioIn = h('textarea', { class: 'tm-input', id: uid + 'bio', rows: '4', maxlength: '260', value: t.bio, placeholder: 'A short intro members will see' });
    var ratingIn = h('select', { class: 'tm-input', id: uid + 'rating' }, [5, 4, 3, 2, 1].map(function (n) {
      var o = h('option', { value: String(n), text: n + (n === 1 ? ' star' : ' stars') });
      if (n === (t.rating || 5)) o.selected = true;
      return o;
    }));
    var emailIn = h('input', { class: 'tm-input', id: uid + 'email', type: 'email', value: t.email, placeholder: 'the email they sign in with' });
    var phoneIn = h('input', { class: 'tm-input', id: uid + 'phone', type: 'tel', value: t.phone, placeholder: '09XX XXX XXXX' });
    var startIn = h('input', { class: 'tm-input', id: uid + 'start', type: 'time', value: t.shift.start });
    var endIn = h('input', { class: 'tm-input', id: uid + 'end', type: 'time', value: t.shift.end });

    var catBox = h('div', { class: 'tm-chips', role: 'group', 'aria-label': 'Specialties' }, CATEGORIES.map(function (c) {
      return pick('cat', c, t.categories.indexOf(c) !== -1);
    }));
    var dayBox = h('div', { class: 'tm-chips', role: 'group', 'aria-label': 'Working days' }, DAY_NAMES.map(function (d, i) {
      return pick('day', d, t.weekly.indexOf(i) !== -1);
    }));
    var error = h('p', { class: 'tm-popup__error', role: 'alert', hidden: true });

    function showError(msg, focusEl) {
      error.textContent = msg;
      error.hidden = false;
      if (focusEl) focusEl.focus();
    }

    urlIn.addEventListener('input', function () {
      draftPhoto = urlIn.value.trim();
      preview.src = draftPhoto || PLACEHOLDER;
    });

    // Uploaded photos are shrunk to 400px before they are uploaded
    fileIn.addEventListener('change', function () {
      var file = fileIn.files[0];
      if (!file) return;
      if (!/^image\//.test(file.type)) { showError('Please choose an image file.'); return; }
      var reader = new FileReader();
      reader.onload = function () {
        var img = new Image();
        img.onload = function () {
          var scale = Math.min(1, 400 / Math.max(img.width, img.height));
          var c = document.createElement('canvas');
          c.width = Math.round(img.width * scale);
          c.height = Math.round(img.height * scale);
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          draftPhoto = c.toDataURL('image/jpeg', 0.82);
          urlIn.value = '';
          preview.src = draftPhoto;
          error.hidden = true;
        };
        img.onerror = function () { showError('That image could not be read.'); };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });

    // their name sits above the Upload photo button and follows what is typed in First / Last name
    var nameLine = h('p', { class: 'tp-photo__name', text: '' });
    function showName() {
      var n = (firstIn.value.trim() + ' ' + lastIn.value.trim()).trim();
      nameLine.textContent = n || (isNew ? 'New trainer' : 'Trainer');
    }
    firstIn.addEventListener('input', showName);
    lastIn.addEventListener('input', showName);
    showName();

    var uploadBtn = h('button', { type: 'button', class: 'tm-btn tm-btn--ghost', onclick: function () { fileIn.click(); } }, ['Upload photo']);

    var form = h('form', { class: 'tp-card tp-form', novalidate: true, 'aria-label': isNew ? 'Add trainer' : 'Edit ' + (t.first || 'trainer') }, [
      h('h2', { class: 'tm-panel__title', text: 'Profile' }),
      h('div', { class: 'tp-photo' }, [preview, h('div', { class: 'tp-photo__ctl' }, [nameLine, uploadBtn, fileIn])   /* upload only: no image-link box */]),
      field('First name', firstIn),
      field('Last name', lastIn),
      CAN_RATE ? field('Rating', ratingIn) : null,
      field('Bio', bioIn, true),
      h('div', { class: 'tm-field tm-field--wide' }, [h('span', { class: 'tm-label', text: 'Specialties' }), catBox]),
      field('Login email', emailIn),
      field('Phone', phoneIn),
      field('Shift starts', startIn),
      field('Shift ends', endIn),
      h('div', { class: 'tm-field tm-field--wide' }, [h('span', { class: 'tm-label', text: 'Usual working days' }), dayBox]),
      error,
      h('div', { class: 'tp-actions' }, [
        isNew ? null : h('button', {
          type: 'button', class: 'tm-btn tm-btn--danger', id: 'tp-delete',
          onclick: function () {
            var who = ((t.first || '') + ' ' + (t.last || '')).trim() || 'this trainer';
            if (!window.confirm('Delete ' + who + '? This removes the trainer and cannot be undone.')) return;
            var delBtn = form.querySelector('#tp-delete');
            delBtn.disabled = true;
            error.hidden = true;
            deleteTrainer(t).then(function () {
              window.location.href = BACK;
            }).catch(function (err) {
              console.error('Could not delete the trainer:', err);
              delBtn.disabled = false;
              showError(err && err.message ? err.message : 'Could not delete the trainer.');
            });
          }
        }, ['Delete trainer']),
        h('a', { class: 'tm-btn tm-btn--ghost', href: BACK }, ['Cancel']),
        h('button', { type: 'submit', class: 'tm-btn tm-btn--primary' }, [isNew ? 'Add trainer' : 'Save changes'])
      ])
    ]);

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var first = firstIn.value.trim(), last = lastIn.value.trim();
      if (!first) { showError('Please enter a first name.', firstIn); return; }
      if (!last) { showError('Please enter a last name.', lastIn); return; }
      if (emailIn.value.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailIn.value.trim())) { showError('Enter a valid login email, or leave it empty.', emailIn); return; }
      if (!startIn.value || !endIn.value) { showError('Please set the shift start and end times.', startIn); return; }
      if (endIn.value <= startIn.value) { showError('The shift must end after it starts.', endIn); return; }

      var saveBtn = form.querySelector('button[type="submit"]');
      var next = {
        trainerId: t.trainerId, employeeId: t.employeeId, linkedEmail: t.linkedEmail,
        first: first, last: last, photo: draftPhoto, bio: bioIn.value.trim(),
        rating: CAN_RATE ? +ratingIn.value : t.rating,
        email: emailIn.value.trim(), phone: phoneIn.value.trim(),
        shift: { start: startIn.value, end: endIn.value },
        categories: Array.prototype.map.call(catBox.querySelectorAll('input:checked'), function (i) { return i.value; }),
        weekly: Array.prototype.map.call(dayBox.querySelectorAll('input:checked'), function (i) { return DAY_NAMES.indexOf(i.value); })
      };
      error.hidden = true;
      saveBtn.disabled = true;
      saveTrainer(next, isNew).then(function (note) {
        if (note) window.alert(note);
        window.location.href = BACK;
      }).catch(function (err) {
        console.error('Could not save the trainer:', err);
        saveBtn.disabled = false;
        showError(err && err.message ? err.message : 'Could not save the trainer.');
      });
    });

    return form;
  }

  }   // end of start()

  // Close the settings menu when clicking elsewhere (same as the other pages)
  document.addEventListener('click', function (e) {
    document.querySelectorAll('details.settings-menu[open]').forEach(function (d) {
      if (!d.contains(e.target)) d.removeAttribute('open');
    });
  });

  var notFound = function (msg) { root.appendChild(h('p', { class: 'trainers-empty', text: msg })); };
  if (isNew) start(blankDraft());
  else {
    var wanted = parseInt(params.get('id'), 10);
    if (!isFinite(wanted)) notFound('That trainer could not be found.');
    else fetchTrainer(wanted).then(function (d) {
      if (d) start(d); else notFound('That trainer could not be found.');
    }).catch(function (err) {
      console.error('Could not load the trainer:', err);
      notFound('The trainer could not be loaded right now. Please try again later.');
    });
  }
})();
