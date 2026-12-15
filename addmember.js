/* GTG Fitness – Add Member (walk-in registration), used by the admin and owner member pages.
   Needs accounts.js and a button with id="add-member-btn". */
(function () {
  'use strict';

  var openBtn = document.getElementById('add-member-btn');
  if (!openBtn) return;
  if (!window.GTG_ACCOUNTS) {
    openBtn.addEventListener('click', function () {
      alert('Add Member can\u2019t open because accounts.js did not load. Check that it is in the same folder as this page.');
    });
    return;
  }

  function field(id, label, type, attrs, full) {
    return '<div class="mm-field' + (full ? ' acc-full' : '') + '">' +
      '<label class="mm-label" for="' + id + '">' + label + '</label>' +
      '<input type="' + type + '" id="' + id + '" class="mm-input" ' + (attrs || '') + ' /></div>';
  }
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
        field('member-middle', 'Middle name', 'text', 'maxlength="40" autocomplete="off"') +
        field('member-last', 'Last name', 'text', 'maxlength="40" autocomplete="off"') +
        field('member-phone', 'Phone', 'tel', 'maxlength="20" autocomplete="off"') +
        '<div class="mm-field"><label class="mm-label" for="member-sex">Sex' + '</label>' +
          '<select id="member-sex" class="mm-input"><option>Female</option><option>Male</option></select></div>' +
      '</div>' +

      '<p class="acc-heading">Login account</p>' +
      '<div class="acc-grid">' +
        field('member-email', 'Email', 'email', 'maxlength="80" autocomplete="off"', true) +
        field('member-pass', 'Password', 'password', 'maxlength="64" autocomplete="new-password"') +
        field('member-pass2', 'Confirm password', 'password', 'maxlength="64" autocomplete="new-password"') +
        '<label class="acc-show acc-full"><input type="checkbox" id="member-show" /> Show password</label>' +
      '</div>' +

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

  function setPasswordType(type) { $('member-pass').type = type; $('member-pass2').type = type; }

  openBtn.addEventListener('click', function () {
    form.reset(); showError(''); setPasswordType('password');
    saveBtn.disabled = false;
    modal.showModal();
    $('member-first').focus();
  });
  $('member-close').addEventListener('click', function () { modal.close(); });
  $('member-cancel').addEventListener('click', function () { modal.close(); });
  $('member-show').addEventListener('change', function () { setPasswordType(this.checked ? 'text' : 'password'); });

  // "New member" card: slides in at the lower right, pauses, then slides back out
  function notify(m) {
    var old = document.querySelector('.acc-notice');
    if (old) old.remove();

    function add(parent, tag, cls, text) {
      var n = document.createElement(tag);
      if (cls) n.className = cls;
      if (text !== undefined) n.textContent = text;   // textContent keeps typed text from injecting markup
      parent.appendChild(n);
      return n;
    }
    var card = document.createElement('div');
    card.className = 'acc-notice';
    card.setAttribute('role', 'status');
    add(card, 'p', 'acc-notice__title', 'New member account created');
    add(card, 'p', 'acc-notice__name', m.first + ' ' + m.last);
    card.addEventListener('animationend', function () { card.remove(); });
    document.body.appendChild(card);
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

    showError('');
    saveBtn.disabled = true;
    GTG_ACCOUNTS.create({
      role: 'member', first: first, middle: middle, last: last, email: email, phone: phone,
      sex: $('member-sex').value
    }, pass).then(function (account) {
      modal.close();
      notify(account);
    }).catch(function (err) {
      showError(err.message);
      saveBtn.disabled = false;
    });
  });
})();