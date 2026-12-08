/* GTG Fitness - one shared rule for how the class list is shown.
   Used by the member Classes page, Class Management and Members Management (admin + owner), so every
   list shows the same classes, with the same names, in the same order:
   "Gym use" first, then every other class A-Z.
   The classes themselves live in Supabase table tbl_classcategory (class_key, categoryname, image_url ...). */
(function () {
  'use strict';

  function isGym(record) {
    return !!record && (record.class_key === 'gym' || /^gym\b/i.test(record.class_name || record.categoryname || ''));
  }

  function nameOf(record) {
    if (isGym(record)) return 'Gym use';
    return String(record.class_name || record.categoryname || '').trim();
  }

  function sort(list) {
    return (list || []).slice().sort(function (a, b) {
      var ag = isGym(a) ? 0 : 1;
      var bg = isGym(b) ? 0 : 1;
      if (ag !== bg) return ag - bg;
      return nameOf(a).localeCompare(nameOf(b));
    });
  }

  window.GTG_CLASSES = { isGym: isGym, nameOf: nameOf, sort: sort };
})();
