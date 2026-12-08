/* Show the signed-in member's database attendance on the Attendance page. */
(function () {
  'use strict';
  var channel = null;
  var refreshing = false;
  var viewerIdentity = null;
  function notice(message) {
    var host = document.querySelector('[data-attendance-channel]');
    if (!host) return;
    var el = host.querySelector('[data-attendance-notice]');
    if (!el) {
      el = document.createElement('p');
      el.setAttribute('data-attendance-notice', '');
      el.setAttribute('role', 'status');
      host.insertBefore(el, host.firstChild);
    }
    el.textContent = message || '';
    el.hidden = !message;
  }
  async function refresh() {
    if (refreshing) return;
    refreshing = true;
    try {
      var client = await window.GTG_SUPABASE_READY;
      if (window.GTG_MEMBER && window.GTG_MEMBER.ready) await window.GTG_MEMBER.ready;
      var sessionResult = await client.auth.getUser();
      if (sessionResult.error) throw sessionResult.error;
      if (!sessionResult.data.user) throw new Error('Sign in as a member to see your attendance.');
      var account = await client.from('tbl_user').select('userid')
        .eq('authid', sessionResult.data.user.id).maybeSingle();
      if (account.error) throw account.error;
      if (!account.data) throw new Error('Your member account could not be found.');
      var member = await client.from('tbl_member').select('memberid,firstname,lastname')
        .eq('userid', account.data.userid).maybeSingle();
      if (member.error) throw member.error;
      if (!member.data) throw new Error('No member profile is linked to this account.');
      var mountedName = document.querySelector('[data-attendance-channel] .ac-bar__name');
      var viewer = viewerIdentity || window.GTG_ATTENDANCE_CHANNEL.identity({
        actor: 'member', name: mountedName ? mountedName.textContent : undefined
      });
      viewerIdentity = viewer;
      var result = await client.from('tbl_memberattendance')
        .select('memberattendanceid,timein,timeout,status')
        .eq('memberid', member.data.memberid)
        .order('timein', { ascending: false });
      if (result.error) throw result.error;
      var displayName = [member.data.firstname, member.data.lastname].filter(Boolean).join(' ') || viewer.name;
      if (mountedName) mountedName.textContent = displayName;
      var rows = (result.data || []).map(function (item) {
        var date = new Date(item.timein);
        var name = displayName;
        return {
          id: 'member-' + item.memberattendanceid, actor: 'member', userId: viewer.userId,
          first: member.data.firstname || '', last: member.data.lastname || '',
          name: name, cls: 'Gym use',
          date: date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0'),
          timeIn: date.toTimeString().slice(0, 5),
          timeOut: item.timeout ? new Date(item.timeout).toTimeString().slice(0, 5) : null,
          status: item.status || ''
        };
      });
      window.GTG_ATTENDANCE_CHANNEL.replaceRows(rows);
      notice('');
    } catch (error) {
      console.error('Could not load member attendance:', error);
      notice(error.message || 'Could not load attendance.');
    }
    finally { refreshing = false; }
  }
  async function start() {
    await refresh();
    try {
      var client = await window.GTG_SUPABASE_READY;
      channel = client.channel('member-attendance-live-' + Math.random().toString(36).slice(2))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'tbl_memberattendance' }, refresh)
        .subscribe();
    } catch (error) { console.error('Could not subscribe to attendance:', error); }
    window.setInterval(function () { if (!document.hidden) refresh(); }, 5000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
  document.addEventListener('visibilitychange', function () { if (!document.hidden) refresh(); });
  window.addEventListener('beforeunload', function () {
    if (channel && window.GTG_SUPABASE) window.GTG_SUPABASE.removeChannel(channel);
  });
})();
