/* Shared front-desk and receipt checkout. The server prices the purchase and
   returns its pending payment ID before the receipt or follow-up is shown. */
(function () {
  'use strict';

  var CHANNELS = {
    gcash: 'GCash',
    maya:  'Maya',
    bank:  'Bank Transfer',
    desk:  'Pay at Front Desk'
  };

  var dialog, els = {}, order = null, base = null, choices = null, mode = null;

  function peso(n) { return '\u20B1' + Number(n).toLocaleString('en-PH'); }

  function build() {
    dialog = document.createElement('dialog');
    dialog.className = 'payment-modal booking-modal';
    dialog.id = 'checkout-modal';
    dialog.innerHTML = [
'<div class="payment-modal__inner" id="co-form-view">',
'  <div class="payment-modal__header">',
'    <h2>Payment</h2>',
'    <button type="button" class="payment-modal__close" aria-label="Close" data-co-close>',
'      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"></path></svg>',
'    </button>',
'  </div>',
'  <div class="order-summary">',
'    <ul class="order-summary__list" id="co-summary-list"></ul>',
'    <p class="order-summary__total"><span>Total</span> <strong id="co-summary-total">\u20B10</strong></p>',
'  </div>',
'  <div class="field-group" id="co-mode-group" hidden>',
'    <label id="co-mode-label">Payment option:</label>',
'    <div class="channel-grid" role="radiogroup" aria-labelledby="co-mode-label">',
'      <label class="channel-option"><input type="radio" name="co-mode" value="0" checked /><span class="channel-option__text" id="co-mode-text-0">Full Payment</span></label>',
'      <label class="channel-option"><input type="radio" name="co-mode" value="1" /><span class="channel-option__text" id="co-mode-text-1">Pay for This Session</span></label>',
'    </div>',
'  </div>',
'  <div class="field-group">',
'    <label id="co-method-label">Select Payment Channel:</label>',
'    <div class="channel-grid" role="radiogroup" aria-labelledby="co-method-label">',
'      <label class="channel-option"><input type="radio" name="co-method" value="gcash" checked />',
'        <img class="gcash-logo" src="https://upload.wikimedia.org/wikipedia/commons/5/52/GCash_logo.svg" alt="GCash" /></label>',
'      <label class="channel-option"><input type="radio" name="co-method" value="maya" />',
'        <span class="channel-option__text channel-option__text--maya">maya</span></label>',
'      <label class="channel-option"><input type="radio" name="co-method" value="bank" />',
'        <span class="channel-option__text">Bank Transfer</span></label>',
'      <label class="channel-option"><input type="radio" name="co-method" value="desk" />',
'        <span class="channel-option__text">Pay at Front Desk</span></label>',
'    </div>',
'  </div>',
'  <label for="co-email" class="visually-hidden">Email</label>',
'  <input type="email" id="co-email" class="input-native" placeholder="Email" autocomplete="email" />',
'  <div id="co-gcash-panel">',
'    <p class="field-hint">Scan the GCash QR, pay the total shown above, then enter your payment reference.</p>',
'    <input type="text" id="co-gcash-ref" class="input-native" maxlength="50" placeholder="Payment reference" aria-label="Payment reference" />',
'  </div>',
'  <div id="co-maya-panel" hidden>',
'    <p class="field-hint">Use the gym’s Maya details from the front desk, then enter your payment reference.</p>',
'    <input type="text" id="co-maya-ref" class="input-native" maxlength="50" placeholder="Payment reference" aria-label="Payment reference" />',
'  </div>',
'  <div id="co-bank-panel" hidden>',
'    <p class="field-hint">Use the gym’s bank transfer details from the front desk, then enter your payment reference.</p>',
'    <input type="text" id="co-bank-ref" class="input-native" maxlength="50" placeholder="Payment reference" aria-label="Payment reference" />',
'  </div>',
'  <div id="co-desk-panel" hidden>',
'    <p class="field-hint">Pay the total at the gym\u2019s front desk. Your booking stays pending until the owner confirms your payment.</p>',
'  </div>',
'  <p id="co-error" role="alert"></p>',
'  <div class="payment-modal__actions">',
'    <button type="button" class="btn btn-navy booking-continue-btn" id="co-confirm-btn">Continue</button>',
'  </div>',
'</div>',
'<div class="payment-modal__inner payment-success-view" id="co-success-view" hidden>',
'  <div class="payment-success__icon" aria-hidden="true">',
'    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><path d="m8 12 3 3 5-6"></path></svg>',
'  </div>',
'  <h2 class="payment-success__title" id="co-success-title">Payment submitted!</h2>',
'  <p class="payment-success__subtitle" id="co-success-line"></p>',
'  <button type="button" class="btn btn-navy booking-continue-btn payment-success__close" id="co-done-btn" data-co-close>Done</button>',
'</div>'
    ].join('\n');
    document.body.appendChild(dialog);

    var ids = ['form-view', 'success-view', 'summary-list', 'summary-total', 'email',
               'mode-group', 'gcash-panel', 'maya-panel', 'bank-panel', 'desk-panel',
               'gcash-ref', 'maya-ref', 'bank-ref', 'error', 'confirm-btn',
               'success-title', 'success-line', 'done-btn'];
    ids.forEach(function (id) { els[id] = document.getElementById('co-' + id); });

    dialog.querySelectorAll('input[name="co-method"]').forEach(function (r) {
      r.addEventListener('change', function () { showChannel(selected()); });
    });
    dialog.querySelectorAll('input[name="co-mode"]').forEach(function (r) {
      r.addEventListener('change', function () { if (choices) pickChoice(Number(r.value)); });
    });
    dialog.querySelectorAll('[data-co-close]').forEach(function (b) {
      b.addEventListener('click', function () { if (!els['confirm-btn'].disabled) dialog.close(); });
    });
    dialog.addEventListener('click', function (e) { if (e.target === dialog && !els['confirm-btn'].disabled) dialog.close(); });
    dialog.addEventListener('cancel', function (e) { if (els['confirm-btn'].disabled) e.preventDefault(); });
    els['confirm-btn'].addEventListener('click', confirm);
  }

  function selected() {
    var c = dialog.querySelector('input[name="co-method"]:checked');
    return c ? c.value : 'gcash';
  }

  function showChannel(channel) {
    ['gcash', 'maya', 'bank', 'desk'].forEach(function (k) {
      els[k + '-panel'].hidden = k !== channel;
    });
    var settings = (window.GTG_SUPABASE_CONFIG || {}).paymentChannels || {};
    var merchant = settings[channel] || {};
    if (['gcash', 'maya', 'bank'].includes(channel)) {
      var panel = els[channel + '-panel'];
      if (merchant.instructions) panel.querySelector('.field-hint').textContent = merchant.instructions;
      var qrImage = merchant.qrImage || (channel === 'gcash' ? 'gcash-payment-qr.png?v=2' : '');
      if (qrImage && !panel.querySelector('.qr-payment')) {
        var box = document.createElement('div');
        box.className = 'qr-payment' + (channel === 'gcash' ? ' qr-payment--gcash' : '');
        var qr = document.createElement('img');
        qr.src = qrImage;
        qr.alt = CHANNELS[channel] + ' merchant QR code';
        box.appendChild(qr);
        panel.prepend(box);
      }
    }
  }

  async function confirm() {
    if (!order || els['confirm-btn'].disabled) return;
    var channel = selected();
    var email = els.email.value.trim();
    if (!email || !els.email.reportValidity()) { els.email.focus(); return; }
    var reference = channel === 'desk' ? '' : els[channel + '-ref'].value.trim();   // paying at the desk has no reference number
    if (channel !== 'desk' && !reference) { els[channel + '-ref'].focus(); return; }
    var via = CHANNELS[channel];
    var what = order.what || 'Your order';
    var id;
    els.error.textContent = '';
    els['confirm-btn'].disabled = true;
    try {
      id = await window.GTG_PAYMENTS.rpc('submit_checkout', {
        p_key: order.requestKey, p_order: order.purchase, p_total: order.total,
        p_method: via, p_reference: reference, p_email: email
      });
      if (!id) throw new Error('No payment receipt was returned.');
    } catch (err) {
      els.error.textContent = err.code === 'PGRST202' && /submit_checkout/.test(err.message || '')
        ? 'Checkout is not set up in the database yet. Ask the gym administrator to run the booking and payments SQL setup.'
        : (err.message || 'Payment could not be submitted. Please retry.');
      return;
    } finally {
      els['confirm-btn'].disabled = false;
    }

    els['success-title'].textContent = 'Payment submitted!';
    els['success-line'].textContent = what + (channel === 'desk' ? ' \u2013 please pay at the front desk' : ' via ' + via) +
      '. Your payment is now pending: the owner will verify it and your status will update.';

    els['form-view'].hidden = true;
    els['success-view'].hidden = false;
    if (typeof order.onConfirm === 'function') {
      // details of the payment, so the page can show its own follow-up message
      order.onConfirm({
        id: String(id), status: 'pending',
        channel: channel, via: via, email: els.email.value.trim(),
        total: order.total, lines: order.lines || [], what: what,
        reference: reference, mode: mode
      });
    }
  }

  function renderSummary(o) {
    els['summary-list'].innerHTML = '';
    (o.lines || []).forEach(function (line) {
      var li = document.createElement('li');
      var a = document.createElement('span');
      var b = document.createElement('span');
      a.textContent = line.label;
      b.textContent = peso(line.amount);
      li.appendChild(a); li.appendChild(b);
      els['summary-list'].appendChild(li);
    });
    els['summary-total'].textContent = peso(o.total);
  }

  // Two ways to pay (packages of 2+ sessions): the order shown and sent changes with the chosen option.
  function pickChoice(i) {
    var c = choices[i];
    var key = order.requestKey;
    order = Object.assign({}, base, c.order || {});
    order.requestKey = key;
    mode = c.key;
    renderSummary(order);
  }

  window.GTGCheckout = {
    peso: peso,
    open: function (o) {
      if (!dialog) build();
      order = o;
      order.requestKey = crypto.randomUUID();
      els.error.textContent = '';

      els['form-view'].hidden = false;
      els['success-view'].hidden = true;
      els['done-btn'].textContent = o.doneLabel || 'Done';

      base = o;
      choices = Array.isArray(o.choices) && o.choices.length > 1 ? o.choices : null;
      mode = null;
      els['mode-group'].hidden = !choices;
      if (choices) {
        choices.forEach(function (c, i) { var t = document.getElementById('co-mode-text-' + i); if (t) t.textContent = c.label; });
        dialog.querySelector('input[name="co-mode"][value="0"]').checked = true;
        pickChoice(0);
      } else {
        renderSummary(o);
      }

      ['email', 'bank-ref', 'gcash-ref', 'maya-ref'].forEach(function (k) {
        els[k].value = '';
      });
      dialog.querySelector('input[name="co-method"][value="gcash"]').checked = true;
      showChannel('gcash');


      dialog.showModal();
    }
  };
})();
