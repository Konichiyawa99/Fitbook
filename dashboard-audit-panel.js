/* GTG Fitness - Audit Logs card (admindashboard.html + ownerdashboard.html)
 *
 * Renders into  <section class="card sched-today-card audit-card" data-audit-logs></section>.  Nothing is hardcoded: all rows come from your backend.
 * Define ONE of these before this script loads:
 *
 *   window.GTG_AUDIT_SOURCE = function (query) {
 *     // query = { q, action, role, range, page, pageSize }
 *     //   range: 'today' | '7d' | '30d' | 'all'
 *     return fetch('/api/audit-logs?' + new URLSearchParams(query), { credentials: 'include' })
 *       .then(function (r) { return r.json(); });
 *   };
 *   // must resolve to  { items: [ { id, timestamp, actor, role, action, target, details } ], hasMore: false }
 *   //   timestamp : ISO string or ms number
 *   //   actor     : who did it (e.g. "Santos, Rue")      role : admin | owner | trainer | member ...
 *   //   action    : machine key (login, logout, check_in, check_out, create, update, delete, payment ...)
 *   //   target    : what it was done to (optional)       details : extra text (optional)
 *
 * Optional: window.GTG_AUDIT_ACTIONS = ['login','logout',...]  and  window.GTG_AUDIT_ROLES = [...]
 * to fix the filter lists. Otherwise the lists are built from the rows the backend returns.
 * Optional: dispatch  document.dispatchEvent(new Event('gtg:audit-changed'))  to force a refresh.
 */
(function () {
  'use strict';
  var root = document.querySelector('[data-audit-logs]');
  if (!root) return;

  var PAGE = 20, REFRESH_MS = 30000;
  var state = { q: '', action: '', role: '', range: 'today', page: 1, items: [], hasMore: false, loading: false };
  var seenActions = {}, seenRoles = {}, timer = null, reqId = 0;

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function label(k) { return String(k || '').replace(/[_-]+/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); }); }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function fmt(ts) {
    var d = new Date(ts); if (isNaN(d)) return '';
    var h = d.getHours(), t = (h % 12 || 12) + ':' + pad(d.getMinutes()) + ' ' + (h < 12 ? 'AM' : 'PM');
    var now = new Date();
    if (d.toDateString() === now.toDateString()) return t;
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ' · ' + t;
  }

  root.innerHTML =
    '<h2 id="audit-heading" class="card-heading">Audit Logs</h2>' +
    '<div class="audit-filters">' +
      '<input type="search" class="input-native audit-search" data-f="q" placeholder="Search name, action or details" aria-label="Search audit logs" />' +
      '<select class="select-native" data-f="action" aria-label="Filter by action"><option value="">All actions</option></select>' +
      '<select class="select-native" data-f="role" aria-label="Filter by role"><option value="">All roles</option></select>' +
      '<select class="select-native" data-f="range" aria-label="Filter by date">' +
        '<option value="today">Today</option><option value="7d">Last 7 days</option>' +
        '<option value="30d">Last 30 days</option><option value="all">All time</option></select>' +
      '<button type="button" class="btn-outline-plain audit-clear" data-clear>Clear filters</button>' +
    '</div>' +
    '<ul class="sched-today audit-list" data-list aria-live="polite"></ul>' +
    '<button type="button" class="btn-outline-plain audit-more" data-more hidden>Load more</button>';

  var list = root.querySelector('[data-list]'), moreBtn = root.querySelector('[data-more]');
  var selAction = root.querySelector('[data-f="action"]'), selRole = root.querySelector('[data-f="role"]');

  function fillSelect(sel, values, current, allLabel) {
    var html = '<option value="">' + allLabel + '</option>';
    values.forEach(function (v) { html += '<option value="' + esc(v) + '"' + (v === current ? ' selected' : '') + '>' + esc(label(v)) + '</option>'; });
    sel.innerHTML = html;
  }
  function refreshOptions() {
    fillSelect(selAction, Object.keys(seenActions).sort(), state.action, 'All actions');
    fillSelect(selRole, Object.keys(seenRoles).sort(), state.role, 'All roles');
  }
  (window.GTG_AUDIT_ACTIONS || []).forEach(function (a) { seenActions[a] = 1; });
  (window.GTG_AUDIT_ROLES || []).forEach(function (r) { seenRoles[r] = 1; });
  refreshOptions();

  function render() {
    if (!state.items.length) {
      var msg = state.loading ? 'Loading audit logs…'
        : (typeof window.GTG_AUDIT_SOURCE === 'function' ? 'No audit logs match these filters.' : 'Audit logs will appear here once the backend is connected.');
      list.innerHTML = '<li class="sched-today__empty">' + msg + '</li>';
    } else {
      list.innerHTML = state.items.map(function (it) {
        var title = esc(it.actor || 'System') + (it.target ? ' \u2014 ' + esc(it.target) : '');
        var meta = [fmt(it.timestamp), it.role ? label(it.role) : '', it.details || ''].filter(Boolean).map(esc).join(' \u00b7 ');
        return '<li class="sched-today__item"><div class="sched-today__main"><strong>' + title + '</strong>' +
          '<span class="sched-today__meta">' + meta + '</span></div>' +
          '<span class="sched-today__status">' + esc(label(it.action)) + '</span></li>';
      }).join('');
    }
    moreBtn.hidden = !state.hasMore;
  }

  function load(append) {
    if (typeof window.GTG_AUDIT_SOURCE !== 'function') { render(); return; }
    var id = ++reqId;
    state.loading = true; if (!append) render();
    var query = { q: state.q, action: state.action, role: state.role, range: state.range, page: state.page, pageSize: PAGE };
    Promise.resolve(window.GTG_AUDIT_SOURCE(query)).then(function (res) {
      if (id !== reqId) return;                                   // a newer request replaced this one
      var items = (res && res.items) || [];
      items.forEach(function (it) { if (it.action) seenActions[it.action] = 1; if (it.role) seenRoles[it.role] = 1; });
      state.items = append ? state.items.concat(items) : items;
      state.hasMore = !!(res && res.hasMore);
      state.loading = false; refreshOptions(); render();
    }).catch(function () {
      if (id !== reqId) return;
      state.loading = false;
      list.innerHTML = '<li class="sched-today__empty">Could not load audit logs. Please try again.</li>';
    });
  }
  function reload() { state.page = 1; load(false); }

  var debounce;
  root.addEventListener('input', function (e) {
    var f = e.target.getAttribute && e.target.getAttribute('data-f');
    if (!f) return;
    state[f] = e.target.value;
    clearTimeout(debounce);
    debounce = setTimeout(reload, f === 'q' ? 300 : 0);
  });
  root.querySelector('[data-clear]').addEventListener('click', function () {
    state.q = ''; state.action = ''; state.role = ''; state.range = 'today';
    root.querySelector('[data-f="q"]').value = '';
    selAction.value = ''; selRole.value = ''; root.querySelector('[data-f="range"]').value = 'today';
    reload();
  });
  moreBtn.addEventListener('click', function () { state.page++; load(true); });
  document.addEventListener('gtg:audit-changed', reload);

  timer = setInterval(function () { if (!document.hidden && state.page === 1) load(false); }, REFRESH_MS);
  reload();
})();