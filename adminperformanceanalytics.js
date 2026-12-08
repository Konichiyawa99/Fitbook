/* GTG Fitness – Performance Analytics (owner only)
   KPI cards and charts drawn without any library.
   Revenue and paid class memberships come from verified payments. */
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
  function peso(n) { return '\u20B1' + Number(n).toLocaleString('en-PH', {minimumFractionDigits:2, maximumFractionDigits:2}); }
  function pesoShort(n) { return n >= 1000 ? '\u20B1' + Math.round(n / 1000) + 'k' : '\u20B1' + n; }
  function pct(a, b) { return b ? (a - b) / b * 100 : 0; }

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
