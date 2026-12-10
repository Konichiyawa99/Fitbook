/* GTG Fitness - class catalog editor backed by Supabase. */
document.addEventListener('DOMContentLoaded', function () {
  'use strict';

  var PESO = '₱';
  var BUCKET = 'class-images';
  var PLACEHOLDER = 'data:image/svg+xml;utf8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><rect width="400" height="400" fill="#e5e7eb"/>' +
    '<path d="M110 280l70-90 50 60 30-40 60 70z" fill="#9ca3af"/><circle cx="150" cy="140" r="26" fill="#9ca3af"/></svg>');

  var modal = document.getElementById('class-modal');
  var grid = document.querySelector('.classes-grid');
  var status = document.getElementById('cm-status');
  if (!modal || !grid) return;

  var panelTitle = document.getElementById('panel-title');
  var editName = document.getElementById('edit-name');
  var editDescription = document.getElementById('edit-description');
  var editImage = document.getElementById('edit-image');
  var uploadBox = document.getElementById('upload-box');
  var preview = document.getElementById('upload-preview');
  var removeImg = document.getElementById('remove-image');
  var list = document.getElementById('option-list');
  var addBtn = document.getElementById('add-option');
  var hint = document.getElementById('option-hint');
  var deleteBtn = document.getElementById('delete-class-btn');
  var saveBtn = document.getElementById('save-class-btn');
  var errorBox = document.getElementById('cm-error');
  var trainingBoxes = [document.getElementById('train-solo'), document.getElementById('train-buddy')];
  var tabs = { session: document.getElementById('tab-session'), month: document.getElementById('tab-month') };

  var client = null;
  var records = [];
  var current = null;
  var classKey = '';
  var kind = 'session';
  var data = { session: [], month: [] };
  var imageSrc = '';
  var imageFile = null;

  function showError(message) {
    errorBox.textContent = message || '';
    errorBox.hidden = !message;
  }

  function setStatus(message, isError) {
    status.textContent = message || '';
    status.style.color = isError ? '#a11d31' : '';
  }

  function slug(text) {
    return String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 60);
  }

  function cloneOptions(options) {
    var value = options || {};
    return {
      session: Array.isArray(value.session) ? value.session.map(function (row) { return row.slice(); }) : [],
      month: Array.isArray(value.month) ? value.month.map(function (row) { return row.slice(); }) : []
    };
  }

  function formatPrice(value) {
    return PESO + Number(value).toLocaleString('en-PH');
  }

  function unit(count) {
    return kind + (Number(count) === 1 ? '' : 's');
  }

  function renderOptions() {
    list.textContent = '';
    var rows = data[kind];
    if (!rows.length) {
      var empty = document.createElement('p');
      empty.className = 'cm__empty';
      empty.textContent = 'No ' + kind + ' options yet. Use + Add ' + kind + ' below.';
      list.appendChild(empty);
    }

    rows.forEach(function (row, index) {
      var item = document.createElement('div');
      item.className = 'cm__opt';
      item.setAttribute('data-i', index);

      var quantity = document.createElement('label');
      quantity.className = 'cm__qty';
      var count = document.createElement('input');
      count.type = 'number';
      count.min = '1';
      count.step = '1';
      count.value = row[0];
      count.setAttribute('data-f', 'n');
      count.setAttribute('aria-label', 'Number of ' + kind + 's');
      var unitLabel = document.createElement('span');
      unitLabel.textContent = unit(row[0]);
      quantity.appendChild(count);
      quantity.appendChild(unitLabel);

      var price = document.createElement('label');
      price.className = 'cm__price';
      var priceLabel = document.createElement('span');
      priceLabel.textContent = 'Price ' + PESO;
      var amount = document.createElement('input');
      amount.type = 'number';
      amount.min = '0';
      amount.step = '1';
      amount.value = row[1];
      amount.setAttribute('data-f', 'p');
      amount.setAttribute('aria-label', 'Price in pesos');
      price.appendChild(priceLabel);
      price.appendChild(amount);

      var remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'cm__x';
      remove.setAttribute('data-del', index);
      remove.setAttribute('aria-label', 'Remove this ' + kind + ' option');
      remove.textContent = '×';

      item.appendChild(quantity);
      item.appendChild(price);
      item.appendChild(remove);
      list.appendChild(item);
    });

    addBtn.textContent = '+ Add ' + kind;
    hint.textContent = 'Ex. 1 ' + kind + ' · Price: ' + PESO + (kind === 'session' ? '400' : '1,990');
    Object.keys(tabs).forEach(function (key) {
      tabs[key].setAttribute('aria-selected', key === kind ? 'true' : 'false');
    });
  }

  list.addEventListener('input', function (event) {
    var row = event.target.closest('.cm__opt');
    if (!row) return;
    var index = Number(row.getAttribute('data-i'));
    var field = event.target.getAttribute('data-f');
    if (field === 'n') {
      data[kind][index][0] = event.target.value;
      row.querySelector('.cm__qty span').textContent = unit(event.target.value);
    } else if (field === 'p') {
      data[kind][index][1] = event.target.value;
    }
  });

  list.addEventListener('click', function (event) {
    var button = event.target.closest('[data-del]');
    if (!button) return;
    data[kind].splice(Number(button.getAttribute('data-del')), 1);
    renderOptions();
  });

  addBtn.addEventListener('click', function () {
    data[kind].push(['', '']);
    renderOptions();
    var inputs = list.querySelectorAll('.cm__opt:last-child input');
    if (inputs[0]) {
      inputs[0].focus();
      list.scrollTop = list.scrollHeight;
    }
  });

  Object.keys(tabs).forEach(function (key) {
    tabs[key].addEventListener('click', function () {
      kind = key;
      renderOptions();
    });
  });

  function showImage(source) {
    imageSrc = source || '';
    preview.hidden = !imageSrc;
    if (imageSrc) preview.src = imageSrc;
    else preview.removeAttribute('src');
    uploadBox.classList.toggle('has-image', !!imageSrc);
    removeImg.hidden = !imageSrc;
  }

  editImage.addEventListener('change', function () {
    var file = editImage.files && editImage.files[0];
    if (!file) return;
    if (!/^image\//.test(file.type)) {
      showError('Choose an image file.');
      editImage.value = '';
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      showError('Choose an image smaller than 5 MB.');
      editImage.value = '';
      return;
    }
    imageFile = file;
    var reader = new FileReader();
    reader.onload = function () { showImage(String(reader.result)); };
    reader.onerror = function () { showError('Could not read the selected image.'); };
    reader.readAsDataURL(file);
    showError('');
  });

  removeImg.addEventListener('click', function () {
    editImage.value = '';
    imageFile = null;
    showImage('');
  });

  function addArrow(card) {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'cm-arrow';
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-label', 'Show prices for ' + card.dataset.name);
    button.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"></path></svg>';
    var panel = document.createElement('div');
    panel.className = 'cm-info';
    card.appendChild(button);
    card.appendChild(panel);
  }

  function fillPanel(card) {
    var record = records.filter(function (item) { return item.class_key === card.dataset.key; })[0];
    var panel = card.querySelector('.cm-info');
    if (!record || !panel) return;
    panel.textContent = '';
    var options = cloneOptions(record.options);
    var hasOptions = false;
    [['session', 'Sessions'], ['month', 'Monthly']].forEach(function (group) {
      var rows = options[group[0]];
      if (!rows.length) return;
      hasOptions = true;
      var heading = document.createElement('h3');
      heading.textContent = group[1];
      var listElement = document.createElement('ul');
      rows.forEach(function (row) {
        var item = document.createElement('li');
        item.textContent = row[0] + ' ' + group[0] + (Number(row[0]) === 1 ? '' : 's') + ' · ' + formatPrice(row[1]);
        listElement.appendChild(item);
      });
      panel.appendChild(heading);
      panel.appendChild(listElement);
    });
    if (!hasOptions) {
      var empty = document.createElement('p');
      empty.textContent = 'No prices yet. Use Edit to add some.';
      panel.appendChild(empty);
    }
  }

  function renderClasses() {
    Array.prototype.forEach.call(grid.querySelectorAll('.class-card:not(.class-card--add)'), function (card) {
      card.remove();
    });
    records.forEach(function (record) {
      var card = document.createElement('article');
      card.className = 'class-card';
      card.dataset.key = record.class_key;
      card.dataset.name = record.class_name;

      var title = document.createElement('h2');
      title.className = 'class-card__title';
      title.textContent = window.GTG_CLASSES.nameOf(record);
      var description = document.createElement('p');
      description.className = 'class-card__desc';
      description.textContent = record.description || '';
      var image = document.createElement('img');
      image.className = 'class-card__img';
      image.src = record.image_url || PLACEHOLDER;
      image.alt = record.class_name;
      var edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'btn btn-navy edit-class-btn';
      edit.dataset.class = record.class_key;
      edit.dataset.name = record.class_name;
      edit.textContent = ' Edit ';

      card.appendChild(title);
      card.appendChild(description);
      card.appendChild(image);
      card.appendChild(edit);
      addArrow(card);
      grid.insertBefore(card, grid.querySelector('.class-card--add'));
    });
    syncCatalog();
  }

  function syncCatalog() {
    var names = [];
    var seen = {};
    records.forEach(function (record) {
      var key = slug(record.class_name);
      if (!record.class_name || key === 'gym' || key === 'gymuse' || seen[key]) return;
      seen[key] = true;
      names.push(record.class_name);
    });
    try {
      localStorage.setItem('gtg_class_catalog', JSON.stringify(names));
    } catch (error) {
      console.error('Could not update the local schedule class list:', error);
    }
  }

  function toggleCard(card) {
    var open = !card.classList.contains('is-open');
    Array.prototype.forEach.call(grid.querySelectorAll('.class-card.is-open'), function (item) {
      item.classList.remove('is-open');
      item.querySelector('.cm-arrow').setAttribute('aria-expanded', 'false');
    });
    if (open) {
      fillPanel(card);
      card.classList.add('is-open');
      card.querySelector('.cm-arrow').setAttribute('aria-expanded', 'true');
    }
  }

  function openModal(record) {
    current = record;
    showError('');
    editImage.value = '';
    imageFile = null;
    kind = 'session';
    if (record) {
      panelTitle.textContent = 'Edit Class';
      classKey = record.class_key;
      editName.value = record.class_name;
      editDescription.value = record.description || '';
      showImage(record.image_url);
      data = cloneOptions(record.options);
      // classes saved before this option existed: Boxing and Muay Thai already had both
      var training = (record.options && record.options.training) ||
        (record.class_key === 'boxing' || record.class_key === 'muaythai' ? ['solo', 'buddy'] : []);
      trainingBoxes.forEach(function (box) { box.checked = training.indexOf(box.value) > -1; });
      deleteBtn.hidden = false;
    } else {
      panelTitle.textContent = 'Add New Class';
      classKey = '';
      editName.value = '';
      editDescription.value = '';
      showImage('');
      data = { session: [], month: [] };
      trainingBoxes.forEach(function (box) { box.checked = false; });
      deleteBtn.hidden = true;
    }
    renderOptions();
    modal.showModal();
  }

  grid.addEventListener('click', function (event) {
    var arrow = event.target.closest('.cm-arrow');
    if (arrow) {
      toggleCard(arrow.closest('.class-card'));
      return;
    }
    var edit = event.target.closest('.edit-class-btn');
    if (edit) {
      var record = records.filter(function (item) { return item.class_key === edit.dataset.class; })[0];
      if (record) openModal(record);
    }
  });

  document.getElementById('add-class-btn').addEventListener('click', function () { openModal(null); });
  document.getElementById('close-modal').addEventListener('click', function () { modal.close(); });
  modal.addEventListener('click', function (event) {
    if (event.target === modal) modal.close();
  });

  function cleanRows(rows) {
    return rows.map(function (row) {
      return [Number(row[0]), Number(row[1])];
    }).filter(function (row) {
      return Number.isInteger(row[0]) && row[0] > 0 && Number.isFinite(row[1]) && row[1] >= 0;
    });
  }

  function getCleanOptions() {
    var invalid = ['session', 'month'].some(function (key) {
      return data[key].some(function (row) {
        return row[0] === '' || row[1] === '' || !Number.isInteger(Number(row[0])) ||
          Number(row[0]) <= 0 || !Number.isFinite(Number(row[1])) || Number(row[1]) < 0;
      });
    });
    if (invalid) {
      throw new Error('Fill in a whole number and a price for every option, or remove the empty row.');
    }
    return { session: cleanRows(data.session), month: cleanRows(data.month) };
  }

  function uploadImage(key) {
    if (!imageFile) return Promise.resolve(null);
    var extension = (imageFile.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '');
    var path = key + '/' + Date.now() + '.' + (extension || 'jpg');
    return client.storage.from(BUCKET).upload(path, imageFile, {
      cacheControl: '3600',
      contentType: imageFile.type,
      upsert: false
    }).then(function (result) {
      if (result.error) throw result.error;
      return { path: path, url: client.storage.from(BUCKET).getPublicUrl(path).data.publicUrl };
    });
  }

  function setSaving(saving) {
    saveBtn.disabled = saving;
    deleteBtn.disabled = saving;
    document.getElementById('add-class-btn').disabled = saving;
  }

  saveBtn.addEventListener('click', async function () {
    var name = editName.value.trim();
    if (!name) {
      showError('Please enter a class name.');
      editName.focus();
      return;
    }
    var duplicate = records.some(function (record) {
      return record.class_key !== (current && current.class_key) &&
        record.class_name.toLowerCase() === name.toLowerCase();
    });
    if (duplicate) {
      showError('A class with this name already exists.');
      return;
    }

    var options;
    try {
      options = getCleanOptions();
      options.training = trainingBoxes.filter(function (box) { return box.checked; })
        .map(function (box) { return box.value; });
    } catch (error) {
      showError(error.message);
      return;
    }

    // a new class can't be saved without a price: at least one session or month option is required
    if (!current && !options.session.length && !options.month.length) {
      showError('Add a price before saving: use \u201C+ Add session\u201D or \u201C+ Add month\u201D and fill in the number and price.');
      (addBtn || editName).focus();
      return;
    }

    classKey = current ? current.class_key : (slug(name) || 'class') + '-' + Date.now();
    setSaving(true);
    showError('');
    try {
      var image = await uploadImage(classKey);
      var previousImagePath = current && current.image_path;
      var row = {
        class_key: classKey,
        categoryname: name,
        description: editDescription.value.trim(),
        image_url: image ? image.url : (imageFile ? '' : (imageSrc || '')),
        image_path: image ? image.path : (imageSrc ? previousImagePath : null),
        options: options,
        updated_at: new Date().toISOString()
      };
      var result = await client.from('tbl_classcategory')
        .upsert(row, { onConflict: 'class_key' })
        .select('class_key,class_name:categoryname,description,image_url,image_path,options,updated_at')
        .single();
      if (result.error) {
        if (image) {
          var cleanup = await client.storage.from(BUCKET).remove([image.path]);
          if (cleanup.error) console.error('Could not clean up an unused class image:', cleanup.error);
        }
        throw result.error;
      }

      if (previousImagePath && previousImagePath !== row.image_path) {
        var removal = await client.storage.from(BUCKET).remove([previousImagePath]);
        if (removal.error) {
          console.error('The class image was updated but the previous file could not be removed:', removal.error);
          setStatus('Class saved. The previous image file could not be removed from Storage.', true);
        }
      }
      records = records.filter(function (record) { return record.class_key !== row.class_key; });
      records.push(result.data);
      records = window.GTG_CLASSES.sort(records);
      renderClasses();
      modal.close();
      if (!status.textContent || status.textContent === 'Loading classes…') {
        setStatus('Changes saved to Supabase.', false);
      }
    } catch (error) {
      console.error('Could not save the class:', error);
      showError(error.message || 'Could not save this class. Check your connection and permissions.');
    } finally {
      setSaving(false);
    }
  });

  deleteBtn.addEventListener('click', async function () {
    if (!current) return;
    if (!window.confirm('Delete the class "' + current.class_name + '"? This cannot be undone.')) return;
    setSaving(true);
    showError('');
    try {
      var result = await client.from('tbl_classcategory').delete().eq('class_key', current.class_key);
      if (result.error) throw result.error;
      records = records.filter(function (record) { return record.class_key !== current.class_key; });
      var imagePath = current.image_path;
      renderClasses();
      current = null;
      modal.close();
      setStatus('Class deleted from Supabase.', false);
      if (imagePath) {
        var removal = await client.storage.from(BUCKET).remove([imagePath]);
        if (removal.error) {
          console.error('Class was deleted but its image could not be removed:', removal.error);
          setStatus('Class deleted. Its image file could not be removed from Storage.', true);
        }
      }
    } catch (error) {
      console.error('Could not delete the class:', error);
      showError(error.message || 'Could not delete this class. Check your connection and permissions.');
    } finally {
      setSaving(false);
    }
  });

  Promise.resolve(window.GTG_AUTH_READY).then(function (auth) {
    if (auth.role !== 'owner' && auth.role !== 'admin') {
      setStatus('Sign in with a Supabase admin or owner account to manage classes.', true);
      return;
    }
    client = auth.client;
    return client.from('tbl_classcategory')
      .select('class_key,class_name:categoryname,description,image_url,image_path,options,updated_at')
      .order('categoryname')
      .then(function (result) {
        if (result.error) throw result.error;
        records = window.GTG_CLASSES.sort(result.data);   // Gym use first, then A-Z, like the member side
        renderClasses();
        setStatus('', false);
      });
  }).catch(function (error) {
    console.error('Could not load the Supabase class catalog:', error);
    setStatus(error.message || 'Could not connect to Supabase. Check the setup and try again.', true);
  });
});
