/* Supabase payment records shared by member checkout, history and owner review. */
(function () {
  'use strict';
  var LABEL = { pending: 'Pending verification', verified: 'Verified', rejected: 'Rejected' };
  var records = [];
  var revision = 0;
  var noStatusColumn = false;

  async function client() {
    var db = await window.GTG_SUPABASE_READY;
    if (!db) throw new Error('Could not connect to payments.');
    return db;
  }
  async function rpc(name, args) {
    var db = await client();
    var result = await db.rpc(name, args);
    if (result.error) throw result.error;
    return result.data;
  }
  function clockTime(starts) {
    var h = Number(starts.slice(0,2));
    return (h % 12 || 12) + starts.slice(2,5) + (h >= 12 ? ' PM' : ' AM');
  }
  function unpack(row) {
    var b = row.tbl_booking || {};
    var details = row.order_details || {};
    var m = row.tbl_member || {};
    var sched = b.tbl_schedule || {};
    var id = String(row.paymentid);
    var name = row.item_name || (sched.tbl_classes || {}).classesname ||
      (row.tbl_subscriptionplan || {}).planname || ('Payment #' + id);
    var enr = null;
    if (row.item_kind === 'package') {
      var booked = {};
      (b.package_session || []).forEach(function (s) {
        booked[s.day] = { type: s.session_type, level: s.difficulty, time: clockTime(s.starts), trainer: s.trainer, status: s.trainer_status || 'pending' };
      });
      enr = { id: id, paymentId: id, classKey: details.classKey, className: name, variantLabel: details.variant,
        pkgLabel: row.package_label, total: b.session_limit, booked: booked };
    }
    return { id: id, memberId: row.memberid, member: [m.lastname,m.firstname].filter(Boolean).join(', ') || 'Member #' + row.memberid,
      kind: row.item_kind === 'equipment' ? 'equipment' : 'class', className: name, category: row.package_label,
      amount: Number(row.amountpaid), via: row.paymentmethod, reference: row.referenceno, email: row.contact_email,
      createdAt: row.paymentdate, verifiedAt: row.checked_at, status: String(row.paymentstatus).toLowerCase(),
      total: b.session_limit, taken: sched.scheduledate ? 1 : 0, enrollment: enr, day: sched.scheduledate, scheduleId: b.scheduleid };
  }
  async function refresh(owner) {
    var version = ++revision;
    var db = await client();
    var memberId;
    if (owner) {
      var auth = await window.GTG_AUTH_READY;
      if (!auth || auth.role !== 'owner') throw new Error('Sign in as the owner to review payments.');
    } else {
      memberId = await rpc('current_member_id');
      if (!memberId) throw new Error('Sign in with a member account to view your payments.');
    }
    var loaded = [];
    for (var start = 0; ; start += 500) {
      var cols = 'paymentid,memberid,paymentstatus,paymentdate,checked_at,item_kind,item_name,package_label,amountpaid,paymentmethod,referenceno,contact_email,order_details,tbl_member(firstname,lastname),tbl_subscriptionplan(planname),tbl_booking(scheduleid,session_limit,tbl_schedule(scheduledate,tbl_classes(classesname)),package_session(day,starts,trainer,session_type,difficulty'
      function build(withStatus) {
        var q = db.from('tbl_payment').select(cols + (withStatus ? ',trainer_status' : '') + '))')
          .order('paymentid',{ascending:false}).range(start,start+499);
        return owner ? q : q.eq('memberid',memberId);
      }
      var result = await build(!noStatusColumn);
      // The trainer_status column comes from setups/supabase-session-review.sql. Until it is run, load without it.
      if (result.error && /trainer_status/.test(result.error.message || '')) { noStatusColumn = true; result = await build(false); }
      if (result.error) throw result.error;
      loaded = loaded.concat(result.data.map(unpack));
      if (result.data.length < 500) break;
    }
    if (version === revision) records = loaded;
  }
  // Refresh open pages across devices without requiring a Realtime publication.
  function watch(load, onError) {
    var running = false;
    async function run() {
      if (running || document.hidden) return;
      running = true;
      try { await load(); } catch (err) { onError(err); } finally { running = false; }
    }
    window.addEventListener('focus',run);
    document.addEventListener('visibilitychange',run);
    window.addEventListener('pageshow',run);
    setInterval(run,15000);
    run();
  }
  function list() { return records; }
  function get(id) { return records.find(function (p) { return p.id === String(id); }); }
  function counts() {
    var totals = { pending: 0, verified: 0, rejected: 0 };
    records.forEach(function (r) { if (Object.hasOwn(totals,r.status)) totals[r.status]++; });
    return totals;
  }
  function fmtDate(iso) {
    var d = new Date(iso);
    return isNaN(d) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }

  function fmtDateTime(iso) {
    var d = new Date(iso);
    return isNaN(d) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) +
      ', ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  }

  /* ---- Month / Year / Category filters (shared by the member and owner payment pages) ----
   * GTG_PAYMENTS.filters({ month: el, year: el, category: el (optional) }, onChange)
   *   fills the dropdowns and returns { refresh(records), match(record) }.
   *   refresh() rebuilds the Year / Category options from the records (keeps the pick),
   *   match() says if a record passes the current Month + Year + Category choice. */
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
                'August', 'September', 'October', 'November', 'December'];

  function opt(value, text) {
    var o = document.createElement('option');
    o.value = value; o.textContent = text;
    return o;
  }

  function fillSelect(sel, allText, values, labelOf) {
    var keep = sel.value;
    sel.textContent = '';
    sel.appendChild(opt('', allText));
    values.forEach(function (v) { sel.appendChild(opt(String(v), labelOf ? labelOf(v) : v)); });
    sel.value = values.map(String).indexOf(keep) !== -1 ? keep : '';
  }

  function filters(els, onChange) {
    fillSelect(els.month, 'All months', MONTHS.map(function (m, i) { return i; }), function (i) { return MONTHS[i]; });
    function refresh(records) {
      var years = {}, cats = {};
      (records || []).forEach(function (r) {
        var d = new Date(r.createdAt);
        if (!isNaN(d)) years[d.getFullYear()] = true;
        if (r.className) cats[r.className] = true;
      });
      years[new Date().getFullYear()] = true;
      fillSelect(els.year, 'All years', Object.keys(years).sort(function (a, b) { return b - a; }));
      if (els.category) fillSelect(els.category, 'All categories', Object.keys(cats).sort());
    }
    function match(r) {
      var d = new Date(r.createdAt);
      if (els.month.value !== '' && (isNaN(d) || d.getMonth() !== +els.month.value)) return false;
      if (els.year.value !== '' && (isNaN(d) || d.getFullYear() !== +els.year.value)) return false;
      if (els.category && els.category.value !== '' && r.className !== els.category.value) return false;
      return true;
    }
    [els.month, els.year, els.category].forEach(function (s) {
      if (s) s.addEventListener('change', function () { if (onChange) onChange(); });
    });
    return { refresh: refresh, match: match };
  }

  window.GTG_PAYMENTS = {
    refresh: refresh, rpc: rpc, watch: watch, clockTime: clockTime, LABEL: LABEL, filters: filters,
    list: list, get: get, counts: counts, fmtDate: fmtDate, fmtDateTime: fmtDateTime
  };
})();