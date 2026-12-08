/* GTG Fitness - log out of the active Supabase session. */
document.addEventListener('click', function (e) {
  var link = e.target.closest && e.target.closest('.settings-panel__logout');
  if (!link) return;
  e.preventDefault();
  var ready = window.GTG_SUPABASE_READY ? Promise.resolve(window.GTG_SUPABASE_READY) :
    new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = 'supabase-client.js';
      script.onload = function () { resolve(window.GTG_SUPABASE_READY); };
      script.onerror = function () { reject(new Error('Could not load supabase-client.js.')); };
      document.head.appendChild(script);
    });
  ready
    .then(function (value) { return value; })
    .then(function (client) { return client.auth.signOut(); })
    .then(function (result) {
      if (result.error) throw result.error;
      try { localStorage.removeItem('gtg-member-session'); } catch (e) { /* ignore */ }
      window.location.href = link.href;
    })
    .catch(function (error) {
      console.error('GTG sign-out failed:', error);
      window.alert(error.message || 'Unable to log out. Please try again.');
    });
}, true);