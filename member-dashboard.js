(function () {
  'use strict';

  function $(id) { return document.getElementById(id); }
  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function fail(error) {
    console.error('Could not load member dashboard data:', error);
    var message = $('dashboard-data-error');
    message.textContent = error.message || 'Could not load your dashboard data from Supabase.';
    message.hidden = false;
  }
  function localDate(date) {
    return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' +
      String(date.getDate()).padStart(2, '0');
  }
  function money(amount) {
    return '\u20B1' + Number(amount || 0).toLocaleString('en-PH', { minimumFractionDigits: 2 });
  }
  function dateLabel(value) {
    var date = new Date(value);
    return isNaN(date.getTime()) ? '' : date.toLocaleDateString('en-PH', {
      year: 'numeric', month: 'short', day: 'numeric'
    });
  }
  function unique(values) {
    return values.filter(function (value, index) { return value && values.indexOf(value) === index; });
  }
  function relationMap(rows, idField, valueField) {
    var map = {};
    rows.forEach(function (row) { map[row[idField]] = row[valueField]; });
    return map;
  }

  function renderProfile(account, member, authUser) {
    var metadata = authUser && authUser.user_metadata || {};
    var registeredName = String(account.username || '').trim().split(/\s+/);
    var first = member && String(member.firstname || '').trim() ||
      String(metadata.first_name || '').trim() || registeredName[0] || '';
    var last = member && String(member.lastname || '').trim() ||
      String(metadata.last_name || '').trim() || registeredName.slice(1).join(' ');
    var fullName = [first, last].filter(Boolean).join(' ');
    if (!fullName) fullName = account.username || account.email || '';
    var greetingName = first || registeredName[0] || '';
    var hour = new Date().getHours();
    var greeting = hour < 12 ? 'Good morning' : (hour < 18 ? 'Good afternoon' : 'Good evening');

    $('member-greeting').textContent = greetingName ? greeting + ', ' + greetingName + '!' : 'Welcome!';
    document.querySelectorAll('[data-member-name]').forEach(function (node) {
      node.textContent = fullName || 'Name not provided';
    });
    $('member-age').textContent = member && member.age != null ? member.age + ' years old' : 'Age not provided';
    $('member-gender').textContent = member && member.sex || 'Not provided';
    $('member-height').textContent = member && member.height_feet != null
      ? member.height_feet + "'" + (member.height_inches || 0) : 'Not provided';
    $('member-weight').textContent = member && member.weight_kg != null ? member.weight_kg + ' kg' : 'Not provided';

    var photo = member && member.profile_image_url;
    document.querySelectorAll('[data-member-avatar]').forEach(function (image) {
      if (!photo) {
        image.hidden = true;
        return;
      }
      image.src = photo;
      image.alt = fullName ? 'Profile photo of ' + fullName : 'Member profile photo';
      image.hidden = false;
      image.onerror = function () { image.hidden = true; };
    });
  }

  async function loadPayments(client, memberId) {
    var result = await client.from('tbl_payment')
      .select('paymentid,paymentstatus,paymentmethod,referenceno,amountpaid,paymentdate,item_name,bookingid,subscriptionplanid')
      .eq('memberid', memberId)
      .order('paymentdate', { ascending: false });
    if (result.error) throw result.error;
    var payments = result.data || [];

    var bookingIds = unique(payments.map(function (payment) { return payment.bookingid; }));
    var bookings = [];
    if (bookingIds.length) {
      var bookingResult = await client.from('tbl_booking')
        .select('bookingid,scheduleid')
        .in('bookingid', bookingIds);
      if (bookingResult.error) throw bookingResult.error;
      bookings = bookingResult.data || [];
    }

    var scheduleIds = unique(bookings.map(function (booking) { return booking.scheduleid; }));
    var schedules = [];
    if (scheduleIds.length) {
      var scheduleResult = await client.from('tbl_schedule')
        .select('scheduleid,classesid')
        .in('scheduleid', scheduleIds);
      if (scheduleResult.error) throw scheduleResult.error;
      schedules = scheduleResult.data || [];
    }

    var classIds = unique(schedules.map(function (schedule) { return schedule.classesid; }));
    var classes = [];
    if (classIds.length) {
      var classResult = await client.from('tbl_classes')
        .select('classesid,classesname,classcategoryid')
        .in('classesid', classIds);
      if (classResult.error) throw classResult.error;
      classes = classResult.data || [];
    }

    var categoryIds = unique(classes.map(function (item) { return item.classcategoryid; }));
    var categories = [];
    if (categoryIds.length) {
      var categoryResult = await client.from('tbl_classcategory')
        .select('classcategoryid,categoryname')
        .in('classcategoryid', categoryIds);
      if (categoryResult.error) throw categoryResult.error;
      categories = categoryResult.data || [];
    }

    var planIds = unique(payments.map(function (payment) { return payment.subscriptionplanid; }));
    var plans = [];
    if (planIds.length) {
      var planResult = await client.from('tbl_subscriptionplan')
        .select('subscriptionplanid,planname')
        .in('subscriptionplanid', planIds);
      if (planResult.error) throw planResult.error;
      plans = planResult.data || [];
    }

    var bookingById = relationMap(bookings, 'bookingid', 'scheduleid');
    var scheduleById = relationMap(schedules, 'scheduleid', 'classesid');
    var categoryById = relationMap(categories, 'classcategoryid', 'categoryname');
    var planById = relationMap(plans, 'subscriptionplanid', 'planname');
    var classById = {};
    classes.forEach(function (item) {
      classById[item.classesid] = item.classesname || categoryById[item.classcategoryid] || '';
    });

    return payments.map(function (payment) {
      var scheduleId = bookingById[payment.bookingid];
      var classId = scheduleById[scheduleId];
      return {
        id: payment.paymentid,
        status: String(payment.paymentstatus || '').toLowerCase(),
        method: payment.paymentmethod,
        reference: payment.referenceno,
        amount: payment.amountpaid,
        date: payment.paymentdate,
        className: payment.item_name || classById[classId] || planById[payment.subscriptionplanid] || ('Payment #' + payment.paymentid)
      };
    });
  }

  function renderPaymentHistory(payments) {
    var select = $('subscribed-classes');
    var list = $('payment-list');
    var count = $('payment-count');
    var summary = $('payment-summary');
    var month = $('history-month');
    var year = $('history-year');
    var verified = payments.filter(function (payment) {
      return payment.status === 'verified' && payment.className;
    });
    var names = unique(verified.map(function (payment) { return payment.className; }));
    var previous = select.value;
    select.textContent = '';
    month.textContent = '';
    month.appendChild(el('option', '', 'All months')).value = '';
    for (var monthIndex = 0; monthIndex < 12; monthIndex++) {
      var monthOption = el('option', '', new Date(2000, monthIndex, 1).toLocaleString('en-PH', { month: 'long' }));
      monthOption.value = String(monthIndex);
      month.appendChild(monthOption);
    }

    if (!names.length) {
      select.appendChild(el('option', '', 'No enrolled classes yet'));
      select.disabled = true;
    } else {
      select.disabled = false;
      names.forEach(function (name) {
        var option = el('option', '', name);
        option.value = name;
        select.appendChild(option);
      });
      if (names.indexOf(previous) !== -1) select.value = previous;
    }

    var years = unique(verified.map(function (payment) {
      var date = new Date(payment.date);
      return isNaN(date.getTime()) ? '' : String(date.getFullYear());
    })).sort(function (a, b) { return Number(b) - Number(a); });
    year.textContent = '';
    year.appendChild(el('option', '', 'All years')).value = '';
    years.forEach(function (value) {
      var option = el('option', '', value);
      option.value = value;
      year.appendChild(option);
    });

    function render() {
      var selectedName = select.value;
      var selectedMonth = month.value;
      var selectedYear = year.value;
      var visible = verified.filter(function (payment) {
        var date = new Date(payment.date);
        return payment.className === selectedName &&
          (selectedMonth === '' || date.getMonth() === Number(selectedMonth)) &&
          (selectedYear === '' || date.getFullYear() === Number(selectedYear));
      });
      list.textContent = '';
      count.textContent = visible.length;
      var total = visible.reduce(function (sum, payment) { return sum + Number(payment.amount || 0); }, 0);
      summary.textContent = visible.length ? 'Verified total: ' + money(total) : '';

      if (!visible.length) {
        list.appendChild(el('li', 'payment-empty', verified.length
          ? 'No payments for this class and filter.'
          : 'No verified payments yet.'));
        return;
      }

      visible.forEach(function (payment) {
        var item = el('li', 'payment-item');
        var info = el('div', 'payment-item__info');
        info.appendChild(el('p', 'payment-item__class', payment.className));
        var meta = [dateLabel(payment.date)];
        if (payment.reference) meta.push('Ref ' + payment.reference);
        info.appendChild(el('p', 'payment-item__meta', meta.filter(Boolean).join(' · ')));
        var channel = el('p', 'payment-item__channel');
        channel.appendChild(el('span', '', 'Payment channel'));
        channel.appendChild(el('strong', '', payment.method || '—'));
        info.appendChild(channel);
        var side = el('div', 'payment-item__side');
        side.appendChild(el('p', 'payment-item__amount', money(payment.amount)));
        side.appendChild(el('span', 'status-pill status-pill--verified', 'Verified'));
        item.appendChild(info);
        item.appendChild(side);
        list.appendChild(item);
      });
    }

    select.onchange = render;
    month.onchange = render;
    year.onchange = render;
    render();
  }

  async function loadAttendance(client, memberId) {
    var result = await client.from('tbl_memberattendance')
      .select('memberattendanceid,timein,timeout,scheduleid')
      .eq('memberid', memberId)
      .order('timein', { ascending: false });
    if (result.error) throw result.error;
    var entries = result.data || [];

    function markDays() {
      var month = Number($('dash-month-select').value);
      var year = Number($('dash-calendar-year').textContent);
      var days = {};
      entries.forEach(function (entry) {
        var date = new Date(entry.timein);
        if (!isNaN(date.getTime()) && date.getFullYear() === year && date.getMonth() === month) {
          days[date.getDate()] = true;
        }
      });
      document.querySelectorAll('#dash-big-calendar button.big-calendar__cell').forEach(function (cell) {
        cell.classList.toggle('is-attended', !!days[Number(cell.textContent)]);
      });
    }

    $('dash-month-select').addEventListener('change', markDays);
    markDays();
  }
  
    async function loadOngoingClasses(client) {
    var today = localDate(new Date());
    var result = await client.from('tbl_schedule')
      .select('scheduleid,classesid,time,duration_minutes')
      .eq('scheduledate', today)
      .order('time', { ascending: true });
    if (result.error) throw result.error;
    var schedules = result.data || [];
    var classIds = unique(schedules.map(function (schedule) { return schedule.classesid; }));
    var classes = [];
    if (classIds.length) {
      var classResult = await client.from('tbl_classes')
        .select('classesid,classesname,classcategoryid')
        .in('classesid', classIds);
      if (classResult.error) throw classResult.error;
      classes = classResult.data || [];
    }
    var categoryIds = unique(classes.map(function (item) { return item.classcategoryid; }));
    var categories = [];
    if (categoryIds.length) {
      var categoryResult = await client.from('tbl_classcategory')
        .select('classcategoryid,categoryname')
        .in('classcategoryid', categoryIds);
      if (categoryResult.error) throw categoryResult.error;
      categories = categoryResult.data || [];
    }
    var categoryById = relationMap(categories, 'classcategoryid', 'categoryname');
    var nameById = {};
    classes.forEach(function (item) {
      nameById[item.classesid] = item.classesname || categoryById[item.classcategoryid] || '';
    });

    function timeLabel(minutes) {
      minutes = minutes % 1440;
      var hour = Math.floor(minutes / 60);
      var minute = minutes % 60;
      return (hour % 12 || 12) + ':' + String(minute).padStart(2, '0') + ' ' + (hour < 12 ? 'AM' : 'PM');
    }

    // Today's Classes list (every class on today's schedule, in time order)
        // Today's Classes list (uses the markup styled in schedule.css)
    function renderToday(nowMinutes) {
      var list = document.querySelector('[data-today-classes]');
      if (!list) return;
      list.textContent = '';

      var rows = schedules.map(function (schedule) {
        var parts = String(schedule.time || '').split(':');
        return {
          name: nameById[schedule.classesid],
          start: Number(parts[0]) * 60 + Number(parts[1]),
          duration: Number(schedule.duration_minutes) || 0
        };
      }).filter(function (row) { return row.name && !isNaN(row.start); });

      if (!rows.length) {
        list.appendChild(el('li', 'sched-today__empty', 'No classes scheduled today.'));
        return;
      }

      rows.forEach(function (row) {
        var end = row.start + row.duration;
        var isNow = nowMinutes >= row.start && nowMinutes < end;
        var isDone = nowMinutes >= end;

        var item = el('li', 'sched-today__item' + (isNow ? ' is-now' : '') + (isDone ? ' is-done' : ''));
        item.appendChild(el('span', 'sched-today__time', timeLabel(row.start)));

        var main = el('div', 'sched-today__main');
        main.appendChild(el('strong', '', row.name));
        main.appendChild(el('span', 'sched-today__meta', timeLabel(row.start) + ' \u2013 ' + timeLabel(end)));
        item.appendChild(main);

        item.appendChild(el('span', 'sched-today__status', isNow ? 'Now' : (isDone ? 'Done' : 'Upcoming')));
        list.appendChild(item);
      });
    }

    function render() {
      var now = new Date();
      var nowMinutes = now.getHours() * 60 + now.getMinutes();
      var live = [];
      var next = null;
      schedules.forEach(function (schedule) {
        var parts = String(schedule.time || '').split(':');
        var start = Number(parts[0]) * 60 + Number(parts[1]);
        var item = {
          name: nameById[schedule.classesid],
          start: start,
          duration: Number(schedule.duration_minutes)
        };
        if (item.name && nowMinutes >= start && nowMinutes < start + item.duration) live.push(item);
        else if (item.name && start > nowMinutes && (!next || start < next.start)) next = item;
      });

      var slot = document.querySelector('[data-ongoing="view"]');
      slot.textContent = '';
      slot.classList.add('ongoing');
      if (live.length) {
        var pills = el('div', 'ongoing__pills');
        live.forEach(function (item) { pills.appendChild(el('span', 'class-pill', item.name.toUpperCase())); });
        slot.appendChild(pills);
        var end = Math.min.apply(null, live.map(function (item) { return item.start + item.duration; }));
        slot.appendChild(el('p', 'ongoing__note', 'Until ' + timeLabel(end)));
      } else {
        slot.appendChild(el('p', 'ongoing__empty', 'No class right now'));
        if (next) slot.appendChild(el('p', 'ongoing__note', 'Next: ' + next.name + ' at ' + timeLabel(next.start)));
      }

      renderToday(nowMinutes);
    }

    render();
    setInterval(render, 60000);
  }

  document.addEventListener('DOMContentLoaded', async function () {
    try {
      var client = await window.GTG_SUPABASE_READY;
      var authResult = await client.auth.getUser();
      if (authResult.error && authResult.error.name !== 'AuthSessionMissingError') throw authResult.error;
      if (!authResult.data.user) throw new Error('Please sign in to view your member dashboard.');

      var accountResult = await client.from('tbl_user')
        .select('userid,username,email')
        .eq('authid', authResult.data.user.id)
        .maybeSingle();
      if (accountResult.error) throw accountResult.error;
      if (!accountResult.data) throw new Error('Your database account profile was not found.');

      var memberResult = await client.from('tbl_member')
        .select('memberid,firstname,lastname,age,sex,height_feet,height_inches,weight_kg,profile_image_url')
        .eq('userid', accountResult.data.userid)
        .maybeSingle();
      if (memberResult.error) throw memberResult.error;
      renderProfile(accountResult.data, memberResult.data, authResult.data.user);

      if (!memberResult.data) {
        throw new Error('Your member profile is not set up in the database yet.');
      }

      await Promise.all([
        loadPayments(client, memberResult.data.memberid).then(renderPaymentHistory),
        loadAttendance(client, memberResult.data.memberid),
        loadOngoingClasses(client)
      ]);
    } catch (error) {
      fail(error);
    }
  });
})();
