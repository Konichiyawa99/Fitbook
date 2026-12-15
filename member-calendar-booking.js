(function () {
  'use strict';
  const P = window.GTG_PAYMENTS;
  const panel = document.querySelector('.schedule-card__body');
  const month = document.getElementById('month-select');
  const year = document.getElementById('calendar-year');

  const MULTI_PAY_READY = true;

  const picked = new Map();          // scheduleId -> chosen class
  let trayMsg = '';
  let request = 0;

  // the "Selected classes" panel lives under the day's cards and survives date changes
  const tray = document.createElement('section');
  tray.className = 'sel-tray';
  panel.after(tray);

  function dateOf(cell) {
    return [year.textContent, String(+month.value + 1).padStart(2,'0'), cell.textContent.padStart(2,'0')].join('-');
  }
  // today in Manila (YYYY-MM-DD): members can only book from the NEXT day on, never the same day
  function manilaToday() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date()); }
  function node(tag, css, text) {
    const element = document.createElement(tag);
    element.className = css;
    element.textContent = text;
    return element;
  }
  function markDays() {
    const dates = new Set(P.list().filter(p => p.status !== 'rejected').flatMap(p =>
      p.enrollment ? Object.keys(p.enrollment.booked) : [p.day]));
    const pickedDays = new Set([...picked.values()].map(i => i.day));
    document.querySelectorAll('button.big-calendar__cell').forEach(cell => {
      const d = dateOf(cell);
      cell.classList.toggle('has-booking', dates.has(d));
      cell.classList.toggle('has-pick', pickedDays.has(d));
    });
  }

  /* ---------- selecting classes ---------- */
  function toggle(item) {
    trayMsg = '';
    if (picked.has(item.scheduleId)) {
      picked.delete(item.scheduleId);
    } else {
      const clash = [...picked.values()].find(p => p.day === item.day && p.starts === item.starts);
      if (clash) {
        trayMsg = 'You already picked ' + clash.className + ' at ' + clash.time + ' on that day.';
        drawTray();
        return false;
      }
      picked.set(item.scheduleId, item);
    }
    drawTray();
    return picked.has(item.scheduleId);
  }

  // Edit: jump the calendar to that item's date so the member can change the pick
  function goTo(day) {
    const parts = day.split('-').map(Number);
    if (+month.value !== parts[1] - 1) {
      month.value = String(parts[1] - 1);
      month.dispatchEvent(new Event('change'));
    }
    const cell = [...document.querySelectorAll('button.big-calendar__cell')].find(c => +c.textContent === parts[2]);
    if (cell) cell.click();
  }

  function drawTray() {
    markDays();
    tray.replaceChildren();
    if (!picked.size) return;
    const items = [...picked.values()].sort((a, b) => (a.day + a.starts).localeCompare(b.day + b.starts));
    const total = items.reduce((sum, i) => sum + i.price, 0);

    tray.append(node('h3', 'sel-tray__title', 'Selected classes (' + items.length + ')'));
    const list = node('ul', 'sel-tray__list', '');
    items.forEach(i => {
      const li = node('li', 'sel-tray__item', '');
      li.append(node('span', 'sel-tray__what', i.className + ' \u00B7 ' + i.day + ' \u00B7 ' + i.time),
        node('strong', 'sel-tray__price', GTGCheckout.peso(i.price)));
      const edit = node('button', 'sel-tray__link', 'Edit');
      edit.type = 'button';
      edit.onclick = () => goTo(i.day);
      const del = node('button', 'sel-tray__link sel-tray__link--del', 'Remove');
      del.type = 'button';
      del.onclick = () => { picked.delete(i.scheduleId); trayMsg = ''; drawTray(); render(); };
      li.append(edit, del);
      list.append(li);
    });
    tray.append(list, node('p', 'sel-tray__total', 'Total: ' + GTGCheckout.peso(total)));
    if (trayMsg) tray.append(node('p', 'sel-tray__msg', trayMsg));

    const actions = node('div', 'sel-tray__actions', '');
    const cancel = node('button', 'sel-tray__cancel', 'Cancel');
    cancel.type = 'button';
    cancel.onclick = () => { picked.clear(); trayMsg = ''; drawTray(); render(); };
    const pay = node('button', 'btn btn-navy', 'Pay');
    pay.type = 'button';
    pay.onclick = proceed;
    actions.append(cancel, pay);
    tray.append(actions);
  }

  function proceed() {
    const items = [...picked.values()];
    if (!items.length) return;
    if (items.length > 1 && !MULTI_PAY_READY) {
      trayMsg = 'Paying for several classes at once is not switched on yet. Remove down to one class to pay now.';
      drawTray();
      return;
    }
    const one = items.length === 1;
    const slotOf = i => ({ classId: i.classId, scheduleId: i.scheduleId, day: i.day, starts: i.starts });
    GTGCheckout.open({
      purchase: one ? Object.assign({ kind: 'calendar' }, slotOf(items[0]))
                    : { kind: 'calendar_multi', items: items.map(slotOf) },
      total: items.reduce((sum, i) => sum + i.price, 0),
      what: one ? items[0].className + ' on ' + items[0].day + ' at ' + items[0].time : items.length + ' classes',
      lines: items.map(i => ({ label: i.className + ' \u00B7 ' + i.day + ' \u00B7 ' + i.time, amount: i.price })),
      onConfirm: () => { picked.clear(); trayMsg = ''; drawTray(); refresh().catch(showError); }
    });
  }

  /* ---------- the day's class cards ---------- */
  async function render() {
    const version = ++request;
    markDays();
    const selected = document.querySelector('.big-calendar__cell.is-selected');
    if (!selected) { panel.textContent = 'Pick a date to see available classes.'; return; }
    const day = dateOf(selected);
    try {
      const slots = await P.rpc('booking_slots',{p_day: day});
      if (version !== request) return;
      const cards = node('div','day-classes','');
      slots.forEach(slot => {
        const time = P.clockTime(slot.starts);
        const card = node('article','cls-card','');
        const coach = /^to be assigned$/i.test(slot.trainer || '') ? 'To be assigned' : 'Coach ' + String(slot.trainer || '').trim().split(/\s+/)[0];
        const pct = slot.capacity ? Math.min(100, Math.round(slot.filled / slot.capacity * 100)) : 0;
        const bar = node('span','cls-card__bar',''), fill = node('span','cls-card__bar-fill','');
        fill.style.width = pct + '%'; bar.append(fill);
        const slotsRow = node('div','cls-card__slots','');
        slotsRow.append(node('span','cls-card__meta',slot.filled + '/' + slot.capacity + ' slots filled'), bar);
        card.append(node('h3','cls-card__title',time + ' – ' + slot.class_name),
          node('p','cls-card__meta','Trainer: ' + coach),
          node('p','cls-card__meta','Difficulty: ' + slot.difficulty),
          window.GTG_CLASS_IMAGES ? window.GTG_CLASS_IMAGES.element(slot.class_key || slot.class_name, slot.class_name) : document.createComment(''),
          slotsRow);
        const mine = slot.schedule_id && P.list().find(p => p.scheduleId === slot.schedule_id && p.status !== 'rejected');
        if (mine) {
          const link = node('a','cls-card__status cls-card__status--' + mine.status,P.LABEL[mine.status]);
          link.href = 'payments.html?pay=' + encodeURIComponent(mine.id);
          card.append(link);
        } else {
          const today = manilaToday();
          const past = day < today, sameDay = day === today;
          const full = slot.filled >= slot.capacity;
          const isPicked = picked.has(slot.schedule_id);
          const button = node('button','cls-card__book' + (isPicked ? ' is-picked' : ''),
            past ? 'Class ended' : sameDay ? 'Same-day booking closed' : full ? 'Full' : isPicked ? 'Selected \u2713' : 'Select');
          button.type = 'button';
          button.disabled = past || sameDay || full;
          button.setAttribute('aria-pressed', String(isPicked));
          if (sameDay) button.title = 'Classes can be booked starting the next day.';
          const item = { scheduleId: slot.schedule_id, classId: slot.class_id, className: slot.class_name,
            day: day, starts: slot.starts, time: time, price: Number(slot.price) };
          button.onclick = () => {
            const on = toggle(item);
            button.textContent = on ? 'Selected \u2713' : 'Select';
            button.classList.toggle('is-picked', on);
            button.setAttribute('aria-pressed', String(on));
          };
          card.append(button);
        }
        cards.append(card);
      });
      if (!slots.length) cards.textContent = 'No classes scheduled for this date.';
      panel.replaceChildren(cards);
    } catch (err) { if (version === request) showError(err); }
  }
  function showError(err) { panel.textContent = err.message || 'Could not load bookings.'; }
  async function refresh() { await P.refresh(false); await render(); }
  document.addEventListener('date-selected',render);
  document.addEventListener('date-cleared',render);
  P.watch(refresh,showError);
})();