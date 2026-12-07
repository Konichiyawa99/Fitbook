/* Keeps the "+" card the same size as the real cards on the Class and Trainer management pages.
   Card height depends on its content (title, picture, button / tags) and on the window width,
   so it is measured instead of hard-coded. Width already matches (same flex-basis as the cards). */
(function () {
  'use strict';
  var grid = document.querySelector('.classes-grid') || document.querySelector('.trainers-grid');
  if (!grid) return;

  var queued = false;
  function sync() {
    queued = false;
    var add = grid.querySelector('.class-card--add, .tm-add-card');
    if (!add) return;
    var tallest = 0;
    Array.prototype.forEach.call(grid.children, function (card) {
      if (card === add || card.hidden || card.classList.contains('is-open')) return;
      var h = card.getBoundingClientRect().height;
      if (h > tallest) tallest = h;
    });
    add.style.minHeight = tallest ? Math.round(tallest) + 'px' : '';
  }
  function queue() {
    if (queued) return;
    queued = true;
    window.requestAnimationFrame(sync);
  }

  queue();
  window.addEventListener('resize', queue);
  window.addEventListener('load', queue);                       // pictures finished loading
  grid.addEventListener('load', queue, true);                   // each card picture as it loads
  if (window.MutationObserver) {
    new MutationObserver(queue).observe(grid, { childList: true, subtree: true });
  }
  if (window.ResizeObserver) {
    new ResizeObserver(queue).observe(grid);
  }
})();
