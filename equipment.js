document.addEventListener('DOMContentLoaded', function () {

  var ITEMS = window.GTG_EQUIPMENT.items;
  var MAX_PER_ITEM = 10;

  var grid = document.getElementById('equip-sale');      // "Equipments for sale" (rent / buy)
  var filters = document.getElementById('equip-filters');
  var orderList = document.getElementById('equip-order-list');
  var orderEmpty = document.getElementById('equip-empty');
  var orderTotal = document.getElementById('equip-total');
  var orderCount = document.getElementById('equip-count');
  var checkoutBtn = document.getElementById('equip-checkout');

  var qty = {};                 // { itemId: quantity }
  var activeCategory = 'All';   // filter for the gym equipment grid

  function peso(n) { return '\u20B1' + n.toLocaleString('en-PH'); }
  function maxFor(item) { return Math.min(MAX_PER_ITEM, item.stock); }

  function renderSale() {
    grid.innerHTML = '';
    ITEMS.forEach(function (item) {
        var card = document.createElement('article');
        card.className = 'equip-card';
        card.innerHTML =
          '<div class="equip-card__icon" aria-hidden="true"></div>' +
          '<div class="equip-card__body">' +
            '<h3 class="equip-card__name"></h3>' +
            '<p class="equip-card__meta"></p>' +
            '<p class="equip-card__price"></p>' +
          '</div>' +
          '<div class="qty-stepper qty-stepper--sm">' +
            '<button type="button" class="qty-btn" data-id="' + item.id + '" data-dir="-1" aria-label="Remove one"></button>' +
            '<span class="qty-value" data-qty="' + item.id + '">0</span>' +
            '<button type="button" class="qty-btn" data-id="' + item.id + '" data-dir="1" aria-label="Add one"></button>' +
          '</div>';
        card.querySelector('.equip-card__icon').textContent = item.icon;
        card.querySelector('.equip-card__name').textContent = item.name;
        card.querySelector('.equip-card__meta').textContent = item.category + ' \u00B7 ' + item.type + ' \u00B7 ' + item.stock + ' available';
        card.querySelector('.equip-card__price').textContent = peso(item.price) + ' each';
        card.querySelector('[data-dir="-1"]').textContent = '\u2212';
        card.querySelector('[data-dir="1"]').textContent = '+';
        grid.appendChild(card);
      });
    updateSteppers();
  }

  function updateSteppers() {
    ITEMS.forEach(function (item) {
      var q = qty[item.id] || 0;
      var node = grid.querySelector('[data-qty="' + item.id + '"]');
      if (!node) return;
      node.textContent = q;
      grid.querySelector('[data-id="' + item.id + '"][data-dir="-1"]').disabled = q <= 0;
      grid.querySelector('[data-id="' + item.id + '"][data-dir="1"]').disabled = q >= maxFor(item);
    });
  }

  function chosen() {
    return ITEMS.filter(function (i) { return qty[i.id] > 0; });
  }

  function renderOrder() {
    var items = chosen();
    var total = 0, count = 0;
    orderList.innerHTML = '';
    items.forEach(function (item) {
      var line = item.price * qty[item.id];
      total += line;
      count += qty[item.id];
      var li = document.createElement('li');
      var a = document.createElement('span');
      var b = document.createElement('span');
      a.textContent = item.name + ' \u00D7 ' + qty[item.id];
      b.textContent = peso(line);
      li.appendChild(a); li.appendChild(b);
      orderList.appendChild(li);
    });
    orderEmpty.hidden = items.length > 0;
    orderTotal.textContent = peso(total);
    orderCount.textContent = count;
    checkoutBtn.disabled = items.length === 0;
  }

  grid.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-id]');
    if (!b || b.disabled) return;
    var item = ITEMS.filter(function (i) { return i.id === b.getAttribute('data-id'); })[0];
    var next = (qty[item.id] || 0) + Number(b.getAttribute('data-dir'));
    if (next < 0 || next > maxFor(item)) return;
    qty[item.id] = next;
    updateSteppers();
    renderOrder();
  });

  checkoutBtn.addEventListener('click', function () {
    var items = chosen();
    if (!items.length) return;
    var total = 0, count = 0;
    var lines = items.map(function (item) {
      total += item.price * qty[item.id];
      count += qty[item.id];
      return { label: item.name + ' \u00D7 ' + qty[item.id], amount: item.price * qty[item.id] };
    });
    GTGCheckout.open({
      ref: 'EQUIPMENT',
      kind: 'equipment',
      className: 'Equipment orders',
      category: count + (count === 1 ? ' equipment item' : ' equipment items'),
      lines: lines,
      total: total,
      what: count + (count === 1 ? ' equipment item' : ' equipment items'),
      doneLabel: 'Back to Equipment',
      onConfirm: function () { qty = {}; updateSteppers(); renderOrder(); }
    });
  });


  /* =========================================================
     Gym equipment (left side): name, status, photo, WORKOUT.
     Same list the owner manages on "Equipment Management"
     (localStorage key gtg_equipment), so edits show up here.
     ========================================================= */
  var GYM_KEY = 'gtg_equipment';
  var GYM_STARTER = [   // shown until the owner opens Equipment Management for the first time
    { id: 's1', name: 'Treadmill',         category: 'Cardio',                qty: 4,  condition: 'good',   image: '', description: 'Walking, jogging and running. Adjustable speed and incline for warm-ups and cardio.' },
    { id: 's2', name: 'Dumbbell set',      category: 'Free weights',          qty: 12, condition: 'good',   image: '', description: 'Free-weight strength work: curls, presses, rows and lunges for all levels.' },
    { id: 's3', name: 'Punching bag',      category: 'Boxing & martial arts', qty: 6,  condition: 'repair', image: '', description: 'Heavy bag for boxing and Muay Thai drills: punches, kicks and conditioning rounds.' },
    { id: 's4', name: 'Boxing gloves',     category: 'Boxing & martial arts', qty: 20, condition: 'good',   image: '', description: 'Protective gloves for bag work, pad work and sparring. Rentable for classes.' },
    { id: 's5', name: 'Yoga mat',          category: 'Yoga & studio',         qty: 15, condition: 'good',   image: '', description: 'Non-slip mat for yoga, stretching and floor exercises.' },
    { id: 's6', name: 'Leg press machine', category: 'Strength',              qty: 1,  condition: 'out',    image: '', description: 'Seated machine for lower-body strength: quads, glutes and hamstrings.' }
  ];
  var STATUS = {
    good:   { label: 'Available',      cls: 'good' },
    repair: { label: 'Needs repair',   cls: 'repair' },
    out:    { label: 'Out of service', cls: 'out' }
  };
  var PLACEHOLDER = '<svg viewBox="0 0 300 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">' +
    '<defs><linearGradient id="gym-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b7defa"/><stop offset="1" stop-color="#e3f3fd"/></linearGradient></defs>' +
    '<rect width="300" height="200" fill="url(#gym-sky)"/>' +
    '<g fill="#fff"><ellipse cx="190" cy="52" rx="42" ry="15"/><circle cx="172" cy="40" r="18"/><circle cx="204" cy="36" r="22"/><ellipse cx="28" cy="62" rx="26" ry="9"/></g>' +
    '<path d="M0 150 C50 118 100 124 150 142 C210 164 255 132 300 126 V200 H0Z" fill="#c8e183"/>' +
    '<path d="M0 172 C60 148 110 150 170 166 C225 180 265 160 300 156 V200 H0Z" fill="#8ba400"/></svg>';

  var gymGrid = document.getElementById('gym-grid');
  var gymFilters = document.getElementById('equip-filters');
  var gymEmpty = document.getElementById('gym-empty');
  var dialog = document.getElementById('gym-dialog');
  var gymItems = [];

  function loadGym() {
    try {
      var raw = localStorage.getItem(GYM_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) { /* fall back to the starter list */ }
    return GYM_STARTER;
  }
  function statusOf(item) { return STATUS[item.condition] || STATUS.good; }
  function mk(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function fillMedia(box, item) {
    box.textContent = '';
    if (item.image) {
      var img = document.createElement('img');
      img.alt = item.name || 'Equipment photo';
      img.addEventListener('error', function () { box.innerHTML = PLACEHOLDER; });
      img.src = item.image;
      box.appendChild(img);
    } else {
      box.innerHTML = PLACEHOLDER;   // fixed, trusted markup (no user text)
    }
  }
  function setPill(node, item) {
    var st = statusOf(item);
    node.className = 'gym-status gym-status--' + st.cls;
    node.textContent = st.label;
  }

  function gymCategories() {
    var cats = ['All'];
    gymItems.forEach(function (i) { if (i.category && cats.indexOf(i.category) === -1) cats.push(i.category); });
    return cats;
  }

  function renderGymFilters() {
    var cats = gymCategories();
    if (cats.indexOf(activeCategory) === -1) activeCategory = 'All';
    gymFilters.textContent = '';
    cats.forEach(function (cat) {
      var b = mk('button', 'chip' + (cat === activeCategory ? ' is-selected' : ''), cat);
      b.type = 'button';
      b.setAttribute('data-cat', cat);
      b.setAttribute('aria-pressed', cat === activeCategory ? 'true' : 'false');
      gymFilters.appendChild(b);
    });
  }

  function renderGym() {
    gymGrid.textContent = '';
    var shown = gymItems.filter(function (i) { return activeCategory === 'All' || i.category === activeCategory; });
    gymEmpty.hidden = shown.length > 0;
    shown.forEach(function (item) {
      var card = mk('article', 'gym-card');
      card.appendChild(mk('h3', 'gym-card__name', item.name || 'Equipment'));
      var pill = mk('span');
      setPill(pill, item);
      card.appendChild(pill);
      var media = mk('div', 'gym-card__media');
      fillMedia(media, item);
      card.appendChild(media);
      var btn = mk('button', 'gym-card__btn', 'Workout');
      btn.type = 'button';
      btn.setAttribute('data-gym-id', item.id);
      btn.setAttribute('aria-label', 'Workout with ' + (item.name || 'this equipment'));
      if (item.condition === 'out') {
        btn.disabled = true;
        btn.title = 'Out of service right now';
      }
      card.appendChild(btn);
      gymGrid.appendChild(card);
    });
  }

  function openWorkout(item) {
    document.getElementById('gym-dialog-name').textContent = item.name || 'Equipment';
    setPill(document.getElementById('gym-dialog-status'), item);
    var bits = [];
    if (item.category) bits.push(item.category);
    if (item.qty != null && item.qty !== '') bits.push(item.qty + ' in the gym');
    document.getElementById('gym-dialog-meta').textContent = bits.join(' \u00B7 ');
    document.getElementById('gym-dialog-text').textContent = item.description || 'Ask a coach how to use this equipment safely.';
    fillMedia(document.getElementById('gym-dialog-media'), item);
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  }

  function initGym() {
    gymItems = loadGym();
    renderGymFilters();
    renderGym();

    gymFilters.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-cat]');
      if (!b) return;
      activeCategory = b.getAttribute('data-cat');
      renderGymFilters();
      renderGym();
    });

    gymGrid.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-gym-id]');
      if (!b || b.disabled) return;
      var item = gymItems.filter(function (i) { return i.id === b.getAttribute('data-gym-id'); })[0];
      if (item) openWorkout(item);
    });

    document.getElementById('gym-dialog-close').addEventListener('click', function () { dialog.close(); });
    dialog.addEventListener('click', function (e) { if (e.target === dialog) dialog.close(); });   // click on the dark backdrop

    // the owner edits equipment in another tab: refresh the cards
    window.addEventListener('storage', function (e) {
      if (e.key !== GYM_KEY) return;
      gymItems = loadGym();
      renderGymFilters();
      renderGym();
    });
  }

  renderSale();
  renderOrder();
  initGym();
});