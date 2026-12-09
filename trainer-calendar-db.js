/* Read the signed-in trainer's assigned class schedule from Supabase. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  const now = new Date(), year = now.getFullYear();
  const monthSelect = $('month-select'), grid = $('big-calendar');
  const list = $('session-list'), title = $('schedule-title'), count = $('schedule-count');
  let db, trainerId, rows = [], assigned = [], selectedDay = null;
  if (!monthSelect || !grid || !list) return;

  const pad = n => String(n).padStart(2, '0');
  const dateKey = day => `${year}-${pad(Number(monthSelect.value) + 1)}-${pad(day)}`;
  const classKey = name => String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const timeLabel = value => {
    const [hour, minute] = String(value || '00:00').slice(0, 5).split(':').map(Number);
    return `${hour % 12 || 12}:${pad(minute)} ${hour < 12 ? 'AM' : 'PM'}`;
  };
  function message(text) {
    list.replaceChildren();
    const p = document.createElement('p'); p.className = 'schedule-empty'; p.textContent = text;
    list.appendChild(p);
  }
  function dayRows(day) { return rows.filter(row => row.scheduledate === dateKey(day)); }
  function showDay(day) {
    selectedDay = day;
    grid.querySelectorAll('button.big-calendar__cell').forEach(cell =>
      cell.classList.toggle('is-selected', Number(cell.dataset.day) === day));
    const today = new Date(year, Number(monthSelect.value), day).toDateString() === now.toDateString();
    title.textContent = today ? "Today's Schedule" : `${months[monthSelect.value]} ${day} Schedule`;
    const sessions = dayRows(day);
    count.textContent = `${sessions.length} ${sessions.length === 1 ? 'Class' : 'Classes'}`;
    list.replaceChildren();
    if (!sessions.length) return message('No classes scheduled for this day.');
    sessions.forEach(row => {
      const cls = row.tbl_classes || {};
      const capacity = Number(cls.capacity) || 0, filled = Number(row.slotsfilled) || 0;
      const card = document.createElement('details'); card.className = 'session-card';
      const summary = document.createElement('summary');
      const heading = document.createElement('h3'); heading.className = 'session-card__title';
      heading.textContent = `${timeLabel(row.time)} – ${cls.classesname || 'Class'}`;
      const meta = document.createElement('div'); meta.className = 'session-card__meta';
      meta.textContent = cls.difficulties ? `Difficulty: ${cls.difficulties}` : 'Assigned class';
      const slots = document.createElement('div'); slots.className = 'session-card__slots';
      const slotText = document.createElement('span'); slotText.className = 'session-card__meta';
      slotText.textContent = `${filled}/${capacity} slots filled`;
      const bar = document.createElement('div'); bar.className = 'session-card__bar';
      bar.setAttribute('role', 'progressbar'); bar.setAttribute('aria-valuemin', '0');
      bar.setAttribute('aria-valuemax', String(capacity)); bar.setAttribute('aria-valuenow', String(filled));
      const progress = document.createElement('span');
      progress.style.width = capacity ? `${Math.min(100, filled / capacity * 100)}%` : '0%';
      bar.appendChild(progress); slots.append(slotText, bar);
      const caret = document.createElement('span'); caret.className = 'session-card__caret';
      summary.append(heading, meta, slots, caret);
      const details = document.createElement('p'); details.className = 'session-card__details';
      details.textContent = `${Math.max(0, capacity - filled)} slots left · ${Number(row.duration_minutes) || 60} minutes`;
      card.append(summary, details); list.appendChild(card);
    });
  }
  function render() {
    grid.querySelectorAll('.big-calendar__cell').forEach(cell => cell.remove());
    $('calendar-year').textContent = year;
    grid.setAttribute('aria-label', `${months[monthSelect.value]} ${year}`);
    const month = Number(monthSelect.value), first = new Date(year, month, 1).getDay();
    const total = new Date(year, month + 1, 0).getDate();
    for (let index = 0; index < Math.ceil((first + total) / 7) * 7; index++) {
      const day = index - first + 1, valid = day >= 1 && day <= total;
      const cell = document.createElement(valid ? 'button' : 'span');
      cell.className = 'big-calendar__cell' + (valid ? '' : ' big-calendar__cell--blank');
      if (valid) {
        cell.type = 'button'; cell.dataset.day = day; cell.append(document.createTextNode(day));
        const sessions = dayRows(day);
        if (sessions.length) {
          const classes = document.createElement('span'); classes.className = 'trainer-calendar-classes';
          sessions.slice(0, 2).forEach(row => {
            const name = row.tbl_classes?.classesname || 'Class';
            const item = document.createElement('span'); item.className = `trainer-calendar-class tag--${classKey(name)}`;
            item.textContent = `${timeLabel(row.time)} ${name}`;
            classes.appendChild(item);
          });
          if (sessions.length > 2) {
            const more = document.createElement('span'); more.className = 'trainer-calendar-more';
            more.textContent = `+${sessions.length - 2} more`; classes.appendChild(more);
          }
          cell.appendChild(classes);
        }
        if (dateKey(day) === `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`) cell.classList.add('is-today');
        cell.setAttribute('aria-label', `${months[month]} ${day}, ${year}, ${sessions.length} classes${sessions.length ? ': ' + sessions.map(row => `${timeLabel(row.time)} ${row.tbl_classes?.classesname || 'Class'}`).join(', ') : ''}`);
        cell.addEventListener('click', () => showDay(day));
      }
      grid.appendChild(cell);
    }
    if (selectedDay && selectedDay <= total) showDay(selectedDay);
    else if (month === now.getMonth()) showDay(now.getDate());
    else { selectedDay = null; title.textContent = 'Schedule'; count.textContent = ''; message('Select a date to see your classes.'); }
  }
  async function loadMonth() {
    if (!db || !trainerId) { rows = []; render(); return; }
    const start = `${year}-${pad(Number(monthSelect.value) + 1)}-01`;
    const end = `${year}-${pad(Number(monthSelect.value) + 1)}-${pad(new Date(year, Number(monthSelect.value) + 1, 0).getDate())}`;
    const result = await db.from('tbl_schedule')
      .select('scheduleid,scheduledate,time,slotsfilled,duration_minutes,tbl_classes(classesname,difficulties,capacity)')
      .eq('trainerid', trainerId).gte('scheduledate', start).lte('scheduledate', end).order('time');
    if (result.error) throw result.error;
    rows = result.data || []; render();
    const legend = $('legend-tags'); legend.replaceChildren();
    [...new Set([...assigned, ...rows.map(row => row.tbl_classes?.classesname)].filter(Boolean))].forEach(name => {
      const tag = document.createElement('span'); tag.className = `tag tag--${classKey(name)}`;
      tag.textContent = name; legend.appendChild(tag);
    });
  }
  async function init() {
    months.forEach((name, index) => {
      const option = document.createElement('option'); option.value = index; option.textContent = name;
      monthSelect.appendChild(option);
    });
    monthSelect.value = now.getMonth(); render(); message('Loading your schedule…');
    monthSelect.addEventListener('change', () => { selectedDay = null; loadMonth().catch(error => message(error.message)); });
    try {
      const auth = await window.GTG_AUTH_READY;
      if (!auth || auth.role !== 'trainer') throw new Error('Trainer sign-in required.');
      db = auth.client;
      const user = await db.auth.getUser();
      if (user.error) throw user.error;
      const account = await db.from('tbl_user').select('userid').eq('authid', user.data.user.id).maybeSingle();
      if (account.error) throw account.error;
      const employee = await db.from('tbl_employee').select('employeeid').eq('userid', account.data.userid).maybeSingle();
      if (employee.error) throw employee.error;
      if (!employee.data) { message('Your trainer profile is not linked. Ask an owner or admin to link it in Trainer Management.'); return; }
      const trainer = await db.from('tbl_trainer').select('trainerid,specialty,specialties').eq('employeeid', employee.data.employeeid).maybeSingle();
      if (trainer.error) throw trainer.error;
      if (!trainer.data) { message('Your trainer profile is not linked. Ask an owner or admin to link it in Trainer Management.'); return; }
      trainerId = trainer.data.trainerid;
      assigned = Array.isArray(trainer.data.specialties) && trainer.data.specialties.length
        ? trainer.data.specialties : [trainer.data.specialty].filter(Boolean);
      await loadMonth();
      window.addEventListener('focus', () => loadMonth().catch(error => message(error.message)));
      document.addEventListener('visibilitychange', () => { if (!document.hidden) loadMonth().catch(error => message(error.message)); });
    } catch (error) { message(error.message || 'Could not load your schedule.'); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
