/* =========================================================
   mobile-shell.js - normal phone behaviour for every page (screens and browser windows up to 1100px wide).

     swipe RIGHT  -> opens the black menu (left drawer)
     swipe LEFT   -> opens the white profile panel (right drawer)
     swipe back / tap the dark area / press Esc -> closes it

   The two buttons in the top bar (menu, profile) do the same thing for people who do not swipe.
   On desktop nothing here is visible and nothing changes.
   Pages whose side panel is the day's schedule (the calendars) keep that panel under the calendar,
   so on those pages only the menu drawer exists.
   ========================================================= */
(function () {
  'use strict';

  var shell = document.querySelector('.app-shell');
  if (!shell) return;
  var topbar  = shell.querySelector('.app-topbar');
  var sidebar = shell.querySelector('.app-sidebar');
  var aside   = shell.querySelector('.app-aside:not(.app-aside--schedule)');
  if (!topbar || !sidebar) return;

  var mq = window.matchMedia('(max-width: 1100px)');
  var root = document.documentElement;

  function el(tag, cls, html) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html) n.innerHTML = html;
    return n;
  }

  /* ---------- extra pieces (hidden on desktop by mobile-shell.css) ---------- */
  var backdrop = el('div', 'drawer-backdrop');
  backdrop.setAttribute('aria-hidden', 'true');
  shell.appendChild(backdrop);

  var menuBtn = el('button', 'topbar-btn topbar-btn--menu',
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"></path></svg>');
  menuBtn.type = 'button';
  menuBtn.setAttribute('aria-label', 'Open menu');
  topbar.insertBefore(menuBtn, topbar.firstChild);

  var profileBtn = null;
  if (aside) {
    profileBtn = el('button', 'topbar-btn topbar-btn--profile',
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="8" r="4"></circle><path d="M4 21c0-4.2 3.6-7 8-7s8 2.8 8 7"></path></svg>');
    profileBtn.type = 'button';
    profileBtn.setAttribute('aria-label', 'Open profile');
    var settings = topbar.querySelector('.settings-menu');
    topbar.insertBefore(profileBtn, settings || null);
  }

  // Menu drawer: logo + close at the top, Log Out at the bottom
  var head = el('div', 'drawer-head');
  var logo = topbar.querySelector('.app-topbar__logo');
  head.appendChild(el('span', 'drawer-head__title', 'GTG FITNESS'));
  var closeNav = el('button', 'drawer-close', '\u2715');
  closeNav.type = 'button';
  closeNav.setAttribute('aria-label', 'Close menu');
  head.appendChild(closeNav);
  sidebar.insertBefore(head, sidebar.firstChild);

  var logout = shell.querySelector('.settings-panel__logout');
  if (logout && !sidebar.querySelector('.app-sidebar__logout')) {
    var foot = el('div', 'drawer-foot');
    var a = el('a', 'drawer-foot__logout', 'Log Out');
    a.href = logout.getAttribute('href') || 'index.html';
    foot.appendChild(a);
    sidebar.appendChild(foot);
  }

  var closeProfile = null;
  if (aside) {
    closeProfile = el('button', 'drawer-close drawer-close--aside', '\u2715');
    closeProfile.type = 'button';
    closeProfile.setAttribute('aria-label', 'Close profile');
    aside.insertBefore(closeProfile, aside.firstChild);
  }

  /* ---------- open / close ---------- */
  function setState(which) {   // 'nav' | 'profile' | null
    shell.classList.toggle('nav-open', which === 'nav');
    shell.classList.toggle('profile-open', which === 'profile');
    root.classList.toggle('drawer-open', !!which);
    menuBtn.setAttribute('aria-expanded', which === 'nav' ? 'true' : 'false');
  }
  function state() { return shell.classList.contains('nav-open') ? 'nav' : shell.classList.contains('profile-open') ? 'profile' : null; }

  menuBtn.addEventListener('click', function () { setState(state() === 'nav' ? null : 'nav'); });
  closeNav.addEventListener('click', function () { setState(null); });
  if (profileBtn) {
    profileBtn.addEventListener('click', function () { setState(state() === 'profile' ? null : 'profile'); });
    closeProfile.addEventListener('click', function () { setState(null); });
  }
  backdrop.addEventListener('click', function () { setState(null); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') setState(null); });
  sidebar.addEventListener('click', function (e) { if (e.target.closest('a')) setState(null); });
  var onChange = function () { if (!mq.matches) setState(null); };
  if (mq.addEventListener) mq.addEventListener('change', onChange); else mq.addListener(onChange);

  /* ---------- swipe ---------- */
  var sx = 0, sy = 0, st = 0, ignore = false;

  // a swipe that starts on something that scrolls sideways (a table, a slider) belongs to that thing
  function scrollsSideways(node) {
    for (; node && node !== document.body; node = node.parentElement) {
      if (node.scrollWidth > node.clientWidth + 4) {
        var ox = getComputedStyle(node).overflowX;
        if (ox === 'auto' || ox === 'scroll') return true;
      }
    }
    return false;
  }

  document.addEventListener('touchstart', function (e) {
    if (!mq.matches || e.touches.length !== 1) { ignore = true; return; }
    var t = e.target;
    ignore = !!(t.closest && (t.closest('input, select, textarea, [contenteditable="true"], dialog[open], .no-swipe') || scrollsSideways(t)));
    sx = e.touches[0].clientX; sy = e.touches[0].clientY; st = Date.now();
  }, { passive: true });

  document.addEventListener('touchend', function (e) {
    if (ignore || !mq.matches || !e.changedTouches.length) return;
    var dx = e.changedTouches[0].clientX - sx;
    var dy = e.changedTouches[0].clientY - sy;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5 || Date.now() - st > 700) return;
    var s = state();
    if (dx > 0) {                      // swipe right
      if (s === 'profile') setState(null);
      else if (!s) setState('nav');
    } else {                           // swipe left
      if (s === 'nav') setState(null);
      else if (!s && aside) setState('profile');
    }
  }, { passive: true });
})();
