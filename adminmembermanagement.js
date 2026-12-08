/* GTG Fitness – Members Management (admin + owner)
   Shows the class list ("gtg_classes"), lets staff search it, add a class, and open a class to see its members.
   - Admin opens adminclassmembers.html, owner opens ownerclassmembers.html (set with data-members-page on .mm).
   - Classes made in Class Management appear here automatically (adminclassmanagement.js keeps "gtg_classes" in step).
   - A class added here is also added to the class catalog ("gtg_class_catalog") when that exists, and is marked
     manual so Class Management keeps it. Member totals come from "gtg_class_members". */
(function () {
  'use strict';

  var CLS_KEY = 'gtg_classes';
  var CAT_KEY = 'gtg_class_catalog';
  var MEM_KEY = 'gtg_class_members';
  var PH = 'https://i.pinimg.com/';
  var STARTER = [
    { id: 'boxing',    name: 'Boxing',    photo: PH + '1200x/d4/c5/a4/d4c5a4438599eb6fb4c52210479ea360.jpg' },
    { id: 'muaythai',  name: 'Muay Thai', photo: PH + '736x/72/93/ce/7293cedcc7bf9d2b996e9acaaba9a259.jpg' },
    { id: 'taekwondo', name: 'Taekwondo', photo: PH + '736x/26/75/8b/26758b26cda1b16782177c32a150c38d.jpg' },
    { id: 'zumba',     name: 'Zumba',     photo: PH + '736x/c5/f8/05/c5f80547860391d2309782b42af1b9e3.jpg' },
    { id: 'yoga',      name: 'Yoga',      photo: PH + '736x/9d/f2/8a/9df28a982202124136a5773fd8564171.jpg' }
  ];
  var CHEVRON = '<svg class="mm-row__chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"></path></svg>';

  function $(id) { return document.getElementById(id); }
  var root = document.querySelector('.mm');
  var listEl = $('mm-list'), emptyEl = $('mm-empty'), summaryEl = $('mm-summary'), searchEl = $('mm-search');
  if (!root || !listEl) return;
  var membersPage = root.getAttribute('data-members-page') || 'adminclassmembers.html';

  var modal = $('class-modal'), form = $('class-form'), nameEl = $('class-name'), errEl = $('class-error');
  var fileEl = $('class-photo'), previewBox = $('class-photo-preview'), previewImg = previewBox.querySelector('img');
  var pickBtn = $('class-photo-pick'), clearBtn = $('class-photo-clear');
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

  /* ---------- data ---------- */
  function load() {
    var list = readJSON(CLS_KEY, null);
    if (!Array.isArray(list)) {
      var cat = readJSON(CAT_KEY, null);
      var src = Array.isArray(cat) && cat.length
        ? cat.filter(function (c) { return c && c.id !== 'gym' && c.name; }).map(function (c) { return { id: c.id || slugify(c.name), name: c.name, photo: c.img || '' }; })
        : STARTER;
      list = src.map(function (c) { return { id: c.id, name: c.name, emoji: '', photo: c.photo, members: 0 }; });
    }
    // "Gym Use" is listed like a class (it has subscribers too) but lives in the member store only, not in gtg_classes
    if (!list.some(function (c) { return c.id === 'gym'; })) list.push({ id: 'gym', name: 'Gym Use', emoji: '', photo: '', members: 0 });
    var store = window.GTG_MEMBERS ? window.GTG_MEMBERS.load() : readJSON(MEM_KEY, {});
    return list.map(function (c) {
      var n = Array.isArray(store[c.id]) ? store[c.id].length : Number(c.members) || 0;
      return { id: c.id, name: c.name, emoji: c.emoji || '', photo: c.photo || '', members: n, manual: !!c.manual };
    });
  }
  var classes = load();

  function persist() {
    return writeJSON(CLS_KEY, classes.filter(function (c) { return c.id !== 'gym'; }).map(function (c) {
      var o = { id: c.id, name: c.name, emoji: c.emoji, photo: c.photo, members: c.members };
      if (c.manual) o.manual = true;
      return o;
    }));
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
    emptyEl.textContent = classes.length ? 'No class matches \u201C' + searchEl.value.trim() + '\u201D.' : 'No classes yet. Use Add Class to create one.';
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

  $('add-class-btn').addEventListener('click', openModal);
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

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var name = nameEl.value.trim();
    if (!name) { showError('Enter a class name.'); nameEl.focus(); return; }
    var id = slugify(name);
    if (!id) { showError('Use letters or numbers in the class name.'); return; }
    if (classes.some(function (c) { return c.id === id || c.name.toLowerCase() === name.toLowerCase(); })) {
      showError('A class with that name already exists.'); return;
    }
    classes.push({ id: id, name: name, emoji: '', photo: photoData, members: 0, manual: true });
    if (!persist()) { classes.pop(); showError('Could not save (the photo may be too large).'); return; }

    // also add it to the class catalog when that already exists, so Class Management lists it too
    var cat = readJSON(CAT_KEY, null);
    if (Array.isArray(cat) && !cat.some(function (c) { return c && c.id === id; })) {
      cat.push({ id: id, name: name, desc: '', img: photoData, sessions: [], months: [] });
      writeJSON(CAT_KEY, cat);
    }
    closeModal();
    render();
    toast(name + ' added.');
  });

  // Add Member saved someone: recount and redraw
  document.addEventListener('gtg:members-changed', function () { classes = load(); render(); });

  render();
})();
