/* GTG Fitness – Class Members (admin + owner)
   Reads ?class=<id> from the Members Management (class list) page and shows everyone subscribed to that class.
   The arrow on a member opens a read-only details panel (no editing here); the trash icon removes them from this class. Members are added automatically when they subscribe (see memberdata.js). */
(function () {
  'use strict';

  var M = window.GTG_MEMBERS;
  var root = document.querySelector('.mc');
  if (!M || !root) return;

  var classId = (new URLSearchParams(window.location.search).get('class') || 'yoga').toLowerCase();

  function $(id) { return document.getElementById(id); }
  var listEl = $('mc-list'), emptyEl = $('mc-empty'), countEl = $('mc-count'), titleEl = $('mc-title');
  var searchEl = $('mc-search'), toastEl = $('mc-toast'), confirmModal = $('confirm-modal');

  var SVG = 'http://www.w3.org/2000/svg';
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;   // textContent keeps typed text from injecting markup
    return n;
  }
  function icon(cls, paths, sw) {
    var s = document.createElementNS(SVG, 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor');
    s.setAttribute('stroke-width', sw || '2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
    s.setAttribute('aria-hidden', 'true');
    if (cls) s.setAttribute('class', cls);
    paths.forEach(function (d) { var p = document.createElementNS(SVG, 'path'); p.setAttribute('d', d); s.appendChild(p); });
    return s;
  }
  var toastTimer;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.hidden = true; }, 2600);
  }

  var store = {}, state = 'loading';
  var className = M.className(classId);
  function members() { return store[classId] || (store[classId] = []); }
  function sorted() { return members().slice().sort(function (a, b) { return M.fullName(a).localeCompare(M.fullName(b)); }); }

  /* ---------- avatars ---------- */
  function initialsEl(m) {
    var s = el('span', 'mc-avatar is-initials', M.initials(m));
    s.setAttribute('aria-hidden', 'true');
    return s;
  }
  function avatar(m) {
    if (!m.photo) return initialsEl(m);
    var img = el('img', 'mc-avatar');
    img.alt = '';
    img.loading = 'lazy';
    img.src = m.photo;
    img.addEventListener('error', function () { if (img.parentNode) img.parentNode.replaceChild(initialsEl(m), img); });
    return img;
  }

  /* ---------- list ---------- */
  function subText(m) {
    var s = M.subscription(m, classId);
    if (m.pending) return 'Payment pending';
    var left = s.sessions === null ? (s.end ? (s.note || 'Ends ' + M.shortDate(s.end)) : s.label)
                                   : s.done + '/' + s.sessions + ' sessions attended';
    return left;
  }

  var openId = null;

  function fact(dl, label, value) { dl.appendChild(el('dt', '', label)); dl.appendChild(el('dd', '', value || '\u2014')); }

  // read-only details: nothing here can be edited
  function buildDetails(m) {
    var s = M.subscription(m, classId);
    var dl = el('dl', 'mc-facts');
    fact(dl, 'Age', m.age ? String(m.age) : '');
    fact(dl, 'Gender', m.gender);
    fact(dl, 'Contact', m.contact);
    fact(dl, 'Email', m.email);
    fact(dl, 'Plan', s.label);
    if (m.pending) fact(dl, 'Payment', 'Pending verification');
    if (s.sessions !== null) fact(dl, 'Sessions', s.done + ' of ' + s.sessions + ' attended (' + s.remaining + ' left)');
    if (s.start && s.end) fact(dl, 'Period', M.shortDate(s.start) + ' \u2013 ' + M.shortDate(s.end));
    else if (s.start) fact(dl, 'Started', M.shortDate(s.start));
    else if (s.end) fact(dl, 'Ends', M.shortDate(s.end));
    var box = el('div', 'mc-details');
    box.appendChild(dl);
    if (s.note) box.appendChild(el('p', 'mc-details__note mc-details__note--' + (s.noteLevel || 'warn'), s.note));
    return box;
  }

  function buildRow(m) {
    var isOpen = openId === m.id;
    var li = el('li', 'mc-item' + (isOpen ? ' is-open' : ''));
    var a = el('button', 'mc-row');
    a.type = 'button';
    a.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    a.setAttribute('aria-label', (isOpen ? 'Hide details for ' : 'Show details for ') + M.fullName(m));
    a.addEventListener('click', function () { openId = isOpen ? null : m.id; render(); });
    a.appendChild(avatar(m));
    var text = el('span', 'mc-row__text');
    text.appendChild(el('span', 'mc-row__name', M.fullName(m)));
    text.appendChild(el('span', 'mc-row__sub', subText(m)));
    a.appendChild(text);
    a.appendChild(icon('mc-row__chev', ['M9 6l6 6-6 6'], '2.2'));
    li.appendChild(a);
    if (isOpen) li.appendChild(buildDetails(m));

    var del = el('button', 'mc-trash');
    del.type = 'button';
    del.setAttribute('aria-label', 'Remove ' + M.fullName(m) + ' from ' + className);
    del.title = 'Remove from ' + className;
    del.appendChild(icon('', ['M3 6h18', 'M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2', 'M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6', 'M10 11v6', 'M14 11v6']));
    del.addEventListener('click', function () { confirmRemove(m); });
    li.appendChild(del);
    return li;
  }

  function render() {
    var q = searchEl.value.trim().toLowerCase();
    var all = sorted();
    var shown = all.filter(function (m) { return !q || M.fullName(m).toLowerCase().indexOf(q) !== -1; });

    listEl.textContent = '';
    shown.forEach(function (m) { listEl.appendChild(buildRow(m)); });

    titleEl.textContent = classId === 'gym' ? 'Subscribed to ' + className : 'Subscribed for ' + className.toUpperCase() + ' CLASS';
    document.title = className + ' Members \u00B7 GTG Fitness';
    countEl.textContent = all.length + (all.length === 1 ? ' member' : ' members');

    emptyEl.hidden = shown.length !== 0;
    if (state === 'loading') { emptyEl.textContent = 'Loading members\u2026'; countEl.textContent = ''; }
    else if (state === 'error') { emptyEl.textContent = 'Members could not be loaded. Check that supabase-class-subscribers.sql has been run, then reload.'; countEl.textContent = ''; }
    else if (!all.length) emptyEl.textContent = 'No one is subscribed to ' + className + ' yet. Members appear here automatically once they subscribe to this class.';
    else if (!shown.length) emptyEl.textContent = 'No members match \u201C' + searchEl.value.trim() + '\u201D.';
  }
  searchEl.addEventListener('input', render);

  /* ---------- remove from this class ---------- */
  var pending = null;
  function confirmRemove(m) {
    $('confirm-title').textContent = 'Remove ' + M.fullName(m) + '?';
    $('confirm-msg').textContent = 'This takes them off the ' + className + ' list. Their payment records and other classes are kept.';
    pending = function () {
      window.GTG_SUPABASE_READY.then(function (c) {
        return c.rpc('remove_class_subscriber', { p_member: m.memberId, p_class: classId });
      }).then(function (res) {
        if (res.error) throw res.error;
        var list = members(), idx = list.indexOf(m);
        if (idx !== -1) list.splice(idx, 1);
        M.save(store);
        render();
        toast(M.fullName(m) + ' removed from ' + className);
      }).catch(function (err) {
        console.error('Could not remove the member:', err);
        toast('Could not remove the member. Please try again.');
      });
    };
    confirmModal.showModal();
  }
  $('confirm-ok').addEventListener('click', function () {
    var run = pending;
    pending = null;
    confirmModal.close();
    if (run) run();
  });
  $('confirm-cancel').addEventListener('click', function () { pending = null; confirmModal.close(); });
  confirmModal.addEventListener('click', function (e) { if (e.target === confirmModal) { pending = null; confirmModal.close(); } });

  // Close the settings menu when clicking elsewhere (same as the other admin pages)
  document.addEventListener('click', function (e) {
    document.querySelectorAll('details.settings-menu[open]').forEach(function (d) {
      if (!d.contains(e.target)) d.removeAttribute('open');
    });
  });

  // The class name comes from Supabase (tbl_classcategory), the same name as the other class lists
  if (window.GTG_SUPABASE_READY && window.GTG_CLASSES) {
    window.GTG_SUPABASE_READY.then(function (client) {
      return client.from('tbl_classcategory').select('class_key,class_name:categoryname').eq('class_key', classId).maybeSingle();
    }).then(function (res) {
      if (res && res.data) { className = window.GTG_CLASSES.nameOf(res.data); render(); }
    }).catch(function (err) { console.error('Could not load the class name:', err); });
  }

  render();
  M.fetchSubscribers().then(function (s) { store = s; state = 'ready'; render(); })
    .catch(function (err) { console.error('Could not load the members:', err); state = 'error'; render(); });
})();