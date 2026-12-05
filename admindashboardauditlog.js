/* GTG Fitness - audit log helper (admin / owner dashboard).
   admindashboard.html and ownerdashboard.html load this file and call GTGAudit.log('logout', {...}),
   but the file was missing, so the call threw "GTGAudit is not defined".
   Entries are kept in localStorage under "gtg_audit_logs" (newest last, max 500). */
(function () {
  var KEY = 'gtg_audit_logs';

  function read() {
    try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { return []; }
  }

  window.GTGAudit = {
    log: function (action, user) {
      try {
        var list = read();
        list.push({
          action: action,
          user: user || {},
          at: new Date().toISOString()
        });
        localStorage.setItem(KEY, JSON.stringify(list.slice(-500)));
      } catch (e) { /* never block logout */ }
    },
    all: read
  };
})();
