/* GTG Fitness - member Trainers page.
   Reads the public view vw_trainer_public (name, photo, specialties only):
   no private employee details are exposed. Run setups/supabase-trainer-migration.sql first. */
(function () {
  'use strict';

  // specialties value stored in tbl_trainer.specialties -> label shown on the page
  var LABELS = {
    yoga: 'Yoga', zumba: 'Zumba', taekwondo: 'Taekwondo',
    muaythai: 'Muay Thai', boxing: 'Boxing', gym: 'Gym'
  };
  var PLACEHOLDER = 'data:image/svg+xml;utf8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="#dcdcd8"/>' +
    '<circle cx="100" cy="78" r="36" fill="#a9a9a4"/><path d="M28 200c4-44 36-68 72-68s68 24 72 68z" fill="#a9a9a4"/></svg>');

  var grid = document.querySelector('.trainers-grid');
  var filter = document.getElementById('category-filter');
  var empty = document.getElementById('trainers-empty');
  var trainers = [];

  function mk(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function keysOf(row) {
    var list = Array.isArray(row.specialties) && row.specialties.length ? row.specialties
      : (row.specialty ? [String(row.specialty).toLowerCase().replace(/\s+/g, '')] : []);
    return list.filter(function (k) { return LABELS[k]; });
  }

  function render() {
    var selected = filter.value.trim().toLowerCase();
    grid.textContent = '';
    var shown = 0;
    trainers.forEach(function (row) {
      var keys = keysOf(row);
      var labels = keys.map(function (k) { return LABELS[k].toLowerCase(); });
      if (selected !== 'all categories' && labels.indexOf(selected) === -1) return;
      shown++;

      var name = 'Coach ' + (row.firstname || '').trim();
      var card = mk('article', 'trainer-card');
      card.appendChild(mk('h2', 'trainer-card__name', name));
      var img = mk('img', 'trainer-card__photo');
      img.alt = name;
      img.addEventListener('error', function () { if (img.src !== PLACEHOLDER) img.src = PLACEHOLDER; });
      img.src = row.photo_url || PLACEHOLDER;
      card.appendChild(img);
      var tags = mk('ul', 'tag-list');
      keys.forEach(function (k) { tags.appendChild(mk('li', 'tag tag--' + k, LABELS[k])); });
      card.appendChild(tags);
      grid.appendChild(card);
    });
    empty.hidden = shown !== 0;
  }

  filter.addEventListener('change', render);

  empty.textContent = 'Loading trainers…';
  empty.hidden = false;
  window.GTG_SUPABASE_READY.then(function (client) {
    return client.from('vw_trainer_public')
      .select('trainerid,firstname,lastname,specialty,specialties,photo_url')
      .order('firstname');
  }).then(function (res) {
    if (res.error) throw res.error;
    trainers = res.data || [];
    empty.textContent = trainers.length ? 'No trainers found for this category yet.' : 'No trainers have been added yet.';
    render();
  }).catch(function (err) {
    console.error('Could not load trainers:', err);
    empty.textContent = 'Trainers could not be loaded right now. Please try again later.';
    empty.hidden = false;
  });
})();
