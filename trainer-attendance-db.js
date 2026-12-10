/* Trainer attendance = the trainer's own check-ins/outs (same live log as a member's page)
   plus member attendance for classes assigned to this trainer. */
(function () {
  'use strict';
  async function refresh(client, trainerId, employeeId, firstName, lastName) {
    const slots = await client.from('tbl_schedule').select('scheduleid,tbl_classes(classesname)')
      .eq('trainerid', trainerId);
    if (slots.error) throw slots.error;
    const byId = new Map((slots.data || []).map(row => [row.scheduleid, row.tbl_classes?.classesname || 'Class']));
    let records = [];
    if (byId.size) {
      const result = await client.from('tbl_memberattendance')
        .select('memberattendanceid,memberid,scheduleid,timein,timeout,tbl_member(firstname,lastname)')
        .in('scheduleid', [...byId.keys()]).order('timein', { ascending: false }).limit(1000);
      if (result.error) throw result.error;
      records = result.data || [];
    }
    const rows = records.map(row => {
      const start = new Date(row.timein), end = row.timeout ? new Date(row.timeout) : null;
      const stamp = value => `${String(value.getHours()).padStart(2, '0')}:${String(value.getMinutes()).padStart(2, '0')}`;
      return {
        id: row.memberattendanceid, actor: 'member', userId: String(row.memberid),
        first: row.tbl_member?.firstname || '', last: row.tbl_member?.lastname || '',
        cls: byId.get(row.scheduleid),
        date: `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`,
        timeIn: stamp(start), timeOut: end ? stamp(end) : null
      };
    });
    const own = await client.from('tbl_employeeattendance')
      .select('employeeattendanceid,attendancedate,timein,timeout,status')
      .eq('employeeid', employeeId).order('attendancedate', { ascending: false }).order('timein', { ascending: false }).limit(500);
    if (own.error) throw own.error;
    const viewer = window.GTG_ATTENDANCE_CHANNEL.identity({ actor: 'trainer' });
    const hm = value => value ? String(value).slice(0, 5) : null;
    (own.data || []).forEach(row => rows.push({
      id: 'trainer-' + row.employeeattendanceid, actor: 'trainer', userId: viewer.userId,
      first: firstName || viewer.first, last: lastName || viewer.last, cls: 'Gym use',
      date: String(row.attendancedate).slice(0, 10), timeIn: hm(row.timein), timeOut: hm(row.timeout),
      status: row.status || ''
    }));
    window.GTG_ATTENDANCE_CHANNEL.setTrainerRows(rows);
  }
  async function init() {
    try {
      const auth = await window.GTG_AUTH_READY;
      if (!auth || auth.role !== 'trainer') return;
      const client = auth.client, user = await client.auth.getUser();
      if (user.error) throw user.error;
      const account = await client.from('tbl_user').select('userid').eq('authid', user.data.user.id).maybeSingle();
      if (account.error) throw account.error;
      const employee = await client.from('tbl_employee').select('employeeid,firstname,lastname').eq('userid', account.data.userid).maybeSingle();
      if (employee.error) throw employee.error;
      if (!employee.data) throw new Error('Trainer profile is not linked to an employee.');
      const trainer = await client.from('tbl_trainer').select('trainerid').eq('employeeid', employee.data.employeeid).maybeSingle();
      if (trainer.error) throw trainer.error;
      if (!trainer.data) throw new Error('Trainer profile is not linked.');
      const reload = () => refresh(client, trainer.data.trainerid, employee.data.employeeid, employee.data.firstname, employee.data.lastname).catch(error => console.error('Trainer attendance refresh failed:', error));
      await reload();
      window.addEventListener('focus', reload);
      document.addEventListener('visibilitychange', () => { if (!document.hidden) reload(); });
      setInterval(() => { if (!document.hidden) reload(); }, 5000);
      client.channel('trainer-attendance-live-' + Math.random().toString(36).slice(2))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'tbl_employeeattendance' }, reload)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'tbl_memberattendance' }, reload)
        .subscribe();
    } catch (error) { console.error('Could not load trainer attendance:', error); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
