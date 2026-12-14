/* ownerpayments.js: the owner checks member payments and marks them verified / rejected.
 * Reads and writes the same records the member pages use (payment-store.js). */
(function () {
  'use strict';

  var P = window.GTG_PAYMENTS;
  var list  = document.getElementById('owner-body');
  var empty = document.getElementById('owner-empty');
  var title = document.getElementById('list-title');
  var tabs  = document.querySelectorAll('[data-tab]');
  if (!list || !P) return;

  var want = 'pending';
  var TITLES = { pending: 'Pending verification', verified: 'Verified payments', rejected: 'Rejected payments', all: 'All payments' };

  var F = P.filters({
    month: document.getElementById('month-filter'),
    year: document.getElementById('year-filter'),
    category: document.getElementById('category-filter')
  }, function () { render(); });

  function peso(n) { return '\u20B1' + Number(n).toLocaleString('en-PH'); }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function initials(name) {
    name = String(name || '?').trim();
    var parts = name.split(',');
    var first, last;
    if (parts.length > 1) { first = parts[1].trim(); last = parts[0].trim(); }
    else { var w = name.split(/\s+/); first = w[0]; last = w.length > 1 ? w[w.length - 1] : ''; }
    return ((first[0] || '') + (last[0] || '')).toUpperCase() || '?';
  }

  function button(text, act, id, kind) {
    var b = el('button', 'owner-btn' + (kind ? ' owner-btn--' + kind : ''), text);
    b.type = 'button';
    b.setAttribute('data-act', act);
    b.setAttribute('data-id', id);
    return b;
  }

  function renderCounts() {
    var c = P.counts();
    ['pending', 'verified', 'rejected'].forEach(function (k) {
      document.getElementById('count-' + k).textContent = c[k];
    });
    document.getElementById('count-all').textContent = c.pending + c.verified + c.rejected;
  }

  function card(p) {
    var row = el('article', 'pay-card pay-card--' + p.status);

    // who + when
    var who = el('div', 'pay-card__who');
    who.appendChild(el('span', 'pay-card__avatar', initials(p.member)));
    var nm = el('div', 'pay-card__who-text');
    nm.appendChild(el('p', 'pay-card__name', p.member));
    nm.appendChild(el('p', 'pay-card__date', P.fmtDate(p.createdAt)));
    who.appendChild(nm);
    row.appendChild(who);

    // what + how
    var what = el('div', 'pay-card__what');
    what.appendChild(el('p', 'pay-card__order', p.className + (p.category ? ' \u00B7 ' + p.category : '')));
    var meta = el('p', 'pay-card__meta');
    meta.appendChild(el('span', 'pay-card__via', p.via || '\u2014'));
    var ref = el('span', 'pay-card__ref');
    ref.appendChild(document.createTextNode('Ref no. '));
    ref.appendChild(el('code', '', p.reference || '\u2014'));
    meta.appendChild(ref);
    what.appendChild(meta);
    row.appendChild(what);

    // amount + status
    var money = el('div', 'pay-card__money');
    money.appendChild(el('p', 'pay-card__amount', peso(p.amount)));
    money.appendChild(el('span', 'status-pill status-pill--' + p.status, P.LABEL[p.status] || p.status));
    row.appendChild(money);

    // actions
    if (p.status === 'pending') {
      var act = el('div', 'owner-actions');
      act.appendChild(button('Verify', 'verified', p.id));
      act.appendChild(button('Reject', 'rejected', p.id, 'ghost'));
      row.appendChild(act);
    }
    return row;
  }

  function render() {
    renderCounts();
    title.textContent = TITLES[want];
    var inStatus = P.list().filter(function (p) { return want === 'all' || p.status === want; });
    F.refresh(P.list());
    var items = inStatus.filter(F.match);

    list.textContent = '';
    empty.hidden = items.length > 0;
    items.forEach(function (p) { list.appendChild(card(p)); });
  }

  Array.prototype.forEach.call(tabs, function (t) {
    t.addEventListener('click', function () {
      want = t.getAttribute('data-tab');
      Array.prototype.forEach.call(tabs, function (o) {
        var on = o === t;
        o.classList.toggle('is-active', on);
        o.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      render();
    });
  });

  list.addEventListener('click', async function (e) {
    var b = e.target.closest('button[data-act]');
    if (!b) return;
    var id = b.getAttribute('data-id');
    var current = P.get(id);
    var decision = b.getAttribute('data-act');
    if (!current || current.status !== 'pending' || (decision !== 'verified' && decision !== 'rejected')) return;
    b.disabled = true;
    try {
      await P.rpc('review_payment',{p_id:Number(id),p_expected:current.status,p_status:decision});
      await reload();
    } catch (err) { window.alert(err.message || 'Payment status could not be updated.'); }
    finally { b.disabled = false; }
  });

  async function reload() { await P.refresh(true); render(); }
  P.watch(reload,function (err) { list.textContent = err.message || 'Could not load payments.'; empty.hidden = true; });
})();
