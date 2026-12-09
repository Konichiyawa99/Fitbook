/* GTG Fitness - admin pages: fills the profile bits of the shell from tbl_user.
   Used by every admin*.html page except the Edit Profile page (that page has its own script).
   Fills: top-bar settings menu (photo + "Last, First"), dashboard greeting (#greeting), and the
   dashboard profile card (photo, name, age, height, weight, gender).
   Also exposes window.GTG_ADMIN_PROFILE_READY (a promise that always resolves once loading is
   done, even on failure) and window.GTG_ADMIN_PROFILE (the loaded values, or null), so other
   scripts, for example the logout audit entry and the attendance log, can use the real name.
   Nothing is stored in localStorage.
   Load it after auth.js (and before attendance-channel.js on the Attendance page). */
(function () {
  'use strict';

  var PLACEHOLDER = 'data:image/svg+xml;utf8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="#dcdcd8"/>' +
    '<circle cx="100" cy="78" r="36" fill="#a9a9a4"/><path d="M28 200c4-44 36-68 72-68s68 24 72 68z" fill="#a9a9a4"/></svg>');

  var resolveReady;
  window.GTG_ADMIN_PROFILE = null;
  window.GTG_ADMIN_PROFILE_READY = new Promise(function (resolve) { resolveReady = resolve; });

  function setText(selector, text) {
    var n = document.querySelector(selector);
    if (n) n.textContent = text;
  }

  function setPhoto(url) {
    document.querySelectorAll('.settings-panel__profile img, .profile-card img').forEach(function (img) {
      if (!img.dataset.fallbackBound) {
        img.dataset.fallbackBound = '1';
        img.addEventListener('error', function () {
          if (img.getAttribute('src') !== PLACEHOLDER) img.src = PLACEHOLDER;
        });
      }
      img.src = url || PLACEHOLDER;
    });
  }

  function setStat(label, value) {
    document.querySelectorAll('.profile-stats > div').forEach(function (row) {
      var dt = row.querySelector('dt'), dd = row.querySelector('dd');
      if (dt && dd && dt.textContent.trim().toLowerCase() === label) dd.textContent = value;
    });
  }

  function greetingFor(first) {
    var h = new Date().getHours();
    var word = h < 12 ? 'Good morning' : (h < 18 ? 'Good afternoon' : 'Good evening');
    return first ? word + ', ' + first + '!' : word + '!';
  }

  function getClient() {
    if (window.GTG_AUTH_READY) {
      return Promise.resolve(window.GTG_AUTH_READY).then(function (auth) {
        if (auth && auth.client) return auth.client;
        if (window.sb) return window.sb;
        throw (auth && auth.error) || new Error('Could not connect to your account.');
      });
    }
    if (window.GTG_SUPABASE_READY) return Promise.resolve(window.GTG_SUPABASE_READY);
    if (window.sb) return Promise.resolve(window.sb);
    return Promise.reject(new Error('The Supabase client is not loaded on this page.'));
  }

  function loadAccount() {
    return getClient().then(function (client) {
      return client.auth.getUser().then(function (r) {
        if (r.error) throw r.error;
        if (!r.data || !r.data.user) throw new Error('Sign in to view your profile.');
        return client.from('tbl_user')
          .select('userid,username,firstname,lastname,age,sex,height_feet,height_inches,weight_kg,profile_image_url')
          .eq('authid', r.data.user.id)
          .maybeSingle();
      });
    }).then(function (res) {
      if (res.error) throw res.error;
      if (!res.data) throw new Error('Your account profile was not found.');
      return res.data;
    });
  }

  function fill(a) {
    var parts = String(a.username || '').trim().split(/\s+/);
    var first = a.firstname || parts[0] || '';
    var last = a.lastname || parts.slice(1).join(' ');
    var display = last ? last + ', ' + first : (first || 'Admin');   // same "Last, First" as the Edit Profile page

    setText('.settings-panel__profile-name', display);
    setText('.profile-card__name', display);
    setText('#greeting', greetingFor(first));
    setPhoto(a.profile_image_url);

    var age = a.age == null ? null : Number(a.age);
    setText('.profile-card__age', age == null || isNaN(age) ? 'Age not set' : age + (age === 1 ? ' year old' : ' years old'));
    setStat('height', a.height_feet == null ? '—' : a.height_feet + "'" + (a.height_inches || 0) + '"');
    setStat('weight', a.weight_kg == null ? '—' : (Math.round(Number(a.weight_kg) * 10) / 10) + ' kg');
    setStat('gender', a.sex || '—');

    window.GTG_ADMIN_PROFILE = { userid: a.userid, first: first, last: last, name: display };
  }

  function run() {
    setPhoto(null);
    setText('.settings-panel__profile-name', 'Loading…');
    setText('.profile-card__name', 'Loading…');
    setText('.profile-card__age', '');
    setStat('height', '—');
    setStat('weight', '—');
    setStat('gender', '—');
    loadAccount().then(fill).catch(function (err) {
      console.error('Could not load the admin profile:', err);
      setText('.settings-panel__profile-name', 'Profile unavailable');
      setText('.profile-card__name', 'Profile unavailable');
    }).then(function () { resolveReady(window.GTG_ADMIN_PROFILE); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
})();
