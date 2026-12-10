/* GTG Fitness - feedback popup shown to members after they check out.
 * Asks once for every booked session on the day of the visit (once per visit if nothing was booked).
 * Needs setups/supabase-feedback-popup.sql.
 */
(function () {
  'use strict';

  var BUCKET = 'feedback-attachments';
  var MAX_BYTES = 50 * 1024 * 1024;
  var TYPES = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp',
    heic: 'image/heic', heif: 'image/heif', mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm',
    pdf: 'application/pdf', txt: 'text/plain', doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  };
  var client, user, memberId, dialog, current, busy = false;

  function skipKey() { return 'gtg-feedback-skipped:' + memberId; }
  function skipped() {
    try { return JSON.parse(localStorage.getItem(skipKey())) || []; } catch (e) { return []; }
  }
  function skip(key) {
    try { localStorage.setItem(skipKey(), JSON.stringify(skipped().concat(key).slice(-100))); } catch (e) { /* blocked */ }
  }
  function data(result) { if (result.error) throw result.error; return result.data; }
  function manila(value) {                         // { day: 'YYYY-MM-DD', time: 'HH:MM' }
    var s = new Date(value).toLocaleString('sv-SE', { timeZone: 'Asia/Manila' });
    return { day: s.slice(0, 10), time: s.slice(11, 16) };
  }

  async function signIn() {
    client = await window.GTG_SUPABASE_READY;
    user = data(await client.auth.getUser()).user;
    if (!user) return false;
    var account = data(await client.from('tbl_user').select('userid').eq('authid', user.id).maybeSingle());
    if (!account) return false;
    var member = data(await client.from('tbl_member').select('memberid').eq('userid', account.userid).maybeSingle());
    memberId = member && member.memberid;
    return !!memberId;
  }

  // Everything from the last 24 hours of check-outs that has not been rated or skipped.
  async function nextPending() {
    var since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    var visits = data(await client.from('tbl_memberattendance').select('memberattendanceid,timein,timeout')
      .eq('memberid', memberId).gte('timeout', since).order('timeout', { ascending: false }));
    if (!visits.length) return null;

    var payments = data(await client.from('tbl_payment').select('paymentid,item_name,order_details,paymentstatus')
      .eq('memberid', memberId).eq('item_kind', 'calendar'));
    var items = [];
    for (var i = 0; i < visits.length; i++) {
      var visit = visits[i], day = manila(visit.timein).day, left = manila(visit.timeout);
      var started = function (time) { return left.day > day || String(time || '').slice(0, 5) <= left.time; };
      var packages = data(await client.from('package_session').select('*')
        .eq('memberid', memberId).eq('day', day).eq('active', true));
      var booked = packages.filter(function (s) { return s.trainer_status !== 'rejected'; }).map(function (s) {
        return { key: 'p' + s.bookingid + '-' + s.day, type: 'Trainer', target: s.trainer, starts: s.starts,
          label: s.session_type + ' with ' + s.trainer };
      });
      payments.forEach(function (p) {
        var order = p.order_details || {};
        if (order.day !== day || String(p.paymentstatus).toLowerCase() === 'rejected') return;
        booked.push({ key: 'c' + p.paymentid, type: 'Class', target: p.item_name, starts: order.starts,
          label: p.item_name || 'Class session' });
      });
      var attended = booked.filter(function (b) { return started(b.starts); });
      if (!attended.length) {   // nothing booked, or every booking starts after they left -> rate the visit itself
        items.push({ key: 'v' + visit.memberattendanceid, type: 'Facility', target: null, label: 'Gym visit', day: day });
      } else {
        attended.forEach(function (b) { b.day = day; items.push(b); });
      }
    }
    if (!items.length) return null;

    var done = data(await client.from('tbl_feedback').select('session_key').eq('memberid', memberId)
      .in('session_key', items.map(function (x) { return x.key; })))
      .map(function (r) { return r.session_key; }).concat(skipped());
    return items.find(function (x) { return done.indexOf(x.key) === -1; }) || null;
  }

  function build() {
    dialog = document.createElement('dialog');
    dialog.className = 'fbp';
    dialog.setAttribute('aria-labelledby', 'fbp-title');
    var stars = [5, 4, 3, 2, 1].map(function (n) {
      return '<input type="radio" name="fbp-rating" id="fbp-star' + n + '" value="' + n + '">' +
        '<label for="fbp-star' + n + '" aria-label="' + n + ' stars">★</label>';
    }).join('');
    dialog.innerHTML =
      '<form class="fbp__form" novalidate>' +
        '<h2 class="fbp__title" id="fbp-title" tabindex="-1" autofocus>How was your session?</h2>' +
        '<p class="fbp__sub"></p>' +
        '<fieldset class="fbp__field"><legend>Stars for rating:</legend><div class="fbp__stars">' + stars + '</div></fieldset>' +
        '<label class="fbp__field"><span>Share your feedback:</span>' +
          '<textarea rows="4" maxlength="1000" placeholder="Type here..."></textarea></label>' +
        '<div class="fbp__field"><span>Upload picture (optional)</span>' +
          '<label class="fbp__drop"><input type="file" accept="image/*,video/*,.pdf,.doc,.docx,.txt">' +
            '<strong>Choose a photo, video or file</strong><small>Up to 50 MB</small></label>' +
          '<div class="fbp__preview" hidden></div></div>' +
        '<p class="fbp__error" role="alert" hidden></p>' +
        '<div class="fbp__actions">' +
          '<button type="button" class="fbp__btn fbp__btn--ghost">Not now</button>' +
          '<button type="submit" class="fbp__btn">Submit</button>' +
        '</div>' +
      '</form>';
    document.body.appendChild(dialog);
    dialog.querySelector('input[type="file"]').addEventListener('change', preview);
    dialog.querySelector('.fbp__btn--ghost').addEventListener('click', dismiss);
    dialog.addEventListener('cancel', function (e) { e.preventDefault(); dismiss(); });
    dialog.querySelector('form').addEventListener('submit', submit);
  }

  function showError(message) {
    var el = dialog.querySelector('.fbp__error');
    el.textContent = message || '';
    el.hidden = !message;
  }
  function typeOf(file) { return TYPES[file.name.split('.').pop().toLowerCase()] || ''; }

  function clearPreview() {
    var box = dialog.querySelector('.fbp__preview');
    var media = box.querySelector('img,video');
    if (media) URL.revokeObjectURL(media.src);
    box.replaceChildren();
    box.hidden = true;
  }

  function preview() {
    var input = dialog.querySelector('input[type="file"]'), file = input.files[0];
    clearPreview(); showError('');
    if (!file) return;
    var type = typeOf(file);
    if (!type || file.size > MAX_BYTES) {
      input.value = '';
      return showError(!type ? 'That file type is not supported.' : 'The file is larger than 50 MB.');
    }
    var box = dialog.querySelector('.fbp__preview');
    if (/^(image|video)\//.test(type) && !/hei[cf]$/.test(type)) {
      var media = document.createElement(type.indexOf('video') === 0 ? 'video' : 'img');
      media.src = URL.createObjectURL(file);
      if (media.tagName === 'VIDEO') media.controls = true; else media.alt = 'Selected picture';
      box.appendChild(media);
    }
    var name = document.createElement('span'); name.textContent = file.name;
    var remove = document.createElement('button'); remove.type = 'button'; remove.textContent = 'Remove';
    remove.addEventListener('click', function () { input.value = ''; clearPreview(); });
    box.append(name, remove);
    box.hidden = false;
  }

  function open(item) {
    current = item;
    if (!dialog) build();
    dialog.querySelector('form').reset();
    clearPreview(); showError('');
    dialog.querySelector('.fbp__sub').textContent = item.label + ' · ' +
      new Date(item.day + 'T00:00').toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });
    dialog.showModal();
  }

  function close() { clearPreview(); dialog.close(); current = null; }
  function dismiss() {
    if (dialog.querySelector('[type="submit"]').disabled) return;
    skip(current.key);
    close();
  }

  async function submit(event) {
    event.preventDefault();
    var rated = dialog.querySelector('input[name="fbp-rating"]:checked');
    var message = dialog.querySelector('textarea').value.trim();
    var file = dialog.querySelector('input[type="file"]').files[0];
    if (!rated) return showError('Please give a star rating.');
    if (!message) return showError('Please share your feedback.');

    var button = dialog.querySelector('[type="submit"]'), path = null;
    button.disabled = true; button.textContent = 'Sending…'; showError('');
    try {
      if (file) {
        var ext = file.name.split('.').pop().toLowerCase();
        path = user.id + '/' + current.key + '-' + Date.now() + '.' + ext;
        data(await client.storage.from(BUCKET).upload(path, file, { contentType: typeOf(file) }));
      }
      var result = await client.from('tbl_feedback').insert({
        memberid: memberId, session_key: current.key, feedbacktype: current.type,
        target: current.target, rating: Number(rated.value), message: message,
        attachment_path: path, attachment_name: file ? file.name : null,
        attachment_type: file ? typeOf(file) : null
      });
      if (result.error) {
        if (path) await client.storage.from(BUCKET).remove([path]);
        if (result.error.code !== '23505') throw result.error;   // 23505 = already rated in another tab
      }
      close();
      setTimeout(check, 400);                                    // next booked session, if any
    } catch (error) {
      console.error('Could not submit feedback:', error);
      showError('Could not send your feedback. Please try again.');
    } finally {
      button.disabled = false; button.textContent = 'Submit';
    }
  }

  async function check() {
    if (busy || current || document.hidden || document.querySelector('dialog[open]')) return;
    busy = true;
    try {
      if (!memberId && !(await signIn())) return;
      var item = await nextPending();
      if (item && !document.querySelector('dialog[open]')) open(item);
    } catch (error) {
      console.error('Could not check for pending feedback:', error);
    } finally { busy = false; }
  }

  function start() {
    check();
    setInterval(check, 8000);
    document.addEventListener('visibilitychange', check);
  }
  if (document.readyState === 'complete') start(); else window.addEventListener('load', start);
})();
