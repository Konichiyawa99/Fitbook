/* GTG Fitness - "Scan attendance" button (admin + owner attendance pages).
 *
 * Adds a "Scan attendance" button. By default it sits to the right of "+ Log visitor"; on pages whose
 * attendance block has data-scanner-side it sits inside the QR Scanner card beside the log instead.
 * Tapping it opens the device camera, reads the member's Attendance QR and records it in the shared
 * attendance log (GTG_ATTENDANCE_CHANNEL). Scanning someone who is already in the gym checks them OUT;
 * scanning someone who is not checks them IN.
 *
 * Add to the page AFTER attendance-channel.js (no other changes needed, it injects its own styles):
 *   <script src="attendance-channel.js?v=3"></script>
 *   <script src="attendance-scanner.js"></script>
 *
 * WHAT THE QR CONTAINS  (nothing is hardcoded - connect it to your backend here)
 * ---------------------------------------------------------------------------
 * 1) Backend lookup (recommended). Define this before the script loads; it receives the raw QR text and
 *    returns (or resolves to) the person, or null if the code is invalid / expired:
 *
 *      window.GTG_SCAN_RESOLVER = function (text) {
 *        return fetch('/api/attendance/scan', {
 *          method: 'POST', headers: { 'Content-Type': 'application/json' },
 *          credentials: 'include', body: JSON.stringify({ code: text })
 *        }).then(function (r) { return r.ok ? r.json() : null; });
 *      };
 *      // -> { userId, first, last, actor: 'member'|'trainer'|..., cls: 'Yoga' }
 *
 * 2) No resolver set: the QR text itself is read. These formats work out of the box:
 *      JSON   {"userId":"m_123","first":"Rafaela","last":"Madriaga","actor":"member","cls":"Yoga"}
 *      URL    https://.../checkin?userId=m_123&first=Rafaela&last=Madriaga
 *      Text   "Madriaga, Rafaela"   (plain name)
 */
(function () {
  'use strict';

  var CH = window.GTG_ATTENDANCE_CHANNEL;
  if (!CH) return;                                   // attendance-channel.js must load first

  var STAFF_ACTORS = ['admin', 'owner'];
  var ROLES = ['member', 'nonmember', 'trainer', 'admin', 'owner'];
  var JSQR_URL = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js';           // only used when the browser has no BarcodeDetector
  var COOLDOWN_MS = 4000;                            // ignore the same code if it is scanned again right away

  /* ---------- styles ---------- */
  var css =
    '.ac-scan-btn{display:inline-flex;align-items:center;justify-content:center;gap:.45rem}' +
    '.ac-scan-btn svg{width:18px;height:18px}' +
    '.ac-scan{border:0;border-radius:14px;padding:0;width:min(460px,calc(100vw - 1.5rem));box-shadow:0 20px 50px rgba(0,0,0,.3);font-family:inherit;overflow:hidden}' +
    '.ac-scan::backdrop{background:rgba(10,20,32,.6)}' +
    '.ac-scan__top{display:flex;align-items:center;justify-content:space-between;padding:1rem 1.25rem .6rem}' +
    '.ac-scan__title{margin:0;font-size:1.15rem;font-weight:700}' +
    '.ac-scan__view{position:relative;aspect-ratio:1/1;background:#0b0b0b}' +
    '.ac-scan__view video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}' +
    '.ac-scan__frame{position:absolute;inset:16%;border:3px solid #fff;border-radius:16px;box-shadow:0 0 0 999px rgba(0,0,0,.38);pointer-events:none}' +
    '.ac-scan__msg{margin:0;padding:.85rem 1.25rem;font-size:.92rem;font-weight:600;text-align:center;color:var(--text-muted,#6f6f6f);min-height:2.9rem}' +
    '.ac-scan__msg.is-ok{background:#dff5e1;color:#1f7a2e}' +
    '.ac-scan__msg.is-err{background:#fde7e5;color:#b3261e}' +
    '.ac-scan__flip{position:absolute;top:.7rem;right:.7rem;z-index:2;width:44px;height:44px;border:0;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;padding:0;cursor:pointer;color:#fff;background:rgba(0,0,0,.5);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);-webkit-tap-highlight-color:transparent}.ac-scan__flip svg{width:24px;height:24px}.ac-scan__flip:active{background:rgba(0,0,0,.75)}' +
    '.ac-scan__actions{display:flex;justify-content:flex-end;padding:.25rem 1.25rem 1.1rem}' +
    '.ac-scan__actions .btn{padding:.6rem 1.25rem;font-size:.92rem}';
  var style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  /* ---------- helpers ---------- */
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function todayIso() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function time12(d) { var h = d.getHours(); return (h % 12 || 12) + ':' + pad(d.getMinutes()) + ' ' + (h < 12 ? 'AM' : 'PM'); }
  function pick(o, keys) { for (var i = 0; i < keys.length; i++) { if (o[keys[i]] != null && o[keys[i]] !== '') return o[keys[i]]; } return ''; }

  function toEntry(o) {
    if (!o || typeof o !== 'object') return null;
    var actor = String(pick(o, ['actor', 'role', 'type'])).toLowerCase().replace(/\s+/g, '');
    var e = {
      userId: pick(o, ['userId', 'userid', 'id', 'memberId', 'member_id']) || undefined,
      first: pick(o, ['first', 'firstName', 'first_name']),
      last: pick(o, ['last', 'lastName', 'last_name']),
      name: pick(o, ['name', 'fullName', 'full_name']),
      cls: pick(o, ['cls', 'class', 'className']) || undefined,
      actor: ROLES.indexOf(actor) > -1 ? actor : 'member'
    };
    return (e.userId || e.first || e.last || e.name) ? e : null;
  }

  // default reader for the text inside a QR (used when no GTG_SCAN_RESOLVER is defined)
  function parseText(text) {
    var t = String(text || '').trim();
    if (!t) return null;
    try { var j = JSON.parse(t); if (j && typeof j === 'object') return toEntry(j); } catch (e) { /* not JSON */ }
    try {
      var u = new URL(t), o = {};
      u.searchParams.forEach(function (v, k) { o[k] = v; });
      var fromUrl = toEntry(o);
      if (fromUrl) return fromUrl;
    } catch (e) { /* not a URL */ }
    if (/^[A-Za-z][A-Za-z .,'\-]{1,59}$/.test(t)) return toEntry({ name: t });      // plain name
    return null;
  }

  function resolve(text) {
    if (typeof window.GTG_SCAN_RESOLVER === 'function') {
      return Promise.resolve(window.GTG_SCAN_RESOLVER(text)).then(toEntry);
    }
    return Promise.resolve(parseText(text));
  }

  function record(entry) {
    var who = CH.identity(entry);
    var today = todayIso();
    var inside = CH.list().some(function (r) { return r.userId === who.userId && r.date === today && !r.timeOut; });
    var payload = { actor: who.actor, userId: who.userId, first: who.first, last: who.last, name: who.name, cls: entry.cls };
    if (inside) { CH.checkOut(payload); return { name: who.name, out: true }; }
    CH.checkIn(payload);
    return { name: who.name, out: false };
  }

  /* ---------- decoding (BarcodeDetector, or jsQR as fallback) ---------- */
  var decoderPromise = null;
  function loadScript(src) {
    return new Promise(function (ok, fail) {
      var s = document.createElement('script');
      s.src = src; s.onload = ok; s.onerror = function () { fail(new Error('Could not load the QR reader.')); };
      document.head.appendChild(s);
    });
  }
  function getDecoder(video) {
    if (decoderPromise) return decoderPromise;
    var det = null;
    try { if ('BarcodeDetector' in window) det = new window.BarcodeDetector({ formats: ['qr_code'] }); } catch (e) { det = null; }   // iOS: missing or no QR support -> use jsQR
    if (det) {
      decoderPromise = Promise.resolve(function () {
        return det.detect(video).then(function (r) { return r && r[0] ? r[0].rawValue : null; }, function () { return null; });
      });
    } else {
      decoderPromise = (window.jsQR ? Promise.resolve() : loadScript(JSQR_URL)).then(function () {
        var canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true });
        return function () {
          var w = video.videoWidth, h = video.videoHeight;
          if (!w || !h) return Promise.resolve(null);
          var scale = Math.min(1, 640 / w);
          canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale);
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          var img = ctx.getImageData(0, 0, canvas.width, canvas.height);
          var code = window.jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
          return Promise.resolve(code ? code.data : null);
        };
      });
    }
    decoderPromise.catch(function () { decoderPromise = null; });
    return decoderPromise;
  }

  /* ---------- scanner dialog ---------- */
  var dlg = null, video, msg, flipBtn, stream = null, running = false, lastText = '', lastAt = 0, busy = false, session = 0;
  // Which camera to use: 'environment' = back camera (default), 'user' = front camera. Remembered on this device.
  var FACING_KEY = 'gtg_scan_facing';
  function loadFacing() { try { return localStorage.getItem(FACING_KEY) === 'user' ? 'user' : 'environment'; } catch (e) { return 'environment'; } }
  function saveFacing(v) { try { localStorage.setItem(FACING_KEY, v); } catch (e) { /* storage blocked */ } }
  var facing = loadFacing();


  // iOS Safari is picky: try the preferred lens first, then fall back to any camera if the constraint is rejected.
  function openStream(face) {
    var md = navigator.mediaDevices;
    return md.getUserMedia({ video: { facingMode: { ideal: face } }, audio: false }).catch(function (err) {
      if (err && (err.name === 'NotAllowedError' || err.name === 'SecurityError')) throw err;
      return md.getUserMedia({ video: true, audio: false });
    });
  }
  function playVideo(v) {
    v.muted = true; v.autoplay = true; v.setAttribute('playsinline', ''); v.setAttribute('webkit-playsinline', '');
    var p = v.play();
    return (p && p.catch ? p.catch(function (e) { if (e && e.name === 'AbortError') return; throw e; }) : Promise.resolve())
      .then(function () {
        if (v.readyState >= 1 && v.videoWidth) return;
        return new Promise(function (ok) { v.addEventListener('loadedmetadata', ok, { once: true }); setTimeout(ok, 2000); });
      });
  }

  function setMsg(text, kind) {
    msg.textContent = text;
    msg.className = 'ac-scan__msg' + (kind ? ' is-' + kind : '');
  }

  function stop() {
    running = false; session++;                      // session++ cancels any camera start that is still loading
    if (stream) { stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; }
    if (video) video.srcObject = null;
  }

  // After a successful scan: turn the camera off right away (so the same QR is never read twice),
  // leave the confirmation on screen for a moment, then close the dialog.
  var closeTimer = null;
  function closeAfterSuccess() {
    stop();
    clearTimeout(closeTimer);
    closeTimer = setTimeout(function () { if (dlg && dlg.open) dlg.close(); }, 1200);
  }

  function onCode(text) {
    var now = Date.now();
    if (busy || (text === lastText && now - lastAt < COOLDOWN_MS)) return;
    lastText = text; lastAt = now; busy = true;
    if (typeof window.GTG_ATTENDANCE_SCAN === 'function') {
      Promise.resolve().then(function () { return window.GTG_ATTENDANCE_SCAN(text); })
        .then(function (result) {
          setMsg('\u2713 ' + result.name + ' checked ' + (result.action === 'out' ? 'out' : 'in'), 'ok');
          closeAfterSuccess();
        }).catch(function (error) { setMsg(error.message || 'Could not record attendance.', 'err'); })
        .then(function () { busy = false; });
      return;
    }
    if (window.GTG_ATTENDANCE_QR && window.GTG_ATTENDANCE_QR.isAttendanceCode(text)) {
      Promise.resolve().then(function () {
        return window.GTG_ATTENDANCE_QR.scan(text);
      }).then(function (result) {
        if (!result.ok) { setMsg(result.reason, 'err'); return; }
        setMsg('\u2713 ' + result.name + (result.action === 'out' ? ' checked out' : ' checked in') + ' \u00b7 ' + time12(new Date()), 'ok');
        if (navigator.vibrate) navigator.vibrate(80);
        closeAfterSuccess();
      }).catch(function () {
        setMsg('Could not record attendance. Please try again.', 'err');
      }).then(function () { busy = false; });
      return;
    }
    resolve(text).then(function (entry) {
      if (!entry) { setMsg('That QR code is not recognised.', 'err'); return; }
      var r = record(entry);
      setMsg((r.out ? '\u2713 ' + r.name + ' checked out' : '\u2713 ' + r.name + ' checked in') + ' \u00b7 ' + time12(new Date()), 'ok');
      if (navigator.vibrate) navigator.vibrate(80);
      closeAfterSuccess();
    }).catch(function () {
      setMsg('Could not read that QR code. Please try again.', 'err');
    }).then(function () { busy = false; });
  }

  function loop(decode) {
    var last = 0;
    (function tick(ts) {
      if (!running) return;
      if (ts - last > 150 && video.readyState >= 2) {
        last = ts;
        decode().then(function (text) { if (text && running) onCode(text); });
      }
      requestAnimationFrame(tick);
    })(0);
  }

  function updateFlip() {
    if (!flipBtn) return;
    var label = facing === 'environment' ? 'Switch to front camera' : 'Switch to back camera';
    flipBtn.setAttribute('aria-label', label); flipBtn.title = label;
  }

  function start() {
    setMsg('Starting camera\u2026');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setMsg('The camera is not available here. Open this page over HTTPS in a browser that supports the camera.', 'err');
      return;
    }
    lastText = ''; lastAt = 0; busy = false;
    var mine = ++session;
    openStream(facing)
      .then(function (s) {
        if (mine !== session) { s.getTracks().forEach(function (t) { t.stop(); }); return null; }   // closed or switched while loading
        stream = s; video.srcObject = s;
        return playVideo(video);
      })
      .then(function () { return mine === session ? getDecoder(video) : null; })
      .then(function (decode) {
        if (!decode || mine !== session || !stream) return;
        running = true;
        setMsg('Point the camera at a QR code.');
        loop(decode);
      })
      .catch(function (err) {
        if (mine !== session) return;
        stop();
        var denied = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
        setMsg(denied ? 'Camera permission was blocked. Allow camera access in your browser settings and try again.'
                      : (err && err.message) || 'Could not start the camera.', 'err');
      });
  }

  function build() {
    dlg = document.createElement('dialog');
    dlg.className = 'ac-scan';
    dlg.setAttribute('aria-labelledby', 'ac-scan-title');
    dlg.innerHTML =
      '<div class="ac-scan__top"><h3 class="ac-scan__title" id="ac-scan-title">Scan attendance</h3></div>' +
      '<div class="ac-scan__view"><video playsinline muted></video><div class="ac-scan__frame" aria-hidden="true"></div>' +
        '<button type="button" class="ac-scan__flip" data-flip><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 7h-3.2l-1.3-2h-7L7.2 7H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1V8a1 1 0 0 0-1-1z"></path><path d="M15.5 12.5a3.5 3.5 0 0 0-6.2-2.2L8.5 11.2M8.5 15a3.5 3.5 0 0 0 6.2 2.2l.8-.9"></path><path d="M8.5 9v2.2h2.2M15.5 17v-2.2h-2.2"></path></svg></button></div>' +
      '<p class="ac-scan__msg" role="status" aria-live="polite"></p>' +
      '<div class="ac-scan__actions"><button type="button" class="btn ac-btn-ghost" data-close>Close</button></div>';
    document.body.appendChild(dlg);
    video = dlg.querySelector('video');
    video.muted = true; video.setAttribute('playsinline', '');
    msg = dlg.querySelector('.ac-scan__msg');
    flipBtn = dlg.querySelector('[data-flip]');
    updateFlip();
    flipBtn.addEventListener('click', function () {
      facing = facing === 'environment' ? 'user' : 'environment';
      saveFacing(facing); updateFlip();
      stop(); start();                                    // restart the camera on the other lens
    });
    dlg.querySelector('[data-close]').addEventListener('click', function () { dlg.close(); });
    dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener('close', stop);
  }

  function open() {
    if (!dlg) build();
    clearTimeout(closeTimer);
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
    start();
  }

  /* ---------- button ---------- */
  var ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">' +
    '<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"></path>' +
    '<path d="M4 12h16"></path></svg>';

  function addButton() {
    var host = document.querySelector('[data-attendance-channel]');
    if (!host || STAFF_ACTORS.indexOf(host.getAttribute('data-actor')) === -1) return true;   // not an admin/owner page: nothing to do
    // Side layout: the button lives in the QR Scanner card. Otherwise it sits next to "+ Log visitor".
    var slot = host.querySelector('[data-scan-slot]');
    var target = slot || host.querySelector('.ac-bar__actions');
    if (!target) return false;                                                                // page not built yet
    if (host.querySelector('[data-scan-btn]')) return true;
    var b = document.createElement('button');
    b.type = 'button';
    b.className = (slot ? 'btn btn-navy qr-card__btn ' : 'btn btn-navy ') + 'ac-scan-btn';
    b.setAttribute('data-scan-btn', '');
    b.innerHTML = ICON + '<span>Scan attendance</span>';
    b.addEventListener('click', open);
    target.appendChild(b);
    return true;
  }

  function init() {
    if (addButton()) return;
    var host = document.querySelector('[data-attendance-channel]');
    if (!host || !window.MutationObserver) return;
    var mo = new MutationObserver(function () { if (addButton()) mo.disconnect(); });
    mo.observe(host, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();