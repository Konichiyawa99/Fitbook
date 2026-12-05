(function () {
  'use strict';

  var form = document.getElementById('feedbackForm');
  var status = document.getElementById('fbStatus');
  var submitButton = form.querySelector('[type="submit"]');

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
    if (category === 'Trainer' && !trainer) return showStatus('Please choose a trainer.', true);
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
