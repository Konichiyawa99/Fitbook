/* GTG Fitness - shared announcements
   Include on admin / owner, member and trainer dashboards:
   <link rel="stylesheet" href="announcements.css" />
   <script src="announcements.js"></script>
   and put <div id="announcements-root" data-mode="admin"></div>                     (admin / owner)
   or      <div id="announcements-root" data-mode="view" data-role="member"></div>    (member)
   or      <div id="announcements-root" data-mode="view" data-role="trainer"></div>   (trainer)

   Rules:
   - The poster chooses who sees it (All / Trainers / Members) and when it expires.
   - A posted announcement CAN'T be edited.
   - It can be removed (X, top right) until it expires; after that it is locked and hidden from members / trainers.
*/

(function () {
  var TABLE = 'tbl_announcement';
  var MAX_LEN = 200;
  var MAX_TITLE = 60;
  var DEFAULT_LIFETIME = 24 * 60 * 60 * 1000;   // default expiry suggested in the form, and for older announcements saved without one
  var AUDIENCES = [['all', 'All'], ['trainer', 'Trainers'], ['member', 'Members']];
  var AUD_LABEL = { all: 'Everyone', trainer: 'Trainers only', member: 'Members only' };

  function fromRow(row) {
    return {
      id: row.announcementid,
      title: row.title,
      author: row.author,
      text: row.message,
      audience: row.audience,
      createdAt: new Date(row.created_at).getTime(),
      expiresAt: new Date(row.expires_at).getTime()
    };
  }

  function supabaseReady() {
    if (window.GTG_AUTH_READY) {
      return window.GTG_AUTH_READY.then(function (result) {
        if (result.error) throw result.error;
        if (!result.client) throw new Error('Supabase authentication is not available.');
        return result.client;
      });
    }
    if (window.GTG_SUPABASE_READY) return Promise.resolve(window.GTG_SUPABASE_READY);
    return new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = 'supabase-client.js';
      script.onload = function () { resolve(window.GTG_SUPABASE_READY); };
      script.onerror = function () { reject(new Error('Could not load supabase-client.js.')); };
      document.head.appendChild(script);
    });
  }

  function postedAt(ts) {
    return new Date(ts).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  }

  function expiresAt(a) { return a.expiresAt || (a.createdAt + DEFAULT_LIFETIME); }
  function msLeft(a) { return expiresAt(a) - Date.now(); }
  function audienceOf(a) { return a.audience === 'trainer' || a.audience === 'member' ? a.audience : 'all'; }

  // value for <input type="datetime-local"> in local time
  function toLocalInput(ts) {
    var d = new Date(ts), p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function fmtLeft(ms) {
    var m = Math.max(1, Math.ceil(ms / 60000));
    if (m < 60) return m + ' min';
    var h = Math.floor(m / 60), r = m % 60;
    if (h >= 48) return Math.floor(h / 24) + ' days';
    return h + 'h' + (r ? ' ' + r + 'm' : '');
  }

  var ICON = {
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path></svg>',
    lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"></rect><path d="M8 11V8a4 4 0 0 1 8 0v3"></path></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"></path><path d="M8 6V4h8v2"></path><path d="M6 6l1 14h10l1-14"></path></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"></path></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="M12 11v5"></path><path d="M12 8h.01"></path></svg>'
  };

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;   // textContent keeps announcements safe from HTML injection
    return n;
  }
  function withIcon(tag, cls, icon, text) {
    var n = el(tag, cls);
    var i = el('span', 'ann__icon'); i.innerHTML = icon; i.setAttribute('aria-hidden', 'true');
    n.appendChild(i);
    n.appendChild(el('span', '', text));
    return n;
  }

  async function init(root) {
    var admin = root.getAttribute('data-mode') === 'admin';
    var author = '';
    var role = root.getAttribute('data-role') || '';   // 'member' | 'trainer' (viewers only)
    root.classList.add('ann');

    var client;
    var list = [];
    var form, titleInput, input, counter, listEl, audience = 'all', expiryInput;
    var status = el('p', 'ann__empty');
    status.setAttribute('role', 'alert');
    status.hidden = true;
    root.appendChild(status);

    function showError(message) {
      status.textContent = message || '';
      status.hidden = !message;
    }

    function commit() { renderList(); }

    function buildItem(a) {
      var locked = msLeft(a) <= 0;
      var item = el('article', 'ann__item' + (admin && locked ? ' ann__item--locked' : ''));

      // simple X, top right (admin / owner, only while the announcement is still active)
      if (admin && !locked) {
        var del = el('button', 'ann__x');
        del.type = 'button';
        del.setAttribute('aria-label', 'Remove announcement' + (a.title ? ': ' + a.title : ''));
        del.innerHTML = ICON.close;
        del.addEventListener('click', async function () {
          if (msLeft(a) <= 0) { renderList(); return; }   // it expired while the page was open
          if (!window.confirm('Remove this announcement? This cannot be undone.')) return;
          del.disabled = true;
          try {
            var result = await client.from(TABLE).delete().eq('announcementid', a.id);
            if (result.error) throw result.error;
            list = list.filter(function (x) { return x.id !== a.id; });
            showError('');
            commit();
          } catch (error) {
            console.error('Could not delete the announcement:', error);
            showError(error.message || 'Could not remove this announcement.');
            del.disabled = false;
          }
        });
        item.appendChild(del);
      }

      var head = el('header', 'ann__header');
      if (a.title) head.appendChild(el('h4', 'ann__title', a.title));
      head.appendChild(el('p', 'ann__meta', 'Posted by ' + (a.author || author) + ' \u2022 ' + postedAt(a.createdAt)));
      item.appendChild(head);
      item.appendChild(el('p', 'ann__text', a.text));

      if (admin) {
        var foot = el('footer', 'ann__foot');
        var aud = audienceOf(a);
        foot.appendChild(el('span', 'ann__badge ann__badge--' + aud, AUD_LABEL[aud]));
        if (locked) {
          foot.appendChild(withIcon('span', 'ann__status', ICON.lock, 'Expired \u2022 locked'));
        } else {
          var left = msLeft(a);
          foot.appendChild(withIcon('span', 'ann__status' + (left < 3600000 ? ' ann__status--soon' : ''), ICON.clock,
            'Expires in ' + fmtLeft(left)));
        }
        item.appendChild(foot);
      }
      return item;
    }

    function renderList() {
      listEl.innerHTML = '';
      var shown = list.filter(function (a) {
        if (admin) return true;                          // admin / owner see everything, including expired
        if (msLeft(a) <= 0) return false;                // expired: hidden from members / trainers
        var aud = audienceOf(a);
        return aud === 'all' || !role || aud === role;   // audience filter
      });
      if (!shown.length) {
        listEl.appendChild(el('p', 'ann__empty',
          admin ? 'Nothing posted yet. Write an announcement above.' : 'No announcements today.'));
        return;
      }
      shown.sort(function (a, b) { return b.createdAt - a.createdAt; }).forEach(function (a) {
        listEl.appendChild(buildItem(a));
      });
    }

    if (admin) {
      form = el('form', 'ann__form');
      titleInput = el('input', 'ann__field ann__field--title');
      titleInput.type = 'text';
      titleInput.maxLength = MAX_TITLE;
      titleInput.placeholder = 'Title (optional)';
      titleInput.setAttribute('aria-label', 'Announcement title');
      titleInput.autocomplete = 'off';

      input = el('textarea', 'ann__field ann__field--text');
      input.rows = 3;
      input.maxLength = MAX_LEN;
      input.placeholder = 'Write an announcement for members and trainers';
      input.setAttribute('aria-label', 'New announcement');

      // who can see it
      var audWrap = el('div', 'ann__opt');
      audWrap.appendChild(el('span', 'ann__label', 'Show to'));
      var seg = el('div', 'ann__seg');
      seg.setAttribute('role', 'radiogroup');
      seg.setAttribute('aria-label', 'Who can view this announcement');
      AUDIENCES.forEach(function (o) {
        var b = el('button', 'ann__seg-btn', o[1]);
        b.type = 'button';
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', o[0] === audience ? 'true' : 'false');
        b.addEventListener('click', function () {
          audience = o[0];
          Array.prototype.forEach.call(seg.children, function (c, i) {
            c.setAttribute('aria-checked', AUDIENCES[i][0] === audience ? 'true' : 'false');
          });
        });
        seg.appendChild(b);
      });
      audWrap.appendChild(seg);

      // when it expires
      var expWrap = el('label', 'ann__opt');
      expWrap.appendChild(el('span', 'ann__label', 'Expires on'));
      expiryInput = el('input', 'ann__field ann__field--date');
      expiryInput.type = 'datetime-local';
      expiryInput.setAttribute('aria-label', 'Announcement expiry date and time');
      expiryInput.value = toLocalInput(Date.now() + DEFAULT_LIFETIME);
      expiryInput.min = toLocalInput(Date.now());
      expWrap.appendChild(expiryInput);

      var rule = withIcon('p', 'ann__rule', ICON.info,
        'Once posted, an announcement can\u2019t be edited. You can remove it until it expires; after that it is locked.');

      var row = el('div', 'ann__row');
      counter = el('span', 'ann__count', '0/' + MAX_LEN);
      var post = el('button', 'ann__post', 'Post');
      post.type = 'submit';
      row.appendChild(counter);
      row.appendChild(post);

      form.appendChild(titleInput);
      form.appendChild(input);
      form.appendChild(audWrap);
      form.appendChild(expWrap);
      form.appendChild(rule);
      form.appendChild(row);
      root.appendChild(form);

      input.addEventListener('input', function () {
        counter.textContent = input.value.length + '/' + MAX_LEN;
      });
      titleInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); input.focus(); }
      });
      // Enter posts, Shift+Enter makes a new line
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); }
      });
      form.addEventListener('submit', async function (e) {
        e.preventDefault();
        var text = input.value.trim();
        if (!text) { input.focus(); return; }
        var exp = expiryInput.value ? new Date(expiryInput.value).getTime() : NaN;
        if (!(exp > Date.now())) {
          expiryInput.setCustomValidity('Pick an expiry date and time in the future.');
          expiryInput.reportValidity();
          expiryInput.setCustomValidity('');
          return;
        }
        var post = form.querySelector('.ann__post');
        post.disabled = true;
        try {
          var result = await client.from(TABLE).insert({
            title: titleInput.value.trim(),
            author: author,
            message: text,
            audience: audience,
            expires_at: new Date(exp).toISOString()
          }).select('announcementid,title,author,message,audience,created_at,expires_at').single();
          if (result.error) throw result.error;
          list.unshift(fromRow(result.data));
          titleInput.value = '';
          expiryInput.value = toLocalInput(Date.now() + DEFAULT_LIFETIME);
          expiryInput.min = toLocalInput(Date.now());
          input.value = '';
          counter.textContent = '0/' + MAX_LEN;
          showError('');
          commit();
        } catch (error) {
          console.error('Could not post the announcement:', error);
          showError(error.message || 'Could not post this announcement.');
        } finally {
          post.disabled = false;
        }
      });
    }

    listEl = el('div', 'ann__list');
    listEl.setAttribute('aria-live', 'polite');
    root.appendChild(listEl);
    try {
      client = await supabaseReady();
      if (admin) {
        var authResult = await client.auth.getUser();
        if (authResult.error) throw authResult.error;
        if (!authResult.data.user) throw new Error('Sign in to manage announcements.');
        var userResult = await client.from('tbl_user')
          .select('username')
          .eq('authid', authResult.data.user.id)
          .maybeSingle();
        if (userResult.error) throw userResult.error;
        author = (userResult.data && userResult.data.username) || authResult.data.user.email || '';
        if (!author) throw new Error('Your account does not have a display name.');
      }
      var records = await client.from(TABLE)
        .select('announcementid,title,author,message,audience,created_at,expires_at')
        .order('created_at', { ascending: false });
      if (records.error) throw records.error;
      list = (records.data || []).map(fromRow);
      showError('');
      renderList();
    } catch (error) {
      console.error('Could not load announcements from Supabase:', error);
      showError(error.message || 'Could not load announcements from Supabase.');
      if (form) form.querySelector('.ann__post').disabled = true;
    }

    // Keeps the "can be removed for ..." countdown fresh and locks cards when their deadline passes
    setInterval(renderList, 30000);
  }

  document.addEventListener('DOMContentLoaded', function () {
    var root = document.getElementById('announcements-root');
    if (root) init(root);
  });
})();