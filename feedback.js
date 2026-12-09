(function () {
  'use strict';

  var form = document.getElementById('feedbackForm');
  var status = document.getElementById('fbStatus');
  var submitButton = form.querySelector('[type="submit"]');
  var trainerDropdown = document.getElementById('trainer');
  var trainerList = trainerDropdown.querySelector('.dropdown-list');
  var trainerNames = new Set();

  async function loadTrainers() {
    try {
      var client = await window.GTG_SUPABASE_READY;
      var result = await client.from('vw_trainer_public')
        .select('trainerid,firstname,lastname,photo_url').order('firstname');
      if (result.error) throw result.error;
      trainerList.replaceChildren();
      trainerNames.clear();
      (result.data || []).forEach(function (trainer) {
        var name = [trainer.firstname, trainer.lastname].filter(Boolean).join(' ').trim();
        if (!name) return;
        trainerNames.add(name);
        var button = document.createElement('button');
        button.type = 'button'; button.dataset.value = name;
        if (trainer.photo_url) {
          var photo = document.createElement('img');
          photo.src = trainer.photo_url; photo.alt = '';
          button.appendChild(photo);
        }
        button.appendChild(document.createTextNode(name));
        trainerList.appendChild(button);
      });
      if (!trainerList.children.length) {
        var empty = document.createElement('p'); empty.textContent = 'No registered trainers yet.';
        trainerList.appendChild(empty);
      }
      var chosen = document.getElementById('trainer-value');
      if (chosen.value && !trainerNames.has(chosen.value)) {
        chosen.value = '';
        document.getElementById('trainer-summary').textContent = 'Choose a trainer';
      }
    } catch (error) {
      trainerList.replaceChildren();
      var message = document.createElement('p');
      message.textContent = 'Could not load trainers. Reopen this list to retry.';
      trainerList.appendChild(message);
      console.error('Could not load registered trainers:', error);
    }
  }
  trainerDropdown.addEventListener('toggle', function () { if (trainerDropdown.open) loadTrainers(); });
  loadTrainers();

  function showStatus(message, isError) {
    status.className = 'feedback-status is-visible ' + (isError ? 'is-error' : 'is-ok');
    status.textContent = message;
  }

  function resetForm() {
    form.reset();
    document.getElementById('feedback-for-summary').textContent = 'Choose a category';
    document.getElementById('feedback-for-value').value = '';
    document.getElementById('trainer-summary').textContent = 'Choose a trainer';
    document.getElementById('trainer-value').value = '';
    document.getElementById('trainer-field').hidden = true;
  }

  form.addEventListener('submit', async function (event) {
    event.preventDefault();

    var category = document.getElementById('feedback-for-value').value;
    var trainer = document.getElementById('trainer-value').value;
    var rated = form.querySelector('input[name="rating"]:checked');
    var message = document.getElementById('message').value.trim();

    if (!category) return showStatus('Please choose a category.', true);
    if (category === 'Trainer' && !trainerNames.has(trainer)) return showStatus('Please choose a registered trainer.', true);
    if (!rated) return showStatus('Please give a star rating.', true);
    if (!message) return showStatus('Please type your message.', true);

    submitButton.disabled = true;
    showStatus('Submitting your feedback…', false);

    try {
      var auth = await window.GTG_AUTH_READY;
      if (!auth || !auth.client) throw (auth && auth.error) || new Error('Could not connect to your account.');
      if (auth.role !== 'member') throw new Error('Only member accounts can submit feedback.');

      var client = auth.client;
      var userResult = await client.auth.getUser();
      if (userResult.error) throw userResult.error;
      if (!userResult.data.user) throw new Error('Sign in before submitting feedback.');

      var accountResult = await client.from('tbl_user')
        .select('userid')
        .eq('authid', userResult.data.user.id)
        .maybeSingle();
      if (accountResult.error) throw accountResult.error;
      if (!accountResult.data) throw new Error('Your account profile was not found.');

      var memberResult = await client.from('tbl_member')
        .select('memberid')
        .eq('userid', accountResult.data.userid)
        .maybeSingle();
      if (memberResult.error) throw memberResult.error;
      if (!memberResult.data) throw new Error('Your member profile was not found.');

      var insertResult = await client.from('tbl_feedback').insert({
        memberid: memberResult.data.memberid,
        feedbacktype: category,
        target: category === 'Trainer' ? trainer : null,
        rating: Number(rated.value),
        message: message
      }).select('feedbackid').single();
      if (insertResult.error) throw insertResult.error;

      resetForm();
      showStatus('Thank you! Your feedback has been submitted.', false);
      status.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (error) {
      console.error('Could not submit member feedback:', error);
      showStatus(error.message || 'Could not submit your feedback. Please try again.', true);
    } finally {
      submitButton.disabled = false;
    }
  });
})();
