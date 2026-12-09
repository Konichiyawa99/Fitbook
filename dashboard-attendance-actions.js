/* GTG Fitness - dashboard attendance quick actions (admin + owner dashboards)
 * Fills <div class="stat-actions" data-attendance-actions></div> with two buttons:
 *   1) Scan attendance  - opens the camera and reads the member's Attendance QR
 *   2) Enter code       - type the attendance code instead of scanning
 *
 * Both go through the SAME path your attendance pages already use:
 *   window.GTG_ATTENDANCE_QR.isAttendanceCode(text) / .scan(text)  ->  { ok, name, action:'in'|'out', reason }
 * so load this AFTER the script that defines GTG_ATTENDANCE_QR (the one the attendance pages use).
 *
 * Optional backend hook for the typed code (if it is not the same as the QR text):
 *   window.GTG_ATTENDANCE_CODE_SUBMIT = function (code) {
 *     return fetch('/api/attendance/code', { method:'POST', credentials:'include',
 *       headers:{'Content-Type':'application/json'}, body: JSON.stringify({ code: code }) })
 *       .then(function (r) { return r.json(); });          // -> { ok, name, action:'in'|'out', reason }
 *   };
 * After every successful check-in/out, 'gtg:attendance-changed' is dispatched on document so the
 * "Attendees Today" number and the audit card can refresh.
 */
(function () {
  'use strict';
  var host = document.querySelector('[data-attendance-actions]');
  if (!host) return;

  var JSQR_URL = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js';
  var COOLDOWN_MS = 4000;

  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function time12(d) { var h = d.getHours(); return (h % 12 || 12) + ':' + pad(d.getMinutes()) + ' ' + (h < 12 ? 'AM' : 'PM'); }

  /* ---- shared: submit text (from QR or typed) ---- */
  function submit(text, typed) {
    if (window.GTG_SUPABASE_READY) {
      return window.GTG_SUPABASE_READY.then(function (client) {
        return client.rpc('redeem_attendance_code', { p_code: String(text || '').trim().toUpperCase() });
      }).then(function (response) {
        if (response.error) return { ok: false, reason: response.error.message };
        document.dispatchEvent(new Event('gtg:attendance-changed'));
        return { ok: true, name: response.data.name, action: response.data.action };
      });
    }
    var Q = window.GTG_ATTENDANCE_QR;
    var job;
    if (typed && typeof window.GTG_ATTENDANCE_CODE_SUBMIT === 'function') job = window.GTG_ATTENDANCE_CODE_SUBMIT(text);
    else if (Q && typeof Q.scan === 'function') job = Q.scan(text);
    else return Promise.resolve({ ok: false, reason: 'Attendance is not connected yet.' });
    return Promise.resolve(job).then(function (r) {
      r = r || { ok: false, reason: 'That code is not recognised.' };
      if (r.ok) document.dispatchEvent(new Event('gtg:attendance-changed'));
      return r;
    });
  }
  function okText(r) { return '\u2713 ' + r.name + (r.action === 'out' ? ' checked out' : ' checked in') + ' \u00b7 ' + time12(new Date()); }

  /* ---- buttons ---- */
  host.innerHTML =
    '<button type="button" class="btn btn-navy ac-scan-btn" data-scan>' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"></path><path d="M4 12h16"></path></svg>' +
      '<span>Scan attendance</span></button>' +
    '<button type="button" class="btn btn-navy ac-scan-btn" data-code>' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="2"></rect><path d="M7 10h.01M11 10h.01M15 10h.01M7 14h10"></path></svg>' +
      '<span>Enter code</span></button>';

  function openDialog(d) { if (d.showModal) d.showModal(); else d.setAttribute('open', ''); }

  /* ================= 1) camera scanner ================= */
  var sd, video, smsg, flipBtn, stream = null, running = false, lastText = '', lastAt = 0, busy = false, decoderPromise = null, session = 0;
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

  function setMsg(el, text, kind) { el.textContent = text; el.className = 'ac-scan__msg' + (kind ? ' is-' + kind : ''); }

  function loadScript(src) {
    return new Promise(function (ok, fail) {
      var s = document.createElement('script'); s.src = src; s.onload = ok;
      s.onerror = function () { fail(new Error('Could not load the QR reader.')); };
      document.head.appendChild(s);
    });
  }
  function getDecoder() {
    if (decoderPromise) return decoderPromise;
    decoderPromise = (window.jsQR ? Promise.resolve() : loadScript(JSQR_URL)).then(function () {
        var c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true });
        return function () {
          var w = video.videoWidth, h = video.videoHeight; if (!w || !h) return Promise.resolve(null);
          var sc = Math.min(1, 640 / w); c.width = Math.round(w * sc); c.height = Math.round(h * sc);
          x.drawImage(video, 0, 0, c.width, c.height);
          var img = x.getImageData(0, 0, c.width, c.height);
          var code = window.jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
          return Promise.resolve(code ? code.data : null);
        };
      }).catch(function (error) {
        if (!window.BarcodeDetector) throw error;
        var detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        return function () { return detector.detect(video).then(function (codes) {
          return codes && codes[0] ? codes[0].rawValue : null;
        }); };
      });
    decoderPromise.catch(function () { decoderPromise = null; });
    return decoderPromise;
  }

  function stopCam() {
    running = false; session++;                      // session++ cancels any camera start that is still loading
    if (stream) { stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; }
    if (video) video.srcObject = null;
  }
  // After a successful scan: turn the camera off right away (so the same QR is never read twice),
  // leave the confirmation on screen for a moment, then close the dialog.
  var closeTimer = null;
  function closeAfterSuccess() {
    stopCam();
    clearTimeout(closeTimer);
    closeTimer = setTimeout(function () { if (sd && sd.open) sd.close(); }, 1200);
  }
  function onCode(text) {
    var now = Date.now();
    if (busy || (text === lastText && now - lastAt < COOLDOWN_MS)) return;
    lastText = text; lastAt = now; busy = true;
    submit(text, false).then(function (r) {
      if (!r.ok) { setMsg(smsg, r.reason || 'That QR code is not recognised.', 'err'); return; }
      setMsg(smsg, okText(r), 'ok'); if (navigator.vibrate) navigator.vibrate(80);
      closeAfterSuccess();
    }).catch(function () { setMsg(smsg, 'Could not record attendance. Please try again.', 'err'); })
      .then(function () { busy = false; });
  }
  function loop(decode) {
    var last = 0;
    (function tick(ts) {
      if (!running) return;
      if (ts - last > 150 && video.readyState >= 2) { last = ts; decode().then(function (t) { if (t && running) onCode(t); }).catch(function (error) { setMsg(smsg, error.message || 'Could not read the camera.', 'err'); }); }
      requestAnimationFrame(tick);
    })(0);
  }
  function updateFlip() {
    if (!flipBtn) return;
    var label = facing === 'environment' ? 'Switch to front camera' : 'Switch to back camera';
    flipBtn.setAttribute('aria-label', label); flipBtn.title = label;
  }
  function startCam() {
    setMsg(smsg, 'Starting camera\u2026');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setMsg(smsg, 'The camera is not available here. Open this page over HTTPS in a browser that supports the camera.', 'err'); return;
    }
    lastText = ''; lastAt = 0; busy = false;
    var mine = ++session;
    openStream(facing)
      .then(function (s) {
        if (mine !== session) { s.getTracks().forEach(function (t) { t.stop(); }); return null; }   // closed or switched while loading
        stream = s; video.srcObject = s; return playVideo(video);
      })
      .then(function () { return mine === session ? getDecoder() : null; })
      .then(function (decode) { if (!decode || mine !== session || !stream) return; running = true; setMsg(smsg, 'Point the camera at a QR code.'); loop(decode); })
      .catch(function (err) {
        if (mine !== session) return;
        stopCam();
        var denied = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
        setMsg(smsg, denied ? 'Camera permission was blocked. Allow camera access in your browser settings and try again.'
                            : (err && err.message) || 'Could not start the camera.', 'err');
      });
  }
  function openScan() {
    if (!sd) {
      sd = document.createElement('dialog'); sd.className = 'ac-scan'; sd.setAttribute('aria-labelledby', 'ac-scan-title');
      sd.innerHTML =
        '<div class="ac-scan__top"><h3 class="ac-scan__title" id="ac-scan-title">Scan attendance</h3></div>' +
        '<div class="ac-scan__view"><video playsinline muted></video><div class="ac-scan__frame" aria-hidden="true"></div>' +
        '<button type="button" class="ac-scan__flip" data-flip><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 7h-3.2l-1.3-2h-7L7.2 7H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1V8a1 1 0 0 0-1-1z"></path><path d="M15.5 12.5a3.5 3.5 0 0 0-6.2-2.2L8.5 11.2M8.5 15a3.5 3.5 0 0 0 6.2 2.2l.8-.9"></path><path d="M8.5 9v2.2h2.2M15.5 17v-2.2h-2.2"></path></svg></button></div>' +
        '<p class="ac-scan__msg" role="status" aria-live="polite"></p>' +
        '<div class="ac-scan__actions"><button type="button" class="btn ac-btn-ghost" data-close>Close</button></div>';
      document.body.appendChild(sd);
      video = sd.querySelector('video'); video.muted = true; video.setAttribute('playsinline', '');
      smsg = sd.querySelector('.ac-scan__msg');
      flipBtn = sd.querySelector('[data-flip]');
      updateFlip();
      flipBtn.addEventListener('click', function () {
        facing = facing === 'environment' ? 'user' : 'environment';
        saveFacing(facing); updateFlip();
        stopCam(); startCam();                              // restart the camera on the other lens
      });
      sd.querySelector('[data-close]').addEventListener('click', function () { sd.close(); });
      sd.addEventListener('click', function (e) { if (e.target === sd) sd.close(); });
      sd.addEventListener('close', stopCam);
    }
    clearTimeout(closeTimer);
    openDialog(sd); startCam();
  }

  /* ================= 2) enter code ================= */
  var cd, cinput, cmsg, cbtn;
  function openCode() {
    if (!cd) {
      cd = document.createElement('dialog'); cd.className = 'ac-scan'; cd.setAttribute('aria-labelledby', 'ac-code-title');
      cd.innerHTML =
        '<form method="dialog" data-form novalidate>' +
        '<div class="ac-scan__top"><h3 class="ac-scan__title" id="ac-code-title">Enter attendance code</h3>' +
        '</div>' +
        '<input class="ac-scan__code" type="text" inputmode="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="64" placeholder="CODE" aria-label="Attendance code" />' +
        '<p class="ac-scan__msg" role="status" aria-live="polite"></p>' +
        '<div class="ac-scan__actions"><button type="button" class="btn ac-btn-ghost" data-close>Close</button>' +
        '<button type="submit" class="btn btn-navy ac-scan-btn" data-go>Submit</button></div></form>';
      document.body.appendChild(cd);
      cinput = cd.querySelector('.ac-scan__code'); cmsg = cd.querySelector('.ac-scan__msg'); cbtn = cd.querySelector('[data-go]');
      cd.querySelector('[data-close]').addEventListener('click', function () { cd.close(); });
      cd.addEventListener('click', function (e) { if (e.target === cd) cd.close(); });
      cd.querySelector('[data-form]').addEventListener('submit', function (e) {
        e.preventDefault();
        var code = cinput.value.trim();
        if (!code) { setMsg(cmsg, 'Please enter a code.', 'err'); return; }
        cbtn.disabled = true; setMsg(cmsg, 'Checking\u2026');
        submit(code, true).then(function (r) {
          if (!r.ok) { setMsg(cmsg, r.reason || 'That code is not recognised.', 'err'); return; }
          setMsg(cmsg, okText(r), 'ok'); cinput.value = ''; cinput.focus();
        }).catch(function () { setMsg(cmsg, 'Could not record attendance. Please try again.', 'err'); })
          .then(function () { cbtn.disabled = false; });
      });
    }
    setMsg(cmsg, ''); cinput.value = '';
    openDialog(cd); setTimeout(function () { cinput.focus(); }, 50);
  }

  host.querySelector('[data-scan]').addEventListener('click', openScan);
  host.querySelector('[data-code]').addEventListener('click', openCode);
})();
