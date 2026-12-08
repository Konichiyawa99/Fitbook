/* Shared owner/admin calendar. Class events use bookable tbl_schedule rows;
   other events use staff_calendar_event. Nothing is saved in browser storage. */
(function () {
  'use strict';

  const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  const now = new Date(), year = now.getFullYear();
  const $ = id => document.getElementById(id);
  const monthSelect = $('month-select'), grid = document.querySelector('.big-calendar');
  const typeSelect = $('event-type'), classSelect = $('class-select'), trainerSelect = $('trainer');
  const form = $('event-form'), list = $('event-list'), saveButton = $('save-event');
  let db, classes = [], trainers = [], schedules = [], otherEvents = [];
  let selectedDate = '', selectedCell = null, editing = null, loaded = false;
  let slotVersion = 0;

  function iso(day) { return year + '-' + String(+monthSelect.value + 1).padStart(2, '0') + '-' + String(day).padStart(2, '0'); }
  function time(value) { return String(value || '').slice(0, 5); }
  function label(value) {
    const [h, m] = time(value).split(':').map(Number);
    return (h % 12 || 12) + ':' + String(m).padStart(2, '0') + (h < 12 ? ' AM' : ' PM');
  }
  function option(select, value, title) {
    const item = document.createElement('option');
    item.value = value; item.textContent = title; select.appendChild(item);
  }
  function status(message) {
    list.replaceChildren();
    const p = document.createElement('p'); p.textContent = message; list.appendChild(p);
  }
  function fields() {
    const kind = typeSelect.value;
    $('class-field').style.display = kind === 'Class' ? '' : 'none';
    if ($('event-title-field')) $('event-title-field').style.display = kind === 'Class' ? 'none' : '';
    if ($('description-field')) $('description-field').style.display = kind === 'Class' ? 'none' : '';
    trainerSelect.previousElementSibling.style.display = kind === 'Holiday' || kind === 'Maintenance' ? 'none' : '';
    trainerSelect.style.display = kind === 'Holiday' || kind === 'Maintenance' ? 'none' : '';
    saveButton.textContent = editing ? 'Save Changes' : 'Save Event';
  }
  function resetForm() {
    editing = null;
    typeSelect.disabled = false;
    typeSelect.value = 'Class';
    classSelect.value = ''; trainerSelect.value = '';
    if ($('event-title')) $('event-title').value = '';
    if ($('event-description')) $('event-description').value = '';
    $('start-time').value = ''; $('end-time').value = '';
    fields();
  }
  function selectDate(cell, day) {
    if (selectedCell) selectedCell.classList.remove('is-selected');
    selectedCell = cell; cell.classList.add('is-selected');
    selectedDate = iso(day);
    $('schedule-title').textContent = `${months[+monthSelect.value]} ${day}, ${year}`;
    $('empty-message').style.display = 'none'; form.style.display = 'block';
    resetForm(); renderEvents();
    loadSlots();
  }
  async function loadSlots() {
    let host = $('day-classes');
    if (!host) {
      host = document.createElement('div'); host.id = 'day-classes'; host.className = 'day-classes';
      form.insertAdjacentElement('afterend', host);
    }
    host.replaceChildren();
    if (!db || !selectedDate) return;
    const date = selectedDate, version = ++slotVersion;
    const result = await db.rpc('booking_slots', { p_day: date });
    if (version !== slotVersion || date !== selectedDate) return;
    if (result.error) { const p = document.createElement('p'); p.className = 'day-classes__empty'; p.textContent = result.error.message; host.appendChild(p); return; }
    if (!result.data.length) { const p = document.createElement('p'); p.className = 'day-classes__empty'; p.textContent = 'No classes available.'; host.appendChild(p); return; }
    result.data.forEach(slot => {
      const card = document.createElement('article'); card.className = 'cls-card';
      const title = document.createElement('h3'); title.className = 'cls-card__title';
      title.textContent = label(slot.starts) + ' – ' + slot.class_name;
      const trainer = document.createElement('p'); trainer.className = 'cls-card__meta';
      trainer.textContent = 'Trainer: ' + slot.trainer;
      const level = document.createElement('p'); level.className = 'cls-card__meta';
      level.textContent = 'Difficulty: ' + slot.difficulty;
      card.append(title, trainer, level);
      if (window.GTG_CLASS_IMAGES) card.appendChild(window.GTG_CLASS_IMAGES.element(slot.class_name, slot.class_name));
      const slots = document.createElement('div'); slots.className = 'cls-card__slots';
      const count = document.createElement('span'); count.className = 'cls-card__meta';
      count.textContent = slot.filled + '/' + slot.capacity + ' slots filled';
      const bar = document.createElement('span'); bar.className = 'cls-card__bar';
      const fill = document.createElement('span'); fill.className = 'cls-card__bar-fill';
      fill.style.width = Math.round(100 * slot.filled / Math.max(slot.capacity, 1)) + '%';
      bar.appendChild(fill); slots.append(count, bar); card.appendChild(slots);
      if (slot.filled >= slot.capacity) {
        const full = document.createElement('span'); full.className = 'cls-card__tag';
        full.textContent = 'Full'; card.appendChild(full);
      }
      host.appendChild(card);
    });
  }
  function renderCalendar() {
    ++slotVersion;
    const slots = $('day-classes');
    if (slots) slots.replaceChildren();
    grid.querySelectorAll('.big-calendar__cell').forEach(cell => cell.remove());
    grid.setAttribute('aria-label', `${months[+monthSelect.value]} ${year}`);
    selectedCell = null; selectedDate = '';
    $('schedule-title').textContent = 'Select a Date';
    $('empty-message').style.display = ''; form.style.display = 'none';
    const month = +monthSelect.value, first = new Date(year, month, 1).getDay();
    const count = new Date(year, month + 1, 0).getDate();
    function cell(day) {
      const el = document.createElement(day ? 'button' : 'span');
      el.className = 'big-calendar__cell' + (day ? '' : ' big-calendar__cell--blank');
      if (day) {
        el.type = 'button'; el.textContent = day;
        if (month === now.getMonth() && day === now.getDate()) el.classList.add('is-today');
        el.addEventListener('click', () => selectDate(el, day));
      }
      grid.appendChild(el);
    }
    for (let n = 0; n < first; n++) cell(0);
    for (let n = 1; n <= count; n++) cell(n);
    for (let n = (first + count) % 7; n && n < 7; n++) cell(0);
    const today = grid.querySelector('.is-today');
    if (today) today.click(); else status('Select a date to view events.');
  }
  function className(id) { return (classes.find(c => c.classesid === id) || {}).classesname || 'Class'; }
  function trainerName(id) {
    const t = trainers.find(row => row.trainerid === id);
    return t ? [t.firstname, t.lastname].filter(Boolean).join(' ') : '';
  }
  function renderEvents() {
    if (!selectedDate) return;
    list.replaceChildren();
    const h = document.createElement('h3'); h.textContent = 'Events for Selected Day'; list.appendChild(h);
    if (!loaded) { status('Loading events…'); return; }
    const items = [
      ...schedules.filter(s => s.scheduledate === selectedDate).map(s => ({ kind: 'Class', row: s, start: s.time })),
      ...otherEvents.filter(e => e.eventdate === selectedDate).map(e => ({ kind: e.event_type, row: e, start: e.starts }))
    ].sort((a, b) => time(a.start).localeCompare(time(b.start)));
    if (!items.length) { const p = document.createElement('p'); p.textContent = 'No events scheduled.'; list.appendChild(p); return; }
    items.forEach(({ kind, row }) => {
      const card = document.createElement('div'); card.className = 'event-card';
      const title = document.createElement('strong');
      title.textContent = kind === 'Class' ? className(row.classesid) : (row.title || kind);
      const timing = document.createElement('p');
      const end = kind === 'Class' ? new Date(`2000-01-01T${time(row.time)}:00`) : null;
      if (end) end.setMinutes(end.getMinutes() + (row.duration_minutes || 60));
      timing.textContent = label(kind === 'Class' ? row.time : row.starts) + ' - ' +
        label(kind === 'Class' ? `${String(end.getHours()).padStart(2,'0')}:${String(end.getMinutes()).padStart(2,'0')}` : row.ends);
      card.append(title, timing);
      const trainer = trainerName(row.trainerid);
      if (trainer) { const p = document.createElement('p'); p.textContent = trainer; card.appendChild(p); }
      if (row.description) { const p = document.createElement('p'); p.textContent = row.description; card.appendChild(p); }
      const edit = document.createElement('button'); edit.type = 'button'; edit.textContent = 'Edit';
      edit.addEventListener('click', () => {
        if (kind === 'Class' && row.slotsfilled > 0) { window.alert('This class has bookings and cannot be moved.'); return; }
        editing = { kind, id: kind === 'Class' ? row.scheduleid : row.eventid };
        typeSelect.value = kind; typeSelect.disabled = true;
        classSelect.value = row.classesid || ''; trainerSelect.value = row.trainerid || '';
        if ($('event-title')) $('event-title').value = row.title || '';
        if ($('event-description')) $('event-description').value = row.description || '';
        $('start-time').value = time(kind === 'Class' ? row.time : row.starts);
        $('end-time').value = kind === 'Class'
          ? `${String(end.getHours()).padStart(2,'0')}:${String(end.getMinutes()).padStart(2,'0')}` : time(row.ends);
        fields(); form.scrollIntoView({ block: 'nearest' });
      });
      card.appendChild(edit); list.appendChild(card);
    });
  }
  async function loadMonth() {
    if (!db) return;
    const first = iso(1), last = iso(new Date(year, +monthSelect.value + 1, 0).getDate());
    loaded = false; renderEvents();
    const [a, b] = await Promise.all([
      db.from('tbl_schedule').select('scheduleid,classesid,trainerid,scheduledate,time,duration_minutes,slotsfilled')
        .gte('scheduledate', first).lte('scheduledate', last),
      db.from('staff_calendar_event').select('eventid,eventdate,event_type,title,description,trainerid,starts,ends')
        .gte('eventdate', first).lte('eventdate', last)
    ]);
    if (a.error) throw a.error;
    if (b.error) throw new Error('Run setups/supabase-staff-calendar.sql in Supabase: ' + b.error.message);
    schedules = a.data || []; otherEvents = b.data || []; loaded = true; renderEvents();
    loadSlots();
  }
  async function save() {
    if (!db || !loaded) { window.alert('Calendar data is not ready. Check the message below the form.'); return; }
    if (!selectedDate) { window.alert('Select a date first.'); return; }
    const kind = typeSelect.value, start = $('start-time').value, end = $('end-time').value;
    const trainerid = trainerSelect.value ? Number(trainerSelect.value) : null;
    if ((kind === 'Class' && !classSelect.value) || ((kind === 'Class' || kind === 'Training') && !trainerid)) {
      window.alert(kind === 'Class' && !classSelect.value ? 'Select a class.' : 'Select a trainer.'); return;
    }
    if (!start || !end || end <= start) { window.alert('Choose a start and end time on the same day.'); return; }
    saveButton.disabled = true;
    try {
      let query;
      if (kind === 'Class') {
        const classesid = Number(classSelect.value);
        if (schedules.some(s => s.scheduledate === selectedDate && s.classesid === classesid && time(s.time) === start &&
            (!editing || s.scheduleid !== editing.id))) throw new Error('That class is already scheduled at this time.');
        const row = { classesid, trainerid, scheduledate: selectedDate, time: start,
          duration_minutes: (Number(end.slice(0,2)) * 60 + Number(end.slice(3))) -
            (Number(start.slice(0,2)) * 60 + Number(start.slice(3))), from_timetable: false };
        query = editing ? db.from('tbl_schedule').update(row).eq('scheduleid', editing.id)
          .or('slotsfilled.is.null,slotsfilled.eq.0')
          : db.from('tbl_schedule').insert(row);
      } else {
        const row = { eventdate: selectedDate, event_type: kind, title: $('event-title')?.value.trim() || '',
          description: $('event-description')?.value.trim() || '', trainerid: kind === 'Training' ? trainerid : null,
          starts: start, ends: end };
        query = editing ? db.from('staff_calendar_event').update(row).eq('eventid', editing.id)
          : db.from('staff_calendar_event').insert(row);
      }
      const result = await query.select().single();
      if (result.error) throw result.error;
      resetForm(); await loadMonth();
    } catch (error) { window.alert('Could not save event: ' + error.message); }
    finally { saveButton.disabled = false; }
  }
  async function init() {
    $('calendar-year').textContent = year;
    months.forEach((name, i) => option(monthSelect, i, name));
    monthSelect.value = now.getMonth();
    typeSelect.addEventListener('change', fields);
    monthSelect.addEventListener('change', () => { renderCalendar(); loadMonth().catch(e => status(e.message)); });
    saveButton.addEventListener('click', save);
    renderCalendar(); fields();
    try {
      const auth = await window.GTG_AUTH_READY;
      if (!auth || !['admin','owner'].includes(auth.role)) throw new Error('Admin or owner sign-in required.');
      db = auth.client;
      const [c, t] = await Promise.all([
        db.from('tbl_classes').select('classesid,classesname,status,tbl_classcategory(class_key)').order('classesname'),
        db.from('vw_trainer_public').select('trainerid,firstname,lastname').order('firstname')
      ]);
      if (c.error) throw c.error;
      if (t.error) throw t.error;
      classes = (c.data || []).filter(row => row.classesname &&
        (row.status || 'active').toLowerCase() === 'active' &&
        row.tbl_classcategory?.class_key !== 'gym');
      trainers = t.data || [];
      classes.forEach(row => option(classSelect, row.classesid, row.classesname));
      trainers.forEach(row => option(trainerSelect, row.trainerid, [row.firstname, row.lastname].filter(Boolean).join(' ')));
      await loadMonth();
      window.addEventListener('focus', () => loadMonth().catch(e => status(e.message)));
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) loadMonth().catch(e => status(e.message));
      });
    } catch (error) { status(error.message || 'Could not load calendar from Supabase.'); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
