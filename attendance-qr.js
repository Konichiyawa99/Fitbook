/* GTG Fitness - Attendance QR (member).
 * Wires up the "Attendance QR" card that sits to the right of the log table on attendance.html
 * (the card itself is built by attendance-channel.js; load this file AFTER it).
 *
 * "Generate QR" makes a short-lived code for the signed-in member. The trainer / front desk scans it and the
 * scanner calls  GTG_ATTENDANCE_QR.scan(codeText)  which checks the code and then checks the member IN,
 * or OUT if they are already inside. Check-in / out is NOT done with buttons on the page any more.
 *
 * The active code is kept in localStorage ("gtg_attendance_qr") until the backend is ready.
 */
(function () {
  'use strict';

  var KEY = 'gtg_attendance_qr';
  var LIFETIME_MS = 5 * 60 * 1000;                 // a code works for 5 minutes
  var PREFIX = 'GTGATT';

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
    return ch && ch.identity ? ch.identity({ actor: 'member' }) : { userId: 'member', name: 'Member' };
  }

  /* ---------- scanner side ---------- */
  // codeText looks like  GTGATT|<userId>|<random>  ->  { ok, reason, userId, action }
  function scan(codeText) {
    var rec = load(), parts = String(codeText || '').split('|');
    if (parts.length !== 3 || parts[0] !== PREFIX) return { ok: false, reason: 'Not a GTG attendance QR.' };
    if (!rec || rec.code !== codeText) return { ok: false, reason: 'QR code not recognised.' };
    if (Date.now() > rec.exp) return { ok: false, reason: 'QR code expired.' };
    var ch = window.GTG_ATTENDANCE_CHANNEL, log = window.GTG_ATTENDANCE;
    if (!ch) return { ok: false, reason: 'Attendance is not available.' };
    var inside = ch.list().some(function (r) { return r.userId === rec.userId && !r.timeOut && r.date === todayIso(); });
    if (inside) {
      if (log) log.checkOut(); else ch.checkOut({ actor: 'member', userId: rec.userId, name: rec.name });
      return { ok: true, userId: rec.userId, action: 'out' };
    }
    if (log) log.log({ cls: 'Gym use' }); else ch.checkIn({ actor: 'member', userId: rec.userId, name: rec.name, cls: 'Gym use' });
    return { ok: true, userId: rec.userId, action: 'in' };
  }
  function todayIso() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }

  window.GTG_ATTENDANCE_QR = { scan: scan, current: load };

  /* ---------- member card ---------- */
  function init() {
    var box = $('qr-box'), img = $('qr-img'), ph = $('qr-placeholder'), codeEl = $('qr-code'),
        timerEl = $('qr-timer'), btn = $('qr-generate'), hint = $('qr-hint');
    if (!box || !btn) return;                      // card not on this page
    var tick = null;

    function show(rec) {
      img.src = 'https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=0&data=' + encodeURIComponent(rec.code);
      img.hidden = false; ph.hidden = true;
      box.classList.add('is-ready'); box.classList.remove('is-expired');
      codeEl.textContent = rec.code.split('|')[2]; codeEl.hidden = false;
      timerEl.hidden = false; timerEl.classList.remove('is-expired');
      btn.textContent = 'Generate new QR';
      if (hint) hint.textContent = 'Show this code at the gym. It checks you in, and scanning it again checks you out.';
      clearInterval(tick);
      update(rec); tick = setInterval(function () { update(rec); }, 1000);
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
    function generate() {
      var who = me();
      var rec = { userId: who.userId, name: who.name, code: PREFIX + '|' + who.userId + '|' + randomPart(), exp: Date.now() + LIFETIME_MS };
      save(rec); show(rec);
    }

    btn.addEventListener('click', generate);
    var existing = load();
    if (existing && existing.userId === me().userId && existing.exp > Date.now()) show(existing);   // keep it after a refresh
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
