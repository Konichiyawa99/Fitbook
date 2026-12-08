/* GTG Fitness – Trainer Management (admin)
   - Cards are all the same size (same look as the member page)
   - The arrow on a card extends it to show the trainer's details
   - "Edit details" and the dashed "+" panel open admintrainerprofile.html
   Trainers are read from Supabase (tbl_trainer + tbl_employee + tbl_user). They are created, edited
   and deleted on the profile page. Run setups/supabase-trainer-migration.sql first. */
(function () {
  'use strict';

  var KEY_TO_LABEL = { yoga: 'Yoga', zumba: 'Zumba', taekwondo: 'Taekwondo', muaythai: 'Muay Thai', boxing: 'Boxing', gym: 'Gym' };
  var COLS = 'trainerid,specialty,specialties,bio,rating,work_days,shift_start,shift_end,' +
    'tbl_employee(employeeid,firstname,lastname,phonenumber,profile_image_url,tbl_user(email))';
  // owners stay on the owner pages, admins on the admin pages
  var PROFILE_PAGE = /owner/i.test(window.location.pathname.split('/').pop()) ? 'ownertrainerprofile.html' : 'admintrainerprofile.html';
  var CATEGORIES = ['Yoga', 'Zumba', 'Taekwondo', 'Muay Thai', 'Boxing', 'Gym'];
  var DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
                'August', 'September', 'October', 'November', 'December'];
  var FIRST_HOUR = 5;   // schedule strip shows 5 AM ...
  var LAST_HOUR = 21;   // ... to 10 PM
  var PLACEHOLDER = 'data:image/svg+xml;utf8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400">' +
    '<rect width="400" height="400" fill="#e5e7eb"/>' +
    '<circle cx="200" cy="155" r="70" fill="#9ca3af"/>' +
    '<path d="M60 400c0-95 62-150 140-150s140 55 140 150z" fill="#9ca3af"/></svg>');

  var grid = document.getElementById('tm-grid');
  var emptyMsg = document.getElementById('tm-empty');
  var filterSel = document.getElementById('category-filter');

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

  /* ---------- data ---------- */

  function hhmm(v, fallback) { return v ? String(v).slice(0, 5) : fallback; }

  function rowToTrainer(r) {
    var e = r.tbl_employee || {};
    var u = e.tbl_user || {};
    var keys = Array.isArray(r.specialties) && r.specialties.length ? r.specialties
      : (r.specialty ? [String(r.specialty).toLowerCase().replace(/\s+/g, '')] : []);
    return {
      id: String(r.trainerid),
      name: 'Coach ' + (e.firstname || '').trim(),
      photo: e.profile_image_url || '',
      bio: r.bio || '',
      rating: Number(r.rating) || 0,
      categories: keys.filter(function (k) { return KEY_TO_LABEL[k]; }).map(function (k) { return KEY_TO_LABEL[k]; }),
      email: u.email || '',
      phone: e.phonenumber || '',
      weekly: Array.isArray(r.work_days) ? r.work_days.map(Number) : [],
      shift: { start: hhmm(r.shift_start, '09:00'), end: hhmm(r.shift_end, '17:00') },
      overrides: {}
    };
  }

  function loadTrainers() {
    return window.GTG_SUPABASE_READY.then(function (client) {
      return client.from('tbl_trainer').select(COLS).order('trainerid');
    }).then(function (res) {
      if (res.error) throw res.error;
      return (res.data || []).map(rowToTrainer);
    });
  }

  var trainers = [];
  var loadState = 'loading';   // 'loading' | 'ready' | 'error'
  var today = new Date();
  var state = { openId: null, filter: 'all categories' };

  /* ---------- availability ---------- */

  function weeklyOn(t, key) { return t.weekly.indexOf(parseKey(key).getDay()) !== -1; }
  function isOn(t, key) {
    if (t.overrides && Object.prototype.hasOwnProperty.call(t.overrides, key)) return t.overrides[key] === 'on';
    return weeklyOn(t, key);
  }
  function toggleDate(t, key) {
    var next = !isOn(t, key);
    t.overrides = t.overrides || {};
    if (next === weeklyOn(t, key)) delete t.overrides[key];   // back to the normal weekly pattern
    else t.overrides[key] = next ? 'on' : 'off';
  }

  /* ---------- rendering ---------- */

  function matchesFilter(t) {
    if (state.filter === 'all categories') return true;
    return t.categories.some(function (c) { return c.toLowerCase() === state.filter; });
  }

  function render() {
    clear(grid);
    var shown = 0;
    trainers.forEach(function (t) {
      if (!matchesFilter(t)) return;
      grid.appendChild(buildCard(t));
      shown++;
    });
    grid.appendChild(buildAddCard());
    if (loadState === 'loading') { emptyMsg.textContent = 'Loading trainers\u2026'; emptyMsg.hidden = false; }
    else if (loadState === 'error') { emptyMsg.textContent = 'Trainers could not be loaded right now. Please try again later.'; emptyMsg.hidden = false; }
    else {
      emptyMsg.textContent = 'No trainers found for this category yet.';
      emptyMsg.hidden = shown !== 0 || state.filter === 'all categories';
    }
  }

  // "+" panel: just a plus centred on a white card (no label, no inner box)
  function buildAddCard() {
    return h('a', {
      class: 'trainer-card tm-card tm-add-card', href: PROFILE_PAGE + '?new=1',
      'aria-label': 'Add a new trainer'
    }, [
      h('span', { class: 'tm-add-card__plus', 'aria-hidden': 'true', text: '+' })
    ]);
  }

  function chevron() {
    var s = h('span', { 'aria-hidden': 'true' });
    s.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" ' +
      'stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"></path></svg>';
    return s;
  }

  function tagList(cats) {
    return h('ul', { class: 'tag-list' }, cats.map(function (c) {
      return h('li', { class: catClass(c), text: c });
    }));
  }

  function stars(n) {
    var wrap = h('span', { class: 'tm-stars', role: 'img', 'aria-label': n + ' out of 5 stars' });
    for (var i = 1; i <= 5; i++) wrap.appendChild(h('span', { class: i <= n ? '' : 'off', text: '\u2605' }));
    return wrap;
  }

  function buildCard(t) {
    var isOpen = state.openId === t.id;
    var card = h('article', {
      class: 'trainer-card tm-card' + (isOpen ? ' is-open' : ''),
      'data-id': t.id
    });
    var row = h('div', { class: 'tm-card__row' });

    var photo = h('img', {
      class: 'trainer-card__photo', src: t.photo || PLACEHOLDER, alt: (t.name || 'Trainer') + ' portrait',
      onerror: function () { this.onerror = null; this.src = PLACEHOLDER; }
    });
    var toggle = h('button', {
      type: 'button', class: 'tm-card__toggle',
      'aria-expanded': isOpen ? 'true' : 'false',
      'aria-label': (isOpen ? 'Hide details for ' : 'Show details for ') + (t.name || 'trainer'),
      onclick: function () { toggleCard(t); }
    }, [chevron()]);

    // the arrow lives inside the photo wrapper so it always sits right beside THIS card's photo
    row.appendChild(h('div', { class: 'tm-card__main' }, [
      h('h2', { class: 'trainer-card__name', text: t.name || 'New trainer' }),
      h('div', { class: 'tm-card__photo-wrap' }, [photo, toggle]),
      tagList(t.categories)
    ]));
    if (isOpen) row.appendChild(buildDetailsPanel(t));
    card.appendChild(row);
    return card;
  }

  function toggleCard(t) {
    state.openId = state.openId === t.id ? null : t.id;
    render();
  }

  function buildDetailsPanel(t) {
    var on = isOn(t, dateKey(today));
    var days = t.weekly.length === 7 ? 'Every day'
      : (t.weekly.length ? t.weekly.slice().sort().map(function (d) { return DAY_NAMES[d]; }).join(', ') : 'No set days');

    var facts = h('dl', { class: 'tm-facts' }, [
      h('dt', { text: 'Shift' }), h('dd', { text: fmtTime(t.shift.start) + ' \u2013 ' + fmtTime(t.shift.end) }),
      h('dt', { text: 'Works' }), h('dd', { text: days }),
      h('dt', { text: 'Email' }), h('dd', { text: t.email || '\u2014' }),
      h('dt', { text: 'Phone' }), h('dd', { text: t.phone || '\u2014' })
    ]);

    return h('div', { class: 'tm-panel tm-details' }, [
      h('div', { class: 'tm-details__top' }, [
        stars(t.rating || 0),
        h('span', { class: 'tm-chip ' + (on ? 'tm-chip--on' : 'tm-chip--off'), text: on ? 'On gym today' : 'Not in gym today' })
      ]),
      h('p', { class: 'tm-bio', text: t.bio || 'No bio yet.' }),
      facts,
      h('div', { class: 'tm-details__actions' }, [
        h('a', {
          class: 'tm-btn tm-btn--primary',
          href: PROFILE_PAGE + '?id=' + encodeURIComponent(t.id)
        }, ['Edit details'])
      ])
    ]);
  }

  /* ---------- page controls ---------- */

  filterSel.addEventListener('change', function () {
    state.filter = filterSel.value.trim().toLowerCase();
    render();
  });

  // Close the settings menu when clicking elsewhere (same as the other pages)
  document.addEventListener('click', function (e) {
    document.querySelectorAll('details.settings-menu[open]').forEach(function (d) {
      if (!d.contains(e.target)) d.removeAttribute('open');
    });
  });

  render();
  loadTrainers().then(function (list) {
    trainers = list;
    loadState = 'ready';
    render();
  }).catch(function (err) {
    console.error('Could not load trainers:', err);
    loadState = 'error';
    render();
  });
})();