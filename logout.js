/* GTG Fitness - Log Out: forget who was signed in.
 * The "Log Out" link only went back to index.html, so the old login stayed in this browser and the
 * next page showed the wrong role. Load on every page that has the settings menu. */
document.addEventListener('click', function (e) {
  var link = e.target.closest && e.target.closest('.settings-panel__logout');
  if (!link) return;
  try {
    localStorage.removeItem('currentUser');
    localStorage.removeItem('gtg_role');
  } catch (err) { /* storage blocked: still leave the page */ }
}, true);
