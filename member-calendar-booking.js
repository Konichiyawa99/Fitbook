(function () {
  'use strict';
  const P = window.GTG_PAYMENTS;
  const panel = document.querySelector('.schedule-card__body');
  const month = document.getElementById('month-select');
  const year = document.getElementById('calendar-year');
  let request = 0;
  function dateOf(cell) {
    return [year.textContent, String(+month.value + 1).padStart(2,'0'), cell.textContent.padStart(2,'0')].join('-');
  }
  function node(tag, css, text) {
    const element = document.createElement(tag);
    element.className = css;
    element.textContent = text;
    return element;
  }
  function markDays() {
    const dates = new Set(P.list().filter(p => p.status !== 'rejected').flatMap(p =>
      p.enrollment ? Object.keys(p.enrollment.booked) : [p.day]));
    document.querySelectorAll('button.big-calendar__cell').forEach(cell => cell.classList.toggle('has-booking',dates.has(dateOf(cell))));
  }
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
          const started = Date.parse(day + 'T' + slot.starts + '+08:00') <= Date.now();
          const full = slot.filled >= slot.capacity;
          const button = node('button','cls-card__book',started ? 'Class started' : full ? 'Full' : 'Book Class');
          button.disabled = started || full;
          button.onclick = () => GTGCheckout.open({
            purchase: {kind:'calendar',classId:slot.class_id,scheduleId:slot.schedule_id,day:day,starts:slot.starts},
            total:Number(slot.price), what:slot.class_name + ' on ' + day + ' at ' + time,
            lines:[{label:slot.class_name + ' · ' + day + ' · ' + time, amount:slot.price}],
            onConfirm: () => refresh().catch(showError)
          });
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
