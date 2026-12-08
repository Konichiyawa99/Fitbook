(function () {
  const value = document.getElementById('today-revenue');
  const attendees = document.getElementById('stat-attendees');
  const peso = new Intl.NumberFormat('en-PH', {style:'currency',currency:'PHP'});
  GTG_PAYMENTS.watch(async function () {
    const report = await GTG_PAYMENTS.rpc('payment_report', {p_months:1});
    value.textContent = peso.format(report.today);
    attendees.textContent = report.attendees;
    value.removeAttribute('title');
  }, function (error) {
    value.textContent = 'Unavailable';
    attendees.textContent = 'Unavailable';
    value.title = error.message || 'Could not load revenue.';
  });
})();
