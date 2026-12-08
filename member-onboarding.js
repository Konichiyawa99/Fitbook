/* GTG Fitness - first-login onboarding for NEW members.
 *
 * A pop-up that cannot be closed until the member finishes 4 steps:
 *   1) Your details   2) Health (current illness)   3) BMI (height + weight)   4) Gym rules
 *
 * Page setup (memberdashboard.html): in <head>   <link rel="stylesheet" href="member-onboarding.css?v=1" />
 *                                     bottom of <body>   <script src="member-onboarding.js?v=6"></script>
 * This works on its own (front-end only). LATER, to connect a backend, define this BEFORE the script:
 *   window.GTG_ONBOARDING = { load, save, rules? }
 *   load()  -> { completed: false, profile: { first, last, age, gender, heightFeet, heightInches, weightKg, goal } }
 *   save(d) -> { ok: true }     d = { first, last, age, gender, hasIllness, illnessTypes ([strings]), illness (extra notes), heightFeet, heightInches,
 *                                     weightKg, bmi, goal ('bulking'|'cutting'|'maintain'), rulesAccepted, rulesAcceptedAt }
 *   rules() -> optional, resolves an array of strings (otherwise window.GTG_GYM_RULES, otherwise DEFAULT_RULES)
 *
 */
(function () {
  'use strict';
  var API = window.GTG_ONBOARDING;

  // FRONT-END ONLY MODE (default): with no backend hook defined, "done" is remembered in this browser
  // (localStorage), SEPARATELY FOR EACH SIGNED-IN ACCOUNT (key = gtg-onboarding-local:<userId>),
  // so a new account on the same browser still gets the pop-up.
  // To see it again for every account, run this in the browser console:
  //   Object.keys(localStorage).filter(function (k) { return k.indexOf('gtg-onboarding-local') === 0; }).forEach(function (k) { localStorage.removeItem(k); })
  // When the backend is ready, define window.GTG_ONBOARDING = { load, save } before this script (see top of file).
  if (!API) {
    var LOCAL_KEY = 'gtg-onboarding-local';
    var who = function () {                                   // wait (max 4s) for member-session.js to know who is signed in
      var m = window.GTG_MEMBER;
      if (!m || !m.ready) return Promise.resolve(null);
      return Promise.race([m.ready, new Promise(function (r) { setTimeout(r, 4000); })]).then(function () { return m; });
    };
    var keyFor = function (m) { return LOCAL_KEY + ':' + ((m && (m.userId || m.email)) || 'guest'); };
    API = {
      load: function () {
        return who().then(function (m) {
          return { completed: !!localStorage.getItem(keyFor(m)), profile: m ? { first: m.first, last: m.last } : {} };
        });
      },
      save: function (d) {
        return who().then(function (m) { localStorage.setItem(keyFor(m), JSON.stringify(d)); return { ok: true }; });
      }
    };
  }
  if (typeof API.load !== 'function' || typeof API.save !== 'function') return;

  /* EDIT THESE to your real house rules (or send them from the backend with API.rules) */
  var DEFAULT_RULES = [
    'Wipe down equipment after every use.',
    'Re-rack weights and return equipment to its place.',
    'Wear proper gym attire and closed, non-marking shoes.',
    'Bring a towel and a water bottle.',
    'Respect other members and staff; no harassment of any kind.',
    'Follow your trainer\u2019s instructions and the posted class schedule.',
    'Tell staff right away about any injury or equipment problem.'
  ];
  var GENDERS = window.GTG_GENDERS || ['Female', 'Male', 'Other'];     // must match what the "sex" column accepts
  var STEPS = ['Your details', 'Health', 'BMI & goal', 'Gym rules'];
  var ILL_TYPES = ['Heart condition', 'High blood pressure', 'Diabetes', 'Asthma / breathing problem', 'Joint, bone or back problem', 'Recent injury or surgery', 'Other'];   // edit freely
  var GOALS = [['bulking', 'Bulking'], ['cutting', 'Cutting'], ['maintain', 'Maintain']];   // same names as the goal badges in app.css

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function bmiOf(ft, inch, kg) { var m = (ft * 12 + inch) * 0.0254; return m > 0 ? Math.round((kg / (m * m)) * 10) / 10 : 0; }
  function bmiLabel(b) { return b < 18.5 ? 'Underweight' : b < 25 ? 'Normal' : b < 30 ? 'Overweight' : 'Obese'; }

  var dlg, bodyEl, errEl, nextBtn, backBtn, progEl, subEl;
  var step = 0, rules = DEFAULT_RULES, allowClose = false, saving = false;
  var data = { first: '', last: '', age: '', gender: '', hasIllness: null, illnessTypes: [], illnessOther: '', illness: '', ft: '', inch: '', kg: '', goal: '', agreed: false };

  function fieldHtml(id, label, input) { return '<div class="field-group"><label for="' + id + '">' + label + '</label>' + input + '</div>'; }

  function render() {
    subEl.textContent = 'Step ' + (step + 1) + ' of ' + STEPS.length + ' \u00b7 ' + STEPS[step];
    progEl.innerHTML = STEPS.map(function (_, i) { return '<span class="' + (i <= step ? 'is-done' : '') + '"></span>'; }).join('');
    errEl.textContent = '';
    var h = '';
    if (step === 0) {
      h = '<div class="input-row">' +
            fieldHtml('onb-first', 'First name', '<input id="onb-first" class="input-native" type="text" autocomplete="given-name" maxlength="60" value="' + esc(data.first) + '" />') +
            fieldHtml('onb-last', 'Last name', '<input id="onb-last" class="input-native" type="text" autocomplete="family-name" maxlength="60" value="' + esc(data.last) + '" />') +
          '</div>' +
          '<div class="input-row">' +
            fieldHtml('onb-age', 'Age', '<input id="onb-age" class="input-native" type="number" inputmode="numeric" min="5" max="110" step="1" value="' + esc(data.age) + '" />') +
            fieldHtml('onb-gender', 'Gender', '<select id="onb-gender" class="select-native"><option value="">Select\u2026</option>' +
              GENDERS.map(function (g) { return '<option' + (g === data.gender ? ' selected' : '') + '>' + esc(g) + '</option>'; }).join('') + '</select>') +
          '</div>';
    } else if (step === 1) {
      h = '<fieldset class="goal-options" style="margin-bottom:.9rem"><legend class="field-label" style="font-weight:700;margin-bottom:.5rem">Do you have a current illness, injury or medical condition?</legend>' +
            '<label class="goal-option"><input type="radio" name="onb-ill" value="no"' + (data.hasIllness === false ? ' checked' : '') + ' /><span>No</span></label>' +
            '<label class="goal-option"><input type="radio" name="onb-ill" value="yes"' + (data.hasIllness === true ? ' checked' : '') + ' /><span>Yes</span></label>' +
          '</fieldset>' +
          '<div id="onb-ill-wrap"' + (data.hasIllness ? '' : ' hidden') + '>' +
            '<fieldset class="goal-options" style="margin-bottom:.6rem"><legend class="field-label" style="font-weight:700;margin-bottom:.5rem">What type? <span class="optional-tag">(select all that apply)</span></legend>' +
              ILL_TYPES.map(function (t) { return '<label class="goal-option"><input type="checkbox" name="onb-type" value="' + esc(t) + '"' + (data.illnessTypes.indexOf(t) > -1 ? ' checked' : '') + ' /><span>' + esc(t) + '</span></label>'; }).join('') +
            '</fieldset>' +
            '<div id="onb-other-wrap"' + (data.illnessTypes.indexOf('Other') > -1 ? '' : ' hidden') + '>' +
              fieldHtml('onb-other', 'Please specify', '<input id="onb-other" class="input-native" type="text" maxlength="100" value="' + esc(data.illnessOther) + '" />') +
            '</div>' +
            fieldHtml('onb-illness', 'Anything else our trainers should know? <span class="optional-tag">(optional)</span>', '<textarea id="onb-illness" class="textarea-native" maxlength="500" placeholder="Medication, allergies, how long you have had it, what to avoid\u2026">' + esc(data.illness) + '</textarea>') +
          '</div>';
    } else if (step === 2) {
      h = '<div class="input-row" style="grid-template-columns:1fr 1fr 1fr">' +
            fieldHtml('onb-ft', 'Height (ft)', '<input id="onb-ft" class="input-native" type="number" inputmode="numeric" min="3" max="8" step="1" value="' + esc(data.ft) + '" />') +
            fieldHtml('onb-in', 'Inches', '<input id="onb-in" class="input-native" type="number" inputmode="numeric" min="0" max="11" step="1" value="' + esc(data.inch) + '" />') +
            fieldHtml('onb-kg', 'Weight (kg)', '<input id="onb-kg" class="input-native" type="number" inputmode="decimal" min="20" max="400" step="0.1" value="' + esc(data.kg) + '" />') +
          '</div><p class="bmi-readout" id="onb-bmi" aria-live="polite"></p>' +
          '<fieldset class="goal-options" style="margin-bottom:.3rem"><legend class="field-label" style="font-weight:700;margin-bottom:.5rem">Target goal</legend>' +
            GOALS.map(function (g) { return '<label class="goal-option"><input type="radio" name="onb-goal" value="' + g[0] + '"' + (data.goal === g[0] ? ' checked' : '') + ' /><span>' + g[1] + '</span></label>'; }).join('') +
          '</fieldset>' +
          '<p class="field-hint" style="margin:0 0 .4rem">Bulking = build muscle \u00b7 Cutting = lose fat \u00b7 Maintain = keep your current shape</p>';
    } else {
      h = '<p class="payment-modal__subtitle" style="margin-bottom:.6rem">Please read the gym rules before you start.</p>' +
          '<ol class="onb-rules">' + rules.map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('') + '</ol>' +
          '<label class="checkbox-row" style="margin:.2rem 0 .4rem"><input type="checkbox" id="onb-agree"' + (data.agreed ? ' checked' : '') + ' /> I have read and agree to follow the gym rules.</label>';
    }
    bodyEl.innerHTML = h;
    backBtn.hidden = step === 0;
    nextBtn.textContent = step === STEPS.length - 1 ? 'Finish' : 'Next';
    wire();
  }

  function wire() {
    var $ = function (id) { return document.getElementById(id); };
    if (step === 1) {
      Array.prototype.forEach.call(bodyEl.querySelectorAll('input[name="onb-ill"]'), function (r) {
        r.addEventListener('change', function () { data.hasIllness = r.value === 'yes'; $('onb-ill-wrap').hidden = !data.hasIllness; });
      });
      Array.prototype.forEach.call(bodyEl.querySelectorAll('input[name="onb-type"]'), function (c) {
        c.addEventListener('change', function () { if (c.value === 'Other') $('onb-other-wrap').hidden = !c.checked; });
      });
    }
    if (step === 2) {
      var upd = function () {
        var f = parseFloat($('onb-ft').value), i = parseFloat($('onb-in').value) || 0, k = parseFloat($('onb-kg').value), out = $('onb-bmi');
        if (f > 0 && k > 0) { var b = bmiOf(f, i, k); out.innerHTML = 'Your BMI: <strong>' + b + '</strong> (' + bmiLabel(b) + ')'; } else out.textContent = '';
      };
      ['onb-ft', 'onb-in', 'onb-kg'].forEach(function (id) { $(id).addEventListener('input', upd); }); upd();
      Array.prototype.forEach.call(bodyEl.querySelectorAll('input[name="onb-goal"]'), function (r) {
        r.addEventListener('change', function () { data.goal = r.value; });
      });
    }
    var first = bodyEl.querySelector('input:not([type=radio]):not([type=checkbox]), select, textarea');
    if (first) setTimeout(function () { first.focus(); }, 30);
  }

  function collect() {
    var $ = function (id) { return document.getElementById(id); };
    if (step === 0) {
      data.first = $('onb-first').value.trim(); data.last = $('onb-last').value.trim();
      data.age = $('onb-age').value; data.gender = $('onb-gender').value;
      var a = parseInt(data.age, 10);
      if (!data.first || !data.last) return 'Please enter your first and last name.';
      if (!(a >= 5 && a <= 110)) return 'Please enter a valid age.';
      if (!data.gender) return 'Please select your gender.';
    } else if (step === 1) {
      if (data.hasIllness === null) return 'Please choose Yes or No.';
      data.illnessTypes = []; data.illnessOther = ''; data.illness = '';
      if (data.hasIllness) {
        Array.prototype.forEach.call(bodyEl.querySelectorAll('input[name="onb-type"]:checked'), function (c) { data.illnessTypes.push(c.value); });
        data.illnessOther = $('onb-other').value.trim();
        data.illness = $('onb-illness').value.trim();
        if (!data.illnessTypes.length) return 'Please select the type of illness or condition.';
        if (data.illnessTypes.indexOf('Other') > -1 && !data.illnessOther) return 'Please specify your other condition.';
      }
    } else if (step === 2) {
      var f = parseInt($('onb-ft').value, 10), i = $('onb-in').value === '' ? 0 : parseInt($('onb-in').value, 10), k = parseFloat($('onb-kg').value);
      if (!(f >= 3 && f <= 8)) return 'Please enter your height in feet (3\u20138).';
      if (!(i >= 0 && i <= 11)) return 'Inches must be between 0 and 11.';
      if (!(k >= 20 && k <= 400)) return 'Please enter your weight in kg (20\u2013400).';
      if (!data.goal) return 'Please choose your target goal.';
      data.ft = f; data.inch = i; data.kg = k;
    } else {
      data.agreed = $('onb-agree').checked;
      if (!data.agreed) return 'Please tick the box to agree to the gym rules.';
    }
    return '';
  }

  function payload() {
    return { first: data.first, last: data.last, age: parseInt(data.age, 10), gender: data.gender,
      hasIllness: !!data.hasIllness,
      illnessTypes: data.illnessTypes.filter(function (t) { return t !== 'Other'; }).concat(data.illnessTypes.indexOf('Other') > -1 ? [data.illnessOther] : []),
      illness: data.illness,
      heightFeet: data.ft, heightInches: data.inch, weightKg: data.kg, bmi: bmiOf(data.ft, data.inch, data.kg), goal: data.goal,
      rulesAccepted: true, rulesAcceptedAt: new Date().toISOString() };
  }

  /* update the profile panel already on the page (same formats member-dashboard.js uses) */
  function applyToPage(p) {
    var set = function (sel, v) { var el = document.querySelector(sel); if (el) el.textContent = v; };
    set('#member-age', p.age + ' years old');
    set('#member-height', p.heightFeet + "'" + p.heightInches);
    set('#member-weight', p.weightKg + ' kg');
    set('#member-gender', p.gender);
    Array.prototype.forEach.call(document.querySelectorAll('[data-member-name]'), function (el) { el.textContent = p.first + ' ' + p.last; });
  }

  function next() {
    if (saving) return;
    var err = collect();
    if (err) { errEl.textContent = err; return; }
    if (step < STEPS.length - 1) { step++; render(); return; }
    saving = true; nextBtn.disabled = true; nextBtn.textContent = 'Saving\u2026'; errEl.textContent = '';
    var p = payload();
    Promise.resolve(API.save(p)).then(function (res) {
      if (res && res.ok === false) throw new Error(res.error || 'save failed');
      allowClose = true; dlg.close();
      applyToPage(p);
      document.dispatchEvent(new CustomEvent('gtg:onboarding-complete', { detail: p }));
    }).catch(function (e) {
      if (window.console) console.error('[GTG onboarding] save failed:', e);
      errEl.textContent = 'We could not save your details. Please try again.';
    }).then(function () { saving = false; nextBtn.disabled = false; nextBtn.textContent = step === STEPS.length - 1 ? 'Finish' : 'Next'; });
  }

  function back() { if (step === 0 || saving) return; collect(); errEl.textContent = ''; step--; render(); }

  function build() {
    dlg = document.createElement('dialog');
    dlg.className = 'payment-modal booking-modal onboarding-modal';
    dlg.setAttribute('aria-labelledby', 'onb-title');
    dlg.innerHTML =
      '<div class="payment-modal__inner">' +
        '<div class="payment-modal__header"><h2 id="onb-title">Welcome to GTG Fitness</h2></div>' +
        '<p class="payment-modal__subtitle" data-sub></p>' +
        '<div class="onb-progress" data-prog aria-hidden="true"></div>' +
        '<div class="onb-body" data-body></div>' +
        '<p class="measure-error onb-error" role="alert" data-err></p>' +
        '<div class="onb-foot"><button type="button" class="step-back" data-back>\u2190 Back</button>' +
        '<button type="button" class="btn btn-navy" data-next>Next</button></div>' +
      '</div>';
    document.body.appendChild(dlg);
    bodyEl = dlg.querySelector('[data-body]'); errEl = dlg.querySelector('[data-err]');
    nextBtn = dlg.querySelector('[data-next]'); backBtn = dlg.querySelector('[data-back]');
    progEl = dlg.querySelector('[data-prog]'); subEl = dlg.querySelector('[data-sub]');
    nextBtn.addEventListener('click', next); backBtn.addEventListener('click', back);
    dlg.addEventListener('cancel', function (e) { if (!allowClose) e.preventDefault(); });   // Esc cannot skip it
    dlg.addEventListener('close', function () { if (!allowClose) dlg.showModal(); });
    dlg.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA' && e.target.tagName !== 'BUTTON') { e.preventDefault(); next(); } });
  }

  function open(profile) {
    profile = profile || {};
    if (profile.first) data.first = profile.first;
    if (profile.last) data.last = profile.last;
    if (profile.age != null) data.age = profile.age;
    if (profile.gender) data.gender = profile.gender;
    if (profile.heightFeet != null) data.ft = profile.heightFeet;
    if (profile.heightInches != null) data.inch = profile.heightInches;
    if (profile.weightKg != null) data.kg = profile.weightKg;
    if (profile.goal) data.goal = profile.goal;
    Promise.resolve(typeof API.rules === 'function' ? API.rules() : window.GTG_GYM_RULES).then(function (r) {
      if (Array.isArray(r) && r.length) rules = r;
    }).catch(function () { /* keep defaults */ }).then(function () {
      build(); step = 0; render();
      if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
    });
  }

  function init() {
    Promise.resolve(API.load()).then(function (res) {
      if (res && res.completed === false) open(res.profile || {});
    }).catch(function (e) { if (window.console) console.error('[GTG onboarding] could not check onboarding status:', e); });   // never lock the member out
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
