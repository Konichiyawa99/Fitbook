/* GTG Fitness - who is signed in, on every member page.
 *
 * Fills the top-bar settings menu (name + photo) with the REAL signed-in member
 * instead of a name typed into each HTML page, so the account you see on the
 * Dashboard is the same one you see on Calendar, Classes, Trainers, Equipment...
 *
 *   - Paints instantly from a small cache (localStorage "gtg-member-session"),
 *     so there is no flash of someone else's name while Supabase answers.
 *   - Then asks Supabase who is signed in and refreshes the cache.
 *   - Cleared on log out (logout.js) and when nobody is signed in.
 *
 * Other scripts can use window.GTG_MEMBER:
 *   GTG_MEMBER.name      "Last, First"  (the format used in payment / booking records)
 *   GTG_MEMBER.first / .last / .photo / .userId / .email
 *   GTG_MEMBER.ready     Promise that resolves once Supabase has answered
 *   GTG_MEMBER.update({ first, last, photo })   after the member edits their profile
 *
 * Load it LAST on the page (after any supabase-client.js tag, before logout.js).
 */
(function () {
  'use strict';

  var KEY = 'gtg-member-session';
  var cacheKey = KEY + ':' + (function () {
    try { return JSON.parse(localStorage.getItem('sb-' + (new URL(window.GTG_SUPABASE_CONFIG.url).hostname.split('.')[0]) + '-auth-token')).user.id; }
    catch (e) { return 'page'; }
  })();
  var AVATAR = 'data:image/svg+xml;utf8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="#dcdcd8"/>' +
    '<circle cx="100" cy="78" r="36" fill="#a9a9a4"/><path d="M28 200c4-44 36-68 72-68s68 24 72 68z" fill="#a9a9a4"/></svg>');

  function clean(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }

  function readCache() {
    try {
      var v = JSON.parse(localStorage.getItem(cacheKey));
      return v && typeof v === 'object' ? v : {};
    } catch (e) { return {}; }
  }
  function writeCache() {
    try {
      if (state.userId || state.first || state.last) localStorage.setItem(cacheKey, JSON.stringify(state));
      else localStorage.removeItem(cacheKey);
    } catch (e) { /* storage blocked: values live for this page only */ }
  }

  var state = readCache();
  var signedOut = false;

  function recordName() {
    var f = clean(state.first), l = clean(state.last);
    return f && l ? l + ', ' + f : (l || f || '');
  }

  /* ---------- paint the settings menu ---------- */
  function paint() {
    var label = recordName() || (signedOut ? 'Guest' : '');
    document.querySelectorAll('.settings-panel__profile-name').forEach(function (n) {
      n.textContent = label;
    });
    document.querySelectorAll('.settings-panel__profile img').forEach(function (img) {
      var want = state.photo || AVATAR;
      if (img.getAttribute('src') !== want) img.setAttribute('src', want);
      img.hidden = false;
      img.alt = label ? 'Profile photo of ' + label : '';
      img.onerror = function () {
        img.onerror = null;
        img.setAttribute('src', AVATAR);
      };
    });
  }

  /* ---------- ask Supabase who is signed in ---------- */
  function getClient() {
    if (window.GTG_AUTH_READY) {
      return window.GTG_AUTH_READY.then(function (auth) {
        if (!auth || !auth.client) throw (auth && auth.error) || new Error('Could not connect to your account.');
        return auth.client;
      });
    }
    if (window.GTG_SUPABASE_READY) return window.GTG_SUPABASE_READY;
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = 'supabase-client.js';
      s.onload = resolve;
      s.onerror = function () { reject(new Error('Could not load supabase-client.js.')); };
      document.head.appendChild(s);
    }).then(function () { return window.GTG_SUPABASE_READY; });
  }

  function resolve() {
    return getClient().then(function (client) {
      return client.auth.getUser().then(function (res) {
        if (res.error && res.error.name !== 'AuthSessionMissingError') throw res.error;
        var user = res.data && res.data.user;
        if (!user) {                       // nobody signed in: never show a leftover name
          state = {};
          signedOut = true;
          writeCache();
          return;
        }
        return client.from('tbl_user')
          .select('userid,username,email')
          .eq('authid', user.id)
          .maybeSingle()
          .then(function (acc) {
            if (acc.error) throw acc.error;
            var account = acc.data || {};
            if (!account.userid) return { account: account, member: null };
            return client.from('tbl_member')
              .select('firstname,lastname,profile_image_url')
              .eq('userid', account.userid)
              .maybeSingle()
              .then(function (mem) {
                if (mem.error) throw mem.error;
                return { account: account, member: mem.data };
              });
          })
          .then(function (found) {
            var meta = user.user_metadata || {};
            var parts = clean(found.account.username).split(' ');
            var m = found.member || {};
            state = {
              userId: found.account.userid || user.id,
              email: user.email || found.account.email || '',
              first: clean(m.firstname) || clean(meta.first_name) || parts[0] || '',
              last: clean(m.lastname) || clean(meta.last_name) || parts.slice(1).join(' '),
              photo: m.profile_image_url || ''
            };
            signedOut = false;
            writeCache();
          });
      });
    });
  }

  var api = {
    get name() { return recordName(); },
    get first() { return clean(state.first); },
    get last() { return clean(state.last); },
    get photo() { return state.photo || ''; },
    get userId() { return state.userId || ''; },
    get email() { return state.email || ''; },
    get signedOut() { return signedOut; },
    update: function (patch) {
      Object.keys(patch || {}).forEach(function (k) { state[k] = patch[k]; });
      signedOut = false;
      writeCache();
      paint();
    },
    clear: function () {
      state = {};
      writeCache();
      paint();
    }
  };
  window.GTG_MEMBER = api;

  var markReady;
  api.ready = new Promise(function (done) { markReady = done; });

  function start() {
    paint();                                           // instant, from cache
    resolve().catch(function (error) {                 // keep the cached name if the network fails
      console.error('Could not load the signed-in member:', error);
    }).then(function () { paint(); markReady(api); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
