/* GTG Fitness - shared owner/admin feedback summary. */
(function () {
  'use strict';

  var CATEGORIES = ['Class', 'Trainer', 'Equipment', 'Cleanliness & Maintenance', 'Facility'];
  var BUCKET = 'feedback-attachments';
  var items = [];
  var client = null;
  var toastTimer = null;

  function $(id) { return document.getElementById(id); }
  var skeleton = $('op-skeleton');
  var content = $('op-content');
  var listEl = $('fb-list');
  var emptyEl = $('fb-empty');
  var toastEl = $('op-toast');
  var confirmModal = $('confirm-modal');
  var searchEl = $('fb-search');
  var categoryEl = $('fb-category');
  var ratingEl = $('fb-rating');
  var reviewStatusEl = $('fb-status');

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function toast(message, isError) {
    toastEl.textContent = message;
    toastEl.classList.toggle('is-error', !!isError);
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.hidden = true; }, 3500);
  }

  function showLoadError(error) {
    console.error('Could not load feedback:', error);
    skeleton.hidden = true;
    content.hidden = false;
    listEl.textContent = '';
    emptyEl.textContent = error.message || 'Could not load feedback from the database.';
    emptyEl.hidden = false;
  }

  function initials(name) {
    var parts = name.split(',');
    return ((parts[1] || '').trim().charAt(0) + (parts[0] || '').trim().charAt(0)).toUpperCase() || '?';
  }

  function stars(rating) {
    var starList = el('span', 'op-stars');
    starList.setAttribute('role', 'img');
    starList.setAttribute('aria-label', rating + ' out of 5 stars');
    for (var i = 1; i <= 5; i++) starList.appendChild(el('span', i <= rating ? '' : 'off', '\u2605'));
    return starList;
  }

  function formatDate(value) {
    if (!value) return 'Unknown date';
    var date = new Date(value);
    return isNaN(date.getTime()) ? 'Unknown date' :
      date.toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' });
  }

  function normalizeCategory(value) {
    return value === 'Equipments' ? 'Equipment' : value;
  }

  async function loadFeedback() {
    var feedbackResult = await client.from('tbl_feedback')
      .select('feedbackid,memberid,feedbacktype,target,rating,message,datesubmitted,reviewed,attachment_path,attachment_name,attachment_type')
      .order('datesubmitted', { ascending: false });
    if (feedbackResult.error) throw feedbackResult.error;

    var feedback = feedbackResult.data || [];
    var memberIds = [];
    feedback.forEach(function (item) {
      if (item.memberid != null && memberIds.indexOf(item.memberid) === -1) memberIds.push(item.memberid);
    });

    var membersById = {};
    if (memberIds.length) {
      var memberResult = await client.from('tbl_member')
        .select('memberid,firstname,lastname')
        .in('memberid', memberIds);
      if (memberResult.error) throw memberResult.error;
      (memberResult.data || []).forEach(function (member) {
        var first = String(member.firstname || '').trim();
        var last = String(member.lastname || '').trim();
        membersById[member.memberid] = last && first ? last + ', ' + first : (last || first || 'Member');
      });
    }

    // Private bucket: ask for links that expire after one hour.
    var paths = feedback.map(function (item) { return item.attachment_path; }).filter(Boolean);
    var urls = {};
    if (paths.length) {
      var signed = await client.storage.from(BUCKET).createSignedUrls(paths, 3600);
      if (signed.error) console.error('Could not load attachments:', signed.error);
      (signed.data || []).forEach(function (file) { if (file.signedUrl) urls[file.path] = file.signedUrl; });
    }

    return feedback.map(function (item) {
      return {
        id: item.feedbackid,
        member: membersById[item.memberid] || 'Member #' + item.memberid,
        category: normalizeCategory(item.feedbacktype || 'Other'),
        target: item.target || '',
        rating: Number(item.rating) || 0,
        comment: item.message || '',
        date: item.datesubmitted,
        reviewed: item.reviewed === true,
        path: item.attachment_path || '',
        url: urls[item.attachment_path] || '',
        fileName: item.attachment_name || 'Attachment',
        fileType: item.attachment_type || ''
      };
    });
  }

  function bar(label, percentage, valueText, isRating) {
    var row = el('li', 'op-bar');
    row.appendChild(el('span', 'op-bar__label', label));
    var track = el('span', 'op-bar__track');
    var fill = el('span', 'op-bar__fill' + (isRating ? ' op-bar__fill--star' : ''));
    fill.style.width = Math.max(0, Math.min(100, percentage)) + '%';
    track.appendChild(fill);
    row.appendChild(track);
    row.appendChild(el('span', 'op-bar__value', valueText));
    return row;
  }

  function renderSummary() {
    var rated = items.filter(function (item) { return item.rating >= 1 && item.rating <= 5; });
    var sum = rated.reduce(function (total, item) { return total + item.rating; }, 0);
    var positive = rated.filter(function (item) { return item.rating >= 4; }).length;

    $('fb-avg').textContent = rated.length ? (sum / rated.length).toFixed(1) + ' / 5' : '\u2013';
    $('fb-total').textContent = items.length;
    $('fb-new').textContent = items.filter(function (item) { return !item.reviewed; }).length;
    $('fb-pos').textContent = rated.length ? Math.round(positive / rated.length * 100) + '%' : '\u2013';

    var distribution = $('fb-dist');
    distribution.textContent = '';
    for (var rating = 5; rating >= 1; rating--) {
      var count = rated.filter(function (item) { return item.rating === rating; }).length;
      distribution.appendChild(bar(
        rating + (rating === 1 ? ' star' : ' stars'),
        rated.length ? count / rated.length * 100 : 0,
        String(count),
        true
      ));
    }

    var categoryList = $('fb-cats');
    categoryList.textContent = '';
    CATEGORIES.forEach(function (category) {
      var inCategory = rated.filter(function (item) { return item.category === category; });
      var average = inCategory.length ?
        inCategory.reduce(function (total, item) { return total + item.rating; }, 0) / inCategory.length : 0;
      categoryList.appendChild(bar(
        category,
        average / 5 * 100,
        inCategory.length ? average.toFixed(1) : '\u2013',
        false
      ));
    });
  }

  async function setReviewed(item, button) {
    var reviewed = !item.reviewed;
    button.disabled = true;
    try {
      var result = await client.from('tbl_feedback')
        .update({ reviewed: reviewed })
        .eq('feedbackid', item.id)
        .select('feedbackid')
        .maybeSingle();
      if (result.error) throw result.error;
      if (!result.data) throw new Error('Feedback review status was not updated.');
      item.reviewed = reviewed;
      refresh();
      toast(reviewed ? 'Marked as reviewed.' : 'Marked as needs review.');
    } catch (error) {
      console.error('Could not update feedback review status:', error);
      toast(error.message || 'Could not update the feedback.', true);
    } finally {
      button.disabled = false;
    }
  }

  function openViewer(item, isVideo) {
    var dialog = el('dialog', 'op-viewer');
    var media = el(isVideo ? 'video' : 'img');
    media.src = item.url;
    if (isVideo) { media.controls = true; media.autoplay = true; } else media.alt = item.fileName;
    var close = el('button', 'op-btn op-btn--ghost op-btn--sm', 'Close');
    close.type = 'button';
    close.addEventListener('click', function () { dialog.close(); });
    dialog.addEventListener('click', function (event) { if (event.target === dialog) dialog.close(); });
    dialog.addEventListener('close', function () { dialog.remove(); });
    dialog.appendChild(media);
    dialog.appendChild(close);
    document.body.appendChild(dialog);
    dialog.showModal();
  }

  function attachment(item) {
    if (!item.url) return el('span', 'op-attach op-attach--file', item.fileName + ' (unavailable)');
    var isVideo = item.fileType.indexOf('video/') === 0;
    var isImage = item.fileType.indexOf('image/') === 0 && !/hei[cf]$/.test(item.fileType);
    if (!isVideo && !isImage) {
      var link = el('a', 'op-attach op-attach--file', '\uD83D\uDCCE ' + item.fileName);
      link.href = item.url;
      link.target = '_blank';
      link.rel = 'noopener';
      return link;
    }
    var button = el('button', 'op-attach op-attach--media');
    button.type = 'button';
    button.setAttribute('aria-label', 'View ' + item.fileName + ' from ' + item.member);
    var thumb = el(isVideo ? 'video' : 'img');
    thumb.src = item.url;
    if (isVideo) { thumb.muted = true; thumb.preload = 'metadata'; } else { thumb.alt = ''; thumb.loading = 'lazy'; }
    button.appendChild(thumb);
    if (isVideo) button.appendChild(el('span', 'op-attach__play', '\u25B6'));
    button.addEventListener('click', function () { openViewer(item, isVideo); });
    return button;
  }

  var ICON_TRASH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"></path><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path></svg>';

  function buildItem(item) {
    var row = el('li', 'op-feed__item' + (item.reviewed ? '' : ' is-new'));
    var avatar = el('span', 'op-avatar', initials(item.member));
    avatar.setAttribute('aria-hidden', 'true');

    var main = el('div', 'op-feed__main');
    var header = el('div', 'op-feed__top');
    header.appendChild(el('strong', '', item.member));
    header.appendChild(el('span', 'op-chip', item.category + (item.target ? ' \u00B7 ' + item.target : '')));
    header.appendChild(stars(item.rating));
    header.appendChild(el('span', 'op-feed__date', formatDate(item.date)));
    main.appendChild(header);
    main.appendChild(el('p', 'op-feed__text', item.comment || 'No comment left.'));
    if (item.path) main.appendChild(attachment(item));
    if (!item.reviewed) main.appendChild(el('span', 'op-chip op-chip--warn', 'Needs review'));

    var actions = el('div', 'op-feed__actions');
    var toggle = el('button', 'op-btn op-btn--ghost op-btn--sm', item.reviewed ? 'Mark as new' : 'Mark reviewed');
    toggle.type = 'button';
    toggle.addEventListener('click', function () { setReviewed(item, toggle); });

    var remove = el('button', 'op-icon-btn op-icon-btn--danger');
    remove.type = 'button';
    remove.title = 'Delete';
    remove.innerHTML = ICON_TRASH;
    remove.setAttribute('aria-label', 'Delete feedback from ' + item.member);
    remove.addEventListener('click', function () { confirmDelete(item); });
    actions.appendChild(toggle);
    actions.appendChild(remove);

    row.appendChild(avatar);
    row.appendChild(main);
    row.appendChild(actions);
    return row;
  }

  function renderList() {
    var query = searchEl.value.trim().toLowerCase();
    var shown = items.filter(function (item) {
      if (categoryEl.value && item.category !== categoryEl.value) return false;
      if (ratingEl.value && String(item.rating) !== ratingEl.value) return false;
      if (reviewStatusEl.value === 'new' && item.reviewed) return false;
      if (reviewStatusEl.value === 'done' && !item.reviewed) return false;
      return !query || [item.member, item.comment, item.target, item.category].join(' ').toLowerCase().indexOf(query) !== -1;
    });

    listEl.textContent = '';
    shown.forEach(function (item) { listEl.appendChild(buildItem(item)); });
    emptyEl.hidden = shown.length !== 0;
    if (!shown.length) emptyEl.textContent = items.length ? 'No feedback matches your filters.' : 'No feedback yet.';
  }

  function refresh() {
    renderSummary();
    renderList();
  }

  var pendingDelete = null;
  function confirmDelete(item) {
    $('confirm-title').textContent = 'Delete this feedback?';
    $('confirm-msg').textContent = 'The comment from ' + item.member + ' will be removed. This cannot be undone.';
    pendingDelete = item;
    confirmModal.showModal();
  }

  $('confirm-ok').addEventListener('click', async function () {
    var item = pendingDelete;
    pendingDelete = null;
    confirmModal.close();
    if (!item) return;

    try {
      var result = await client.from('tbl_feedback')
        .delete()
        .eq('feedbackid', item.id)
        .select('feedbackid')
        .maybeSingle();
      if (result.error) throw result.error;
      if (!result.data) throw new Error('Feedback was not deleted.');
      if (item.path) {
        var removed = await client.storage.from(BUCKET).remove([item.path]);
        if (removed.error) console.error('Could not delete the attachment:', removed.error);
      }
      items = items.filter(function (entry) { return entry.id !== item.id; });
      refresh();
      toast('Feedback deleted.');
    } catch (error) {
      console.error('Could not delete feedback:', error);
      toast(error.message || 'Could not delete the feedback.', true);
    }
  });
  $('confirm-cancel').addEventListener('click', function () {
    pendingDelete = null;
    confirmModal.close();
  });
  confirmModal.addEventListener('click', function (event) {
    if (event.target === confirmModal) {
      pendingDelete = null;
      confirmModal.close();
    }
  });

  [searchEl, categoryEl, ratingEl, reviewStatusEl].forEach(function (control) {
    control.addEventListener('input', renderList);
  });
  document.addEventListener('click', function (event) {
    document.querySelectorAll('details.settings-menu[open]').forEach(function (menu) {
      if (!menu.contains(event.target)) menu.removeAttribute('open');
    });
  });

  async function initialize() {
    var auth = await window.GTG_AUTH_READY;
    if (!auth || !auth.client) throw (auth && auth.error) || new Error('Could not connect to your account.');
    if (!window.GTGAuth || !window.GTGAuth.guard({ page: 'Feedback Summary', min: 'admin' })) return;

    client = auth.client;
    items = await loadFeedback();
    skeleton.hidden = true;
    content.hidden = false;
    refresh();
  }

  initialize().catch(showLoadError);
})();
