/* GTG Fitness - Attendance QR (member or trainer).
 * Wires up the "Attendance QR" card that sits to the right of the log table on attendance.html
 * (the card itself is built by attendance-channel.js; load this file AFTER it).
 *
 * "Generate QR" makes a short-lived code containing the member identity. The trainer / front desk can
 * scan it from another device; GTG_ATTENDANCE_QR.scan records the member IN or OUT in the shared log.
 *
 * The active code is kept in localStorage ("gtg_attendance_qr") until the backend is ready. QR images
 * are generated in the browser so member identity is not sent to an external QR service.
 */
(function () {
  'use strict';

  var KEY = 'gtg_attendance_qr';
  var LIFETIME_MS = 5 * 60 * 1000;                 // a code works for 5 minutes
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
    if (Date.now() > payload.exp) return { ok: false, reason: 'QR code expired.' };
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
    var tick = null;

    function show(rec) {
      btn.disabled = true;
      renderCode(rec.code, img).then(function () {
        img.hidden = false; ph.hidden = true;
        box.classList.add('is-ready'); box.classList.remove('is-expired');
        var payload = parseCode(rec.code);
        codeEl.textContent = rec.nonce || (payload && payload.nonce) || rec.code.slice(-8); codeEl.hidden = false;
        timerEl.hidden = false; timerEl.classList.remove('is-expired');
        btn.textContent = 'Generate new QR';
        btn.disabled = false;
        if (hint) hint.textContent = 'Show this code at the gym. It checks you in, and scanning it again checks you out.';
        clearInterval(tick);
        update(rec); tick = setInterval(function () { update(rec); }, 1000);
      }).catch(function (error) {
        btn.disabled = false;
        if (hint) hint.textContent = 'Could not generate the QR code. Check your connection and try again.';
        console.error('Could not generate attendance QR:', error);
      });
    }
    function update(rec) {
      var left = rec.exp - Date.now();
      if (left <= 0) {
        clearInterval(tick);
        box.classList.add('is-expired');
        timerEl.textContent = 'Expired - generate a new QR'; timerEl.classList.add('is-expired');
        return;
      }
      var m = Math.floor(left / 60000), sec = Math.floor((left % 60000) / 1000);
      timerEl.textContent = 'Expires in ' + m + ':' + pad(sec);
    }
    async function generate() {
      var who = me();
      var exp = Date.now() + LIFETIME_MS;
      var nonce = randomPart();
      try {
        var client = await window.GTG_SUPABASE_READY;
        var result = await client.rpc('issue_attendance_code', { p_code: nonce });
        if (result.error) throw result.error;
      } catch (error) {
        if (hint) hint.textContent = 'Could not create attendance code: ' + error.message;
        return;
      }
      var rec = {
        userId: who.userId, name: who.name, exp: exp, nonce: nonce,
        code: nonce
      };
      save(rec); show(rec);
    }

    btn.addEventListener('click', generate);
    var existing = load();
    if (existing && existing.userId === me().userId && existing.exp > Date.now() && /^[A-HJ-NP-Z2-9]{6}$/.test(existing.code)) show(existing);
  }

  document.addEventListener('gtg-attendance-ready', init);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
