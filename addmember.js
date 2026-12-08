/* GTG Fitness – Add Member (walk-in registration), used by the admin and owner member pages.
   Needs memberdata.js, accounts.js and a button with id="add-member-btn". */
(function () {
  'use strict';

  var openBtn = document.getElementById('add-member-btn');
  if (!openBtn) return;
  if (!window.GTG_ACCOUNTS || !window.GTG_MEMBERS) {
    openBtn.addEventListener('click', function () {
      alert('Add Member can\u2019t open because ' + (window.GTG_ACCOUNTS ? 'memberdata.js' : 'accounts.js') +
            ' did not load. Check that it is in the same folder as this page.');
    });
    return;
  }
  var GM = window.GTG_MEMBERS;

  function field(id, label, type, attrs, full) {
    return '<div class="mm-field' + (full ? ' acc-full' : '') + '">' +
      '<label class="mm-label" for="' + id + '">' + label + '</label>' +
      '<input type="' + type + '" id="' + id + '" class="mm-input" ' + (attrs || '') + ' /></div>';
  }
  var optional = ' <span class="mm-optional">(optional)</span>';

  var modal = document.createElement('dialog');
  modal.className = 'mm-modal mm-modal--member';
  modal.setAttribute('aria-labelledby', 'member-modal-title');
  modal.innerHTML =
    '<form class="mm-form" id="member-form" novalidate>' +
      '<div class="mm-form__header"><h2 id="member-modal-title">Add New Member</h2>' +
        '<button type="button" class="mm-form__close" id="member-close" aria-label="Close">&times;</button></div>' +

      '<p class="acc-heading">Personal details</p>' +
      '<div class="acc-grid">' +
        field('member-first', 'First name', 'text', 'maxlength="40" autocomplete="off"') +
        field('member-middle', 'Middle name' + optional, 'text', 'maxlength="40" autocomplete="off"') +
        field('member-last', 'Last name', 'text', 'maxlength="40" autocomplete="off"') +
        field('member-phone', 'Phone' + optional, 'tel', 'maxlength="20" autocomplete="off"') +
        field('member-birth', 'Birthdate' + optional, 'date') +
        '<div class="mm-field"><label class="mm-label" for="member-sex">Sex' + optional + '</label>' +
          '<select id="member-sex" class="mm-input"><option value="">Select</option><option>Female</option><option>Male</option></select></div>' +
      '</div>' +

      '<p class="acc-heading">Login account</p>' +
      '<div class="acc-grid">' +
        field('member-email', 'Email', 'email', 'maxlength="80" autocomplete="off"', true) +
        field('member-pass', 'Password', 'password', 'maxlength="64" autocomplete="new-password"') +
        field('member-pass2', 'Confirm password', 'password', 'maxlength="64" autocomplete="new-password"') +
        '<label class="acc-show acc-full"><input type="checkbox" id="member-show" /> Show password</label>' +
      '</div>' +

      '<p class="acc-heading">Body measurements</p>' +
      '<div class="acc-grid">' +
        field('member-height', 'Height (cm)', 'number', 'min="100" max="250" step="0.1" inputmode="decimal"') +
        field('member-weight', 'Weight (kg)', 'number', 'min="25" max="300" step="0.1" inputmode="decimal"') +
      '</div>' +
      '<p class="acc-bmi" id="member-bmi" aria-live="polite"></p>' +

      '<p class="acc-heading">Class</p>' +
      '<div class="mm-field"><label class="mm-label" for="member-class">Enroll in' + optional + '</label>' +
        '<select id="member-class" class="mm-input"></select></div>' +

      '<p class="mm-form__error" id="member-error" role="alert" hidden></p>' +
      '<div class="mm-form__actions">' +
        '<button type="button" class="mm-btn mm-btn--ghost" id="member-cancel">Cancel</button>' +
        '<button type="submit" class="mm-btn mm-btn--primary" id="member-save">Create account</button>' +
      '</div>' +
    '</form>';
  document.body.appendChild(modal);

  function $(id) { return document.getElementById(id); }
  var form = $('member-form'), errEl = $('member-error'), saveBtn = $('member-save');

  function val(id) { return $(id).value.trim().replace(/\s+/g, ' '); }
  function showError(msg, id) { errEl.textContent = msg; errEl.hidden = !msg; if (id) $(id).focus(); }

  function bmi() {
    var h = Number($('member-height').value), w = Number($('member-weight').value);
    if (!(h >= 100 && h <= 250 && w >= 25 && w <= 300)) return null;
    var v = Math.round((w / Math.pow(h / 100, 2)) * 10) / 10;
    var cat = v < 18.5 ? 'Underweight' : v < 25 ? 'Normal' : v < 30 ? 'Overweight' : 'Obese';
    return { height: h, weight: w, value: v, category: cat };
  }
  function showBmi() {
    var b = bmi();
    $('member-bmi').textContent = b ? 'BMI: ' + b.value.toFixed(1) + ' (' + b.category + ')' : 'BMI: enter height and weight';
  }
  function setPasswordType(type) { $('member-pass').type = type; $('member-pass2').type = type; }

  // Rebuilt on every open so newly added classes are listed
  function fillClasses() {
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem('gtg_classes')); } catch (e) { /* use the starter classes */ }
    var ids = Array.isArray(saved) ? saved.map(function (c) { return c.id; }) : Object.keys(GM.CLASS_NAMES);
    if (ids.indexOf('gym') === -1) ids.push('gym');
    var select = $('member-class');
    select.textContent = '';
    select.add(new Option('No class yet', ''));
    ids.forEach(function (id) {
      select.add(new Option(GM.className(id) + (id === 'gym' ? ' (1 month)' : ' (10 sessions)'), id));
    });
  }

  // The class lists match people by name, so two different people can't share one
  function nameTaken(person, email) {
    var store = GM.load();
    return GM.memberships(store, person).some(function (x) {
      return x.classId === $('member-class').value || String(x.entry.email).toLowerCase() !== email.toLowerCase();
    });
  }

  function ageFrom(iso) {
    if (!iso) return '';
    var b = GM.parseISO(iso), now = new Date();
    var age = now.getFullYear() - b.getFullYear();
    if (now < new Date(now.getFullYear(), b.getMonth(), b.getDate())) age--;
    return String(age);
  }

  function enroll(classId, account) {
    var store = GM.load(), end = '';
    if (classId === 'gym') {
      var d = new Date();
      d.setMonth(d.getMonth() + 1);
      end = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
    }
    (store[classId] || (store[classId] = [])).push({
      id: 'w-' + account.id, last: account.last, first: account.first, photo: '',
      age: ageFrom(account.birthdate), gender: account.sex, contact: account.phone, email: account.email,
      height: account.heightCm + ' cm', weight: account.weightKg + ' kg', bmi: account.bmi.toFixed(1),
      trainer: GM.COACH[classId] || '', sessions: classId === 'gym' ? null : 10,
      plan: classId === 'gym' ? '1 Month Subscription' : '',
      start: GM.todayISO(), end: end, lastActive: '', attended: []
    });
    if (!GM.save(store)) {
      GTG_ACCOUNTS.remove(account.id);
      throw new Error('Could not save. Browser storage may be full.');
    }
    document.dispatchEvent(new CustomEvent('gtg:members-changed'));
  }

  openBtn.addEventListener('click', function () {
    fillClasses();
    form.reset(); showError(''); showBmi(); setPasswordType('password');
    saveBtn.disabled = false;
    modal.showModal();
    $('member-first').focus();
  });
  $('member-close').addEventListener('click', function () { modal.close(); });
  $('member-cancel').addEventListener('click', function () { modal.close(); });
  $('member-show').addEventListener('change', function () { setPasswordType(this.checked ? 'text' : 'password'); });
  $('member-height').addEventListener('input', showBmi);
  $('member-weight').addEventListener('input', showBmi);

  var toastTimer;
  function toast(msg) {
    var t = $('mm-toast');
    if (!t) return;
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 2600);
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var first = val('member-first'), middle = val('member-middle'), last = val('member-last');
    var phone = val('member-phone'), email = val('member-email');
    var pass = $('member-pass').value;

    if (!first) return showError('Enter a first name.', 'member-first');
    if (!last) return showError('Enter a last name.', 'member-last');
    if (phone && !/^[0-9+()\-\s]{7,20}$/.test(phone)) return showError('Check the phone number.', 'member-phone');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showError('Enter a valid email address.', 'member-email');
    if (pass.length < 8) return showError('Password must be at least 8 characters.', 'member-pass');
    if (pass !== $('member-pass2').value) return showError('Passwords do not match.', 'member-pass2');
    var b = bmi();
    if (!b) return showError('Enter a height (100–250 cm) and weight (25–300 kg).', 'member-height');

    if (nameTaken({ first: first, last: last }, email)) {
      return showError('A member with this name is already listed.', 'member-first');
    }
    var classId = $('member-class').value;

    showError('');
    saveBtn.disabled = true;
    GTG_ACCOUNTS.create({
      role: 'member', first: first, middle: middle, last: last, email: email, phone: phone,
      birthdate: $('member-birth').value, sex: $('member-sex').value,
      heightCm: b.height, weightKg: b.weight, bmi: b.value, bmiCategory: b.category
    }, pass).then(function (account) {
      if (classId) enroll(classId, account);
      modal.close();
      toast('Account created for ' + first + ' ' + last + '.');
    }).catch(function (err) {
      showError(err.message);
      saveBtn.disabled = false;
    });
  });
})();
