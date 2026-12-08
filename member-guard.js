/* Keep member pages hidden until this tab's Supabase session is verified. */
(function () {
  'use strict';
  document.documentElement.style.visibility = 'hidden';
  function redirect() { window.location.replace('index.html'); }
  function loadClient() {
    if (window.GTG_SUPABASE_READY) return window.GTG_SUPABASE_READY;
    return new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = 'supabase-client.js';
      script.onload = function () { window.GTG_SUPABASE_READY.then(resolve, reject); };
      script.onerror = reject;
      document.head.appendChild(script);
    });
  }
  function verify() { return loadClient().then(async function (client) {
    var auth = await client.auth.getUser();
    if (auth.error || !auth.data || !auth.data.user) return redirect();
    var account = await client.from('tbl_user').select('usertypeid')
      .eq('authid', auth.data.user.id).maybeSingle();
    if (account.error || !account.data) return redirect();
    var type = await client.from('tbl_usertype').select('typename')
      .eq('usertypeid', account.data.usertypeid).maybeSingle();
    if (type.error || !type.data || String(type.data.typename).toLowerCase() !== 'member') return redirect();
    document.documentElement.style.visibility = '';
  }).catch(redirect); }
  verify();
  window.addEventListener('pageshow', function (event) {
    if (event.persisted) { document.documentElement.style.visibility = 'hidden'; verify(); }
  });
})();
