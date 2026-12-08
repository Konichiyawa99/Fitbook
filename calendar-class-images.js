/* GTG Fitness - class pictures for the calendar cards.
   Reads the SAME pictures that Class Management saves (tbl_classcategory.image_url), so a card on the
   calendar shows the photo you uploaded for that class. Until it loads (or if a class has no photo)
   the grey placeholder picture is shown. Shared by the member, admin and owner calendars. */
(function () {
  'use strict';

  var PLACEHOLDER = 'data:image/svg+xml;utf8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 112">' +
    '<rect width="120" height="112" fill="#cfe3f7"/>' +
    '<ellipse cx="86" cy="26" rx="18" ry="9" fill="#fff"/>' +
    '<path d="M0 78c26-22 54-22 80-4 16 11 30 12 40 8v30H0z" fill="#8cc152"/>' +
    '<path d="M0 94c30-14 60-6 120-2v20H0z" fill="#5f9e1c"/></svg>');

  var maps = null;     // { key: {...url}, name: {...url} } once loaded
  var pending = null;

  function supabase() {
    if (window.GTG_SUPABASE_READY) return window.GTG_SUPABASE_READY;
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = 'supabase-client.js';
      s.onload = function () { window.GTG_SUPABASE_READY ? resolve(window.GTG_SUPABASE_READY) : reject(new Error('Supabase is not ready.')); };
      s.onerror = function () { reject(new Error('Could not load supabase-client.js.')); };
      document.head.appendChild(s);
    }).then(function (p) { return p; });
  }

  function squash(text) { return String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, ''); }
  function keyOf(text) { var k = squash(text); return /^gym/.test(k) ? 'gym' : k; }   // "Gym Use" -> gym

  function load() {
    if (pending) return pending;
    pending = Promise.resolve(supabase()).then(function (client) {
      return client.from('tbl_classcategory').select('class_key,categoryname,image_url');
    }).then(function (res) {
      if (res.error) throw res.error;
      var m = {};
      (res.data || []).forEach(function (r) {
        if (!r.image_url) return;
        m[squash(r.class_key)] = r.image_url;
        m[keyOf(r.categoryname)] = r.image_url;
      });
      maps = m;
      return m;
    }).catch(function (err) {
      console.error('Could not load class pictures:', err);
      maps = {};
      return maps;
    });
    return pending;
  }

  function urlFor(classKeyOrName) {
    if (!maps) return '';
    return maps[squash(classKeyOrName)] || maps[keyOf(classKeyOrName)] || '';
  }

  // <img> for a class card: the placeholder first, then the real photo as soon as it is known
  function element(classKeyOrName, altText) {
    var img = document.createElement('img');
    img.className = 'cls-card__img';
    img.alt = altText || '';
    img.loading = 'lazy';
    img.addEventListener('error', function () { if (img.src !== PLACEHOLDER) img.src = PLACEHOLDER; });
    img.src = urlFor(classKeyOrName) || PLACEHOLDER;
    if (!maps) {
      load().then(function () {
        var u = urlFor(classKeyOrName);
        if (u && img.src !== u) img.src = u;
      });
    }
    return img;
  }

  window.GTG_CLASS_IMAGES = { load: load, element: element, url: urlFor, PLACEHOLDER: PLACEHOLDER };
  load();   // start fetching right away
})();
