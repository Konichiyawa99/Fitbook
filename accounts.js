/* GTG Fitness – login accounts (members and staff), stored in localStorage under "gtg_accounts".
   Passwords are never saved as plain text, only as a salted PBKDF2 hash.
   Browser-only storage is fine for a prototype; a live system needs a server and database. */
(function () {
  'use strict';

  var KEY = 'gtg_accounts';

  function list() {
    try { var v = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  }
  function save(all) {
    try { localStorage.setItem(KEY, JSON.stringify(all)); }
    catch (e) { throw new Error('Could not save. Browser storage may be full.'); }
  }
  function clean(email) { return String(email || '').trim().toLowerCase(); }
  function findByEmail(email) {
    return list().filter(function (a) { return a.email === clean(email); })[0] || null;
  }
  function findById(id) { return list().filter(function (a) { return a.id === id; })[0] || null; }

  function toHex(buf) {
    return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  function hash(password, saltHex) {
    if (!window.crypto || !crypto.subtle) {
      return Promise.reject(new Error('Open the site on https or localhost to create accounts.'));
    }
    var salt = new Uint8Array(saltHex.match(/../g).map(function (h) { return parseInt(h, 16); }));
    return crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits'])
      .then(function (key) {
        return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt, iterations: 100000 }, key, 256);
      })
      .then(toHex);
  }
  function newSalt() { return toHex(crypto.getRandomValues(new Uint8Array(16))); }
  function taken(email, exceptId) {
    var a = findByEmail(email);
    return !!a && a.id !== exceptId;
  }
  var TAKEN = 'That email already has an account.';

  function create(data, password) {
    if (taken(data.email)) return Promise.reject(new Error(TAKEN));
    var salt = newSalt();
    return hash(password, salt).then(function (h) {
      if (taken(data.email)) throw new Error(TAKEN);
      var all = list();
      var account = Object.assign({ active: true }, data, {
        id: 'a' + Date.now() + Math.floor(Math.random() * 1000),
        email: clean(data.email), salt: salt, hash: h, createdAt: new Date().toISOString()
      });
      all.push(account);
      save(all);
      return account;
    });
  }

  // Leave password empty to keep the current one
  function update(id, changes, password) {
    if (changes.email && taken(changes.email, id)) return Promise.reject(new Error(TAKEN));
    var salt = password ? newSalt() : '';
    return (password ? hash(password, salt) : Promise.resolve('')).then(function (h) {
      var all = list();
      var a = all.filter(function (x) { return x.id === id; })[0];
      if (!a) throw new Error('Account not found.');
      Object.assign(a, changes);
      a.email = clean(a.email);
      if (h) { a.salt = salt; a.hash = h; }
      save(all);
      return a;
    });
  }

  function remove(id) { save(list().filter(function (a) { return a.id !== id; })); }

  // For your login page: resolves to the account, or null if the email/password is wrong or inactive
  function verify(email, password) {
    var a = findByEmail(email);
    if (!a || !a.active) return Promise.resolve(null);
    return hash(password, a.salt).then(function (h) { return h === a.hash ? a : null; });
  }

  window.GTG_ACCOUNTS = {
    list: list, findByEmail: findByEmail, findById: findById,
    create: create, update: update, remove: remove, verify: verify
  };
})();
