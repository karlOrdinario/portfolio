/* Theme, menu, the hero model and the project map. Everything here adds to a page that already works. */
(() => {
  const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const root = document.documentElement, wide = matchMedia('(min-width: 900px)'), fine = matchMedia('(hover: hover) and (pointer: fine)');
  let relief = null;

  /* ---------- theme ---------- */
  const themeBtn = $('#themeToggle'), themeMeta = $('meta[name="theme-color"]');
  function setTheme(t) {
    root.dataset.theme = t;
    themeBtn.setAttribute('aria-label', t === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
    themeMeta.content = getComputedStyle(root).getPropertyValue('--bg').trim();
  }
  setTheme(root.dataset.theme);
  themeBtn.addEventListener('click', () => {
    setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark');
    try { sessionStorage.setItem('ko-theme', root.dataset.theme); } catch { /* private windows may refuse */ }
    relief?.paint();
  });

  /* ---------- menu ---------- */
  const menu = $('#mobileMenu'), menuBtn = $('#menuToggle'), header = $('#siteHeader');
  const isOpen = () => menuBtn.getAttribute('aria-expanded') === 'true';
  let closing;
  function openMenu(open) {
    clearTimeout(closing);
    menuBtn.setAttribute('aria-expanded', open);
    menuBtn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    if (open) { menu.hidden = false; menu.offsetHeight; menu.classList.add('is-open'); }
    else { menu.classList.remove('is-open'); closing = setTimeout(() => { menu.hidden = true; }, 120); }
  }
  menuBtn.addEventListener('click', () => openMenu(!isOpen()));
  menu.addEventListener('click', e => { if (e.target.closest('a')) openMenu(false); });
  document.addEventListener('click', e => { if (isOpen() && !header.contains(e.target)) openMenu(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && isOpen()) { openMenu(false); menuBtn.focus(); } });
  wide.addEventListener('change', () => { if (isOpen()) openMenu(false); });

  // The charts start open where there is room for them.
  if (!wide.matches) for (const d of $$('.proof')) d.open = false;

  /* ---------- the hero model ---------- */
  const hero = $('#top'), model = $('#model'), canvas = $('#relief'), flags = $$('#flags li');
  let place = null, picked = -1, tag = null;
  function pick(k) {
    if (k === picked) return;
    picked = k;
    relief?.pick(k);
    flags.forEach((f, i) => f.classList.toggle('is-on', i === k));
  }
  function placeLabels(toPixels) {
    place = toPixels;
    const put = (el, k, more = '') => { const [x, y] = toPixels(Relief.HILLS[k].flag); el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)${more}`; };
    if (tag) put(tag, picked, ' translate(-50%, -100%)');
    if (wide.matches) flags.forEach((f, i) => { f.style.left = f.style.top = '0'; put(f, i); });
    else flags.forEach(f => { f.style.transform = ''; });
  }
  // On a phone the labels are a list. Touching a hill stands its label on it.
  function showTag(k) {
    tag?.remove(); tag = null;
    pick(k);
    if (k < 0) return;
    const from = $('a', flags[k]), card = document.createElement('i');
    tag = document.createElement('a'); tag.className = 'tag'; tag.href = from.hash; tag.tabIndex = -1; tag.setAttribute('aria-hidden', 'true');
    card.append(...$$('b, span', from).map(n => n.cloneNode(true)));
    tag.append(card); $('.model-view').append(tag);
    if (place) placeLabels(place);
  }
  const under = e => { const r = canvas.getBoundingClientRect(); return relief ? relief.hillAt((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height) : -1; };
  flags.forEach((f, i) => {
    f.addEventListener('pointerenter', () => { if (fine.matches) pick(i); });
    f.addEventListener('pointerleave', () => { if (fine.matches) pick(-1); });
    f.addEventListener('focusin', () => { if (f.matches(':has(:focus-visible)')) pick(i); });
    f.addEventListener('focusout', () => pick(-1));
  });
  canvas.addEventListener('pointermove', e => { if (!fine.matches || !wide.matches) return; const k = under(e); canvas.style.cursor = k < 0 ? '' : 'pointer'; pick(k); });
  canvas.addEventListener('pointerleave', () => { if (wide.matches) pick(-1); });
  canvas.addEventListener('click', e => { const k = under(e); if (!wide.matches) showTag(k === picked ? -1 : k); else if (k >= 0) $('a', flags[k]).click(); });
  hero.addEventListener('pointermove', e => { if (fine.matches) relief?.lean(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2); }, { passive: true });
  hero.addEventListener('pointerleave', () => relief?.lean(0, 0));

  // Hold the space for a moment while the shader compiles. If that is slow, the CSS model shows meanwhile.
  model.classList.add('is-waiting');
  const patience = setTimeout(() => { model.classList.remove('is-waiting'); model.classList.add('is-flat'); }, 1500);
  const settle = live => { clearTimeout(patience); model.classList.remove('is-waiting'); model.classList.toggle('is-live', live); model.classList.toggle('is-flat', !live); };
  relief = Relief.mount(canvas, {
    onFrame: placeLabels,
    onReady: () => settle(true),
    onFail: () => { settle(false); for (const f of flags) f.style.left = f.style.top = f.style.transform = ''; },
  });

  /* ---------- the map ---------- */
  const board = $('.board'), nav = $('#pins'), pins = $$('.pin'), now = $('#now');
  const hint = document.createElement('span'); hint.textContent = 'Pick a pin to see its project.'; now.append(hint);
  const rest = [...now.childNodes];
  const spots = pins.map(pin => ({ pin, el: $(pin.hash), name: pin.getAttribute('aria-label'), field: pin.dataset.field, x: +pin.style.getPropertyValue('--x'), y: +pin.style.getPropertyValue('--y') }));
  const projects = spots.filter(s => s.el.dataset.project).sort((a, b) => a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
  let reading = null, pointed = null, shown = null;
  // The pin being pointed at wins over the project being read.
  function mark() {
    const s = pointed || reading;
    if (s === shown) return;
    shown = s;
    for (const o of spots) o.pin.classList.toggle('is-here', o === s);
    now.classList.toggle('has-pick', !!s);
    if (!s) return now.replaceChildren(...rest);
    const b = document.createElement('b'), field = document.createElement('span');
    b.textContent = s.name; field.textContent = s.field;
    if (wide.matches) return now.replaceChildren(b, field);
    const a = document.createElement('a'); a.href = s.pin.hash; a.append(b, field); now.replaceChildren(a);
  }
  const point = s => { pointed = s; mark(); };
  for (const s of spots) {
    s.pin.addEventListener('pointerenter', () => { if (fine.matches) point(s); });
    s.pin.addEventListener('pointerleave', () => { if (fine.matches) point(null); });
    s.pin.addEventListener('focus', () => { if (s.pin.matches(':focus-visible')) point(s); });
    s.pin.addEventListener('blur', () => point(null));
    if (!s.el.dataset.project) continue;
    s.el.addEventListener('pointerenter', () => { if (fine.matches && wide.matches) point(s); });
    s.el.addEventListener('pointerleave', () => { if (fine.matches && wide.matches) point(null); });
    s.el.addEventListener('focusin', () => { if (wide.matches) point(s); });
    s.el.addEventListener('focusout', () => { if (wide.matches) point(null); });
  }
  // One stop for the Tab key, then the arrow keys walk to the nearest pin in that direction.
  const help = document.createElement('p');
  help.className = 'key-help'; help.id = 'pinHelp'; help.textContent = 'Arrow keys move between pins. Enter goes to the project.';
  $('#atlas').append(help); nav.setAttribute('aria-describedby', 'pinHelp');
  function fitMap() {
    pins.forEach((p, i) => { p.tabIndex = wide.matches && !i ? 0 : -1; });
    if (wide.matches) nav.removeAttribute('aria-hidden'); else nav.setAttribute('aria-hidden', 'true');
    pointed = reading = null; shown = undefined; mark();
  }
  fitMap(); wide.addEventListener('change', fitMap);
  nav.addEventListener('keydown', e => {
    const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key], from = spots.find(s => s.pin === e.target);
    if (!dir || !from) return;
    e.preventDefault();
    let best = null, least = Infinity;
    for (const s of spots) {
      const along = (s.x - from.x) * dir[0] + (s.y - from.y) * dir[1], off = Math.abs((s.x - from.x) * dir[1]) + Math.abs((s.y - from.y) * dir[0]);
      if (along > .01 && along + off * 2 < least) { least = along + off * 2; best = s; }
    }
    if (best) { from.pin.tabIndex = -1; best.pin.tabIndex = 0; best.pin.focus({ preventScroll: true }); }
  });
  // On a phone the pins stand close together, so a touch anywhere on the map picks the nearest one.
  board.addEventListener('click', e => {
    if (wide.matches) return;
    const r = board.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width - .5) * 2.5, y = (.5 - (e.clientY - r.top) / r.height) * 1.94;
    point(spots.reduce((a, b) => Math.hypot(b.x - x, b.y - y) < Math.hypot(a.x - x, a.y - y) ? b : a));
  });

  /* ---------- scroll: how far the model is open, which section, which project ---------- */
  const sections = $$('.top-nav a').map(a => ({ a, el: $(a.hash) }));
  let tops = [], marks = [], modelEnd = 1, workEnd = 0, queued = false;
  const lastAbove = (list, line) => { let k = -1; while (k + 1 < list.length && list[k + 1] <= line) k++; return k; };
  function follow() {
    queued = false;
    const y = scrollY, h = innerHeight;
    header.classList.toggle('is-off', y > 8);
    relief?.scroll(Math.min(1, Math.max(0, y / (modelEnd * .75))));
    const s = lastAbove(marks, y + h * .4);
    sections.forEach(({ a }, i) => { if (i === s) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
    if (!wide.matches) return;
    const line = y + h * .35, k = lastAbove(tops, line);
    reading = k < 0 || line > workEnd ? null : projects[k];
    mark();
  }
  function measure() {
    const top = el => el.getBoundingClientRect().top + scrollY;
    tops = projects.map(p => top(p.el)); marks = sections.map(s => top(s.el));
    modelEnd = top(canvas) + canvas.offsetHeight; workEnd = top($('#work')) + $('#work').offsetHeight;
    follow();
  }
  addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(follow); } }, { passive: true });
  new ResizeObserver(measure).observe(document.body);
})();
