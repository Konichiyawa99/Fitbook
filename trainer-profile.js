/* GTG Fitness - trainer Edit Profile page.
   Reads and writes the signed-in trainer's own row in tbl_user (first/last name, phone, age,
   sex, address, birthdate, height, weight, photo, login email, full name) and keeps the
   first/last name and email copy on their tbl_trainer row in step.
   Specialties come from tbl_trainer and are read-only here (an admin assigns them).
   Run the tbl_user / tbl_trainer column migration first. Nothing is stored in localStorage. */
(function () {
  'use strict';

  var toast = document.getElementById('info-toast');
  var toastTimer = null;
  var profileClient = null;
  var currentProfile = null;
  var currentAccountStore = '';

  function load(store) {
    return {};
  }
  function save(store, data) {
    /* values are saved to Supabase, not the browser */
  }

  function showToast(msg, isError) {
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.add('is-visible');
    toast.classList.toggle('is-error', !!isError);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toast.classList.remove('is-visible'); }, isError ? 10000 : 3000);
  }

  function el(tag, attrs, text) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    if (text) n.textContent = text;
    return n;
  }

  function formatDate(iso) {
    var d = new Date(iso + 'T00:00:00');
    if (isNaN(d)) return iso;
    return d.toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' });
  }

  /* ---------- Value helpers ---------- */
  function getValue(row, data) {
    var key = row.dataset.key;
    if (row.dataset.type === 'name') {
      return data.name || { first: '', last: '' };
    }
    if (row.dataset.type === 'password') return data.password || null;
    return data[key] != null ? data[key] : '';
  }

  function render(row, data) {
    var out = row.querySelector('.info-row__value');
    var v = getValue(row, data);
    var type = row.dataset.type;
    var text;

    if (type === 'name') text = (v.first + ' ' + v.last).trim();
    else if (type === 'password') text = '••••••••';
    else if (type === 'date' && v) text = formatDate(v);
    else text = v;

    var empty = !text;
    out.textContent = empty ? 'Not set' : text;
    out.classList.toggle('is-empty', empty);
  }


  /* ---------- Height / weight with unit toggle ---------- */
  function parseMeasure(type, str) {
    str = String(str || '').trim();
    var m;
    if (type === 'height') {
      if ((m = str.match(/^(\d+)\s*(?:'|’|ft|feet)\s*(\d+(?:\.\d+)?)?/i))) return { unit: 'ft', a: m[1], b: m[2] || '0' };
      if ((m = str.match(/^(\d+(?:\.\d+)?)/))) return { unit: 'cm', a: m[1], b: '' };
      return { unit: 'ft', a: '', b: '' };
    }
    m = str.match(/^(\d+(?:\.\d+)?)\s*(lb|lbs|pound|pounds)?/i);
    if (m) return { unit: m[2] ? 'lb' : 'kg', a: m[1], b: '' };
    return { unit: 'kg', a: '', b: '' };
  }

  function trim1(n) { return String(Math.round(n * 10) / 10); }

  function convertMeasure(type, st, toUnit) {
    var a = parseFloat(st.a), b = parseFloat(st.b) || 0;
    if (isNaN(a)) return { unit: toUnit, a: '', b: '' };
    if (type === 'height') {
      if (toUnit === 'cm') return { unit: 'cm', a: String(Math.round((a * 12 + b) * 2.54)), b: '' };
      var totalIn = a / 2.54, ft = Math.floor(totalIn / 12), inch = Math.round(totalIn - ft * 12);
      if (inch === 12) { ft += 1; inch = 0; }
      return { unit: 'ft', a: String(ft), b: String(inch) };
    }
    return { unit: toUnit, a: toUnit === 'lb' ? trim1(a * 2.20462) : trim1(a / 2.20462), b: '' };
  }

  function buildMeasure(type, uid, value) {
    var units = type === 'height' ? ['ft', 'cm'] : ['kg', 'lb'];
    var st = parseMeasure(type, value);
    var api = { inputs: [] };
    var wrap = el('div', { 'class': 'info-form__field info-measure' });
    var toggle = el('div', { 'class': 'unit-toggle', role: 'group', 'aria-label': 'Unit' });
    var body = el('div', { 'class': 'info-measure__inputs' });

    function numberInput(id, label, suffix, step, max) {
      var box = el('div', { 'class': 'info-measure__input' });
      var i = el('input', { id: id, type: 'number', inputmode: 'decimal', step: step, min: '0', max: max, 'aria-label': label });
      box.appendChild(i);
      box.appendChild(el('span', {}, suffix));
      body.appendChild(box);
      return i;
    }

    function paint() {
      body.textContent = '';
      toggle.querySelectorAll('button').forEach(function (b) {
        b.setAttribute('aria-pressed', String(b.dataset.unit === st.unit));
      });
      var a, b2 = null;
      if (type === 'height' && st.unit === 'ft') {
        a = numberInput(uid + '-a', 'Feet', 'ft', '1', '8');
        b2 = numberInput(uid + '-b', 'Inches', 'in', '1', '11');
      } else if (type === 'height') {
        a = numberInput(uid + '-a', 'Centimeters', 'cm', '1', '272');
      } else {
        a = numberInput(uid + '-a', st.unit === 'kg' ? 'Kilograms' : 'Pounds', st.unit, '0.1', '900');
      }
      a.value = st.a;
      if (b2) b2.value = st.b;
      api.inputs = b2 ? [a, b2] : [a];
    }

    function snapshot() {
      st.a = api.inputs[0].value;
      st.b = api.inputs[1] ? api.inputs[1].value : '';
    }

    units.forEach(function (u) {
      var btn = el('button', { type: 'button', 'data-unit': u, 'aria-pressed': 'false' }, u);
      btn.addEventListener('click', function () {
        if (u === st.unit) return;
        snapshot();
        st = convertMeasure(type, st, u);
        paint();
        api.inputs[0].focus();
      });
      toggle.appendChild(btn);
    });

    wrap.appendChild(toggle);
    wrap.appendChild(body);
    paint();
    api.node = wrap;

    api.read = function () {
      snapshot();
      var a = parseFloat(st.a), b = parseFloat(st.b);
      var ins = api.inputs;
      if (type === 'height' && st.unit === 'ft') {
        if (isNaN(a) || a < 1 || a > 8 || a % 1) return { error: 'Enter whole feet between 1 and 8.', input: ins[0] };
        if (isNaN(b)) b = 0;
        if (b < 0 || b >= 12) return { error: 'Inches must be between 0 and 11.', input: ins[1] };
        return { text: a + "'" + Math.round(b) + '"' };
      }
      if (type === 'height') {
        if (isNaN(a) || a < 50 || a > 272) return { error: 'Enter a height between 50 and 272 cm.', input: ins[0] };
        return { text: Math.round(a) + ' cm' };
      }
      var lo = st.unit === 'kg' ? 10 : 22, hi = st.unit === 'kg' ? 400 : 880;
      if (isNaN(a) || a < lo || a > hi) return { error: 'Enter a weight between ' + lo + ' and ' + hi + ' ' + st.unit + '.', input: ins[0] };
      return { text: trim1(a) + ' ' + st.unit };
    };
    return api;
  }

  /* ---------- Editor ---------- */
  function field(id, label, input) {
    var wrap = el('div', { 'class': 'info-form__field' });
    wrap.appendChild(el('label', { 'for': id }, label));
    wrap.appendChild(input);
    return wrap;
  }

  function makeInput(id, type, value, placeholder) {
    var i = el('input', { id: id, type: type });
    if (value != null) i.value = value;
    if (placeholder) i.placeholder = placeholder;
    return i;
  }

  function closeEditor(row) {
    var form = row.querySelector('.info-form');
    if (form) form.remove();
    row.classList.remove('is-editing', 'is-editing--single');
    row.querySelector('.info-row__value').hidden = false;
    var btn = row.querySelector('.info-row__edit');
    btn.hidden = false;
    btn.setAttribute('aria-expanded', 'false');
    btn.focus();
  }

  function openEditor(row, data, store) {
    // Only one editor open at a time
    document.querySelectorAll('.info-row.is-editing').forEach(function (r) {
      if (r !== row) closeEditor(r);
    });

    var type = row.dataset.type;
    var key = row.dataset.key;
    var label = row.dataset.label;
    var uid = 'edit-' + store + '-' + key;
    var v = getValue(row, data);
    var inputs = [];
    var measure = null;
    var fields = el('div', { 'class': 'info-form__fields' });

    if (type === 'name') {
      var f = makeInput(uid + '-first', 'text', v.first); f.autocomplete = 'given-name';
      var l = makeInput(uid + '-last', 'text', v.last); l.autocomplete = 'family-name';
      inputs = [f, l];
      fields.appendChild(field(uid + '-first', 'First name', f));
      fields.appendChild(field(uid + '-last', 'Last name', l));
    } else if (type === 'password') {
      var p1 = makeInput(uid + '-new', 'password', '', 'At least 8 characters'); p1.autocomplete = 'new-password';
      var p2 = makeInput(uid + '-confirm', 'password', '', 'Re-enter password'); p2.autocomplete = 'new-password';
      inputs = [p1, p2];
      fields.appendChild(field(uid + '-new', 'New password', p1));
      fields.appendChild(field(uid + '-confirm', 'Confirm password', p2));
    } else if (type === 'height' || type === 'weight') {
      measure = buildMeasure(type, uid, v);
      inputs = measure.inputs;
      var mf = el('div', { 'class': 'info-form__fields info-form__fields--single' });
      var mlabel = el('label', {}, label);
      measure.node.insertBefore(mlabel, measure.node.firstChild);
      mf.appendChild(measure.node);
      fields = mf;
    } else if (type === 'select') {
      var s = el('select', { id: uid });
      row.dataset.options.split('|').forEach(function (o) {
        var opt = el('option', { value: o }, o);
        if (o === v) opt.selected = true;
        s.appendChild(opt);
      });
      inputs = [s];
      fields.appendChild(field(uid, label, s));
    } else {
      var inp = makeInput(uid, type, v, row.dataset.placeholder);
      if (type === 'number') { inp.min = '1'; inp.max = '120'; inp.inputMode = 'numeric'; }
      if (type === 'date') inp.max = new Date().toISOString().slice(0, 10);
      if (type === 'tel') inp.autocomplete = 'tel';
      if (type === 'email') inp.autocomplete = 'email';
      inputs = [inp];
      fields.appendChild(field(uid, label, inp));
    }

    var error = el('p', { 'class': 'info-form__error', role: 'alert' });
    var actions = el('div', { 'class': 'info-form__actions' });
    var saveBtn = el('button', { type: 'submit', 'class': 'btn btn-navy' }, 'Save');
    var cancelBtn = el('button', { type: 'button', 'class': 'btn btn-outline-plain' }, 'Cancel');
    actions.appendChild(saveBtn);
    actions.appendChild(cancelBtn);

    var form = el('form', { 'class': 'info-form', novalidate: '' });
    form.appendChild(fields);
    form.appendChild(error);
    form.appendChild(actions);

    function fail(msg, input) {
      error.textContent = msg;
      form.querySelectorAll('.has-error').forEach(function (n) { n.classList.remove('has-error'); });
      if (input) { (input.closest('.info-form__field') || input.parentNode).classList.add('has-error'); input.focus(); }
      return false;
    }

    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      var val;

      if (type === 'name') {
        var first = inputs[0].value.trim(), last = inputs[1].value.trim();
        if (!first) return fail('Please enter your first name.', inputs[0]);
        if (!last) return fail('Please enter your last name.', inputs[1]);
        if (!profileClient || !currentProfile) {
          return fail('Your account could not be loaded. Please reload and try again.', inputs[0]);
        }
        try {
          // tbl_user holds first name, last name and the full name ("First Last") in username
          var fullName = (first + ' ' + last).trim();
          await userUpdate({ firstname: first, lastname: last, username: fullName });
          // keep the copy on the trainer row in step (best effort)
          if (currentProfile.trainer) {
            try { await trainerUpdate({ firstname: first, lastname: last }); }
            catch (syncError) { console.warn('Trainer name copy not updated:', syncError); }
          }
        } catch (error) {
          console.error('Could not update the trainer name:', error);
          return fail(error.message || 'Could not update your name.', inputs[0]);
        }
        data.name = { first: first, last: last };
        syncHeaderName(first, last);
      } else if (measure) {
        var r = measure.read();
        if (r.error) return fail(r.error, r.input);
        data[key] = r.text;
      } else if (type === 'password') {
        if (inputs[0].value.length < 8) return fail('Password must be at least 8 characters.', inputs[0]);
        if (inputs[0].value !== inputs[1].value) return fail('Passwords do not match.', inputs[1]);
        if (!profileClient) return fail('Your account could not be loaded. Please reload and try again.', inputs[0]);
        try {
          var pwResult = await profileClient.auth.updateUser({ password: inputs[0].value });
          if (pwResult.error) throw pwResult.error;
        } catch (error) {
          console.error('Could not change the password:', error);
          return fail(error.message || 'Could not change your password.', inputs[0]);
        }
        data.password = true; // never keep the password itself in the browser
      } else {
        val = inputs[0].value.trim();
        if (type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)) return fail('Enter a valid email address.', inputs[0]);
        if (type === 'email') {
          if (!profileClient || !currentProfile) return fail('Your account could not be loaded. Please reload and try again.', inputs[0]);
          if (val.toLowerCase() !== currentProfile.email.toLowerCase()) {
            try {
              var emailResult = await profileClient.auth.updateUser({ email: val });
              if (emailResult.error) throw emailResult.error;
              var verifiedEmail = emailResult.data && emailResult.data.user && emailResult.data.user.email;
              if (verifiedEmail && verifiedEmail.toLowerCase() === val.toLowerCase()) {
                var accountResult = await profileClient.from('tbl_user')
                  .update({ email: val })
                  .eq('userid', currentProfile.account.userid)
                  .select('userid')
                  .maybeSingle();
                if (accountResult.error) throw accountResult.error;
                if (!accountResult.data) throw new Error('Your account email was not updated.');
                currentProfile.email = val;
                data.email = val;
                // keep the copy on the trainer row in step (best effort)
                if (currentProfile.trainer) {
                  try { await trainerUpdate({ email: val }); }
                  catch (syncError) { console.warn('Trainer email copy not updated:', syncError); }
                }
              } else {
                closeEditor(row);
                showToast('Check your email to confirm the address change.');
                return;
              }
            } catch (error) {
              console.error('Could not update the account email:', error);
              return fail(error.message || 'Could not update your email.', inputs[0]);
            }
          }
        }
        if (type === 'tel' && !/^[0-9+()\-\s]{7,20}$/.test(val)) return fail('Enter a valid phone number.', inputs[0]);
        if (type === 'number') {
          var n = Number(val);
          if (!val || !isFinite(n) || n < 1 || n > 120) return fail('Enter a valid age (1–120).', inputs[0]);
        }
        if (type === 'date' && val && new Date(val) > new Date()) return fail('Birthdate cannot be in the future.', inputs[0]);
        if (type === 'text' && key !== 'address' && !val) return fail('This field can’t be empty.', inputs[0]);
        data[key] = val;
      }

      if (type !== 'name' && type !== 'email' && type !== 'password') {
        var patch = userPatch(key, data[key]);
        if (patch) {
          saveBtn.disabled = true;
          try { await userUpdate(patch); }
          catch (error) {
            console.error('Could not save profile details:', error);
            saveBtn.disabled = false;
            return fail(error.message || 'Could not save this profile detail.', inputs[0]);
          }
          saveBtn.disabled = false;
        }
      }

      save(store, data);
      render(row, data);
      closeEditor(row);
      showToast(label + ' updated.');
    });

    cancelBtn.addEventListener('click', function () { closeEditor(row); });
    form.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.stopPropagation(); closeEditor(row); }
    });

    row.classList.add('is-editing');
    if (type !== 'name' && type !== 'password') row.classList.add('is-editing--single');
    row.querySelector('.info-row__value').hidden = true;
    var btn = row.querySelector('.info-row__edit');
    btn.hidden = true;
    btn.setAttribute('aria-expanded', 'true');
    row.appendChild(form);
    (measure ? measure.inputs[0] : inputs[0]).focus();
  }

  /* Keep the "Last, First" name in the top-bar settings menu in sync */
  function syncHeaderName(first, last) {
    if (!/-account$/.test(currentAccountStore || '')) return;
    var n = document.querySelector('.settings-panel__profile-name');
    if (n) n.textContent = last ? last + ', ' + first : first;
  }

  /* Updates the signed-in user's own row in tbl_user (personal details + photo) */
  function userUpdate(values) {
    if (!profileClient || !currentProfile || !currentProfile.account) {
      return Promise.reject(new Error('Your account could not be loaded. Please reload and try again.'));
    }
    return profileClient.from('tbl_user').update(values)
      .eq('userid', currentProfile.account.userid).select('userid').maybeSingle()
      .then(function (result) {
        if (result.error) throw result.error;
        if (!result.data) throw new Error('Your profile was not updated.');
        Object.assign(currentProfile.account, values);
      });
  }

  /* Updates the signed-in trainer's own row in tbl_trainer (name + email copy) */
  function trainerUpdate(values) {
    if (!profileClient || !currentProfile || !currentProfile.trainer) {
      return Promise.reject(new Error('Your trainer profile is not linked to this account yet. Please contact an admin.'));
    }
    return profileClient.from('tbl_trainer').update(values)
      .eq('userid', currentProfile.account.userid).select('trainerid').maybeSingle()
      .then(function (result) {
        if (result.error) throw result.error;
        if (!result.data) throw new Error('Your trainer profile was not updated.');
        Object.assign(currentProfile.trainer, values);
      });
  }

  function profileValueForRow(row, account) {
    var key = row.dataset.key;
    if (!account) return;
    if (key === 'phone') return account.phonenumber || '';
    if (key === 'age') return account.age == null ? '' : String(account.age);
    if (key === 'gender') return account.sex || '';
    if (key === 'address') return account.address || '';
    if (key === 'birthdate') return account.birthdate || '';
    if (key === 'height') return account.height_feet == null ? '' : account.height_feet + "'" + (account.height_inches || 0) + '"';
    if (key === 'weight') return account.weight_kg == null ? '' : account.weight_kg + ' kg';
  }

  /* Maps an edited row to the tbl_user columns it writes */
  function userPatch(key, value) {
    if (key === 'phone') return { phonenumber: value || null };
    if (key === 'age') return { age: value ? Number(value) : null };
    if (key === 'gender') return { sex: value || null };
    if (key === 'address') return { address: value || null };
    if (key === 'birthdate') return { birthdate: value || null };
    if (key === 'height') {
      var cm = String(value).match(/^(\d+(?:\.\d+)?)\s*cm$/i);
      if (cm) {
        var totalInches = Number(cm[1]) / 2.54;
        var feet = Math.floor(totalInches / 12);
        var inches = Math.round(totalInches - feet * 12);
        if (inches === 12) { feet += 1; inches = 0; }
        return { height_feet: feet, height_inches: inches };
      }
      var feetMatch = String(value).match(/^(\d+)'(\d+)"$/);
      return feetMatch ? { height_feet: Number(feetMatch[1]), height_inches: Number(feetMatch[2]) } : {};
    }
    if (key === 'weight') {
      var kg = parseFloat(value);
      if (/\blb\b/i.test(String(value))) kg = kg / 2.20462;
      return { weight_kg: isFinite(kg) ? Math.round(kg * 10) / 10 : null };
    }
    return null;
  }

  var SPECIALTY_LABELS = {
    yoga: 'Yoga', zumba: 'Zumba', taekwondo: 'Taekwondo',
    muaythai: 'Muay Thai', boxing: 'Boxing', gym: 'Gym'
  };

  function renderSpecialties(trainer) {
    var list = document.getElementById('trainer-specialties');
    if (!list) return;
    var keys = trainer && Array.isArray(trainer.specialties) && trainer.specialties.length ? trainer.specialties
      : (trainer && trainer.specialty ? [String(trainer.specialty).toLowerCase().replace(/\s+/g, '')] : []);
    keys = keys.map(function (k) { return String(k).toLowerCase().replace(/\s+/g, ''); })
      .filter(function (k) { return SPECIALTY_LABELS[k]; });
    list.textContent = '';
    if (!keys.length) {
      list.appendChild(el('li', { 'class': 'info-row__value is-empty' }, 'No specialties assigned yet'));
      return;
    }
    keys.forEach(function (k) { list.appendChild(el('li', { 'class': 'tag tag--' + k }, SPECIALTY_LABELS[k])); });
  }

  async function loadTrainerProfile() {
    var auth = await window.GTG_AUTH_READY;
    if (!auth || !auth.client) throw (auth && auth.error) || new Error('Could not connect to your account.');
    profileClient = auth.client;

    var userResult = await profileClient.auth.getUser();
    if (userResult.error) throw userResult.error;
    var user = userResult.data.user;
    if (!user) throw new Error('Sign in to view your profile.');

    // Login account + personal details live in tbl_user.
    var accountResult = await profileClient.from('tbl_user')
      .select('userid,username,firstname,lastname,email,phonenumber,age,sex,address,birthdate,height_feet,height_inches,weight_kg,profile_image_url')
      .eq('authid', user.id)
      .maybeSingle();
    if (accountResult.error) throw accountResult.error;
    if (!accountResult.data) throw new Error('Your account profile was not found.');

    var email = user.email || accountResult.data.email || '';
    if (email && accountResult.data.email !== email) {
      var syncResult = await profileClient.from('tbl_user')
        .update({ email: email })
        .eq('userid', accountResult.data.userid)
        .select('userid')
        .maybeSingle();
      if (syncResult.error) throw syncResult.error;
      if (!syncResult.data) throw new Error('Your account email could not be synchronized.');
      accountResult.data.email = email;
    }

    // The trainer's profile row, linked to the login account by tbl_trainer.userid.
    var trainerResult = await profileClient.from('tbl_trainer')
      .select('trainerid,employeeid,firstname,lastname,email,specialty,specialties')
      .eq('userid', accountResult.data.userid)
      .maybeSingle();
    var trainer = null;
    if (trainerResult.error) {
      // not fatal: personal details come from tbl_user, so the page should still work
      console.error('Could not read tbl_trainer:', trainerResult.error);
      showToast('Could not load your trainer details: ' + trainerResult.error.message, true);
    } else {
      trainer = trainerResult.data;
    }

    if (!trainer) {
      showToast('No trainer profile is linked to this account yet. Please contact an admin.', true);
    }
    // Specialties are assigned by an admin: shown here, never edited here.
    renderSpecialties(trainer);

    var metadata = user.user_metadata || {};
    var nameParts = String(accountResult.data.username || '').trim().split(/\s+/);
    var first = accountResult.data.firstname || (trainer && trainer.firstname) || metadata.first_name || nameParts[0] || '';
    var last = accountResult.data.lastname || (trainer && trainer.lastname) || metadata.last_name || nameParts.slice(1).join(' ');
    currentProfile = {
      account: accountResult.data,
      trainer: trainer,
      email: email,
      userId: user.id
    };

    // keep the email copy on the trainer row in step with the login email (best effort)
    if (trainer && email && trainer.email !== email) {
      trainerUpdate({ email: email }).catch(function (err) { console.warn('Trainer email copy not synced:', err); });
    }

    document.querySelectorAll('.info-list[data-store]').forEach(function (list) {
      var store = list.dataset.store;
      var data = load(store);
      if (store === 'trainer-account') {
        data.name = { first: first, last: last };
        data.email = currentProfile.email;
        currentAccountStore = store;
        syncHeaderName(first, last);
      }
      // personal details (phone, age, sex, address, birthdate, height, weight) come from tbl_user
      list.querySelectorAll('.info-row').forEach(function (row) {
        var value = profileValueForRow(row, accountResult.data);
        if (value !== undefined) data[row.dataset.key] = value;
      });
      list.querySelectorAll('.info-row').forEach(function (row) {
        var editButton = row.querySelector('.info-row__edit');
        render(row, data);
        editButton.disabled = false;
        editButton.setAttribute('aria-label', 'Edit ' + row.dataset.label);
        editButton.addEventListener('click', function () {
          openEditor(row, data, store);
        });
      });
    });
    var savedPhoto = accountResult.data.profile_image_url;
    if (savedPhoto) {
      var profilePhoto = document.getElementById('avatar-preview');
      var menuPhoto = document.querySelector('.settings-panel__profile img');
      if (profilePhoto) profilePhoto.src = savedPhoto;
      if (menuPhoto) menuPhoto.src = savedPhoto;
    }
  }

  document.querySelectorAll('.info-row__edit').forEach(function (button) { button.disabled = true; });
  var profileReady = loadTrainerProfile().catch(function (error) {
    console.error('Could not load the trainer profile:', error);
    showToast(error.message || 'Could not load your profile.', true);
  });

  /* ---------- Profile photo ---------- */
  var preview = document.getElementById('avatar-preview');
  var upload = document.getElementById('avatar-upload');
  var hint = document.querySelector('.edit-profile-photo__hint');
  var removeBtn = document.querySelector('.edit-profile-photo__actions .btn-outline-plain');
  if (!preview || !upload) return;

  var hintText = hint ? hint.textContent : '';
  var placeholder = 'data:image/svg+xml;utf8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="#dcdcd8"/>' +
    '<circle cx="100" cy="78" r="36" fill="#a9a9a4"/><path d="M28 200c4-44 36-68 72-68s68 24 72 68z" fill="#a9a9a4"/></svg>');
  var headerAvatar = document.querySelector('.settings-panel__profile img');
  if (headerAvatar && !headerAvatar.getAttribute('src')) headerAvatar.src = placeholder;
  if (!preview.getAttribute('src')) preview.src = placeholder;

  function setHint(msg, isError) {
    if (!hint) return;
    hint.textContent = msg || hintText;
    hint.classList.toggle('is-error', !!isError);
  }

  preview.addEventListener('error', function () {
    if (preview.getAttribute('src') !== placeholder) preview.src = placeholder;
  });

  upload.addEventListener('change', function (e) {
    var file = e.target.files && e.target.files[0];
    if (!file) return;
    if (!/^image\/(jpeg|png)$/.test(file.type)) {
      setHint('Please choose a JPG or PNG image.', true);
      upload.value = '';
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setHint('That file is over 5MB. Please choose a smaller one.', true);
      upload.value = '';
      return;
    }
    var reader = new FileReader();
    var previousPhoto = currentProfile && currentProfile.account && currentProfile.account.profile_image_url;
    reader.onload = function (ev) {
      preview.src = ev.target.result;
      setHint('', false);
      persistPhoto(file).catch(function (error) {
        console.error('Could not save profile photo:', error);
        preview.src = previousPhoto || placeholder;
        setHint(error.message || 'Could not save your profile photo.', true);
        showToast('Could not save profile photo.', true);
      });
    };
    reader.readAsDataURL(file);
  });

  if (removeBtn) {
    removeBtn.addEventListener('click', function () {
      removeBtn.disabled = true;
      removePhoto().then(function () {
        preview.src = placeholder;
        upload.value = '';
        setHint('', false);
        showToast('Profile photo removed.');
      }).catch(function (error) {
        console.error('Could not remove profile photo:', error);
        setHint(error.message || 'Could not remove your profile photo.', true);
        showToast('Could not remove profile photo.', true);
      }).finally(function () { removeBtn.disabled = false; });
    });
  }

  function persistPhoto(file) {
    return profileReady.then(async function () {
      if (!profileClient || !currentProfile || !currentProfile.userId) throw new Error('Your account is still loading. Try again.');
      var ext = file.type === 'image/png' ? 'png' : 'jpg';
      var path = currentProfile.userId + '/profile.' + ext;
      var result = await profileClient.storage.from('profile-images').upload(path, file, {
        upsert: true, contentType: file.type, cacheControl: '3600'
      });
      if (result.error) throw result.error;
      var publicResult = profileClient.storage.from('profile-images').getPublicUrl(path);
      var url = publicResult.data.publicUrl + '?v=' + Date.now();
      await userUpdate({ profile_image_url: url });
      var header = document.querySelector('.settings-panel__profile img');
      if (header) header.src = url;
      showToast('Profile photo saved.');
    });
  }

  async function removePhoto() {
    await profileReady;
    if (!profileClient || !currentProfile) throw new Error('Your account is still loading. Try again.');
    await userUpdate({ profile_image_url: null });
    var header = document.querySelector('.settings-panel__profile img');
    if (header) header.src = placeholder;
  }
})();