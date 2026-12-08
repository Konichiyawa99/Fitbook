/* Shared owner/admin calendar. Classes are saved as bookable tbl_schedule rows. Nothing is saved in browser storage. */
(function () {
  'use strict';

  const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  const now = new Date(), year = now.getFullYear();
  const $ = id => document.getElementById(id);
  const monthSelect = $('month-select'), grid = document.querySelector('.big-calendar');
  const classSelect = $('class-select'), trainerSelect = $('trainer');
  const form = $('event-form'), list = $('event-list'), saveButton = $('save-event');
  let db, classes = [], trainers = [];
  let selectedDate = '', selectedCell = null, loaded = false;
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
  function resetForm() {
    classSelect.value = ''; trainerSelect.value = ''; $('repeat').value = '0';
    $('start-time').value = ''; $('end-time').value = '';
    list.replaceChildren();
  }
  function selectDate(cell, day) {
    if (selectedCell) selectedCell.classList.remove('is-selected');
    selectedCell = cell; cell.classList.add('is-selected');
    selectedDate = iso(day);
    $('schedule-title').textContent = `${months[+monthSelect.value]} ${day}, ${year}`;
    $('empty-message').style.display = 'none'; form.style.display = 'block';
    resetForm();
    $('repeat').options[1].textContent = 'Every ' + new Date(selectedDate + 'T00:00').toLocaleDateString('en-US', { weekday: 'long' });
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
  async function loadMonth() {
    if (!db) return;
    loaded = true;
    await loadSlots();
  }
  // Dates to schedule: the chosen day, or every day / week for the next 12 weeks.
  function repeatDates(step) {
    const dates = [selectedDate], d = new Date(selectedDate + 'T00:00');
    for (let n = step; step && n < 84; n += step) {
      const x = new Date(d); x.setDate(d.getDate() + n);
      dates.push([x.getFullYear(), x.getMonth() + 1, x.getDate()].map(v => String(v).padStart(2, '0')).join('-'));
    }
    return dates;
  }
  async function save() {
    if (!db || !loaded) { window.alert('Calendar data is not ready yet.'); return; }
    if (!selectedDate) { window.alert('Select a date first.'); return; }
    const start = $('start-time').value, end = $('end-time').value;
    const classesid = Number(classSelect.value), trainerid = Number(trainerSelect.value);
    if (!classesid || !trainerid) { window.alert(!classesid ? 'Select a class.' : 'Select a trainer.'); return; }
    if (!start || !end || end <= start) { window.alert('Choose a start and end time on the same day.'); return; }
    const minutes = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
    const dates = repeatDates(Number($('repeat').value));
    saveButton.disabled = true;
    try {
      const found = await db.from('tbl_schedule').select('scheduledate,time')
        .eq('classesid', classesid).in('scheduledate', dates);
      if (found.error) throw found.error;
      const taken = new Set(found.data.filter(s => time(s.time) === start).map(s => s.scheduledate));
      const rows = dates.filter(d => !taken.has(d)).map(scheduledate => ({ classesid, trainerid, scheduledate,
        time: start, duration_minutes: minutes(end) - minutes(start), from_timetable: false }));
      if (!rows.length) throw new Error('That class is already scheduled at this time.');
      const result = await db.from('tbl_schedule').insert(rows);
      if (result.error) throw result.error;
      resetForm();
      list.textContent = rows.length === 1 ? 'Class saved.' : rows.length + ' classes saved.';
      await loadSlots();
    } catch (error) { window.alert('Could not save class: ' + error.message); }
    finally { saveButton.disabled = false; }
  }
  async function init() {
    $('calendar-year').textContent = year;
    months.forEach((name, i) => option(monthSelect, i, name));
    monthSelect.value = now.getMonth();
    monthSelect.addEventListener('change', () => { renderCalendar(); loadMonth().catch(e => status(e.message)); });
    saveButton.addEventListener('click', save);
    renderCalendar();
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
