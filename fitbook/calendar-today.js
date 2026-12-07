/* GTG Fitness - calendar helper (calendar.html, admincalendar.html, ownercalendar.html).
   These pages load this file after their calendar script, but it was missing (404).
   It makes sure today's date is highlighted and selected when the page opens. */
(function () {
  function init() {
    var cal = document.getElementById('calendar') || document.querySelector('.big-calendar');
    if (!cal) return;
    var today = cal.querySelector('.is-today');
    if (today && !cal.querySelector('.is-selected, .selected')) today.click();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
