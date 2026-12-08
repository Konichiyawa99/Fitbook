/* GTG Fitness - member Trainers page.
   Reads the view vw_trainer_public (name, photo, specialties, bio, rating, shift, working days, email and phone).
   Run setups/supabase-trainer-details-view.sql first. */
(function () {
  'use strict';

  // specialties value stored in tbl_trainer.specialties -> label shown on the page
  var LABELS = {
    yoga: 'Yoga', zumba: 'Zumba', taekwondo: 'Taekwondo',
    muaythai: 'Muay Thai', boxing: 'Boxing', gym: 'Gym'
  };
  var PLACEHOLDER = 'data:image/svg+xml;utf8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="#dcdcd8"/>' +
    '<circle cx="100" cy="78" r="36" fill="#a9a9a4"/><path d="M28 200c4-44 36-68 72-68s68 24 72 68z" fill="#a9a9a4"/></svg>');

  var grid = document.querySelector('.trainers-grid');
  var filter = document.getElementById('category-filter');
  var empty = document.getElementById('trainers-empty');
  var trainers = [];

  function mk(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function keysOf(row) {
    var list = Array.isArray(row.specialties) && row.specialties.length ? row.specialties
      : (row.specialty ? [String(row.specialty).toLowerCase().replace(/\s+/g, '')] : []);
    return list.filter(function (k) { return LABELS[k]; });
  }

  var DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var openId = null;
  var hasDetails = true;   // false if the view hasn't been updated yet (see setups/supabase-trainer-migration.sql)

  function fmtTime(t) {
    if (!t) return '';
    var p = String(t).split(':'), hr = +p[0];
    return (((hr + 11) % 12) + 1) + ':' + p[1] + ' ' + (hr < 12 ? 'AM' : 'PM');
  }
  function chevron() {
    var s = mk('span');
    s.setAttribute('aria-hidden', 'true');
    s.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"></path></svg>';
    return s;
  }
  function stars(n) {
    var w = mk('span', 'tm-stars');
    w.setAttribute('role', 'img'); w.setAttribute('aria-label', n + ' out of 5 stars');
    for (var i = 1; i <= 5; i++) w.appendChild(mk('span', i <= n ? '' : 'off', '\u2605'));
    return w;
  }
  function fact(dl, label, value) { dl.appendChild(mk('dt', '', label)); dl.appendChild(mk('dd', '', value || '\u2014')); }

  // read-only: members can look, not change anything.
  function buildDetails(row) {
    var panel = mk('div', 'tm-panel tm-details');
    var top = mk('div', 'tm-details__top');
    top.appendChild(stars(Number(row.rating) || 0));
    // same top row as the owner card: a status chip on the right (computed from the working days; nothing private)
    if (Array.isArray(row.work_days) && row.work_days.length) {
      var on = row.work_days.map(Number).indexOf(new Date().getDay()) !== -1;
      top.appendChild(mk('span', 'tm-chip ' + (on ? 'tm-chip--on' : 'tm-chip--off'), on ? 'On gym today' : 'Not in gym today'));
    }
    panel.appendChild(top);
    var body = mk('div', 'tm-body');   // bio + facts sit together (no big gaps between them)
    body.appendChild(mk('p', 'tm-bio', row.bio || (hasDetails ? 'No bio yet.' : 'Details are not available yet.')));
    var days = Array.isArray(row.work_days) ? row.work_days.map(Number).sort() : [];
    var dl = mk('dl', 'tm-facts');
    fact(dl, 'Shift', row.shift_start && row.shift_end ? fmtTime(row.shift_start) + ' \u2013 ' + fmtTime(row.shift_end) : '');
    fact(dl, 'Works', days.length === 7 ? 'Every day' : days.map(function (d) { return DAY_NAMES[d]; }).join(', '));
    fact(dl, 'Email', row.email);
    fact(dl, 'Phone', row.phone);
    body.appendChild(dl);
    panel.appendChild(body);
    return panel;
  }

  function render() {
    var selected = filter.value.trim().toLowerCase();
    grid.textContent = '';
    var shown = 0;
    trainers.forEach(function (row) {
      var keys = keysOf(row);
      var labels = keys.map(function (k) { return LABELS[k].toLowerCase(); });
      if (selected !== 'all categories' && labels.indexOf(selected) === -1) return;
      shown++;

      var id = String(row.trainerid);
      var isOpen = openId === id;
      var name = 'Coach ' + (row.firstname || '').trim();
      var card = mk('article', 'trainer-card tm-card' + (isOpen ? ' is-open' : ''));
      var rowEl = mk('div', 'tm-card__row');
      var main = mk('div', 'tm-card__main');
      main.appendChild(mk('h2', 'trainer-card__name', name));
      var wrap = mk('div', 'tm-card__photo-wrap');
      var img = mk('img', 'trainer-card__photo');
      img.alt = name;
      img.addEventListener('error', function () { if (img.src !== PLACEHOLDER) img.src = PLACEHOLDER; });
      img.src = row.photo_url || PLACEHOLDER;
      var toggle = mk('button', 'tm-card__toggle');
      toggle.type = 'button';
      toggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      toggle.setAttribute('aria-label', (isOpen ? 'Hide details for ' : 'Show details for ') + name);
      toggle.appendChild(chevron());
      toggle.addEventListener('click', function () { openId = isOpen ? null : id; render(); });
      wrap.appendChild(img); wrap.appendChild(toggle);
      main.appendChild(wrap);
      var tags = mk('ul', 'tag-list');
      keys.forEach(function (k) { tags.appendChild(mk('li', 'tag tag--' + k, LABELS[k])); });
      main.appendChild(tags);
      rowEl.appendChild(main);
      if (isOpen) rowEl.appendChild(buildDetails(row));
      card.appendChild(rowEl);
      grid.appendChild(card);
    });
    empty.hidden = shown !== 0;
  }

  filter.addEventListener('change', render);

  empty.textContent = 'Loading trainers…';
  empty.hidden = false;
  var BASE = 'trainerid,firstname,lastname,specialty,specialties,photo_url';
  var DETAILS = ',bio,rating,work_days,shift_start,shift_end';
  window.GTG_SUPABASE_READY.then(function (client) {
    // ask for everything; if the view hasn't been updated yet, step back to what it does have
    return client.from('vw_trainer_public').select(BASE + DETAILS + ',email,phone').order('firstname')
      .then(function (res) {
        if (!res.error) return res;
        return client.from('vw_trainer_public').select(BASE + DETAILS).order('firstname').then(function (r2) {
          if (!r2.error) return r2;
          hasDetails = false;
          return client.from('vw_trainer_public').select(BASE).order('firstname');
        });
      });
  }).then(function (res) {
    if (res.error) throw res.error;
    trainers = res.data || [];
    empty.textContent = trainers.length ? 'No trainers found for this category yet.' : 'No trainers have been added yet.';
    render();
  }).catch(function (err) {
    console.error('Could not load trainers:', err);
    empty.textContent = 'Trainers could not be loaded right now. Please try again later.';
    empty.hidden = false;
  });
})();
