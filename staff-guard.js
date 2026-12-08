/* Redirect guests and accounts with the wrong role before staff pages display. */
(function () {
  'use strict';
  const file = location.pathname.split('/').pop().toLowerCase();
  const required = file.startsWith('owner') || file === 'edit-profile-owner.html' ? 'owner'
    : file.startsWith('admin') || file === 'edit-profile-admin.html' ? 'admin'
    : 'trainer';
  const levels = { member: 1, trainer: 2, admin: 3, owner: 4 };
  document.documentElement.style.visibility = 'hidden';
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
      document.documentElement.style.visibility = '';
    } catch (error) { redirect(); }
  }
  verify();
  window.addEventListener('pageshow', event => {
    if (event.persisted) { document.documentElement.style.visibility = 'hidden'; verify(); }
  });
})();
