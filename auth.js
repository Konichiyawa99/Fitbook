/* GTG Fitness - Supabase-backed roles and page access. */
(function () {
  'use strict';

  var LEVELS = { guest: 0, member: 1, trainer: 2, admin: 3, owner: 4 };
  var LABELS = { guest: 'Guest', member: 'Member', trainer: 'Trainer', admin: 'Admin', owner: 'Owner' };
  var role = 'guest';
  var authResolved = false;
  var authGeneration = 0;

  function loadSupabaseHelper() {
    if (window.GTG_SUPABASE_READY) return Promise.resolve();
    return new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = 'supabase-client.js';
      script.onload = resolve;
      script.onerror = function () { reject(new Error('Could not load supabase-client.js.')); };
      document.head.appendChild(script);
    });
  }

  function currentRole(client) {
    return client.auth.getUser().then(function (result) {
      if (result.error) throw result.error;
      if (!result.data.user) return 'guest';
      return client.from('tbl_user')
        .select('usertypeid')
        .eq('authid', result.data.user.id)
        .maybeSingle()
        .then(function (userResult) {
          if (userResult.error) throw userResult.error;
          if (!userResult.data || !userResult.data.usertypeid) return 'member';
          return client.from('tbl_usertype')
            .select('typename')
            .eq('usertypeid', userResult.data.usertypeid)
            .maybeSingle()
            .then(function (typeResult) {
              if (typeResult.error) throw typeResult.error;
              var name = typeResult.data && typeResult.data.typename;
              return name ? String(name).toLowerCase() : 'member';
            });
        });
    });
  }

  function syncSessionRole(client) {
    var generation = ++authGeneration;
    return currentRole(client).then(function (nextRole) {
      // A background tab can resume after another tab has changed accounts.
      // Ignore stale lookups and reapply access for the current session.
      if (generation !== authGeneration) return role;
      role = Object.prototype.hasOwnProperty.call(LEVELS, nextRole) ? nextRole : 'member';
      authResolved = true;
      applyAccess();
      return role;
    }).catch(function (error) {
      console.error('GTG authentication could not be refreshed:', error);
      return role;
    });
  }

  // Member pages whose file name merely starts with "trainer"/"admin"/"owner".
  // "trainers.html" is the member's Trainers channel, NOT a trainer-only page.
  var MEMBER_PAGES = { 'trainers.html': true };

  function roleForFile(file) {
    file = String(file || '').toLowerCase();
    if (MEMBER_PAGES[file]) return null;
    if (file.indexOf('owner') === 0 || file === 'edit-profile-owner.html') return 'owner';
    if (file.indexOf('admin') === 0 || file === 'edit-profile-admin.html') return 'admin';
    if (file.indexOf('trainer') === 0 || file === 'edit-profile-trainer.html') return 'trainer';
    return null;
  }

  function pageMinimum() {
    return roleForFile(window.location.pathname.split('/').pop());
  }

  function showGate(message) {
    var main = document.querySelector('.app-main');
    if (!main) return;
    main.classList.add('is-locked');
    Array.prototype.forEach.call(main.children, function (child) {
      child.style.display = 'none';
    });
    var status = document.createElement('p');
    status.className = 'cm__status';
    status.setAttribute('role', 'alert');
    status.textContent = message || 'This page is restricted to a different account role.';
    main.appendChild(status);
  }

  function resolvePageRole(client, attempts) {
    return currentRole(client).catch(function (error) {
      if (attempts <= 1) throw error;
      return new Promise(function (resolve) { setTimeout(resolve, 400); })
        .then(function () { return resolvePageRole(client, attempts - 1); });
    }).then(function (resolvedRole) {
      var minimum = pageMinimum();
      var level = Object.prototype.hasOwnProperty.call(LEVELS, resolvedRole) ? LEVELS[resolvedRole] : LEVELS.member;
      if (minimum && level < LEVELS[minimum] && attempts > 1) {
        return new Promise(function (resolve) { setTimeout(resolve, 400); })
          .then(function () { return resolvePageRole(client, attempts - 1); });
      }
      return resolvedRole;
    });
  }

  function hide(el) {
    el.hidden = true;
    el.style.display = 'none';
  }

  function applyAccess() {
    document.querySelectorAll('a[href]').forEach(function (a) {
      var file = (a.getAttribute('href') || '').split('#')[0].split('?')[0].split('/').pop().toLowerCase();
      var need = roleForFile(file);
      if (need && LEVELS[role] < LEVELS[need]) hide(a.closest('li') || a);
    });
    document.querySelectorAll('[data-min-role]').forEach(function (el) {
      var need = el.getAttribute('data-min-role');
      if (Object.prototype.hasOwnProperty.call(LEVELS, need) && LEVELS[role] < LEVELS[need]) hide(el);
    });
  }

  var initial = pageMinimum();
  var ready = loadSupabaseHelper().then(function () {
    return window.GTG_SUPABASE_READY;
  }).then(function (client) {
    return resolvePageRole(client, 4);
  }).then(function (resolvedRole) {
    role = Object.prototype.hasOwnProperty.call(LEVELS, resolvedRole) ? resolvedRole : 'member';
    authResolved = true;
    var minimum = pageMinimum();
    if (minimum && LEVELS[role] < LEVELS[minimum]) {
      var requiredRole = LABELS[minimum].toLowerCase();
      showGate('This page requires a ' + requiredRole + ' account. Sign in with one or contact your administrator.');
    }
    applyAccess();
    document.querySelectorAll('.settings-panel__profile-sub').forEach(function (el) {
      el.textContent = LABELS[minimum || role];
    });
    return { client: window.GTG_SUPABASE, role: role };
  }).catch(function (error) {
    console.error('GTG authentication could not be verified:', error);
    authResolved = true;
    if (initial) showGate('Unable to verify your account. Check your connection and Supabase configuration, then reload.');
    return { client: null, role: 'guest', error: error };
  });

  window.GTG_AUTH_READY = ready;
  ready.then(function (result) {
    if (!result.client) return;
    result.client.auth.onAuthStateChange(function () {
      // Supabase emits auth events in every tab when the shared session changes.
      syncSessionRole(result.client);
    });
    window.addEventListener('storage', function (event) {
      if (!event.key || event.key.indexOf('sb-') === 0) syncSessionRole(result.client);
    });
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) syncSessionRole(result.client);
    });
  });
  window.GTGAuth = {
    get role() { return role; },
    get label() { return LABELS[pageMinimum() || role]; },
    can: function (minimum) { return LEVELS[role] >= LEVELS[minimum]; },
    guard: function (options) {
      if (!authResolved) return true;
      var minimum = options && options.min ? options.min : 'owner';
      if (LEVELS[role] >= LEVELS[minimum]) return true;
      showGate();
      return false;
    },
    apply: applyAccess
  };
})();
