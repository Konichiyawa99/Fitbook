/* GTG Fitness – Members Management (admin + owner)
   Shows the class list, lets staff search it, add a class, and open a class to see its members.
   - Admin opens adminclassmembers.html, owner opens ownerclassmembers.html (set with data-members-page on .mm).
   - The classes come from Supabase table tbl_classcategory: the same classes, names and order as the member
     Classes page and Class Management ("Gym use" first, then A-Z). Add Class here creates a real class there.
   - Member totals are the real subscribers from Supabase (memberdata.js). */
(function () {
  'use strict';

  var CLS_KEY = 'gtg_classes';          // small cache of the class list for memberdata.js (Supabase is the source)
  var subscribers = {};
  var BUCKET = 'class-images';
  var CHEVRON = '<svg class="mm-row__chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"></path></svg>';

  function $(id) { return document.getElementById(id); }
  var root = document.querySelector('.mm');
  var listEl = $('mm-list'), emptyEl = $('mm-empty'), summaryEl = $('mm-summary'), searchEl = $('mm-search');
  if (!root || !listEl) return;
  var membersPage = root.getAttribute('data-members-page') || 'adminclassmembers.html';

  var modal = $('class-modal'), form = $('class-form'), nameEl = $('class-name'), errEl = $('class-error');
  var fileEl = $('class-photo'), previewBox = $('class-photo-preview'), previewImg = previewBox.querySelector('img');
  var pickBtn = $('class-photo-pick'), clearBtn = $('class-photo-clear');
  var priceEl = $('class-price');
  var photoData = '';

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function slugify(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
  function readJSON(key, fallback) {
    try { var v = JSON.parse(localStorage.getItem(key)); return v === null || v === undefined ? fallback : v; } catch (e) { return fallback; }
  }
  function writeJSON(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); return true; } catch (e) { return false; } }

  /* ---------- data (Supabase: tbl_classcategory) ---------- */
  var COLS = 'class_key,class_name:categoryname,description,image_url,image_path,options';
  var classes = [];
  var state = 'loading';   // 'loading' | 'ready' | 'error'
  var client = null;

  function getClient() {
    if (client) return Promise.resolve(client);
    if (!window.GTG_SUPABASE_READY) return Promise.reject(new Error('supabase-client.js is not loaded on this page.'));
    return window.GTG_SUPABASE_READY.then(function (c) { client = c; return c; });
  }

  function toRow(record) {
    return {
      id: record.class_key,
      name: window.GTG_CLASSES.nameOf(record),
      photo: record.image_url || '',
      members: (subscribers[record.class_key] || []).length
    };
  }

  // keeps memberdata.js and the schedule able to name classes created on Supabase
  function cacheLocally(records) {
    writeJSON(CLS_KEY, records.filter(function (r) { return r.class_key !== 'gym'; }).map(function (r) {
      return { id: r.class_key, name: window.GTG_CLASSES.nameOf(r), emoji: '', photo: r.image_url || '', members: 0 };
    }));
  }

  function loadClasses() {
    return getClient().then(function (c) {
      var counts = window.GTG_MEMBERS.fetchSubscribers().then(function (s) { subscribers = s; }).catch(function (err) {
        console.error('Could not load the subscribers:', err);
        toast('Member totals could not be loaded.');
      });
      return counts.then(function () { return c.from('tbl_classcategory').select(COLS).order('categoryname'); });
    }).then(function (res) {
      if (res.error) throw res.error;
      var records = window.GTG_CLASSES.sort(res.data);
      cacheLocally(records);
      classes = records.map(toRow);
      state = 'ready';
      render();
    }).catch(function (err) {
      console.error('Could not load the classes:', err);
      state = 'error';
      render();
    });
  }

  /* ---------- list ---------- */
  function plural(n, w) { return n + ' ' + (n === 1 ? w : (w === 'class' ? 'classes' : w + 's')); }

  function row(c) {
    var li = el('li', 'mm-row');
    var a = el('a', 'mm-row__link');
    a.href = membersPage + '?class=' + encodeURIComponent(c.id);

    // icon box: class photo, or the first letter when there is no photo
    var icon = el('span', 'mm-row__icon');
    if (c.photo) {
      var img = el('img');
      img.src = c.photo; img.alt = ''; img.loading = 'lazy';
      icon.appendChild(img);
    } else {
      icon.textContent = c.name.charAt(0).toUpperCase();
    }
    a.appendChild(icon);

    a.appendChild(el('span', 'mm-row__name', c.name));

    var count = el('span', 'mm-row__count');
    count.appendChild(el('strong', '', String(c.members)));
    count.appendChild(document.createTextNode(c.members === 1 ? 'member' : 'members'));
    a.appendChild(count);

    a.insertAdjacentHTML('beforeend', CHEVRON);   // fixed, trusted markup (no user text)
    li.appendChild(a);
    return li;
  }

  function render() {
    var q = (searchEl.value || '').trim().toLowerCase();
    var shown = classes.filter(function (c) { return !q || c.name.toLowerCase().indexOf(q) !== -1; });
    listEl.textContent = '';
    shown.forEach(function (c) { listEl.appendChild(row(c)); });

    var total = classes.reduce(function (s, c) { return s + c.members; }, 0);
    summaryEl.textContent = classes.length ? plural(classes.length, 'class') + ' \u00B7 ' + plural(total, 'member') : '';
    emptyEl.hidden = shown.length > 0;
    if (state === 'loading') emptyEl.textContent = 'Loading classes\u2026';
    else if (state === 'error') emptyEl.textContent = 'Classes could not be loaded right now. Please try again later.';
    else emptyEl.textContent = classes.length ? 'No class matches \u201C' + searchEl.value.trim() + '\u201D.' : 'No classes yet.';
  }
  searchEl.addEventListener('input', render);

  /* ---------- add class ---------- */
  var toastEl = $('mm-toast'), toastTimer;
  function toast(msg) {
    toastEl.textContent = msg; toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.hidden = true; }, 2600);
  }

  function setPhoto(src) {
    photoData = src || '';
    previewImg.hidden = !photoData;
    if (photoData) previewImg.src = photoData; else previewImg.removeAttribute('src');
    clearBtn.hidden = !photoData;
  }
  function showError(msg) { errEl.textContent = msg; errEl.hidden = !msg; }

  function openModal() {
    form.reset(); setPhoto(''); showError('');
    modal.showModal();
    nameEl.focus();
  }
  function closeModal() { if (modal.open) modal.close(); }

  // The Add Class button was removed from the page, so only wire it up if it still exists
  var addClassBtn = $('add-class-btn');
  if (addClassBtn) addClassBtn.addEventListener('click', openModal);
  $('close-class-modal').addEventListener('click', closeModal);
  $('cancel-class').addEventListener('click', closeModal);
  modal.addEventListener('click', function (e) { if (e.target === modal) closeModal(); });

  pickBtn.addEventListener('click', function () { fileEl.click(); });
  clearBtn.addEventListener('click', function () { fileEl.value = ''; setPhoto(''); });
  fileEl.addEventListener('change', function () {
    var f = fileEl.files && fileEl.files[0];
    if (!f) return;
    if (!/^image\//.test(f.type)) { showError('Please choose an image file.'); return; }
    if (f.size > 5 * 1024 * 1024) { showError('That photo is over 5 MB.'); fileEl.value = ''; return; }
    var r = new FileReader();
    r.onload = function () { showError(''); setPhoto(String(r.result)); };
    r.readAsDataURL(f);
  });

  function slugKey(name) { return (slugify(name).slice(0, 40) || 'class') + '-' + Date.now(); }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var name = nameEl.value.trim();
    if (!name) { showError('Enter a class name.'); nameEl.focus(); return; }
    if (!slugify(name)) { showError('Use letters or numbers in the class name.'); return; }
    var priceText = priceEl.value.trim();
    var price = Number(priceText);
    if (priceText === '' || !Number.isFinite(price) || price < 0) { showError('Enter the price per session. A class can\u2019t be added without a price.'); priceEl.focus(); return; }
    if (classes.some(function (c) { return c.name.toLowerCase() === name.toLowerCase(); })) {
      showError('A class with that name already exists.'); return;
    }

    var saveBtn = form.querySelector('button[type="submit"]');
    if (saveBtn) saveBtn.disabled = true;
    showError('');
    var key = slugKey(name), image = null;

    getClient().then(function (c) {
      if (!photoData) return null;
      return fetch(photoData).then(function (r) { return r.blob(); }).then(function (blob) {
        var ext = (blob.type.split('/')[1] || 'jpg').replace(/[^a-z0-9]/g, '') || 'jpg';
        var path = key + '/' + Date.now() + '.' + ext;
        return c.storage.from(BUCKET).upload(path, blob, { cacheControl: '3600', contentType: blob.type, upsert: false })
          .then(function (res) {
            if (res.error) throw res.error;
            image = { path: path, url: c.storage.from(BUCKET).getPublicUrl(path).data.publicUrl };
          });
      });
    }).then(function () {
      return getClient();
    }).then(function (c) {
      return c.from('tbl_classcategory').insert({
        class_key: key, categoryname: name, description: '',
        image_url: image ? image.url : '', image_path: image ? image.path : null,
        options: { session: [[1, Math.round(price)]], month: [] }, updated_at: new Date().toISOString()
      }).select(COLS).maybeSingle().then(function (res) {
        if (res.error || !res.data) {
          if (image) c.storage.from(BUCKET).remove([image.path]);     // don't leave an unused photo behind
          throw res.error || new Error('Not saved. Only Owner or Admin accounts can add classes.');
        }
      });
    }).then(function () {
      closeModal();
      toast(name + ' added.');
      return loadClasses();
    }).catch(function (err) {
      console.error('Could not add the class:', err);
      showError(err && err.message ? err.message : 'Could not add the class.');
    }).then(function () { if (saveBtn) saveBtn.disabled = false; });
  });

  render();
  loadClasses();
})();
