/* Keep member pages hidden until this tab's Supabase session is verified. */
(function () {
  'use strict';
  var style = document.createElement('style');
  style.textContent = '@view-transition{navigation:auto}' +
    'html.auth-pending body{visibility:hidden!important}' +
    '::view-transition-group(root){animation:none}' +
    '::view-transition-old(root){animation:hold-old-page 120s linear both}' +
    '::view-transition-new(root){animation:none;opacity:0}' +
    '@keyframes hold-old-page{from{opacity:1}to{opacity:1}}';
  document.head.appendChild(style);
  document.documentElement.classList.add('auth-pending');
  var transition, verified = false;
  window.addEventListener('pagereveal', function (event) {
    transition = event.viewTransition;
    if (verified && transition) transition.skipTransition();
  });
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
    verified = true;
    document.documentElement.classList.remove('auth-pending');
    if (transition) transition.skipTransition();
  }).catch(redirect); }
  verify();
  window.addEventListener('pageshow', function (event) {
    if (event.persisted) { document.documentElement.classList.add('auth-pending'); verified = false; verify(); }
  });
})();
