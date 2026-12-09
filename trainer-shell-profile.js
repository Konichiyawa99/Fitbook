/* GTG Fitness - trainer pages: fills the profile bits from the linked employee row.
   Used by trainerdashboard.html and trainerattendance.html (the Edit Profile page has its own script).
   Fills: top-bar settings menu (photo + "Last, First"), dashboard greeting, and the dashboard
   profile card (photo, name, age, height, weight, gender).
   Also exposes window.GTG_TRAINER_PROFILE_READY (a promise that always resolves once loading is
   done, even on failure) and window.GTG_TRAINER_PROFILE (the loaded values, or null), so other
   scripts such as attendance-channel.js can wait for the real name.
   Nothing is stored in localStorage. */
(function () {
  'use strict';

  var PLACEHOLDER = 'data:image/svg+xml;utf8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="#dcdcd8"/>' +
    '<circle cx="100" cy="78" r="36" fill="#a9a9a4"/><path d="M28 200c4-44 36-68 72-68s68 24 72 68z" fill="#a9a9a4"/></svg>');

  var resolveReady;
  window.GTG_TRAINER_PROFILE = null;
  window.GTG_TRAINER_PROFILE_READY = new Promise(function (resolve) { resolveReady = resolve; });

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
        if (!auth || !auth.client) throw (auth && auth.error) || new Error('Could not connect to your account.');
        return auth.client;
      });
    }
    if (window.GTG_SUPABASE_READY) return Promise.resolve(window.GTG_SUPABASE_READY);
    return Promise.reject(new Error('The Supabase client is not loaded on this page.'));
  }

  async function loadAccount() {
    var client = await getClient();
    var auth = await client.auth.getUser();
    if (auth.error) throw auth.error;
    if (!auth.data || !auth.data.user) throw new Error('Sign in to view your profile.');
    var account = await client.from('tbl_user')
      .select('userid,username,firstname,lastname,age,sex,height_feet,height_inches,weight_kg,profile_image_url')
      .eq('authid', auth.data.user.id).maybeSingle();
    if (account.error) throw account.error;
    if (!account.data) throw new Error('Your account profile was not found.');
    var employee = await client.from('tbl_employee')
      .select('firstname,lastname,age,sex,height_feet,height_inches,weight_kg,profile_image_url')
      .eq('userid', account.data.userid).maybeSingle();
    if (employee.error) throw employee.error;
    var profile = Object.assign({}, account.data);
    Object.keys(employee.data || {}).forEach(function (key) {
      if (employee.data[key] != null && employee.data[key] !== '') profile[key] = employee.data[key];
    });
    return profile;
  }

  function fill(a) {
    var parts = String(a.username || '').trim().split(/\s+/);
    var first = a.firstname || parts[0] || '';
    var last = a.lastname || parts.slice(1).join(' ');
    var display = last ? last + ', ' + first : (first || 'Trainer');   // same "Last, First" as the Edit Profile page

    setText('.settings-panel__profile-name', display);
    setText('.profile-card__name', display);
    setText('#greeting', greetingFor(first));
    setPhoto(a.profile_image_url);

    var age = a.age == null ? null : Number(a.age);
    setText('.profile-card__age', age == null || isNaN(age) ? 'Age not set' : age + (age === 1 ? ' year old' : ' years old'));
    setStat('height', a.height_feet == null ? '—' : a.height_feet + "'" + (a.height_inches || 0) + '"');
    setStat('weight', a.weight_kg == null ? '—' : (Math.round(Number(a.weight_kg) * 10) / 10) + ' kg');
    setStat('gender', a.sex || '—');

    window.GTG_TRAINER_PROFILE = { userid: a.userid, first: first, last: last, name: display };
  }

  function run() {
    setPhoto(null);                       // neutral picture right away, so no broken-image flash
    loadAccount().then(fill).catch(function (err) {
      console.error('Could not load the trainer profile:', err);
    }).then(function () { resolveReady(window.GTG_TRAINER_PROFILE); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
})();
