/* Redirect guests and accounts with the wrong role before staff pages display. */
(function () {
  'use strict';
  const file = location.pathname.split('/').pop().toLowerCase();
  const required = file.startsWith('owner') || file === 'edit-profile-owner.html' ? 'owner'
    : file.startsWith('admin') || file === 'edit-profile-admin.html' ? 'admin'
    : 'trainer';
  const levels = { member: 1, trainer: 2, admin: 3, owner: 4 };
  const style = document.createElement('style');
  style.textContent = '@view-transition{navigation:auto}' +
    'html.auth-pending body{visibility:hidden!important}' +
    '::view-transition-group(root){animation:none}' +
    '::view-transition-old(root){animation:hold-old-page 120s linear both}' +
    '::view-transition-new(root){animation:none;opacity:0}' +
    '@keyframes hold-old-page{from{opacity:1}to{opacity:1}}';
  document.head.appendChild(style);
  document.documentElement.classList.add('auth-pending');
  let transition, verified = false;
  window.addEventListener('pagereveal', event => {
    transition = event.viewTransition;
    if (verified && transition) transition.skipTransition();
  });
  const redirect = () => location.replace('index.html');
  async function verify() {
    try {
      const client = await window.GTG_SUPABASE_READY;
      const auth = await client.auth.getUser();
      if (auth.error || !auth.data.user) return redirect();
      const account = await client.from('tbl_user').select('usertypeid')
        .eq('authid', auth.data.user.id).maybeSingle();
      if (account.error || !account.data) return redirect();
      const type = await client.from('tbl_usertype').select('typename')
        .eq('usertypeid', account.data.usertypeid).maybeSingle();
      if (type.error || !type.data || (levels[String(type.data.typename).toLowerCase()] || 0) < levels[required]) return redirect();
      verified = true;
      document.documentElement.classList.remove('auth-pending');
      if (transition) transition.skipTransition();
    } catch (error) { redirect(); }
  }
  verify();
  window.addEventListener('pageshow', event => {
    if (event.persisted) { document.documentElement.classList.add('auth-pending'); verified = false; verify(); }
  });
})();
