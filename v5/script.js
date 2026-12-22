/* Theme, menu, disclosures. */
(function () {
  'use strict';
  var root = document.documentElement, $ = function (id) { return document.getElementById(id); };

  var themeButton = $('themeToggle'), themeColor = document.querySelector('meta[name="theme-color"]');
  function showTheme() {
    var dark = root.dataset.theme === 'dark';
    themeButton.setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme');
    themeColor.content = dark ? '#1B1F21' : '#E3E7E6';
  }
  themeButton.addEventListener('click', function () {
    root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
    try { sessionStorage.setItem('ko-theme', root.dataset.theme); } catch (e) {}
    showTheme();
  });
  showTheme();

  var menu = $('mobileMenu'), menuButton = $('menuToggle'), closing = 0;
  function setMenu(open, refocus) {
    if (open === (menuButton.getAttribute('aria-expanded') === 'true')) return;
    clearTimeout(closing);
    menuButton.setAttribute('aria-expanded', String(open));
    menuButton.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    if (open) {
      if (menu.hidden) { menu.classList.add('shut'); menu.hidden = false; void menu.offsetWidth; }
      menu.classList.remove('shut');
    } else {
      menu.classList.add('shut');
      closing = setTimeout(function () { menu.hidden = true; }, 130);
      if (refocus) menuButton.focus();
    }
  }
  menuButton.addEventListener('click', function () { setMenu(menuButton.getAttribute('aria-expanded') !== 'true'); });
  menu.addEventListener('click', function (e) { if (e.target.closest('a')) setMenu(false); });
  document.addEventListener('click', function (e) { if (!e.target.closest('.head')) setMenu(false); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') setMenu(false, true); });
  matchMedia('(min-width: 900px)').addEventListener('change', function (e) { if (e.matches) setMenu(false); });

  // Evidence is open in the HTML. Small screens start with it folded away; large ones have no fold, so it is always open there.
  var small = matchMedia('(max-width: 899.98px)');
  function fold() { document.querySelectorAll('.net details').forEach(function (d) { d.open = !small.matches; }); }
  small.addEventListener('change', fold); fold();
})();
