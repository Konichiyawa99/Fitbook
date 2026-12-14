/* Upcoming Classes (trainer requests) – shared by admin + owner screens.
   Role is read from <body data-calendar-role="admin|owner">.
   All table/column names live in CONFIG so nothing else needs editing. */
(function () {
  'use strict';

  var CONFIG = {
    table: 'class_requests',
    // Adjust the joined table/column names to match your schema.
    select: '*, classes(name), trainers(full_name)',
    className:   function (r) { return (r.classes && r.classes.name) || r.class_name || 'Untitled class'; },
    trainerName: function (r) { return (r.trainers && r.trainers.full_name) || r.trainer_name || 'Unknown trainer'; },
    columns: { admin: 'admin_status', owner: 'owner_status', overall: 'status' },
    reviewedAt: { admin: 'admin_reviewed_at', owner: 'owner_reviewed_at' },
    status: { pending: 'pending', approved: 'approved', rejected: 'rejected' },
    repeatLabels: { 0: 'This day only', 1: 'Every day', 7: 'Every week' },
    filters: [
      { key: 'pending',  label: 'Pending' },
      { key: 'approved', label: 'Approved' },
      { key: 'rejected', label: 'Rejected' },
      { key: 'all',      label: 'All' }
    ]
  };

  var role = document.body.getAttribute('data-calendar-role');
  var sb = window.supabaseClient || window.supabase || window.sb;
  var listEl = document.getElementById('request-list');
  var filterEl = document.getElementById('request-filters');
  var msgEl = document.getElementById('request-message');
  var activeFilter = CONFIG.filters[0].key;
  var rows = [];

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function say(text) { msgEl.textContent = text || ''; }

  function fmtDate(d) {
    if (!d) return '';
    var dt = new Date(d + 'T00:00:00');
    return dt.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  }

  function fmtTime(t) {
    if (!t) return '';
    var p = t.split(':');
    var dt = new Date(); dt.setHours(+p[0], +p[1], 0, 0);
    return dt.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  }

  function overall(r) {
    var a = r[CONFIG.columns.admin], o = r[CONFIG.columns.owner], S = CONFIG.status;
    if (a === S.rejected || o === S.rejected) return S.rejected;
    if (a === S.approved && o === S.approved) return S.approved;
    return S.pending;
  }

  function approvalLine(label, value) {
    var line = el('p', 'request-card__approval');
    line.appendChild(el('span', 'request-card__approval-label', label));
    line.appendChild(el('span', 'request-badge request-badge--' + value, value));
    return line;
  }

  function buildCard(r) {
    var card = el('article', 'card request-card');
    var head = el('div', 'request-card__head');
    head.appendChild(el('h3', 'request-card__title', CONFIG.className(r)));
    var state = overall(r);
    head.appendChild(el('span', 'request-badge request-badge--' + state, state));
    card.appendChild(head);

    var meta = el('p', 'request-card__meta');
    meta.textContent = CONFIG.trainerName(r) + ' · ' + fmtDate(r.class_date) + ' · ' +
      fmtTime(r.start_time) + ' – ' + fmtTime(r.end_time);
    card.appendChild(meta);

    var rep = CONFIG.repeatLabels[r.repeat_days];
    if (rep) card.appendChild(el('p', 'request-card__meta', rep));
    if (r.notes) card.appendChild(el('p', 'request-card__notes', r.notes));

    var approvals = el('div', 'request-card__approvals');
    approvals.appendChild(approvalLine('Admin', r[CONFIG.columns.admin]));
    approvals.appendChild(approvalLine('Owner', r[CONFIG.columns.owner]));
    card.appendChild(approvals);

    var mine = r[CONFIG.columns[role]];
    if (mine === CONFIG.status.pending && state === CONFIG.status.pending) {
      var actions = el('div', 'request-card__actions');
      var ok = el('button', 'request-btn', 'Approve');
      ok.type = 'button';
      ok.addEventListener('click', function () { review(r, CONFIG.status.approved); });
      var no = el('button', 'request-btn request-btn--ghost', 'Reject');
      no.type = 'button';
      no.addEventListener('click', function () { review(r, CONFIG.status.rejected); });
      actions.appendChild(ok); actions.appendChild(no);
      card.appendChild(actions);
    }
    return card;
  }

  function render() {
    listEl.textContent = '';
    var shown = rows.filter(function (r) { return activeFilter === 'all' || overall(r) === activeFilter; });
    if (!shown.length) {
      listEl.appendChild(el('p', 'request-empty', 'No ' + (activeFilter === 'all' ? '' : activeFilter + ' ') + 'class requests.'));
      return;
    }
    shown.forEach(function (r) { listEl.appendChild(buildCard(r)); });
  }

  function renderFilters() {
    filterEl.textContent = '';
    CONFIG.filters.forEach(function (f) {
      var count = rows.filter(function (r) { return f.key === 'all' || overall(r) === f.key; }).length;
      var b = el('button', 'request-filter' + (f.key === activeFilter ? ' is-active' : ''), f.label + ' (' + count + ')');
      b.type = 'button';
      b.addEventListener('click', function () { activeFilter = f.key; renderFilters(); render(); });
      filterEl.appendChild(b);
    });
  }

  async function load() {
    say('Loading requests…');
    var res = await sb.from(CONFIG.table).select(CONFIG.select).order('class_date', { ascending: true });
    if (res.error) { say('Could not load requests: ' + res.error.message); return; }
    rows = res.data || [];
    say('');
    renderFilters();
    render();
  }

  async function review(r, value) {
    var patch = {};
    patch[CONFIG.columns[role]] = value;
    patch[CONFIG.reviewedAt[role]] = new Date().toISOString();
    var next = Object.assign({}, r, patch);
    patch[CONFIG.columns.overall] = overall(next);
    var res = await sb.from(CONFIG.table).update(patch).eq('id', r.id);
    if (res.error) { say('Could not save: ' + res.error.message); return; }
    await load();
  }

  if (!sb || !role) { say('Supabase client or role not found on this page.'); return; }
  load();
})();
