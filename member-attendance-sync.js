/* Show the signed-in member's database attendance on the Attendance page. */
(function () {
  'use strict';
  async function refresh() {
    try {
      var client = await window.GTG_SUPABASE_READY;
      var result = await client.from('tbl_memberattendance')
        .select('memberattendanceid,timein,timeout,status')
        .order('timein', { ascending: false });
      if (result.error) throw result.error;
      var rows = (result.data || []).map(function (item) {
        var date = new Date(item.timein);
        var name = window.GTG_MEMBER && window.GTG_MEMBER.name || 'Member';
        return {
          id: 'member-' + item.memberattendanceid, actor: 'member', userId: 'current-member',
          name: name, cls: 'Gym use',
          date: date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0'),
          timeIn: date.toTimeString().slice(0, 5),
          timeOut: item.timeout ? new Date(item.timeout).toTimeString().slice(0, 5) : null,
          status: item.status || ''
        };
      });
      localStorage.setItem('gtg_attendance_channel_v1', JSON.stringify(rows));
      window.dispatchEvent(new StorageEvent('storage', { key: 'gtg_attendance_channel_v1' }));
    } catch (error) { console.error('Could not load member attendance:', error); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', refresh);
  else refresh();
  document.addEventListener('visibilitychange', function () { if (!document.hidden) refresh(); });
})();
