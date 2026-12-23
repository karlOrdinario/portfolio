import { drawForPaper, repaint, requestDraw } from '/v7/balance.js';

const root = document.documentElement;
const byId = (id) => document.getElementById(id);
const roomy = matchMedia('(min-width: 900px)');
const isDark = () => root.dataset.theme === 'dark';

/* Theme */

const themeToggle = byId('themeToggle');

function labelThemeToggle() {
  themeToggle.setAttribute('aria-label', `Switch to ${isDark() ? 'light' : 'dark'} theme`);
}

themeToggle.addEventListener('click', () => {
  const next = isDark() ? 'light' : 'dark';
  root.dataset.theme = next;
  try {
    sessionStorage.setItem('ko-theme', next);
  } catch {
    // Private windows may refuse storage. The theme still changes for this page.
  }
  const page = getComputedStyle(root).getPropertyValue('--bg').trim();
  document.querySelector('meta[name=theme-color]').content = page;
  labelThemeToggle();
  repaint();
});
labelThemeToggle();

/* Phone menu */

const menu = byId('mobileMenu');
const menuToggle = byId('menuToggle');
let menuTimer = 0;

function setMenu(open) {
  if (open === (menuToggle.getAttribute('aria-expanded') === 'true')) return;
  menuToggle.setAttribute('aria-expanded', String(open));
  menuToggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  clearTimeout(menuTimer);
  if (open) {
    menu.hidden = false;
    menu.getBoundingClientRect();
  } else {
    menuTimer = setTimeout(() => { menu.hidden = true; }, 120);
  }
  menu.classList.toggle('is-open', open);
}

const inMenu = (node) => menu.contains(node) || menuToggle.contains(node);

menuToggle.addEventListener('click', () => setMenu(menu.hidden || !menu.classList.contains('is-open')));
menu.addEventListener('click', (event) => {
  if (event.target.closest('a')) setMenu(false);
});
document.addEventListener('pointerdown', (event) => {
  if (!inMenu(event.target)) setMenu(false);
});
document.addEventListener('focusin', (event) => {
  if (!inMenu(event.target)) setMenu(false);
});
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || !menu.classList.contains('is-open')) return;
  setMenu(false);
  menuToggle.focus();
});
roomy.addEventListener('change', () => setMenu(false));

/* Evidence is open where there is room, folded on small screens, and always open on paper */

const evidence = [...document.querySelectorAll('.evidence')];
const foldable = [...evidence, document.querySelector('.working')];
let openBeforePrint = null;

function fitEvidence() {
  for (const block of evidence) block.open = roomy.matches;
}

fitEvidence();
roomy.addEventListener('change', () => {
  if (!openBeforePrint) fitEvidence();
});
addEventListener('beforeprint', () => {
  openBeforePrint ??= foldable.map((block) => block.open);
  for (const block of foldable) block.open = true;
  drawForPaper();
});
addEventListener('afterprint', () => {
  openBeforePrint?.forEach((open, i) => { foldable[i].open = open; });
  openBeforePrint = null;
  requestDraw();
});

/* A shared link to a section still lands on it after late fonts have moved the page.
   After a reload or Back the browser returns to where the reader was, so that is left alone. */

const [visit] = performance.getEntriesByType('navigation');
const target = location.hash.length > 1 && byId(location.hash.slice(1));
if (target && visit?.type === 'navigate') {
  let moved = false;
  for (const type of ['wheel', 'touchstart', 'keydown', 'pointerdown']) {
    addEventListener(type, () => { moved = true; }, { once: true, passive: true });
  }
  document.fonts.ready.then(() => {
    if (!moved) target.scrollIntoView();
  });
}
