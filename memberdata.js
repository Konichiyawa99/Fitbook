/* GTG Fitness – shared member data (admin + owner)
   Class subscribers are read from Supabase: { classKey: [member, ...] }. No sample members. */
(function () {
  'use strict';

  var MEM_KEY = 'gtg_class_subscribers';
  var CLS_KEY = 'gtg_classes';

  var CLASS_NAMES = { boxing: 'Boxing', muaythai: 'Muay Thai', taekwondo: 'Taekwondo', yoga: 'Yoga', zumba: 'Zumba', gym: 'Gym Use' };
  var COACH = {};   // no preset coaches

  // What each session of a 10-session package focuses on (same plan the trainer sees on Member Progress)
  var FOCUS = {
    taekwondo: ['Basic stance, posture, and balance', 'Fundamental kicks (front, side)', 'Basic punches and blocks', 'Coordination drills and movement flow', 'Combination techniques (kick + punch)', 'Sparring fundamentals and distance control', 'Power generation and speed', 'Form practice (Taegeuk 1 or equivalent)', 'Controlled sparring and strategy', 'Evaluation and belt-level readiness'],
    yoga: ['Breathing basics and gentle warm-up', 'Sun salutation flow', 'Standing poses and alignment', 'Balance poses and core focus', 'Hip openers and flexibility', 'Backbends and spine mobility', 'Arm balances introduction', 'Longer holds and endurance', 'Full flow sequencing', 'Evaluation and personal practice plan'],
    zumba: ['Basic steps and rhythm', 'Salsa and merengue patterns', 'Cardio endurance blocks', 'Reggaeton footwork', 'Cumbia and coordination', 'Core-focused routines', 'Interval dance conditioning', 'Choreography memorization', 'Full-length routine run-through', 'Evaluation and performance session'],
    gym: ['Orientation and safe machine use', 'Form basics: squat and hinge', 'Upper body push and pull', 'Core and stability work', 'Progressive overload basics', 'Lower body strength', 'Conditioning circuits', 'Compound lift technique', 'Program self-management', 'Evaluation and next-phase plan'],
    muaythai: ['Stance, guard, and footwork', 'Jab, cross, and basic punch combinations', 'Teep and roundhouse kick fundamentals', 'Elbow strikes and defensive checks', 'Knee strikes and clinch basics', 'Pad work: punch-kick combinations', 'Defence, slipping and countering', 'Clinch control and sweeps', 'Light sparring and ring movement', 'Evaluation and conditioning review'],
    boxing: ['Stance, guard, and footwork', 'Jab and cross fundamentals', 'Hooks and uppercuts', 'Defence: slips, rolls, and blocks', 'Combination punching on pads', 'Heavy bag power and rhythm', 'Distance control and ring movement', 'Counter-punching drills', 'Controlled sparring rounds', 'Evaluation and conditioning review']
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

  function readJSON(key, fallback) {
    try { var v = JSON.parse(localStorage.getItem(key)); return v === null || v === undefined ? fallback : v; } catch (e) { return fallback; }
  }

  /* ---------- storage ---------- */

  function className(id) {
    var list = readJSON(CLS_KEY, null);
    if (Array.isArray(list)) for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id && list[i].name) return list[i].name;
    return CLASS_NAMES[id] || (String(id).charAt(0).toUpperCase() + String(id).slice(1));
  }

  /* Subscribers come from Supabase (setups/supabase-class-subscribers.sql). The last result is kept in this browser
     so the member profile page can read it. */
  function save(store) {
    try { localStorage.setItem(MEM_KEY, JSON.stringify(store)); } catch (e) { return false; }
    return true;
  }

  function load() {
    var store = readJSON(MEM_KEY, {});
    return store && typeof store === 'object' && !Array.isArray(store) ? store : {};
  }

  // QR check-ins recorded for this person in this class
  function attendedFor(m, classId) {
    var rows = readJSON('gtg_attendance_channel_v1', []), name = className(classId);
    if (!Array.isArray(rows)) return [];
    var key = function (s) { return slugify(s).replace(/-/g, '').replace(/use$/, ''); };
    return rows.filter(function (r) {
      return r && sameName(r, m) && key(r.cls) === key(name);
    }).map(function (r) { return { id: r.id, date: r.date, from: r.timeIn, to: r.timeOut || '', type: '' }; });
  }

  function endDate(r) {
    if (r.unit !== 'month' || !r.units) return '';
    var d = parseISO(r.paid_on), day = d.getDate();
    d.setDate(1); d.setMonth(d.getMonth() + r.units);
    d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
    return isoFromDate(d);
  }

  function fetchSubscribers() {
    if (!window.GTG_SUPABASE_READY) return Promise.reject(new Error('supabase-client.js is not loaded on this page.'));
    return window.GTG_SUPABASE_READY.then(function (c) { return c.rpc('class_subscribers'); }).then(function (res) {
      if (res.error) throw res.error;
      var store = {};
      (res.data || []).forEach(function (r) {
        var m = {
          id: 'm' + r.member_id, memberId: r.member_id, first: r.first_name || '', last: r.last_name || '',
          photo: r.photo || '', age: r.age || '', gender: r.gender || '', contact: r.contact || '', email: r.email || '',
          trainer: '', sessions: typeof r.session_limit === 'number' ? r.session_limit : null,
          plan: r.package_label || '', start: r.paid_on || '', end: endDate(r), pending: r.payment_status === 'pending'
        };
        if (!m.first && !m.last) m.first = 'Member #' + r.member_id;
        m.attended = attendedFor(m, r.class_key).filter(function (a) { return a.date >= m.start; });
        (store[r.class_key] || (store[r.class_key] = [])).push(m);
      });
      save(store);
      return store;
    });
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
    if (d) return { goal: d.goal || '', rows: GM.rows(d), updated: d.updated };
    // walk-ins: show what was entered at registration
    if (m.height || m.weight) {
      var row = function (label, v) { return [label, v || '\u2014', '\u2014', '\u2014']; };
      return { goal: '', rows: [row('Height', m.height), row('Weight', m.weight), row('BMI', m.bmi)], updated: '' };
    }
    return { goal: '', rows: [], updated: '' };
  }

  window.GTG_MEMBERS = {
    MEM_KEY: MEM_KEY, CLASS_NAMES: CLASS_NAMES, FOCUS: FOCUS, COACH: COACH,
    load: load, save: save, fetchSubscribers: fetchSubscribers, className: className, memberships: memberships, subscription: subscription, measurements: measurements,
    fullName: fullName, initials: initials, slug: slug, sameName: sameName, slugify: slugify,
    todayISO: todayISO, parseISO: parseISO, longDate: longDate, shortDate: shortDate, usDate: usDate, fmtTime: fmtTime
  };
})();
