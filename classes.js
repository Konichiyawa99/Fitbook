document.addEventListener('DOMContentLoaded', async function () {

  // Resume an unpaid booking. If the member already picked a class and was choosing dates
  // (booking.html?draft=1) and then left for another tab, coming back to Classes takes them
  // straight back to where they stopped. "Cancel booking" on that page sends them here with ?new=1.
  (function () {
    var params = new URLSearchParams(window.location.search);
    if (params.get('new') === '1') {
      try { sessionStorage.removeItem('gtg_booking_draft'); } catch (e) { /* ignore */ }
      window.history.replaceState(null, '', 'classes.html');
      return;
    }
    var pending = null;
    try { pending = JSON.parse(sessionStorage.getItem('gtg_booking_draft')); } catch (e) { pending = null; }
    if (pending && pending.order) window.location.replace('booking.html?draft=1');
  })();

  var classCatalog = [];
  var catalogStatus = document.getElementById('class-catalog-status');
  var catalogReady = false;

  function renderClassCatalog(rows) {
    var grid = document.querySelector('.classes-grid--member');
    grid.textContent = '';
    rows.forEach(function (record) {
      if (record.class_key === 'gym') record.class_name = 'Gym use';
      var card = document.createElement('article');
      card.className = 'class-card';
      var title = document.createElement('h2');
      title.className = 'class-card__title';
      title.textContent = record.class_name;
      var info = document.createElement('button');
      info.type = 'button';
      info.className = 'class-card__info';
      info.dataset.name = record.class_name;
      info.dataset.desc = record.description || '';
      info.setAttribute('aria-label', 'About ' + record.class_name);
      info.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">' +
        '<circle cx="12" cy="12" r="10"></circle><path d="M12 16v-4M12 8h.01"></path></svg>';
      var image = document.createElement('img');
      image.className = 'class-card__img';
      if (record.image_url) image.src = record.image_url;
      else image.hidden = true;
      image.alt = record.class_name;
      var book = document.createElement('button');
      book.type = 'button';
      book.className = 'btn btn-navy book-session-btn';
      book.dataset.class = record.class_key;
      book.dataset.name = record.class_name;
      book.textContent = 'Book Session';
      card.appendChild(title);
      card.appendChild(info);
      card.appendChild(image);
      card.appendChild(book);
      grid.appendChild(card);
    });
  }

  try {
    var client = await window.GTG_SUPABASE_READY;
    var result = await client.from('tbl_classcategory')
      .select('class_key,class_name:categoryname,description,image_url,options')
      .order('categoryname');
    if (result.error) throw result.error;
    // same order as Class Management and Members Management: Gym use first, then A-Z
    classCatalog = window.GTG_CLASSES.sort(result.data);
    renderClassCatalog(classCatalog);
    catalogReady = true;
    catalogStatus.textContent = classCatalog.length ? '' : 'No classes are configured yet.';
  } catch (error) {
    console.error('Could not load the public class catalog:', error);
    catalogStatus.textContent = error.message || 'Class offerings could not be loaded from Supabase.';
    catalogStatus.style.color = '#a11d31';
    document.querySelectorAll('.book-session-btn').forEach(function (button) { button.disabled = true; });
  }

  /* ---------- Booking flow: session package + extras -> payment channel ---------- */
  // Packages per class (peso), taken from the GTG Fitness price lists.
  var PACKAGES = {
    // group = heading shown in the popup, text = button text (label is used on the receipt)
    gym: [
      { group: 'Basic Classes', text: 'Gym use',     label: 'Walk-in \u00B7 Gym use',        price: 100 },
      { group: 'Basic Classes', text: 'Group class', label: 'Walk-in \u00B7 Group class',    price: 200 },
      { group: 'All-Inclusive', text: '1 month',     label: 'All-Inclusive \u00B7 1 month',  price: 1490 }, // TODO: confirm 1-month price (not on the poster)
      { group: 'All-Inclusive', text: '2 months',    label: 'All-Inclusive \u00B7 2 months', price: 2780 },
      { group: 'All-Inclusive', text: '3 months',    label: 'All-Inclusive \u00B7 3 months', price: 3900 }
    ],
    boxing:    [ { label: '1 Session', price: 400 }, { label: '5 Sessions', price: 2000 }, { label: '10 Sessions', price: 3500 } ],
    muaythai:  [ { label: '1 Session', price: 400 }, { label: '5 Sessions', price: 2000 }, { label: '10 Sessions', price: 3500 } ],
    taekwondo: [ { label: '10 Sessions', price: 3000 } ],
    yoga:      [ { label: '1 Session', price: 300 }, { label: '1 Month', price: 1990 } ],
    zumba:     [ { label: '1 Session', price: 200 }, { label: '2 Sessions', price: 350 }, { label: '3 Sessions', price: 480 } ],
    personal:  [ { label: '1 Session', price: 400 }, { label: '5 Sessions', price: 2000 }, { label: '10 Sessions', price: 3500 } ],
    buddy:     [ { label: '1 Session', price: 400 }, { label: '5 Sessions', price: 2000 }, { label: '10 Sessions', price: 3500 } ]
  };

  if (catalogReady) {
    classCatalog.forEach(function (record) {
      var options = record.options || {};
      var sessions = Array.isArray(options.session) ? options.session : [];
      var months = Array.isArray(options.month) ? options.month : [];
      if (record.class_key === 'gym') {
        PACKAGES.gym = sessions.map(function (row) {
          var count = Number(row[0]);
          var single = count === 1;
          return {
            unit: 'session', units: count,
            group: 'Basic Classes',
            text: single ? 'Gym use' : count + ' sessions',
            label: single ? 'Walk-in · Gym use' : 'Basic Classes · ' + count + ' sessions',
            price: Number(row[1])
          };
        }).concat(months.map(function (row) {
          var count = Number(row[0]);
          return {
            unit: 'month', units: count,
            group: 'All-Inclusive',
            text: count + (count === 1 ? ' month' : ' months'),
            label: 'All-Inclusive · ' + count + (count === 1 ? ' month' : ' months'),
            price: Number(row[1])
          };
        }));
      } else {
        var packages = sessions.map(function (row) {
          var count = Number(row[0]);
          return { unit: 'session', units: count, label: count + (count === 1 ? ' Session' : ' Sessions'), price: Number(row[1]) };
        }).concat(months.map(function (row) {
          var count = Number(row[0]);
          return { unit: 'month', units: count, label: count + (count === 1 ? ' Month' : ' Months'), price: Number(row[1]) };
        }));
        PACKAGES[record.class_key] = packages;
        if (record.class_key === 'boxing') {
          PACKAGES.personal = packages;
          PACKAGES.buddy = packages;
        }
      }
    });
  }

  // Gym use is asked in two steps: 1) the kind of access, 2) the option / membership plan.
  // (no prices on the buttons - the price only shows in the Total)
  var GYM_TYPES = [
    { key: 'Basic Classes', text: 'Basic Classes', prompt: 'What would you like to do?' },
    { key: 'All-Inclusive', text: 'All-Inclusive', prompt: 'Apply for a membership \u2013 choose a plan' }
  ];

  // Price of one extra session: \u20B1400 for every class.
  var RATES = { boxing: 400, muaythai: 400, taekwondo: 400, yoga: 400, zumba: 400, personal: 400, buddy: 400 };
  var MAX_EXTRA = 10;

  // Solo / Buddy training, as ticked in Class Management (the first one offered is the default).
  var VARIANTS = [
    { key: 'solo',  label: 'Solo Training' },
    { key: 'buddy', label: 'Buddy Training' }
  ];
  var VARIANT_CLASSES = ['boxing', 'muaythai'];
  function variantsFor() {
    var record = classCatalog.filter(function (item) { return item.class_key === currentClassKey; })[0];
    var training = record && record.options && record.options.training;
    // not set yet: keep the old rule (Boxing and Muay Thai offer both)
    if (!training) training = VARIANT_CLASSES.indexOf(currentClassKey) > -1 ? ['solo', 'buddy'] : [];
    return VARIANTS.filter(function (v) { return training.indexOf(v.key) > -1; });
  }
  function hasVariants() { return variantsFor().length > 0; }

  // Equipment comes from equipment-data.js (shared with the Equipment page).
  var CATALOG = {};
  (window.GTG_EQUIPMENT ? window.GTG_EQUIPMENT.items : []).forEach(function (item) {
    CATALOG[item.id] = item;
  });
  function equipmentFor(classKey) {
    var ids = (window.GTG_EQUIPMENT && window.GTG_EQUIPMENT.byClass[classKey]) || [];
    return ids.map(function (id) { return CATALOG[id]; }).filter(Boolean);
  }

  var bookingModal = document.getElementById('booking-modal');
  var bookingTitle = document.getElementById('booking-modal-title');
  var bookingTotalAmount = document.getElementById('booking-total-amount');
  var sessionOptionsEl = document.getElementById('session-options');
  var variantGroup = document.getElementById('variant-group');
  var variantOptionsEl = document.getElementById('variant-options');
  var extraGroup = document.getElementById('extra-group');
  var sessionQtyEl = document.getElementById('session-qty');
  var sessionPriceLine = document.getElementById('session-price-line');
  var sessionMinus = document.getElementById('session-minus');
  var sessionPlus = document.getElementById('session-plus');
  var bookingBreakdown = document.getElementById('booking-breakdown');
  var bookingContinueBtn = document.getElementById('booking-continue-btn');
  var equipmentGroup = document.getElementById('equipment-group');
  var equipmentList = document.getElementById('equipment-list');
  var typeGroup = document.getElementById('type-group');
  var typeOptionsEl = document.getElementById('type-options');
  var packageGroup = document.getElementById('package-group');
  var packageLabel = document.getElementById('package-label');
  var stepBack = document.getElementById('step-back');
  var equipmentCount = document.getElementById('equipment-count');

  var currentClassKey = null;
  var currentClassName = '';
  var selectedPkg = null;         // chosen package object
  var variant = null;             // null | 'solo' | 'buddy'
  var pkgGroup = null;            // gym only: null (step 1) | 'Basic Classes' | 'All-Inclusive'
  var extraSessions = 0;          // added with the \u2212 / + stepper
  var equipmentQty = {};          // { itemId: quantity }
  var payMode = 'full';           // always the whole package (a 1-session package covers paying per session)

  function formatPeso(amount) {
    return '\u20B1' + amount.toLocaleString('en-PH');
  }

  function pkgKey() {
    return currentClassKey;
  }

  function packagesFor() {
    return PACKAGES[pkgKey()] || [];
  }

  function variantLabel() {
    var v = VARIANTS.filter(function (x) { return x.key === variant; })[0];
    return v ? v.label : '';
  }

  function bookingTitleText() {
    return currentClassName + (variant ? ' \u00B7 ' + variantLabel() : '');
  }

  // How many sessions a package includes (null = unlimited: monthly / access passes)
  function sessionsOf(pkg) {
    var m = /^(\d+) Sessions?$/.exec(pkg.label);
    if (m) return Number(m[1]);
    return /^Walk-in/.test(pkg.label) ? 1 : null;
  }

  // The single-session package of this class (null when it only sells bundles / memberships)
  function singleSession() {
    if (currentClassKey === 'gym') return null;
    return packagesFor().filter(function (p) { return sessionsOf(p) === 1; })[0] || null;
  }

  // Pay for This Session Only = the class's 1-session package, so it is priced by the server like any other
  function applyPayMode() {
    if (payMode === 'session') {
      var one = singleSession();
      if (one) { selectedPkg = one; extraSessions = 0; }
      else { payMode = 'full'; selectedPkg = null; }
    }
  }

  function rate() { return RATES[pkgKey()] || 0; }
  function extraAmount() { return extraSessions * rate(); }

  function renderVariants() {
    variantGroup.hidden = !hasVariants();
    variantOptionsEl.innerHTML = '';
    variantsFor().forEach(function (v) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'session-option';
      btn.setAttribute('data-variant', v.key);
      btn.textContent = v.label;
      variantOptionsEl.appendChild(btn);
    });
  }

  function renderTypes() {
    typeOptionsEl.innerHTML = '';
    GYM_TYPES.forEach(function (t) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'session-option';
      btn.setAttribute('data-type', t.key);
      btn.textContent = t.text;
      typeOptionsEl.appendChild(btn);
    });
  }

  function renderPackages() {
    sessionOptionsEl.innerHTML = '';
    packagesFor().forEach(function (pkg, i) {
      // gym: only show the options of the kind chosen in step 1
      if (currentClassKey === 'gym' && pkg.group !== pkgGroup) return;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'session-option';
      btn.setAttribute('data-pkg', i);
      btn.textContent = pkg.text || pkg.label;   // no price on the label
      sessionOptionsEl.appendChild(btn);
    });
  }

  function selectedEquipment() {
    return equipmentFor(currentClassKey)
      .filter(function (item) { return equipmentQty[item.id] > 0; })
      .map(function (item) {
        return { id: item.id, name: item.name, price: item.price, qty: equipmentQty[item.id] };
      });
  }

  function equipmentTotal() {
    return selectedEquipment().reduce(function (sum, item) { return sum + item.price * item.qty; }, 0);
  }

  /* ----- Render + update ----- */
  function renderEquipment() {
    var items = equipmentFor(currentClassKey);
    equipmentList.innerHTML = '';
    equipmentGroup.hidden = items.length === 0;

    items.forEach(function (item) {
      var li = document.createElement('li');
      li.className = 'equipment-item';
      li.innerHTML =
        '<div class="equipment-item__info">' +
          '<span class="equipment-item__name"></span>' +
          '<span class="equipment-item__price"></span>' +
        '</div>' +
        '<div class="qty-stepper qty-stepper--sm">' +
          '<button type="button" class="qty-btn" data-eq="' + item.id + '" data-dir="-1" aria-label="Remove one"></button>' +
          '<span class="qty-value" data-eq-qty="' + item.id + '">0</span>' +
          '<button type="button" class="qty-btn" data-eq="' + item.id + '" data-dir="1" aria-label="Add one"></button>' +
        '</div>';
      li.querySelector('.equipment-item__name').textContent = item.name + ' (' + item.type.toLowerCase() + ')';
      li.querySelector('.equipment-item__price').textContent = formatPeso(item.price) + ' each';
      li.querySelector('[data-dir="-1"]').textContent = '\u2212';
      li.querySelector('[data-dir="1"]').textContent = '+';
      equipmentList.appendChild(li);
    });
  }

  function updateBookingUI() {
    var sessAmount = selectedPkg ? selectedPkg.price : 0;
    var extraAmt = extraAmount();
    var eqAmount = equipmentTotal();

    // gym: step 1 (kind of access) -> step 2 (option / membership plan)
    var gymStep1 = currentClassKey === 'gym' && !pkgGroup;
    var gymStep2 = currentClassKey === 'gym' && !!pkgGroup;
    typeGroup.hidden = !gymStep1;
    packageGroup.hidden = gymStep1 || payMode === 'session';
    stepBack.hidden = !gymStep2;
    var gymType = GYM_TYPES.filter(function (t) { return t.key === pkgGroup; })[0];
    packageLabel.textContent = gymType ? gymType.prompt : 'Sessions';
    equipmentGroup.hidden = gymStep1 || equipmentFor(currentClassKey).length === 0;

    variantOptionsEl.querySelectorAll('.session-option').forEach(function (btn) {
      btn.classList.toggle('is-selected', btn.getAttribute('data-variant') === variant);
    });
    sessionOptionsEl.querySelectorAll('.session-option').forEach(function (btn) {
      btn.classList.toggle('is-selected', packagesFor()[Number(btn.getAttribute('data-pkg'))] === selectedPkg);
    });

    // extra sessions: priced per session
    var one = singleSession();
    extraGroup.hidden = gymStep1 || !rate() || payMode === 'session';
    sessionQtyEl.textContent = extraSessions;
    sessionMinus.disabled = extraSessions <= 0;
    sessionPlus.disabled = !selectedPkg || extraSessions >= MAX_EXTRA;
    sessionPriceLine.textContent = rate() ? '(per session ' + formatPeso(rate()) + ')' : '';
    var eqItems = selectedEquipment().reduce(function (n, item) { return n + item.qty; }, 0);
    equipmentCount.textContent = eqItems ? eqItems + (eqItems === 1 ? ' item' : ' items') : '';
    equipmentFor(currentClassKey).forEach(function (item) {
      var qtyNode = equipmentList.querySelector('[data-eq-qty="' + item.id + '"]');
      var minus = equipmentList.querySelector('[data-eq="' + item.id + '"][data-dir="-1"]');
      if (qtyNode) qtyNode.textContent = equipmentQty[item.id] || 0;
      if (minus) minus.disabled = !equipmentQty[item.id];
    });

    if (selectedPkg && (eqAmount > 0 || extraAmt > 0)) {
      bookingBreakdown.hidden = false;
      bookingBreakdown.textContent = selectedPkg.label + ' ' + formatPeso(sessAmount) +
        (extraAmt ? '  +  Extra sessions ' + formatPeso(extraAmt) : '') +
        (eqAmount ? '  +  Equipment ' + formatPeso(eqAmount) : '');
    } else {
      bookingBreakdown.hidden = true;
    }

    bookingTotalAmount.textContent = formatPeso(sessAmount + extraAmt + eqAmount);
    bookingContinueBtn.disabled = !selectedPkg;
  }

  function resetBooking() {
    selectedPkg = null;
    variant = hasVariants() ? variantsFor()[0].key : null;
    pkgGroup = null;
    if (equipmentGroup.removeAttribute) equipmentGroup.removeAttribute('open');
    extraSessions = 0;
    payMode = 'full';
    equipmentQty = {};
    renderVariants();
    renderTypes();
    renderPackages();
    renderEquipment();
    updateBookingUI();
  }

  // Open the booking popup whenever any "Book Session" button is clicked.
  document.querySelectorAll('.book-session-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      currentClassKey = btn.getAttribute('data-class');
      currentClassName = btn.getAttribute('data-name') || 'Class';
      bookingTitle.textContent = currentClassName;
      resetBooking();
      bookingModal.showModal();
    });
  });

  // Session type (Solo / Buddy)
  variantOptionsEl.addEventListener('click', function (e) {
    var btn = e.target.closest('.session-option');
    if (!btn) return;
    var key = btn.getAttribute('data-variant');
    variant = key;
    selectedPkg = null;
    extraSessions = 0;
    applyPayMode();
    renderPackages();
    updateBookingUI();
  });

  // Gym step 1: Basic Classes / All-Inclusive
  typeOptionsEl.addEventListener('click', function (e) {
    var btn = e.target.closest('.session-option');
    if (!btn) return;
    pkgGroup = btn.getAttribute('data-type');
    selectedPkg = null;
    renderPackages();
    updateBookingUI();
  });

  // Gym step 2: go back to step 1
  stepBack.addEventListener('click', function () {
    pkgGroup = null;
    selectedPkg = null;
    renderPackages();
    updateBookingUI();
  });

  // Package buttons (one handler for the whole list)
  sessionOptionsEl.addEventListener('click', function (e) {
    var btn = e.target.closest('.session-option');
    if (!btn) return;
    selectedPkg = packagesFor()[Number(btn.getAttribute('data-pkg'))];
    updateBookingUI();
  });

  // Extra sessions: − / +
  sessionMinus.addEventListener('click', function () {
    if (extraSessions > 0) { extraSessions--; updateBookingUI(); }
  });
  sessionPlus.addEventListener('click', function () {
    if (selectedPkg && extraSessions < MAX_EXTRA) { extraSessions++; updateBookingUI(); }
  });

  // Equipment quantity: one handler for every − / + in the list
  equipmentList.addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-eq]');
    if (!btn || btn.disabled) return;
    var id = btn.getAttribute('data-eq');
    var next = (equipmentQty[id] || 0) + Number(btn.getAttribute('data-dir'));
    if (next < 0 || next > 10) return;
    equipmentQty[id] = next;
    updateBookingUI();
  });

  // Continue: close the booking popup and open the shared payment popup.
  bookingContinueBtn.addEventListener('click', function () {
    if (!selectedPkg) return;
    var sessAmount = selectedPkg.price;
    var equipment = selectedEquipment();
    var eqCount = equipment.reduce(function (n, item) { return n + item.qty; }, 0);

    var title = bookingTitleText();
    var lines = [{ label: title + ' \u00B7 ' + selectedPkg.label, amount: sessAmount }];
    if (extraSessions) lines.push({ label: 'Extra sessions \u00D7 ' + extraSessions, amount: extraAmount() });
    equipment.forEach(function (item) {
      lines.push({ label: item.name + ' \u00D7 ' + item.qty, amount: item.price * item.qty });
    });

    var what = selectedPkg.label + (extraSessions ? ' + ' + extraSessions + ' extra' : '') + ' for ' + title;
    if (payMode === 'session') what += ' (paying per session)';
    if (eqCount > 0) what += ' + ' + eqCount + (eqCount === 1 ? ' equipment item' : ' equipment items');

    var baseSessions = sessionsOf(selectedPkg);
    var enrolled = baseSessions === null ? null : baseSessions + extraSessions;

    // Locals, so the follow-up popups still use this booking after the dialogs close
    var bookedClassName = currentClassName;
    var bookedClassKey = currentClassKey;
    var bookedVariant = variantLabel();
    var bookedPkg = selectedPkg.label;
    var pkgText = bookedPkg + (extraSessions ? ' + ' + extraSessions + ' extra' : '');

    bookingModal.close();
    // Flow: pick a class + package -> track progress (measurements, optional) -> pick dates -> payment.
    // Nothing is charged here. The order is kept as a draft; booking.js collects the dates
    // and opens the payment popup at the end.
    var oneSession = singleSession();
    var equipLines = lines.slice(lines.length - equipment.length);
    var draft = {
      single: oneSession ? { label: oneSession.label, price: oneSession.price, unit: oneSession.unit || 'session', units: 1 } : null,
      equipLines: equipment.length ? equipLines : [],
      equipTotal: equipmentTotal(),
      equipMap: Object.fromEntries(equipment.map(function (item) { return [item.id, item.qty]; })),
      className: bookedClassName,
      classKey: bookedClassKey,
      variantLabel: bookedVariant,
      pkgLabel: pkgText,
      unit: selectedPkg.unit || null,
      units: selectedPkg.units || null,
      total: enrolled,
      booked: {},
      order: {
        ref: title + '-' + bookedPkg,
        lines: lines,
        total: sessAmount + extraAmount() + equipmentTotal(),
        what: what,
        kind: 'class',
        purchase: { kind: 'package', payMode: payMode, classKey: bookedClassKey, unit: selectedPkg.unit, units: selectedPkg.units,
          extra: extraSessions, variant: bookedVariant, equipment: Object.fromEntries(equipment.map(function (item) { return [item.id, item.qty]; })) },
        className: bookedClassName,
        category: pkgText,
        sessions: enrolled,
        doneLabel: 'View payment status'
      }
    };
    try { sessionStorage.setItem('gtg_booking_draft', JSON.stringify(draft)); }
    catch (err) { window.alert('Your browser blocked temporary storage, so the booking cannot continue. Please allow site storage and try again.'); return; }

    function goPickDate() { window.location.href = 'booking.html?draft=1'; }

    // "Track your progress?" only makes sense for members who bought 2 or more sessions.
    // A single session, or a monthly / walk-in pass, goes straight to picking a date.
    var wantsProgress = enrolled !== null && enrolled >= 2;
    if (wantsProgress && window.GTG_MEASURE_FORM && typeof window.GTG_MEASURE_FORM.ask === 'function') {
      window.GTG_MEASURE_FORM.ask({ onDone: goPickDate });
    } else {
      goPickDate();
    }
  });

  // Close (X) button on the booking popup.
  document.querySelectorAll('[data-close-dialog]').forEach(function (closeBtn) {
    closeBtn.addEventListener('click', function () {
      var dialog = document.getElementById(closeBtn.getAttribute('data-close-dialog'));
      if (dialog) dialog.close();
    });
  });

  // Clicking the backdrop also closes the popup (native <dialog> only
  // closes on Esc or .close() by default).
  bookingModal.addEventListener('click', function (e) {
    if (e.target === bookingModal) bookingModal.close();
  });

  /* ---------- Info (i) button: show the class description in a popup ---------- */
  var infoModal = document.getElementById('info-modal');
  var infoTitle = document.getElementById('info-modal-title');
  var infoDesc = document.getElementById('info-modal-desc');

  document.querySelectorAll('.class-card__info').forEach(function (btn) {
    btn.addEventListener('click', function () {
      infoTitle.textContent = btn.getAttribute('data-name');
      infoDesc.textContent = btn.getAttribute('data-desc');
      infoModal.showModal();
    });
  });

  // Clicking the dark backdrop closes the info popup
  infoModal.addEventListener('click', function (e) {
    if (e.target === infoModal) infoModal.close();
  });

  /* ---------- Settings menu: close when clicking outside ---------- */
  document.addEventListener('click', function (e) {
    document.querySelectorAll('details.settings-menu[open]').forEach(function (d) {
      if (!d.contains(e.target)) d.removeAttribute('open');
    });
  });

});