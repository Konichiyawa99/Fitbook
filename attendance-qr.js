/* GTG Fitness - Attendance QR (member or trainer).
 * Wires up the "Attendance QR" card that sits to the right of the log table on attendance.html
 * (the card itself is built by attendance-channel.js; load this file AFTER it).
 *
 * "Generate QR" makes a code that stays valid until the front desk scans it (then the database deletes it). The trainer / front desk can
 * scan it from another device; GTG_ATTENDANCE_QR.scan records the member IN or OUT in the shared log.
 *
 * The active code is kept in localStorage ("gtg_attendance_qr") until the backend is ready. QR images
 * are generated in the browser so member identity is not sent to an external QR service.
 */
(function () {
  'use strict';

  var KEY = 'gtg_attendance_qr';
  var CHECK_EVERY_MS = 4000;                       // how often the card asks the database if the code was scanned
  var PREFIX = 'GTGATT';
  var QR_CODE_URL = 'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js';
  var qrCodePromise = null;

  function $(id) { return document.getElementById(id); }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function randomPart() {
    var a = new Uint8Array(6), out = '';
    (window.crypto || window.msCrypto).getRandomValues(a);
    for (var i = 0; i < a.length; i++) out += 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[a[i] % 32];
    return out;
  }
  function load() { try { return JSON.parse(localStorage.getItem(KEY)); } catch (e) { return null; } }
  function save(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) { /* storage blocked */ } }
  function me() {
    var ch = window.GTG_ATTENDANCE_CHANNEL;
    var host = document.querySelector('[data-attendance-channel]');
    var actor = host && host.dataset.actor === 'trainer' ? 'trainer' : 'member';
    return ch && ch.identity ? ch.identity({ actor: actor }) : { userId: actor, name: actor };
  }
  function parseCode(codeText) {
    try {
      var payload = JSON.parse(String(codeText || ''));
      if (!payload || payload.type !== PREFIX || payload.actor !== 'member' ||
          typeof payload.exp !== 'number' || !payload.userId ||
          !(payload.name || payload.first || payload.last)) return null;
      return payload;
    } catch (e) { return null; }
  }
  function loadQrCode() {
    if (window.QRCode) return Promise.resolve();
    if (!qrCodePromise) {
      qrCodePromise = new Promise(function (resolve, reject) {
        var script = document.createElement('script');
        script.src = QR_CODE_URL;
        script.onload = resolve;
        script.onerror = function () { reject(new Error('Could not load the QR code generator.')); };
        document.head.appendChild(script);
      });
      qrCodePromise.catch(function () { qrCodePromise = null; });
    }
    return qrCodePromise;
  }
  function renderCode(text, img) {
    return loadQrCode().then(function () {
      var target = document.createElement('div');
      new window.QRCode(target, {
        text: text,
        width: 220,
        height: 220,
        correctLevel: window.QRCode.CorrectLevel.M
      });
      var canvas = target.querySelector('canvas');
      var generatedImage = target.querySelector('img');
      if (canvas) img.src = canvas.toDataURL('image/png');
      else if (generatedImage) img.src = generatedImage.src;
      else throw new Error('The QR code could not be rendered.');
    });
  }

  /* ---------- scanner side ---------- */
  // The member identity is carried in the short-lived QR so it can be read on another device.
  function scan(codeText) {
    var payload = parseCode(codeText);
    if (!payload) return { ok: false, reason: 'Not a GTG attendance QR.' };
    var ch = window.GTG_ATTENDANCE_CHANNEL;
    if (!ch) return { ok: false, reason: 'Attendance is not available.' };
    var entry = {
      actor: 'member', userId: payload.userId, first: payload.first,
      last: payload.last, name: payload.name, cls: payload.cls || 'Gym use'
    };
    var who = ch.identity(entry);
    var inside = ch.list().some(function (r) { return r.userId === who.userId && !r.timeOut && r.date === todayIso(); });
    if (inside) ch.checkOut(entry);
    else ch.checkIn(entry);
    return { ok: true, userId: who.userId, name: who.name, action: inside ? 'out' : 'in' };
  }
  function todayIso() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }

  window.GTG_ATTENDANCE_QR = { scan: scan, current: load, isAttendanceCode: function (text) { return !!parseCode(text); } };

  /* ---------- member card ---------- */
  function init() {
    var box = $('qr-box'), img = $('qr-img'), ph = $('qr-placeholder'), codeEl = $('qr-code'),
        timerEl = $('qr-timer'), btn = $('qr-generate'), hint = $('qr-hint');
    if (!box || !btn) return;                      // card not on this page
    if (btn.dataset.qrBound) return;
    btn.dataset.qrBound = '1';
    var poll = null;

    function reset(message) {                      // back to the empty "Generate QR" state
      clearInterval(poll); poll = null; current = null;
      save(null);
      img.hidden = true; img.removeAttribute('src'); ph.hidden = false;
      box.classList.remove('is-ready', 'is-expired');
      codeEl.hidden = true; codeEl.textContent = '';
      timerEl.hidden = true; timerEl.textContent = '';
      btn.textContent = 'Generate QR'; btn.disabled = false;
      if (hint && message) hint.textContent = message;
    }
    // The database deletes the code the moment staff scan it. Ask it whether the code is still there.
    async function stillActive(code) {
      var client = await window.GTG_SUPABASE_READY;
      var result = await client.rpc('attendance_code_active', { p_code: code });
      if (result.error) throw result.error;
      return result.data === true;
    }
    var current = null;
    async function check() {
      var rec = current;
      if (!rec) return;
      try {
        if (!(await stillActive(rec.code)) && current === rec) reset('You are checked out. Generate a new QR the next time you visit.');
      } catch (e) { /* offline or signed out: keep showing the code and try again */ }
    }
    function watch(rec) {
      clearInterval(poll);
      current = rec;
      poll = setInterval(check, CHECK_EVERY_MS);
    }
    document.addEventListener('visibilitychange', function () { if (!document.hidden) check(); });

    function show(rec) {
      btn.disabled = true;
      renderCode(rec.code, img).then(function () {
        img.hidden = false; ph.hidden = true;
        box.classList.add('is-ready'); box.classList.remove('is-expired');
        codeEl.textContent = rec.nonce || rec.code.slice(-8); codeEl.hidden = false;
        timerEl.hidden = false; timerEl.classList.remove('is-expired');
        timerEl.textContent = 'Valid until you check out';
        btn.textContent = 'Generate new QR';
        btn.disabled = false;
        if (hint) hint.textContent = 'Show this code at the gym. The front desk scans it to check you in, and scans the same code again to check you out. It is deleted after check-out.';
        watch(rec);
      }).catch(function (error) {
        btn.disabled = false;
        if (hint) hint.textContent = 'Could not generate the QR code. Check your connection and try again.';
        console.error('Could not generate attendance QR:', error);
      });
    }
    async function generate() {
      var who = me();
      var nonce = randomPart();
      try {
        var client = await window.GTG_SUPABASE_READY;
        var result = await client.rpc('issue_attendance_code', { p_code: nonce });
        if (result.error) throw result.error;
      } catch (error) {
        if (hint) hint.textContent = 'Could not create attendance code: ' + error.message;
        return;
      }
      var rec = { userId: who.userId, name: who.name, nonce: nonce, code: nonce };
      save(rec); show(rec);
    }

    btn.addEventListener('click', generate);
    // Coming back to the page: show the saved code again, but only if it has not been scanned yet.
    var existing = load();
    if (existing && existing.userId === me().userId && /^[A-HJ-NP-Z2-9]{6}$/.test(existing.code)) {
      stillActive(existing.code).then(function (active) {
        if (active) show(existing); else save(null);
      }).catch(function () { show(existing); });   // can't reach the database: show it anyway
    }
  }

  document.addEventListener('gtg-attendance-ready', init);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
