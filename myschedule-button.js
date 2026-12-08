/* Shows the "My Schedule" button above the calendar once the member has paid for a class. */
(function () {
  var wrap = document.getElementById('my-schedule-wrap');
  var Pay = window.GTG_PAYMENTS;
  if (!wrap || !Pay) return;
  async function check() {
    try {
      await Pay.refresh(false);
      wrap.hidden = !Pay.list().some(function (p) { return p.enrollment && p.status !== 'rejected'; });
    } catch (e) { wrap.hidden = true; }
  }
  Pay.watch(check, function () { wrap.hidden = true; });
})();
