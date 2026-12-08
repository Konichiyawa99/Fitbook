/* GTG Fitness – Equipment Management (owner only)
   Card layout with add / edit / delete. Saved in Supabase table tbl_equipment
   (columns: equipmentname, status, category, quantity, price, image_url, description).
   Photos are resized in the browser, then uploaded to the "equipment-images" bucket.
   Run setups/supabase-equipment-migration.sql first. */
(function () {
  'use strict';

  // Fail closed: nothing is built unless the signed-in role is allowed
  if (!window.GTGAuth || !GTGAuth.guard({ page: 'Equipment Management', min: 'owner' })) return;
  document.getElementById('op-skeleton').hidden = true;
  document.getElementById('op-content').hidden = false;

  function $(id) { return document.getElementById(id); }

  var BUCKET = 'equipment-images';
  var client = null;
  var CATEGORIES = ['Cardio', 'Strength', 'Free weights', 'Boxing & martial arts', 'Yoga & studio', 'Other'];
  var STATUSES = {
    good:   'Good',
    repair: 'Needs repair',
    out:    'Out of service'
  };
  var PLACEHOLDER_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11"></path></svg>';

  var items = [];
  var editingId = null;
  var deletingId = null;
  var formStatus = 'good';
  var formImage = '';        // either a saved public URL or a fresh data: URL from the file picker
  var loaded = false;

  /* ---------- database (Supabase: tbl_equipment) ---------- */
  var COLUMNS = 'equipmentid,equipmentname,status,category,quantity,price,image_url,description';

  function fromRow(r) {
    return {
      id: r.equipmentid,
      name: r.equipmentname || '',
      category: r.category || 'Other',
      qty: Number(r.quantity) || 0,
      condition: r.status,
      price: Number(r.price) || 0,
      image: r.image_url || '',
      description: r.description || ''
    };
  }

  function toRow(item) {
    return {
      equipmentname: item.name,
      status: item.condition,
      category: item.category,
      quantity: item.qty,
      price: item.price,
      image_url: item.image || null,
      description: item.description || null
    };
  }

  function getClient() {
    if (client) return Promise.resolve(client);
    if (!window.GTG_SUPABASE_READY) return Promise.reject(new Error('supabase-client.js is not loaded on this page.'));
    return window.GTG_SUPABASE_READY.then(function (c) { client = c; return c; });
  }

  function loadItems() {
    return getClient().then(function (c) {
      return c.from('tbl_equipment').select(COLUMNS).order('equipmentname');
    }).then(function (res) {
      if (res.error) throw res.error;
      items = (res.data || []).map(fromRow);
      loaded = true;
      render();
    }).catch(function (err) {
      console.error('Could not load equipment:', err);
      toast('Could not load equipment from Supabase.');
      render();
    });
  }

  // data: URL (fresh photo) -> upload to storage and return its public URL.
  // Anything else (already a URL, or empty) is returned unchanged.
  function uploadPhoto(c, image) {
    if (!image || image.indexOf('data:') !== 0) return Promise.resolve(image || '');
    var path = 'equipment/' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7) + '.jpg';
    return fetch(image).then(function (r) { return r.blob(); }).then(function (blob) {
      return c.storage.from(BUCKET).upload(path, blob, { cacheControl: '3600', contentType: 'image/jpeg', upsert: false });
    }).then(function (res) {
      if (res.error) throw res.error;
      return c.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
    });
  }

  // Best-effort cleanup of an old photo file (ignored if it isn't in our bucket).
  function removePhoto(c, url) {
    var marker = '/' + BUCKET + '/';
    var i = url ? String(url).indexOf(marker) : -1;
    if (i === -1) return Promise.resolve();
    var path = decodeURIComponent(String(url).slice(i + marker.length).split('?')[0]);
    return c.storage.from(BUCKET).remove([path]).catch(function () {});
  }

  /* ---------- helpers ---------- */
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function find(id) { return items.filter(function (i) { return i.id === id; })[0]; }
  function statusKey(v) { return STATUSES[v] ? v : 'good'; }

  var toastTimer;
  function toast(msg) {
    var t = $('op-toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 2600);
  }

  function placeholder(cls) {
    var d = el('div', cls + ' eq-ph');
    d.innerHTML = PLACEHOLDER_SVG;
    d.setAttribute('role', 'img');
    d.setAttribute('aria-label', 'No photo');
    return d;
  }

  /* ---------- render ---------- */
  function render() {
    var q = $('eq-search').value.trim().toLowerCase();
    var cat = $('eq-filter').value;

    var shown = items.filter(function (i) {
      var okCat = cat === 'all' || i.category === cat;
      var okText = !q || (i.name + ' ' + i.category).toLowerCase().indexOf(q) !== -1;
      return okCat && okText;
    }).sort(function (a, b) { return a.name.localeCompare(b.name); });

    var grid = $('eq-grid');
    var frag = document.createDocumentFragment();

    shown.forEach(function (i) {
      var key = statusKey(i.condition);
      var card = el('article', 'eq-card');
      card.appendChild(el('h2', 'eq-card__name', i.name));
      card.appendChild(el('span', 'eq-pill eq-pill--' + key, STATUSES[key]));

      if (i.image) {
        var img = el('img', 'eq-card__img');
        img.src = i.image;
        img.alt = i.name;
        img.loading = 'lazy';
        card.appendChild(img);
      } else {
        var ph = placeholder('eq-card__img');
        card.appendChild(ph);
      }

      card.appendChild(el('p', 'eq-card__meta', i.category + ' \u00B7 ' + i.qty + (i.qty === 1 ? ' unit' : ' units')));

      var edit = el('button', 'eq-card__edit', 'Edit');
      edit.type = 'button';
      edit.setAttribute('aria-label', 'Edit ' + i.name);
      edit.addEventListener('click', function () { openForm(i.id); });
      card.appendChild(edit);
      frag.appendChild(card);
    });

    var addCard = el('article', 'eq-card eq-card--add');
    var addBtn = el('button', 'eq-add-btn');
    addBtn.type = 'button';
    addBtn.setAttribute('aria-label', 'Add equipment');
    addBtn.innerHTML = '<span class="eq-add-btn__plus" aria-hidden="true">+</span>';   // plain "+" only, like the trainer page
    addBtn.addEventListener('click', function () { openForm(null); });
    addCard.appendChild(addBtn);
    frag.appendChild(addCard);

    grid.replaceChildren(frag);

    var empty = $('eq-empty');
    empty.textContent = !loaded ? 'Loading equipment\u2026'
      : items.length ? 'No equipment matches your search.'
      : 'No equipment yet. Use \u201CAdd equipment\u201D to create the first one.';
    empty.hidden = shown.length !== 0;

    $('kpi-types').textContent = items.length;
    $('kpi-units').textContent = items.reduce(function (s, i) { return s + i.qty; }, 0);
    $('kpi-repair').textContent = items.filter(function (i) { return i.condition === 'repair'; }).length;
    $('kpi-out').textContent = items.filter(function (i) { return i.condition === 'out'; }).length;
  }

  /* ---------- form: selects, status buttons, photo ---------- */
  function fillSelect(sel, list) {
    list.forEach(function (c) {
      var o = document.createElement('option');
      o.value = c; o.textContent = c;
      sel.appendChild(o);
    });
  }
  fillSelect($('eq-category'), CATEGORIES);
  fillSelect($('eq-filter'), CATEGORIES);

  function setStatus(value) {
    formStatus = statusKey(value);
    document.querySelectorAll('#eq-status .eq-status__btn').forEach(function (b) {
      b.setAttribute('aria-checked', b.getAttribute('data-value') === formStatus ? 'true' : 'false');
    });
  }
  document.querySelectorAll('#eq-status .eq-status__btn').forEach(function (b) {
    b.addEventListener('click', function () { setStatus(b.getAttribute('data-value')); });
  });

  function updatePreview() {
    var box = $('eq-photo-preview');
    box.classList.toggle('eq-ph', !formImage);
    if (formImage) {
      var img = document.createElement('img');
      img.src = formImage;
      img.alt = 'Equipment photo preview';
      box.replaceChildren(img);
    } else {
      box.innerHTML = PLACEHOLDER_SVG;
    }
    $('eq-photo-remove').hidden = !formImage;
  }

  function readImage(file, done) {
    if (!/^image\//.test(file.type)) return done(null, 'Please choose an image file.');
    if (file.size > 8 * 1024 * 1024) return done(null, 'That image is too large (max 8 MB).');
    var reader = new FileReader();
    reader.onerror = function () { done(null, 'Could not read that image.'); };
    reader.onload = function () {
      var img = new Image();
      img.onerror = function () { done(null, 'That image could not be opened.'); };
      img.onload = function () {
        var scale = Math.min(1, 480 / Math.max(img.width, img.height));
        var c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * scale));
        c.height = Math.max(1, Math.round(img.height * scale));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        done(c.toDataURL('image/jpeg', 0.82));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  $('eq-photo-pick').addEventListener('click', function () { $('eq-photo-input').click(); });
  $('eq-photo-remove').addEventListener('click', function () { formImage = ''; $('eq-photo-input').value = ''; updatePreview(); });
  $('eq-photo-input').addEventListener('change', function (ev) {
    var file = ev.target.files && ev.target.files[0];
    if (!file) return;
    readImage(file, function (data, err) {
      if (err) { $('eq-error').textContent = err; return; }
      $('eq-error').textContent = '';
      formImage = data;
      updatePreview();
    });
  });

  /* ---------- open / close / submit ---------- */
  function openForm(id) {
    editingId = id || null;
    var item = id ? find(id) : null;
    $('eq-dialog-title').textContent = item ? 'Edit equipment' : 'Add equipment';
    $('eq-save').textContent = item ? 'Save changes' : 'Add equipment';
    $('eq-delete').hidden = !item;
    $('eq-name').value = item ? item.name : '';
    $('eq-category').value = item ? item.category : CATEGORIES[0];
    $('eq-qty').value = item ? item.qty : 1;
    $('eq-price').value = item && item.price ? item.price : '';
    $('eq-desc').value = item && item.description ? item.description : '';
    $('eq-photo-input').value = '';
    $('eq-error').textContent = '';
    formImage = item && item.image ? item.image : '';
    setStatus(item ? item.condition : 'good');
    updatePreview();
    $('eq-dialog').showModal();
    $('eq-name').focus();
  }

  function closeForm() { $('eq-dialog').close(); }
  $('eq-dialog').addEventListener('close', function () { editingId = null; });

  $('eq-form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var name = $('eq-name').value.trim();
    var category = $('eq-category').value;
    var qtyRaw = $('eq-qty').value.trim();
    var priceRaw = $('eq-price').value.trim();
    var description = $('eq-desc').value.trim().slice(0, 300);
    var qty = Number(qtyRaw);
    var price = priceRaw === '' ? 0 : Number(priceRaw);

    function fail(msg, field) { $('eq-error').textContent = msg; $(field).focus(); }

    if (!name) return fail('Please enter the equipment name.', 'eq-name');
    if (qtyRaw === '' || !isFinite(qty) || qty < 0 || Math.floor(qty) !== qty) return fail('Quantity must be a whole number, 0 or more.', 'eq-qty');
    if (!isFinite(price) || price < 0) return fail('Rental price can\u2019t be negative.', 'eq-price');

    var duplicate = items.some(function (i) {
      return i.id !== editingId && i.category === category && i.name.toLowerCase() === name.toLowerCase();
    });
    if (duplicate) return fail('That equipment is already in this category. Edit it instead.', 'eq-name');

    var existing = editingId ? find(editingId) : null;
    var draft = { name: name, category: category, qty: qty, condition: formStatus, price: price, image: formImage, description: description };
    var saveBtn = $('eq-save');
    saveBtn.disabled = true;

    getClient().then(function (c) {
      return uploadPhoto(c, draft.image).then(function (url) {
        draft.image = url;
        var q = existing
          ? c.from('tbl_equipment').update(toRow(draft)).eq('equipmentid', existing.id).select(COLUMNS).single()
          : c.from('tbl_equipment').insert(toRow(draft)).select(COLUMNS).single();
        return q.then(function (res) {
          if (res.error) throw res.error;
          var saved = fromRow(res.data);
          if (existing) {
            items = items.map(function (i) { return i.id === saved.id ? saved : i; });
            // the old photo is no longer used once it was replaced or removed
            if (existing.image && existing.image !== saved.image) removePhoto(c, existing.image);
          } else {
            items.push(saved);
          }
          toast(existing ? 'Changes saved' : 'Equipment added');
          closeForm();
          render();
        });
      });
    }).catch(function (err) {
      console.error('Could not save equipment:', err);
      $('eq-error').textContent = 'Could not save: ' + (err && err.message ? err.message : 'unknown error') + '. (Only Owner or Admin accounts can edit equipment.)';
    }).then(function () { saveBtn.disabled = false; });
  });

  /* ---------- delete ---------- */
  $('eq-delete').addEventListener('click', function () {
    var item = find(editingId);
    if (!item) return;
    deletingId = item.id;
    $('eq-delete-msg').textContent = '\u201C' + item.name + '\u201D (' + item.qty + ' unit' + (item.qty === 1 ? '' : 's') + ') will be removed from the list. This can\u2019t be undone.';
    closeForm();
    $('eq-delete-dialog').showModal();
    $('eq-delete-cancel').focus();
  });

  $('eq-delete-confirm').addEventListener('click', function () {
    var item = find(deletingId);
    if (!item) { $('eq-delete-dialog').close(); return; }
    var btn = $('eq-delete-confirm');
    btn.disabled = true;
    getClient().then(function (c) {
      return c.from('tbl_equipment').delete().eq('equipmentid', item.id).select('equipmentid').then(function (res) {
        if (res.error) throw res.error;
        // RLS hides rows you may not delete: nothing returned means nothing was deleted
        if (!res.data || !res.data.length) throw new Error('Not allowed, or already deleted.');
        items = items.filter(function (i) { return i.id !== item.id; });
        deletingId = null;
        removePhoto(c, item.image);
        toast('Equipment deleted');
        $('eq-delete-dialog').close();
        render();
      });
    }).catch(function (err) {
      console.error('Could not delete equipment:', err);
      toast('Could not delete: ' + (err && err.message ? err.message : 'unknown error'));
    }).then(function () { btn.disabled = false; });
  });
  $('eq-delete-cancel').addEventListener('click', function () { $('eq-delete-dialog').close(); });

  /* ---------- wiring ---------- */
  $('eq-add').addEventListener('click', function () { openForm(null); });
  $('eq-close').addEventListener('click', closeForm);
  $('eq-cancel').addEventListener('click', closeForm);
  $('eq-search').addEventListener('input', render);
  $('eq-filter').addEventListener('change', render);

  // clicking the dark backdrop closes a dialog
  ['eq-dialog', 'eq-delete-dialog'].forEach(function (id) {
    $(id).addEventListener('click', function (ev) { if (ev.target === ev.currentTarget) ev.currentTarget.close(); });
  });

  document.addEventListener('click', function (ev) {
    document.querySelectorAll('details.settings-menu[open]').forEach(function (d) {
      if (!d.contains(ev.target)) d.removeAttribute('open');
    });
  });

  render();
  loadItems();
})();
