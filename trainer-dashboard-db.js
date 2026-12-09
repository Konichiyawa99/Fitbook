/* Trainer dashboard: assigned classes and their attendance from Supabase. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  const now = new Date(), year = now.getFullYear();
  const monthSelect = $('dash-month-select'), calendar = $('dash-big-calendar');
  const attendeeValue = document.querySelector('.stat-card__value');
  let db, trainerId, schedules = [], attendance = [];
  if (!monthSelect || !calendar) return;

  const pad = n => String(n).padStart(2, '0');
  const dayKey = date => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const todayKey = dayKey(now);
  const nameOf = row => row.tbl_classes?.classesname || 'Class';
  const classKey = name => String(name).toLowerCase().replace(/[^a-z0-9]/g, '');
  const minutes = value => { const parts = String(value || '00:00').slice(0, 5).split(':'); return Number(parts[0]) * 60 + Number(parts[1]); };
  const timeLabel = value => { const n = minutes(value), h = Math.floor(n / 60); return `${h % 12 || 12}:${pad(n % 60)} ${h < 12 ? 'AM' : 'PM'}`; };
  function note(host, message) { host.replaceChildren(); const p = document.createElement(host.tagName === 'UL' ? 'li' : 'p'); p.className = 'ongoing-empty'; p.textContent = message; host.appendChild(p); }
  function today() {
    const rows = schedules.filter(row => row.scheduledate === todayKey).sort((a, b) => minutes(a.time) - minutes(b.time));
    const todayIds = new Set(rows.map(row => row.scheduleid));
    const seen = new Set(attendance.filter(row => todayIds.has(row.scheduleid) && row.timein && dayKey(new Date(row.timein)) === todayKey)
      .map(row => row.memberid));
    attendeeValue.textContent = seen.size;
    const current = new Date().getHours() * 60 + new Date().getMinutes();
    const ongoing = rows.find(row => current >= minutes(row.time) && current < minutes(row.time) + (Number(row.duration_minutes) || 60));
    const upcoming = rows.find(row => minutes(row.time) > current);
    const host = $('ongoing');
    if (ongoing) {
      host.replaceChildren();
      const pill = document.createElement('span'); pill.className = 'class-pill'; pill.textContent = nameOf(ongoing).toUpperCase();
      const detail = document.createElement('p'); detail.className = 'ongoing-note';
      detail.textContent = `${Number(ongoing.slotsfilled) || 0}/${Number(ongoing.tbl_classes?.capacity) || 0} members booked`;
      host.append(pill, detail);
    } else {
      note(host, rows.length ? 'No class right now.' : 'No classes today.');
      if (upcoming) { const next = document.createElement('p'); next.className = 'ongoing-note'; next.textContent = `Next: ${nameOf(upcoming)} at ${timeLabel(upcoming.time)}`; host.appendChild(next); }
    }
    const list = $('today-list'); list.replaceChildren();
    if (!rows.length) { note(list, 'Nothing scheduled today.'); return; }
    rows.forEach(row => {
      const start = minutes(row.time), end = start + (Number(row.duration_minutes) || 60);
      const state = current >= end ? 'Done' : current >= start ? 'Now' : 'Upcoming';
      const item = document.createElement('li'); item.className = `today-item ${state === 'Done' ? 'is-done' : state === 'Now' ? 'is-now' : ''}`;
      const time = document.createElement('span'); time.className = 'today-item__time'; time.textContent = timeLabel(row.time);
      const main = document.createElement('span');
      const label = document.createElement('strong'); label.textContent = nameOf(row);
      const meta = document.createElement('span'); meta.className = 'today-item__meta';
      meta.textContent = `${row.tbl_classes?.difficulties || 'All levels'} · ${Number(row.slotsfilled) || 0}/${Number(row.tbl_classes?.capacity) || 0} booked`;
      main.append(label, document.createElement('br'), meta);
      const status = document.createElement('span'); status.className = 'today-item__status'; status.textContent = state;
      item.append(time, main, status); list.appendChild(item);
    });
  }
  function drawCalendar() {
    calendar.querySelectorAll('.big-calendar__cell').forEach(cell => cell.remove());
    const month = Number(monthSelect.value), first = new Date(year, month, 1).getDay();
    const total = new Date(year, month + 1, 0).getDate();
    $('dash-calendar-year').textContent = year;
    calendar.setAttribute('aria-label', `${months[month]} ${year}`);
    const attended = new Set(attendance.map(row => schedules.find(slot => slot.scheduleid === row.scheduleid)?.scheduledate).filter(Boolean));
    for (let i = 0; i < Math.ceil((first + total) / 7) * 7; i++) {
      const day = i - first + 1, valid = day >= 1 && day <= total;
      const cell = document.createElement(valid ? 'button' : 'span');
      cell.className = 'big-calendar__cell' + (valid ? '' : ' big-calendar__cell--blank');
      if (valid) {
        cell.type = 'button'; cell.textContent = day;
        const key = `${year}-${pad(month + 1)}-${pad(day)}`;
        if (key === todayKey) cell.classList.add('is-today');
        if (attended.has(key)) cell.classList.add('is-attended');
        cell.setAttribute('aria-label', `${months[month]} ${day}, ${year}${attended.has(key) ? ', class attended' : ''}`);
      }
      calendar.appendChild(cell);
    }
  }
  async function loadMonth() {
    const month = Number(monthSelect.value), start = `${year}-${pad(month + 1)}-01`;
    const end = `${year}-${pad(month + 1)}-${pad(new Date(year, month + 1, 0).getDate())}`;
    const slots = await db.from('tbl_schedule')
      .select('scheduleid,scheduledate,time,slotsfilled,duration_minutes,tbl_classes(classesname,difficulties,capacity)')
      .eq('trainerid', trainerId).gte('scheduledate', start).lte('scheduledate', end);
    if (slots.error) throw slots.error;
    schedules = slots.data || [];
    attendance = [];
    if (schedules.length) {
      const records = await db.from('tbl_memberattendance').select('scheduleid,memberid,timein')
        .in('scheduleid', schedules.map(row => row.scheduleid));
      if (records.error) throw records.error;
      attendance = records.data || [];
    }
    drawCalendar();
    if (month === now.getMonth()) today();
  }
  async function init() {
    months.forEach((name, index) => { const option = document.createElement('option'); option.value = index; option.textContent = name; monthSelect.appendChild(option); });
    monthSelect.value = now.getMonth();
    attendeeValue.textContent = '—'; note($('ongoing'), 'Loading your classes…'); note($('today-list'), 'Loading your classes…');
    monthSelect.addEventListener('change', () => loadMonth().catch(error => note($('today-list'), error.message)));
    try {
      const auth = await window.GTG_AUTH_READY;
      if (!auth || auth.role !== 'trainer') throw new Error('Trainer sign-in required.');
      db = auth.client;
      const user = await db.auth.getUser(); if (user.error) throw user.error;
      const account = await db.from('tbl_user').select('userid').eq('authid', user.data.user.id).maybeSingle();
      if (account.error) throw account.error;
      const employee = await db.from('tbl_employee').select('employeeid').eq('userid', account.data.userid).maybeSingle();
      if (employee.error) throw employee.error;
      if (!employee.data) throw new Error('Your trainer profile is not linked. Ask an owner or admin to link it in Trainer Management.');
      const trainer = await db.from('tbl_trainer').select('trainerid,specialties,specialty').eq('employeeid', employee.data.employeeid).maybeSingle();
      if (trainer.error) throw trainer.error;
      if (!trainer.data) throw new Error('Your trainer profile is not linked. Ask an owner or admin to link it in Trainer Management.');
      trainerId = trainer.data.trainerid;
      const tags = Array.isArray(trainer.data.specialties) && trainer.data.specialties.length ? trainer.data.specialties : [trainer.data.specialty].filter(Boolean);
      const legend = $('assigned-tags'); legend.replaceChildren();
      tags.forEach(name => { const tag = document.createElement('li'); tag.className = `tag tag--${classKey(name)}`; tag.textContent = name; legend.appendChild(tag); });
      await loadMonth();
      window.addEventListener('focus', () => loadMonth().catch(error => note($('today-list'), error.message)));
      document.addEventListener('visibilitychange', () => { if (!document.hidden) loadMonth().catch(error => note($('today-list'), error.message)); });
      setInterval(() => { if (monthSelect.value == now.getMonth()) today(); }, 60000);
    } catch (error) { attendeeValue.textContent = '—'; note($('ongoing'), error.message || 'Could not load your classes.'); note($('today-list'), 'No classes available.'); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
