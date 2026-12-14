/* GTG Fitness – Performance Analytics (owner only)
   KPI cards and charts drawn without any library.
   Revenue and paid class memberships come from verified payments.
   Each chart also gets a plain-language interpretation that is shown only when printing. */
(async function () {
  'use strict';

  // Fail closed: nothing is built unless the signed-in role is allowed
  await window.GTG_AUTH_READY;
  if (!window.GTGAuth || !GTGAuth.guard({ page: 'Performance Analytics', min: 'owner' })) return;
  document.getElementById('op-skeleton').hidden = true;
  document.getElementById('op-content').hidden = false;

  function $(id) { return document.getElementById(id); }
  var SVG_NS = 'http://www.w3.org/2000/svg';

  var REVENUE = [], MEMBERS = [], NEW_MEMBERS = [], ATTENDANCE = [], MONTH_LABELS = [];
  var WEEKDAY = [], paidClasses = [], averageAttendance = 0;

  /* ---------- helpers ---------- */
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function svgEl(name, attrs) {
    var n = document.createElementNS(SVG_NS, name);
    Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    return n;
  }
  function sum(a) { return a.reduce(function (s, v) { return s + v; }, 0); }
  function avg(a) { return a.length ? sum(a) / a.length : 0; }
  function peso(n) { return '\u20B1' + Number(n).toLocaleString('en-PH', {minimumFractionDigits:2, maximumFractionDigits:2}); }
  function pesoShort(n) { return n >= 1000 ? '\u20B1' + Math.round(n / 1000) + 'k' : '\u20B1' + n; }
  function pct(a, b) { return b ? (a - b) / b * 100 : 0; }
  function pctText(n) { return Math.abs(n).toFixed(1) + '%'; }

  function setDelta(id, text, change) {
    var d = $(id);
    d.textContent = text;
    d.className = 'op-stat__delta' + (change > 0 ? ' is-up' : change < 0 ? ' is-down' : '');
  }
  function signed(n, suffix) { return (n > 0 ? '+' : '') + n + (suffix || ''); }

  /* ---------- charts ---------- */
  function vbars(container, data, format, label) {
    container.innerHTML = '';
    container.setAttribute('aria-label', label);
    var max = Math.max.apply(null, data.map(function (d) { return d[1]; })) || 1;
    data.forEach(function (d) {
      var col = el('div', 'op-vbar');
      col.title = d[0] + ': ' + (format.full ? format.full(d[1]) : d[1]);
      col.appendChild(el('span', 'op-vbar__val', format.short(d[1])));
      var bar = el('div', 'op-vbar__bar');
      bar.style.height = (d[1] / max * 74) + '%';
      col.appendChild(bar);
      col.appendChild(el('span', 'op-vbar__label', d[0]));
      container.appendChild(col);
    });
  }

  function lineChart(container, labels, values, label) {
    container.innerHTML = '';
    container.setAttribute('aria-label', label);
    var W = 600, H = 230, L = 44, R = 16, T = 16, B = 30;
    var min = Math.min.apply(null, values), max = Math.max.apply(null, values);
    var pad = (max - min) * 0.15 || 1;
    min -= pad; max += pad;
    var n = values.length;
    function x(i) { return n === 1 ? (L + W - R) / 2 : L + i * ((W - L - R) / (n - 1)); }
    function y(v) { return T + (1 - (v - min) / (max - min)) * (H - T - B); }

    var svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, 'class': 'op-line', 'aria-hidden': 'true' });

    for (var g = 0; g <= 3; g++) {
      var v = min + (max - min) * g / 3, gy = y(v);
      var gl = svgEl('line', { x1: L, x2: W - R, y1: gy, y2: gy });
      gl.style.stroke = '#eef0f3';
      svg.appendChild(gl);
      var gt = svgEl('text', { x: L - 8, y: gy + 4, 'text-anchor': 'end' });
      gt.textContent = Math.round(v);
      svg.appendChild(gt);
    }

    var pts = values.map(function (v, i) { return x(i) + ',' + y(v); }).join(' ');
    var area = svgEl('polygon', { points: x(0) + ',' + (H - B) + ' ' + pts + ' ' + x(n - 1) + ',' + (H - B) });
    area.style.fill = 'rgba(22, 50, 79, .08)';
    svg.appendChild(area);

    var line = svgEl('polyline', { points: pts });
    line.style.fill = 'none'; line.style.stroke = 'var(--op-navy)'; line.style.strokeWidth = '3';
    line.style.strokeLinejoin = 'round'; line.style.strokeLinecap = 'round';
    svg.appendChild(line);

    values.forEach(function (v, i) {
      var c = svgEl('circle', { cx: x(i), cy: y(v), r: 4 });
      c.style.fill = '#fff'; c.style.stroke = 'var(--op-navy)'; c.style.strokeWidth = '2.5';
      var t = svgEl('title');
      t.textContent = labels[i] + ': ' + v + ' members';
      c.appendChild(t);
      svg.appendChild(c);
      var lt = svgEl('text', { x: x(i), y: H - 8, 'text-anchor': 'middle' });
      lt.textContent = labels[i];
      svg.appendChild(lt);
    });
    container.appendChild(svg);
  }

  function classBars() {
    var list = $('chart-classes');
    var note = $('class-note');
    var data = paidClasses;
    note.textContent = 'Distinct paying members in this period';
    data = data.slice().sort(function (a, b) { return b.members - a.members; });
    var max = Math.max.apply(null, data.map(function (c) { return c.members; })) || 1;

    list.innerHTML = '';
    if (!data.length) { list.appendChild(el('li', 'op-empty', 'No classes yet.')); return; }
    data.forEach(function (c) {
      var li = el('li', 'op-bar');
      li.appendChild(el('span', 'op-bar__label', c.name));
      var track = el('span', 'op-bar__track');
      var fill = el('span', 'op-bar__fill');
      fill.style.width = (c.members / max * 100) + '%';
      track.appendChild(fill);
      li.appendChild(track);
      li.appendChild(el('span', 'op-bar__value', String(c.members)));
      list.appendChild(li);
    });
  }

  /* ---------- interpretations (shown when printing) ---------- */
  var DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  function setInterp(id, lines) {
    var box = $(id);
    if (!box) return;
    box.textContent = '';
    box.appendChild(el('h3', 'op-interp__title', 'What this shows'));
    lines.forEach(function (s) { box.appendChild(el('p', 'op-interp__text', s)); });
  }

  function interpretRevenue(labels, vals) {
    var n = vals.length, total = sum(vals), lines = [];
    if (!n || total === 0) return ['No verified payments were recorded in this period, so there is no revenue trend to report.'];

    var best = 0, worst = 0;
    vals.forEach(function (v, i) { if (v > vals[best]) best = i; if (v < vals[worst]) worst = i; });

    lines.push('Verified revenue totalled ' + peso(total) + ' over the last ' + n + ' months, an average of ' + peso(total / n) + ' per month.');
    if (best !== worst) {
      lines.push(labels[best] + ' was the strongest month (' + peso(vals[best]) + ') and ' + labels[worst] + ' was the weakest (' + peso(vals[worst]) + ').');
    }
    if (n >= 2) {
      var cur = vals[n - 1], prev = vals[n - 2];
      if (prev > 0) {
        var c = pct(cur, prev);
        lines.push('The latest month (' + labels[n - 1] + ') is ' + (c >= 0 ? 'up ' : 'down ') + pctText(c) + ' compared with ' + labels[n - 2] + '.');
      } else if (cur > 0) {
        lines.push('No revenue was recorded in ' + labels[n - 2] + ', so ' + labels[n - 1] + ' marks a restart at ' + peso(cur) + '.');
      }
    }
    if (n >= 4) {
      var h = Math.floor(n / 2);
      var a = avg(vals.slice(0, h)), b = avg(vals.slice(n - h));
      if (a > 0) {
        var t = pct(b, a);
        if (Math.abs(t) < 5) lines.push('Across the period, revenue has stayed steady: the recent months average within 5% of the earlier months.');
        else lines.push('Across the period, revenue is trending ' + (t > 0 ? 'upward' : 'downward') + ': recent months average ' + pctText(t) + (t > 0 ? ' higher' : ' lower') + ' than the earlier months.');
      }
    }
    return lines;
  }

  function interpretGrowth(labels, members, added) {
    var n = members.length, lines = [];
    if (!n) return ['There is no membership data for this period.'];
    var start = members[0], end = members[n - 1], net = end - start;

    if (n >= 2) {
      var change = net > 0 ? 'a gain of ' + net : net < 0 ? 'a drop of ' + Math.abs(net) : 'no net change';
      lines.push('Total membership moved from ' + start + ' in ' + labels[0] + ' to ' + end + ' in ' + labels[n - 1] + ', ' + change +
        (start && net !== 0 ? ' (' + pctText(net / start * 100) + ')' : '') + '.');
      if (net !== 0) {
        var per = net / (n - 1);
        lines.push('That is an average net change of ' + (per > 0 ? '+' : '') + per.toFixed(1) + ' members per month.');
      }
      if (n >= 3) {
        var latest = members[n - 1] - members[n - 2], typical = net / (n - 1);
        if (Math.abs(latest - typical) < 1) lines.push('The latest month is in line with that pace.');
        else lines.push('The latest month changed by ' + (latest > 0 ? '+' : '') + latest + ', which is ' + (latest > typical ? 'faster' : 'slower') + ' than the period average.');
      }
    } else {
      lines.push('The gym has ' + end + ' members.');
    }

    var totalAdded = sum(added);
    if (totalAdded > 0) {
      var peak = 0;
      added.forEach(function (v, i) { if (v > added[peak]) peak = i; });
      lines.push(totalAdded + ' new members registered in this period; ' + labels[peak] + ' had the most sign-ups (' + added[peak] + ').');
    } else {
      lines.push('No new members registered in this period.');
    }
    return lines;
  }

  function interpretWeekday(data) {
    var vals = data.map(function (d) { return d[1]; });
    var total = sum(vals), lines = [];
    if (!total) return ['No attendance was recorded in this period.'];

    var hi = 0, lo = 0;
    vals.forEach(function (v, i) { if (v > vals[hi]) hi = i; if (v < vals[lo]) lo = i; });

    lines.push(DAY_NAMES[hi] + ' is the busiest day, averaging ' + vals[hi] + ' people, while ' + DAY_NAMES[lo] + ' is the quietest at ' + vals[lo] + '.');
    lines.push(DAY_NAMES[hi] + ' accounts for ' + Math.round(vals[hi] / total * 100) + '% of average weekly attendance.');

    var weekend = vals[0] + vals[6];
    lines.push('Weekends (Saturday and Sunday) make up ' + Math.round(weekend / total * 100) + '% of attendance, and weekdays make up ' + Math.round((total - weekend) / total * 100) + '%.');

    if (vals[lo] > 0 && vals[hi] >= vals[lo] * 2) {
      lines.push('The busiest day draws about ' + (vals[hi] / vals[lo]).toFixed(1) + ' times as many people as the quietest, so staffing and class scheduling can be weighted toward the busier days.');
    }
    return lines;
  }

  function interpretClasses(classes) {
    var lines = [];
    if (!classes.length) return ['No paid class memberships were recorded in this period.'];
    var sorted = classes.slice().sort(function (a, b) { return b.members - a.members; });
    var total = sum(sorted.map(function (c) { return c.members; }));
    if (!total) return ['No paid class memberships were recorded in this period.'];

    var top = sorted[0];
    lines.push(top.name + ' has the most paying members (' + top.members + '), about ' + Math.round(top.members / total * 100) +
      '% of all paid class memberships shown.');
    if (sorted.length > 1 && sorted[1].members === top.members) {
      lines.push(sorted[1].name + ' is tied with it.');
    }
    if (sorted.length > 3) {
      var top3 = sorted[0].members + sorted[1].members + sorted[2].members;
      lines.push('The top three classes together account for ' + Math.round(top3 / total * 100) + '% of paid memberships.');
    }
    if (sorted.length > 1) {
      var low = sorted[sorted.length - 1];
      lines.push(low.name + ' has the fewest paying members (' + low.members + ')' +
        (low.members * 2 <= top.members ? ', so it may benefit from promotion or a schedule review.' : '.'));
    }
    lines.push('A member who pays for more than one class is counted in each, so these figures are not a count of unique people.');
    return lines;
  }

  function renderInterpretations(labels, rev, members, added) {
    setInterp('interp-revenue', interpretRevenue(labels, rev));
    setInterp('interp-growth', interpretGrowth(labels, members, added));
    setInterp('interp-weekday', interpretWeekday(WEEKDAY));
    setInterp('interp-classes', interpretClasses(paidClasses));
  }

  /* ---------- render for the chosen period ---------- */
  function render() {
    var n = +$('period').value;
    var total = REVENUE.length;
    var from = total - n;
    var last = total - 1;

    // KPI cards
    $('kpi-revenue').textContent = peso(sum(REVENUE.slice(from)));
    var rChange = pct(REVENUE[last], REVENUE[last - 1]);
    setDelta('kpi-revenue-d', REVENUE[last - 1] ? signed(rChange.toFixed(1), '%') + ' this month vs last month' : 'No revenue last month', rChange);

    $('kpi-members').textContent = MEMBERS[last];
    var mGain = MEMBERS[last] - MEMBERS[last - 1];
    setDelta('kpi-members-d', signed(mGain) + ' this month', mGain);

    $('kpi-new').textContent = sum(NEW_MEMBERS.slice(from));
    setDelta('kpi-new-d', 'In the last ' + n + ' months', 0);

    var avgAtt = averageAttendance;
    $('kpi-att').textContent = Math.round(avgAtt);
    var aChange = pct(ATTENDANCE[last], ATTENDANCE[last - 1]);
    setDelta('kpi-att-d', signed(aChange.toFixed(1), '%') + ' this month vs last month', aChange);

    // Charts
    var revData = MONTH_LABELS.slice(from).map(function (m, i) { return [m, REVENUE[from + i]]; });
    vbars($('chart-revenue'), revData, { short: pesoShort, full: peso },
      'Revenue by month: ' + revData.map(function (d) { return d[0] + ' ' + peso(d[1]); }).join(', '));

    lineChart($('chart-growth'), MONTH_LABELS.slice(from), MEMBERS.slice(from),
      'Total members by month, from ' + MEMBERS[from] + ' to ' + MEMBERS[last]);

    vbars($('chart-weekday'), WEEKDAY, { short: String, full: function (v) { return v + ' people on average'; } },
      'Average attendance by weekday: ' + WEEKDAY.map(function (d) { return d[0] + ' ' + d[1]; }).join(', '));

    classBars();

    // Interpretations for the printed report
    renderInterpretations(MONTH_LABELS.slice(from), REVENUE.slice(from), MEMBERS.slice(from), NEW_MEMBERS.slice(from));
  }

  let request = 0;
  async function refreshReport() {
    const version = ++request;
    const n = +$('period').value;
    try {
      const result = await GTG_PAYMENTS.rpc('payment_report',{p_months:n});
      if (version !== request) return;
      const months = result.months;
      REVENUE = months.map(row => Number(row.amount));
      MEMBERS = months.map(row => row.members);
      NEW_MEMBERS = months.map(row => row.new_members);
      ATTENDANCE = months.map(row => Number(row.avg_attendance));
      MONTH_LABELS = months.map(row => new Date(row.month+'T12:00:00').toLocaleDateString('en-PH',{month:'short'}));
      averageAttendance = Number(result.avgAttendance);
      WEEKDAY = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map((label, i) =>
        [label, Math.round(Number(result.weekdays[i]) || 0)]);
      paidClasses = result.classes;
      render();
    } catch (err) {
      if (version !== request) return;
      $('kpi-revenue').textContent = 'Unavailable';
      $('kpi-revenue-d').textContent = '';
      $('chart-revenue').textContent = err.message || 'Could not load revenue.';
      $('chart-classes').textContent = 'Could not load paid memberships.';
      ['interp-revenue', 'interp-growth', 'interp-weekday', 'interp-classes'].forEach(function (id) {
        if ($(id)) $(id).textContent = '';
      });
    }
  }
  $('period').addEventListener('change', refreshReport);
  document.addEventListener('click', function (ev) {
    document.querySelectorAll('details.settings-menu[open]').forEach(function (d) {
      if (!d.contains(ev.target)) d.removeAttribute('open');
    });
  });

  /* ---------- print / save as PDF ---------- */
  var originalTitle = document.title;

  function fillPrintMeta() {
    var period = $('period').options[$('period').selectedIndex].text;
    $('print-meta').textContent = 'GTG Fitness \u00B7 ' + period + ' \u00B7 Generated ' +
      new Date().toLocaleString('en-PH', { dateStyle: 'long', timeStyle: 'short' });
    // the browser uses the page title as the default PDF file name
    document.title = 'GTG-Performance-Report-' + new Date().toISOString().slice(0, 10);
  }

  window.addEventListener('beforeprint', fillPrintMeta);
  window.addEventListener('afterprint', function () { document.title = originalTitle; });
  $('print-report').addEventListener('click', function () { window.print(); });

  GTG_PAYMENTS.watch(refreshReport,function (err) { $('chart-revenue').textContent = err.message; });
})();
