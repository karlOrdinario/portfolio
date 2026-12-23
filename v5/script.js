/* Theme, menu, folded evidence, printing. */
(() => {
  'use strict';

  const root = document.documentElement;

  addEventListener('load', () => {
    requestAnimationFrame(() => root.classList.add('is-loaded'));
  });

  /* -- Theme -- */

  const themeButton = document.getElementById('themeToggle');
  const themeColor = document.querySelector('meta[name="theme-color"]');

  function showTheme() {
    const isDark = root.dataset.theme === 'dark';
    themeButton.setAttribute('aria-label', isDark ? 'Switch to light theme' : 'Switch to dark theme');
    themeColor.content = isDark ? '#1B1F21' : '#E3E7E6';
  }

  themeButton.addEventListener('click', () => {
    root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
    try {
      sessionStorage.setItem('ko-theme', root.dataset.theme);
    } catch {
      // storage is blocked: the choice lasts for this page only
    }
    showTheme();
  });
  showTheme();

  /* -- Menu on small screens -- */

  const menu = document.getElementById('mobileMenu');
  const menuButton = document.getElementById('menuToggle');
  const isMenuOpen = () => menuButton.getAttribute('aria-expanded') === 'true';
  let hideTimer = 0;

  function setMenu(open) {
    if (open === isMenuOpen()) return;
    clearTimeout(hideTimer);
    menuButton.setAttribute('aria-expanded', String(open));
    menuButton.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    if (!open) {
      menu.classList.add('shut');
      hideTimer = setTimeout(() => { menu.hidden = true; }, 130);
      return;
    }
    if (menu.hidden) {
      menu.classList.add('shut');
      menu.hidden = false;
      menu.getBoundingClientRect(); // lets the opening transition start from the shut state
    }
    menu.classList.remove('shut');
  }

  menuButton.addEventListener('click', () => setMenu(!isMenuOpen()));
  menu.addEventListener('click', event => {
    if (event.target.closest('a')) setMenu(false);
  });
  document.addEventListener('click', event => {
    if (!event.target.closest('.head')) setMenu(false);
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !isMenuOpen()) return;
    setMenu(false);
    menuButton.focus();
  });
  menu.closest('.head').addEventListener('focusout', event => {
    const next = event.relatedTarget;
    if (next && !next.closest('.head')) setMenu(false);
  });
  matchMedia('(min-width: 900px)').addEventListener('change', event => {
    if (event.matches) setMenu(false);
  });

  /* -- Evidence: open in the HTML, folded away on small screens, always open on paper -- */

  const evidence = [...document.querySelectorAll('.net details')];
  const smallScreen = matchMedia('(max-width: 899.98px)');
  const paper = matchMedia('print');
  let openBeforePrint = null;

  function foldEvidence() {
    if (openBeforePrint || paper.matches) return;
    evidence.forEach(details => { details.open = !smallScreen.matches; });
  }

  smallScreen.addEventListener('change', foldEvidence);
  foldEvidence();

  addEventListener('beforeprint', () => {
    openBeforePrint = evidence.map(details => details.open);
    evidence.forEach(details => { details.open = true; });
  });
  addEventListener('afterprint', () => {
    if (!openBeforePrint) return;
    evidence.forEach((details, index) => { details.open = openBeforePrint[index]; });
    openBeforePrint = null;
  });
})();
