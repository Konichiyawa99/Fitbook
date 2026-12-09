/* GTG Fitness - first-login onboarding for NEW members.
 *
 * A pop-up that cannot be closed until the member finishes 4 steps:
 *   1) Your details   2) Health (current illness)   3) BMI (height + weight)   4) Gym rules
 *
 * Page setup (memberdashboard.html): in <head>   <link rel="stylesheet" href="member-onboarding.css?v=1" />
 *                                     bottom of <body>   <script src="member-onboarding.js?v=7"></script>
 * Reads and saves the signed-in member's profile in Supabase. Existing accounts
 * are marked complete by setups/supabase-member-onboarding.sql.
 *
 */
(function () {
  'use strict';
  var activeMemberId = null;
  async function signedInMember() {
    var client = await window.GTG_SUPABASE_READY;
    var user = await client.auth.getUser();
    if (user.error) throw user.error;
    if (!user.data.user) return null;
    var account = await client.from('tbl_user').select('usertypeid').eq('authid', user.data.user.id).single();
    if (account.error) throw account.error;
    var type = await client.from('tbl_usertype').select('typename').eq('usertypeid', account.data.usertypeid).single();
    if (type.error) throw type.error;
    if (String(type.data.typename).toLowerCase() !== 'member') return null;
    var member = await client.rpc('current_member_id');
    if (member.error) throw member.error;
    return member.data ? { client: client, id: member.data } : null;
  }
  async function importOldAnswers(account, member) {
    var key = 'gtg-onboarding-local:' + member.userid;
    var old;
    try { old = JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return member; }
    if (!old || old.rulesAccepted !== true) return member;
    var patch = {};
    if (member.age == null && Number.isInteger(old.age) && old.age >= 5 && old.age <= 110) patch.age = old.age;
    if (!member.sex && ['Female','Male','Other'].includes(old.gender)) patch.sex = old.gender;
    if (member.height_feet == null && Number.isInteger(old.heightFeet) && old.heightFeet >= 3 && old.heightFeet <= 8 &&
        Number.isInteger(old.heightInches) && old.heightInches >= 0 && old.heightInches <= 11) {
      patch.height_feet = old.heightFeet; patch.height_inches = old.heightInches;
    }
    if (member.weight_kg == null && Number(old.weightKg) >= 20 && Number(old.weightKg) <= 400) patch.weight_kg = old.weightKg;
    if (!member.fitness_goal && ['bulking','cutting','maintain'].includes(old.goal)) patch.fitness_goal = old.goal;
    if (member.has_illness == null && typeof old.hasIllness === 'boolean') {
      patch.has_illness = old.hasIllness;
      patch.illness_types = Array.isArray(old.illnessTypes) ? old.illnessTypes.filter(function (v) { return typeof v === 'string'; }).slice(0, 8) : [];
      patch.illness_notes = typeof old.illness === 'string' ? old.illness.slice(0, 500) : '';
    }
    if (!member.rules_accepted_at && !isNaN(Date.parse(old.rulesAcceptedAt))) patch.rules_accepted_at = old.rulesAcceptedAt;
    if (!member.onboarding_completed_at && patch.rules_accepted_at &&
        (member.age != null || patch.age != null) && (member.sex || patch.sex) &&
        (member.height_feet != null || patch.height_feet != null) &&
        (member.weight_kg != null || patch.weight_kg != null) &&
        (member.fitness_goal || patch.fitness_goal) &&
        (member.has_illness != null || patch.has_illness != null)) {
      patch.onboarding_completed_at = patch.rules_accepted_at;
    }
    if (Object.keys(patch).length) {
      var saved = await account.client.from('tbl_member').update(patch).eq('memberid', account.id).select('memberid').maybeSingle();
      if (saved.error) throw saved.error;
      if (!saved.data) throw new Error('Could not import earlier welcome form answers.');
    }
    if (member.onboarding_completed_at || patch.onboarding_completed_at) {
      try { localStorage.removeItem(key); } catch (e) { /* browser storage may be blocked */ }
    }
    return Object.assign(member, patch);
  }
  var API = {
    load: async function () {
      var account = await signedInMember();
      if (!account) return { completed: true };
      activeMemberId = account.id;
      var result = await account.client.from('tbl_member')
        .select('userid,firstname,lastname,age,sex,height_feet,height_inches,weight_kg,has_illness,fitness_goal,rules_accepted_at,onboarding_completed_at')
        .eq('memberid', account.id).single();
      if (result.error) throw result.error;
      var m = result.data;
      try { m = await importOldAnswers(account, m); }
      catch (error) { console.error('[GTG onboarding] could not import earlier answers:', error); }
      return { completed: !!m.onboarding_completed_at, profile: {
        first: m.firstname, last: m.lastname, age: m.age, gender: m.sex,
        heightFeet: m.height_feet, heightInches: m.height_inches,
        weightKg: m.weight_kg, goal: m.fitness_goal
      } };
    },
    save: async function (d) {
      var account = await signedInMember();
      if (!account || account.id !== activeMemberId) throw new Error('Your account changed. Reload and try again.');
      var result = await account.client.from('tbl_member').update({
        firstname: d.first, lastname: d.last, age: d.age, sex: d.gender,
        height_feet: d.heightFeet, height_inches: d.heightInches, weight_kg: d.weightKg,
        has_illness: d.hasIllness, illness_types: d.illnessTypes, illness_notes: d.illness,
        fitness_goal: d.goal, rules_accepted_at: d.rulesAcceptedAt,
        onboarding_completed_at: d.rulesAcceptedAt
      }).eq('memberid', account.id).is('onboarding_completed_at', null).select('memberid').maybeSingle();
      if (result.error) throw result.error;
      if (!result.data) throw new Error('This profile was already completed or could not be saved.');
      return { ok: true };
    }
  };

  /* EDIT THESE to your real house rules (or set window.GTG_GYM_RULES). */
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
    if (window.GTG_MEMBER) window.GTG_MEMBER.update({ first: p.first, last: p.last });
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
    Promise.resolve(window.GTG_GYM_RULES).then(function (r) {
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
