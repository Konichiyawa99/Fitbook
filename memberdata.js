/* GTG Fitness – shared member data (admin + owner)
   Used by: adminmembermanagement.js (class list), adminclassmembers.js (members of one class),
            adminmemberprofile.js (one member's full profile).

   Members are stored in localStorage under "gtg_class_members": { classId: [member, ...] }.
   A person who subscribes to several classes has one entry in each class list (matched by name), and each entry holds
   what belongs to THAT subscription:
     trainer, sessions (number, or null for a monthly / access pass), plan (label for passes), start, end,
     attended: [{ id, date, from, to, type }]   (date = YYYY-MM-DD, from/to = HH:MM, type = 'Group' | 'Solo')
   plus the person's details (photo, age, gender, contact, email), which are kept the same in every class entry.

   When the backend is ready, load() and save() are the only places that need to change. */
(function () {
  'use strict';

  var MEM_KEY = 'gtg_class_members';
  var CLS_KEY = 'gtg_classes';

  var CLASS_NAMES = { boxing: 'Boxing', muaythai: 'Muay Thai', taekwondo: 'Taekwondo', yoga: 'Yoga', zumba: 'Zumba', gym: 'Gym Use' };
  var COACH = { boxing: 'Coach Vince', muaythai: 'Coach Vince', taekwondo: 'Coach Irene', yoga: 'Coach Irene', zumba: 'Coach Irene', gym: 'Coach Irene' };

  // What each session of a 10-session package focuses on (same plan the trainer sees on Member Progress)
  var FOCUS = {
    taekwondo: ['Basic stance, posture, and balance', 'Fundamental kicks (front, side)', 'Basic punches and blocks', 'Coordination drills and movement flow', 'Combination techniques (kick + punch)', 'Sparring fundamentals and distance control', 'Power generation and speed', 'Form practice (Taegeuk 1 or equivalent)', 'Controlled sparring and strategy', 'Evaluation and belt-level readiness'],
    yoga: ['Breathing basics and gentle warm-up', 'Sun salutation flow', 'Standing poses and alignment', 'Balance poses and core focus', 'Hip openers and flexibility', 'Backbends and spine mobility', 'Arm balances introduction', 'Longer holds and endurance', 'Full flow sequencing', 'Evaluation and personal practice plan'],
    zumba: ['Basic steps and rhythm', 'Salsa and merengue patterns', 'Cardio endurance blocks', 'Reggaeton footwork', 'Cumbia and coordination', 'Core-focused routines', 'Interval dance conditioning', 'Choreography memorization', 'Full-length routine run-through', 'Evaluation and performance session'],
    gym: ['Orientation and safe machine use', 'Form basics: squat and hinge', 'Upper body push and pull', 'Core and stability work', 'Progressive overload basics', 'Lower body strength', 'Conditioning circuits', 'Compound lift technique', 'Program self-management', 'Evaluation and next-phase plan'],
    muaythai: ['Stance, guard, and footwork', 'Jab, cross, and basic punch combinations', 'Teep and roundhouse kick fundamentals', 'Elbow strikes and defensive checks', 'Knee strikes and clinch basics', 'Pad work: punch-kick combinations', 'Defence, slipping and countering', 'Clinch control and sweeps', 'Light sparring and ring movement', 'Evaluation and conditioning review'],
    boxing: ['Stance, guard, and footwork', 'Jab and cross fundamentals', 'Hooks and uppercuts', 'Defence: slips, rolls, and blocks', 'Combination punching on pads', 'Heavy bag power and rhythm', 'Distance control and ring movement', 'Counter-punching drills', 'Controlled sparring rounds', 'Evaluation and conditioning review']
  };

  // Sample measurements shown until the member sends their own (measurement.js, key gtg_member_measurements)
  var DEMO_MEAS = {
    'guevarra-lienna':          { goal: 'Cutting',  rows: [['Height', "5'4", '—', '—'], ['Weight', '54kg', '52kg', '-1kg'], ['BMI', '20.8', '20.0', '-0.4'], ['Muscle Mass', '40kg', '42kg', '+1kg']] },
    'canlas-john-theo':         { goal: 'Bulking',  rows: [['Height', "5'9", '—', '—'], ['Weight', '68kg', '70kg', '+2kg'], ['BMI', '22.1', '22.7', '+0.6'], ['Muscle Mass', '52kg', '54kg', '+2kg']] },
    'villanueva-stella-ashley': { goal: 'Cutting',  rows: [['Height', "5'5", '—', '—'], ['Weight', '60kg', '57kg', '-2kg'], ['BMI', '22.0', '21.0', '-0.7'], ['Muscle Mass', '41kg', '43kg', '+1kg']] },
    'hombre-riza-marie':        { goal: 'Bulking',  rows: [['Height', "6'3", '—', '—'], ['Weight', '52kg', '55kg', '+2kg'], ['BMI', '20.3', '21.0', '+0.8'], ['Muscle Mass', '44kg', '46kg', '+2kg']] },
    'panginitan-marcus':        { goal: 'Bulking',  rows: [['Height', "5'10", '—', '—'], ['Weight', '74kg', '78kg', '+3kg'], ['BMI', '23.6', '24.9', '+1.0'], ['Muscle Mass', '58kg', '62kg', '+3kg']] },
    'morales-adrian':           { goal: 'Bulking',  rows: [['Height', "5'8", '—', '—'], ['Weight', '63kg', '66kg', '+2kg'], ['BMI', '21.4', '22.4', '+0.7'], ['Muscle Mass', '49kg', '52kg', '+2kg']] },
    'fernandez-sofia-isabel':   { goal: 'Maintain', rows: [['Height', "5'3", '—', '—'], ['Weight', '51kg', '51kg', '0kg'], ['BMI', '19.9', '19.9', '0.0'], ['Muscle Mass', '38kg', '40kg', '+1kg']] }
  };

  /* ---------- dates & text ---------- */

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function isoFromDate(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function todayISO() { return isoFromDate(new Date()); }
  function parseISO(s) { var p = String(s).split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function offsetISO(days) { var d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + days); return isoFromDate(d); }
  function daysBetween(fromISO, toISO) { return Math.round((parseISO(toISO) - parseISO(fromISO)) / 86400000); }
  function longDate(iso) {
    return iso ? parseISO(iso).toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' }) : '\u2014';
  }
  function shortDate(iso) {
    return iso ? parseISO(iso).toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' }) : '\u2014';
  }
  function usDate(iso) { var p = iso.split('-'); return p[1] + '/' + p[2] + '/' + p[0]; }
  function fmtTime(t) {
    var p = String(t).split(':'), h = +p[0];
    return (((h + 11) % 12) + 1) + ':' + p[1] + ' ' + (h < 12 ? 'AM' : 'PM');
  }
  function slugify(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''); }

  function fullName(m) { return m.last && m.first ? m.last + ', ' + m.first : (m.last || m.first || 'Unnamed'); }
  function initials(m) { return ((m.first || '').charAt(0) + (m.last || '').charAt(0)).toUpperCase() || '?'; }
  // Same id the trainer pages use for notes and measurements, e.g. "hombre-riza-marie"
  function slug(m) { return slugify((m.last || '') + ' ' + (m.first || '')); }
  function sameName(a, b) { return slug(a) === slug(b); }

  /* ---------- sample data (only used the first time, until the real subscriptions arrive) ---------- */

  var TIMES = [['07:15', '08:05'], ['09:30', '10:20'], ['11:10', '12:00'], ['13:45', '14:35'], ['15:20', '16:15'], ['18:10', '19:00']];

  function attendedLog(count, lastOffset, gap, seed) {
    var out = [];
    for (var k = 0; k < count; k++) {
      var t = TIMES[(seed + k) % TIMES.length];
      out.push({ id: 'a' + seed + '_' + k, date: offsetISO(lastOffset - (count - 1 - k) * gap), from: t[0], to: t[1],
                 type: (k + seed) % 3 === 0 ? 'Solo' : 'Group' });
    }
    return out;
  }

  function seedStore() {
    var img = 'https://i.pravatar.cc/300?img=';
    var P = {
      guevarra:   { last: 'Guevarra',   first: 'Lienna',        photo: img + 1, age: '22', gender: 'Female', contact: '0917 555 0142', email: 'lienna.guevarra@email.com' },
      canlas:     { last: 'Canlas',     first: 'John Theo',     photo: img + 2, age: '19', gender: 'Male',   contact: '0928 410 7731', email: 'johntheo.canlas@email.com' },
      villanueva: { last: 'Villanueva', first: 'Stella Ashley', photo: img + 3, age: '24', gender: 'Female', contact: '0945 118 2096', email: 'stella.villanueva@email.com' },
      hombre:     { last: 'Hombre',     first: 'Riza Marie',    photo: img + 5, age: '21', gender: 'Female', contact: '1234567890',    email: 'Tobreeron@gmail.com' },
      panginitan: { last: 'Panginitan', first: 'Marcus',        photo: img + 6, age: '26', gender: 'Male',   contact: '0917 802 3350', email: 'marcus.panginitan@email.com' },
      morales:    { last: 'Morales',    first: 'Adrian',        photo: img + 7, age: '20', gender: 'Male',   contact: '0966 270 9184', email: 'adrian.morales@email.com' },
      fernandez:  { last: 'Fernandez',  first: 'Sofia Isabel',  photo: img + 8, age: '23', gender: 'Female', contact: '0935 664 1207', email: 'sofia.fernandez@email.com' },
      madriaga:   { last: 'Madriaga',   first: 'Rafaela',       photo: img + 9, age: '17', gender: 'Female', contact: '\u2014',        email: 'member1@gmail.com' }
    };

    // o: sessions (null = pass), plan, start/end (days from today), done = sessions attended, last = day of the most recent one
    function sub(cls, who, o) {
      var p = P[who], seed = (cls.length * 7 + who.length) % 6;
      return {
        id: 's-' + slug(p), last: p.last, first: p.first, photo: p.photo, age: p.age, gender: p.gender,
        contact: p.contact, email: p.email, height: '', weight: '',
        trainer: COACH[cls], sessions: o.sessions === undefined ? 10 : o.sessions, plan: o.plan || '',
        start: offsetISO(o.start), end: o.end === null || o.end === undefined ? '' : offsetISO(o.end),
        lastActive: o.done ? offsetISO(o.last) : '', attended: attendedLog(o.done, o.last, o.gap || 3, seed)
      };
    }
    var pass = { sessions: null, plan: '2 Months Subscription' };
    function passWith(o) { o.sessions = null; o.plan = pass.plan; return o; }

    return {
      boxing: [
        sub('boxing', 'canlas',  { start: -30, end: -2,  done: 10, last: -2, gap: 3 }),
        sub('boxing', 'morales', { start: -12, end: null, done: 4,  last: -1, gap: 3 })
      ],
      muaythai: [
        sub('muaythai', 'hombre',     { start: -45, end: -22, done: 10, last: -22, gap: 2 }),
        sub('muaythai', 'panginitan', { start: -20, end: null, done: 5,  last: -2,  gap: 4 })
      ],
      taekwondo: [
        sub('taekwondo', 'canlas',  { start: -35, end: null, done: 7, last: -2, gap: 5 }),
        sub('taekwondo', 'hombre',  { start: -40, end: null, done: 3, last: -3, gap: 7 }),
        sub('taekwondo', 'morales', { start: -28, end: null, done: 6, last: -1, gap: 4 })
      ],
      yoga: [
        sub('yoga', 'guevarra',  { start: -34, end: null, done: 5, last: -2, gap: 7 }),
        sub('yoga', 'fernandez', { start: -21, end: null, done: 3, last: -3, gap: 7 }),
        sub('yoga', 'madriaga',  { start: -10, end: null, done: 2, last: -3, gap: 4 })
      ],
      zumba: [
        sub('zumba', 'villanueva', { start: -26, end: null, done: 4, last: -2, gap: 6 }),
        sub('zumba', 'fernandez',  { start: -14, end: null, done: 2, last: -4, gap: 5 }),
        sub('zumba', 'madriaga',   { start: -6,  end: null, done: 1, last: -2, gap: 4 })
      ],
      gym: [
        sub('gym', 'hombre',     passWith({ start: -57, end: 3,  done: 2, last: -1, gap: 4 })),
        sub('gym', 'panginitan', passWith({ start: -40, end: 20, done: 8, last: -1, gap: 4 })),
        sub('gym', 'morales',    passWith({ start: -62, end: -2, done: 2, last: -9, gap: 6 }))
      ]
    };
  }

  // The first version of this page shipped a small yoga-only sample; swap that for the fuller one
  function isOldSample(s) {
    var keys = Object.keys(s);
    return keys.length === 1 && keys[0] === 'yoga' && Array.isArray(s.yoga) && s.yoga.length === 5 &&
      s.yoga.every(function (m) { return /^m[1-5]$/.test(m.id) && !('trainer' in m); });
  }

  function readJSON(key, fallback) {
    try { var v = JSON.parse(localStorage.getItem(key)); return v === null || v === undefined ? fallback : v; } catch (e) { return fallback; }
  }

  /* ---------- storage ---------- */

  function classIdsInUse() {
    var ids = Object.keys(CLASS_NAMES);
    var list = readJSON(CLS_KEY, null);
    if (Array.isArray(list)) list.forEach(function (c) { if (c && c.id && ids.indexOf(c.id) === -1) ids.push(c.id); });
    return ids;
  }

  function className(id) {
    var list = readJSON(CLS_KEY, null);
    if (Array.isArray(list)) for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id && list[i].name) return list[i].name;
    return CLASS_NAMES[id] || (String(id).charAt(0).toUpperCase() + String(id).slice(1));
  }

  // Keeps the member totals on the Classes page in step with the member lists
  function syncTotals(store) {
    try {
      var list = readJSON(CLS_KEY, null);
      if (!Array.isArray(list)) return;
      list.forEach(function (c) { if (c && Array.isArray(store[c.id])) c.members = store[c.id].length; });
      localStorage.setItem(CLS_KEY, JSON.stringify(list));
    } catch (e) { /* the totals are a nice-to-have */ }
  }

  function save(store) {
    try { localStorage.setItem(MEM_KEY, JSON.stringify(store)); } catch (e) { return false; }
    syncTotals(store);
    return true;
  }

  /* Members who subscribe to a class join its list automatically.
     When a member pays for a class, the Classes page saves an enrollment ("gtg_enrollments") linked to a payment record
     ("gtg_payments", which holds the member's name). This adds each new subscriber once; "gtg_synced_enrollments"
     remembers what was already added, so removing a member here sticks. Returns true when anything was added. */
  function addSubscribers(store) {
    var changed = false;
    try {
      var enrs = readJSON('gtg_enrollments', []), pays = readJSON('gtg_payments', []), done = readJSON('gtg_synced_enrollments', []);
      if (!Array.isArray(enrs)) return false;
      if (!Array.isArray(pays)) pays = [];
      if (!Array.isArray(done)) done = [];
      var doneBefore = done.length, ids = classIdsInUse(), today = todayISO();

      enrs.forEach(function (e) {
        if (!e || !e.id || done.indexOf(e.id) !== -1) return;
        var cls = String(e.classKey || '').toLowerCase();
        if (ids.indexOf(cls) === -1) return;
        var p = null;
        for (var i = 0; i < pays.length; i++) if (pays[i] && pays[i].id === e.paymentId) p = pays[i];
        if (p && p.status === 'rejected') return;                 // payment was rejected: not subscribed
        var parts = String((p && p.member) || '').split(',');     // payment records store "Last, First"
        var last = (parts[0] || '').trim(), first = (parts.slice(1).join(',') || '').trim();
        if (!last && !first) return;

        var list = store[cls] || (store[cls] = []);
        var dup = list.some(function (m) { return sameName(m, { last: last, first: first }); });
        if (!dup) {
          var other = null;                                        // reuse their details from another class
          Object.keys(store).forEach(function (k) { (store[k] || []).forEach(function (m) { if (!other && sameName(m, { last: last, first: first })) other = m; }); });
          list.push({
            id: 'e' + e.id, last: last, first: first, photo: other ? other.photo : '', age: other ? other.age : '', gender: other ? other.gender : '',
            contact: other ? other.contact : '', email: other ? other.email : '', height: '', weight: '',
            trainer: COACH[cls] || '', sessions: typeof e.total === 'number' ? e.total : null, plan: typeof e.total === 'number' ? '' : String(e.pkgLabel || ''),
            start: p && p.createdAt ? String(p.createdAt).slice(0, 10) : today, end: '', lastActive: today, attended: []
          });
          changed = true;
        }
        done.push(e.id);
      });

      if (changed) save(store);
      if (done.length !== doneBefore) localStorage.setItem('gtg_synced_enrollments', JSON.stringify(done));
    } catch (err) { /* storage blocked: members can still be managed by hand */ }
    return changed;
  }

  function load() {
    var store = readJSON(MEM_KEY, null);
    var fresh = !store || typeof store !== 'object' || Array.isArray(store) || isOldSample(store);
    if (fresh) { store = seedStore(); save(store); }
    addSubscribers(store);
    return store;
  }

  /* ---------- helpers for one member ---------- */

  // Every class this person is subscribed to: [{ classId, entry }]
  function memberships(store, m) {
    var out = [];
    Object.keys(store).forEach(function (cid) {
      (store[cid] || []).forEach(function (e) { if (sameName(e, m)) out.push({ classId: cid, entry: e }); });
    });
    var order = Object.keys(CLASS_NAMES);
    out.sort(function (a, b) {
      var ia = order.indexOf(a.classId), ib = order.indexOf(b.classId);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
    return out;
  }

  // What the subscription card needs: totals, remaining, and an expiry note
  function subscription(entry, classId) {
    var sessions = entry.sessions === undefined ? (classId === 'gym' ? null : 10) : entry.sessions;
    var done = (entry.attended || []).length;
    var info = {
      trainer: entry.trainer || COACH[classId] || '\u2014',
      sessions: sessions, done: done,
      remaining: sessions === null ? null : Math.max(0, sessions - done),
      label: sessions === null ? (entry.plan || 'Subscription') : sessions + (sessions === 1 ? ' Session' : ' Sessions'),
      start: entry.start || '', end: entry.end || '', note: '', noteLevel: ''
    };
    // a package whose sessions are all used up isn't "expiring": it's simply finished
    if (entry.end && !(sessions !== null && info.remaining === 0)) {
      var left = daysBetween(todayISO(), entry.end);
      if (left < 0) { info.note = 'Expired on ' + shortDate(entry.end); info.noteLevel = 'bad'; }
      else if (left <= 7) { info.note = left === 0 ? 'Expires today' : left + (left === 1 ? ' day' : ' days') + ' left before expiration'; info.noteLevel = 'warn'; }
    }
    return info;
  }

  // The rows for the Measurements table: the member's own entries win over the sample data
  function measurements(m) {
    var id = slug(m), GM = window.GTG_MEASUREMENTS, d = GM && GM.get ? GM.get(id) : null;
    var demo = DEMO_MEAS[id] || null;
    if (d) return { goal: d.goal || (demo && demo.goal) || '', rows: GM.rows(d), updated: d.updated };
    if (demo) return { goal: demo.goal, rows: demo.rows, updated: '' };
    // walk-ins: show what was entered at registration
    if (m.height || m.weight) {
      var row = function (label, v) { return [label, v || '\u2014', '\u2014', '\u2014']; };
      return { goal: '', rows: [row('Height', m.height), row('Weight', m.weight), row('BMI', m.bmi)], updated: '' };
    }
    return { goal: '', rows: [], updated: '' };
  }

  window.GTG_MEMBERS = {
    MEM_KEY: MEM_KEY, CLASS_NAMES: CLASS_NAMES, FOCUS: FOCUS, COACH: COACH,
    load: load, save: save, className: className, memberships: memberships, subscription: subscription, measurements: measurements,
    fullName: fullName, initials: initials, slug: slug, sameName: sameName, slugify: slugify,
    todayISO: todayISO, parseISO: parseISO, longDate: longDate, shortDate: shortDate, usDate: usDate, fmtTime: fmtTime
  };
})();
