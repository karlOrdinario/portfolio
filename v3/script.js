/* Theme, menu, the hero model and the project map. Everything here adds to a page that already works. */
(() => {
  const $ = (selector, el = document) => el.querySelector(selector);
  const $$ = (selector, el = document) => [...el.querySelectorAll(selector)];
  const root = document.documentElement;
  const wide = matchMedia('(min-width: 900px)');
  const mouse = matchMedia('(hover: hover) and (pointer: fine)');
  let relief = null;

  /* ---------- theme ---------- */
  const themeButton = $('#themeToggle');
  const themeMeta = $('meta[name="theme-color"]');

  function setTheme(theme) {
    root.dataset.theme = theme;
    themeButton.setAttribute('aria-label', `Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`);
    themeMeta.content = getComputedStyle(root).getPropertyValue('--bg').trim();
  }
  setTheme(root.dataset.theme);

  themeButton.addEventListener('click', () => {
    setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark');
    try {
      sessionStorage.setItem('ko-theme', root.dataset.theme);
    } catch { /* private windows may refuse */ }
    relief?.repaint();
  });

  /* ---------- menu ---------- */
  const header = $('#siteHeader');
  const menu = $('#mobileMenu');
  const menuButton = $('#menuToggle');
  const isOpen = () => menuButton.getAttribute('aria-expanded') === 'true';
  let closing;

  function openMenu(open) {
    clearTimeout(closing);
    menuButton.setAttribute('aria-expanded', open);
    menuButton.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    if (open) {
      menu.hidden = false;
      menu.offsetHeight; // so the browser sees the closed state first and can animate from it
      menu.classList.add('is-open');
    } else {
      menu.classList.remove('is-open');
      closing = setTimeout(() => { menu.hidden = true; }, 120);
    }
  }

  menuButton.addEventListener('click', () => openMenu(!isOpen()));
  menu.addEventListener('click', e => {
    if (e.target.closest('a')) openMenu(false);
  });
  document.addEventListener('click', e => {
    if (isOpen() && !header.contains(e.target)) openMenu(false);
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !isOpen()) return;
    openMenu(false);
    menuButton.focus();
  });
  header.addEventListener('focusout', e => {
    if (isOpen() && e.relatedTarget && !header.contains(e.relatedTarget)) openMenu(false);
  });
  wide.addEventListener('change', () => {
    if (isOpen()) openMenu(false);
  });

  /* ---------- folded evidence: open where there is room, and always on paper ---------- */
  const proofs = $$('.proof');
  let unfolded = [];
  if (!wide.matches) proofs.forEach(proof => { proof.open = false; });

  addEventListener('beforeprint', () => {
    unfolded = proofs.filter(proof => !proof.open);
    unfolded.forEach(proof => { proof.open = true; });
  });
  addEventListener('afterprint', () => {
    unfolded.forEach(proof => { proof.open = false; });
  });

  /* ---------- a shared link to a section ---------- */
  // The web fonts change the height of the page after the browser has jumped. Line the section up again,
  // unless the visitor has started to move or came back to where they were. Smooth scrolling starts
  // after that, so the first jump is a jump.
  const moved = new AbortController();
  for (const type of ['wheel', 'touchstart', 'keydown', 'pointerdown']) {
    addEventListener(type, () => moved.abort(), { passive: true, signal: moved.signal });
  }
  addEventListener('load', async () => {
    const nextFrame = () => new Promise(requestAnimationFrame);
    await document.fonts.ready;
    await nextFrame(); // the page is laid out with the new letters one frame later
    await nextFrame();
    const [visit] = performance.getEntriesByType('navigation');
    if (!moved.signal.aborted && visit?.type === 'navigate') {
      document.getElementById(location.hash.slice(1))?.scrollIntoView();
    }
    moved.abort();
    root.classList.add('is-loaded');
  });

  /* ---------- the hero model ---------- */
  const hero = $('#top');
  const heroCopy = $('.hero-copy');
  const model = $('#model');
  const modelView = $('.model-view');
  const canvas = $('#relief');
  const flags = $$('#flags li');
  let toPixels = null;
  let picked = -1;
  let tag = null;

  function pick(hill) {
    if (hill === picked) return;
    picked = hill;
    relief?.pick(hill);
    flags.forEach((flag, i) => flag.classList.toggle('is-on', i === hill));
  }

  function moveTo(el, hill) {
    const [x, y] = toPixels(Relief.HILLS[hill].flag);
    el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    return [x, y];
  }

  function placeLabels() {
    if (tag) {
      // the card may stand off its pole to stay on a narrow screen
      const view = modelView.getBoundingClientRect();
      const card = tag.firstElementChild;
      const [left, top] = moveTo(tag, picked);
      const x = left + view.left;
      const half = card.offsetWidth / 2;
      const inside = Math.max(half + 8, Math.min(root.clientWidth - half - 8, x));
      card.style.translate = `calc(-50% + ${(inside - x).toFixed(1)}px)`;
      // and it stands lower where the text above comes close
      const room = top + view.top - heroCopy.getBoundingClientRect().bottom - card.offsetHeight - 6;
      tag.style.setProperty('--pole', `${Math.min(34, room).toFixed(1)}px`);
    }
    for (const [i, flag] of flags.entries()) {
      flag.style.left = flag.style.top = wide.matches ? '0' : '';
      if (wide.matches) moveTo(flag, i);
      else flag.style.transform = '';
    }
  }

  // On a phone, touching a hill stands its label on it.
  function showTag(hill) {
    tag?.remove();
    tag = null;
    pick(hill);
    if (hill < 0) return;
    const label = $('a', flags[hill]);
    const card = document.createElement('i');
    card.append(...$$('b, span', label).map(part => part.cloneNode(true)));
    tag = document.createElement('a');
    tag.className = 'tag';
    tag.href = label.hash;
    tag.tabIndex = -1;
    tag.setAttribute('aria-hidden', 'true');
    tag.append(card);
    modelView.append(tag);
    if (toPixels) placeLabels();
  }

  function hillUnder(e) {
    const box = canvas.getBoundingClientRect();
    const across = (e.clientX - box.left) / box.width;
    const down = (e.clientY - box.top) / box.height;
    return relief ? relief.hillAt(across, down) : -1;
  }

  flags.forEach((flag, i) => {
    flag.addEventListener('pointerenter', () => {
      if (mouse.matches) pick(i);
    });
    flag.addEventListener('pointerleave', () => {
      if (mouse.matches) pick(-1);
    });
    flag.addEventListener('focusin', e => {
      if (e.target.matches(':focus-visible')) pick(i);
    });
    flag.addEventListener('focusout', () => pick(-1));
  });

  canvas.addEventListener('pointermove', e => {
    if (!mouse.matches || !wide.matches) return;
    const hill = hillUnder(e);
    canvas.style.cursor = hill < 0 ? '' : 'pointer';
    pick(hill);
  });
  canvas.addEventListener('pointerleave', () => {
    if (wide.matches) pick(-1);
  });
  canvas.addEventListener('click', e => {
    const hill = hillUnder(e);
    if (!wide.matches) showTag(hill === picked ? -1 : hill);
    else if (hill >= 0) $('a', flags[hill]).click();
  });
  hero.addEventListener('pointermove', e => {
    if (mouse.matches) relief?.lean(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2);
  }, { passive: true });
  hero.addEventListener('pointerleave', () => relief?.lean(0, 0));

  // Hold the space for a moment while the shader compiles. If that is slow, the CSS model shows meanwhile.
  function showModel(state) {
    model.classList.remove('is-waiting', 'is-live', 'is-flat');
    model.classList.add(state);
  }
  showModel('is-waiting');
  const patience = setTimeout(() => showModel('is-flat'), 1500);

  const events = {
    onFrame(place) {
      toPixels = place;
      placeLabels();
    },
    onReady() {
      clearTimeout(patience);
      showModel('is-live');
    },
    onFail() {
      clearTimeout(patience);
      showModel('is-flat');
      for (const flag of flags) flag.style.left = flag.style.top = flag.style.transform = '';
    },
  };

  // The words come first: the graphics start once the page has been painted.
  requestAnimationFrame(() => setTimeout(() => {
    relief = Relief.mount(canvas, events);
    follow();
  }));

  /* ---------- the map ---------- */
  const atlas = $('#atlas');
  const board = $('.board');
  const nav = $('#pins');
  const now = $('#now');
  const pins = $$('.pin');

  const hint = document.createElement('span');
  hint.textContent = 'Pick a pin to see its project.';
  now.append(hint);
  const nothingPicked = [...now.childNodes];

  const spots = pins.map(pin => ({
    pin,
    target: $(pin.hash),
    name: pin.getAttribute('aria-label'),
    field: pin.dataset.field,
    x: +pin.style.getPropertyValue('--x'),
    y: +pin.style.getPropertyValue('--y'),
  }));
  const inPageOrder = (a, b) =>
    a.target.compareDocumentPosition(b.target) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
  const projects = spots.filter(spot => spot.target.dataset.project).sort(inPageOrder);

  let reading = null;       // the project in front of the reader
  let pointed = null;       // the one under the pointer or the keyboard, which wins
  let byKeyboard = false;
  let shown = null;

  function mark() {
    const spot = pointed || reading;
    if (spot === shown) return;
    shown = spot;
    for (const other of spots) other.pin.classList.toggle('is-here', other === spot);
    now.classList.toggle('has-pick', !!spot);
    if (!spot) {
      now.replaceChildren(...nothingPicked);
      return;
    }
    const name = document.createElement('b');
    const field = document.createElement('span');
    name.textContent = spot.name;
    field.textContent = spot.field;
    if (wide.matches) {
      now.replaceChildren(name, field);
    } else {
      const link = document.createElement('a');
      link.href = spot.pin.hash;
      link.append(name, field);
      now.replaceChildren(link);
    }
  }

  function point(spot, keyboard = false) {
    pointed = spot;
    byKeyboard = keyboard;
    mark();
  }

  for (const spot of spots) {
    for (const el of spot.target.dataset.project ? [spot.pin, spot.target] : [spot.pin]) {
      el.addEventListener('pointerenter', () => {
        if (mouse.matches && wide.matches) point(spot);
      });
      el.addEventListener('pointerleave', () => {
        if (mouse.matches && wide.matches) point(null);
      });
      el.addEventListener('focusin', e => {
        if (wide.matches && e.target.matches(':focus-visible')) point(spot, true);
      });
      el.addEventListener('focusout', () => {
        if (wide.matches) point(null);
      });
    }
  }

  // The keyboard's project gives way once its link has left the screen, or once the reader has moved on
  // from the pin.
  function letGo(before) {
    if (!pointed || !byKeyboard) return;
    const box = document.activeElement.getBoundingClientRect();
    const away = box.bottom < header.offsetHeight || box.top > innerHeight;
    const moved = nav.contains(document.activeElement) && reading !== before;
    if (away || moved) pointed = null;
  }

  // One stop for the Tab key, then the arrow keys walk to the nearest pin in that direction.
  const help = document.createElement('p');
  help.className = 'key-help';
  help.id = 'pinHelp';
  help.textContent = 'Arrow keys move between pins. Enter goes to the project.';
  atlas.append(help);
  nav.setAttribute('aria-describedby', 'pinHelp');

  function fitMap() {
    pins.forEach((pin, i) => { pin.tabIndex = wide.matches && i === 0 ? 0 : -1; });
    if (wide.matches) nav.removeAttribute('aria-hidden');
    else nav.setAttribute('aria-hidden', 'true');
    pointed = null;
    reading = null;
    shown = undefined;
    mark();
  }
  fitMap();
  wide.addEventListener('change', fitMap);

  const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
  nav.addEventListener('keydown', e => {
    const arrow = ARROWS[e.key];
    const from = spots.find(spot => spot.pin === e.target);
    if (!arrow || !from) return;
    e.preventDefault();
    let best = null;
    let least = Infinity;
    for (const spot of spots) {
      const dx = spot.x - from.x;
      const dy = spot.y - from.y;
      const along = dx * arrow[0] + dy * arrow[1];
      const aside = Math.abs(dx * arrow[1]) + Math.abs(dy * arrow[0]);
      if (along > .01 && along + aside * 2 < least) {
        least = along + aside * 2;
        best = spot;
      }
    }
    if (!best) return;
    from.pin.tabIndex = -1;
    best.pin.tabIndex = 0;
    best.pin.focus({ preventScroll: true });
  });

  // On a phone the pins stand close together, so a touch anywhere on the map picks the nearest one.
  board.addEventListener('click', e => {
    if (wide.matches) return;
    const box = board.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width - .5) * 2.5;
    const y = (.5 - (e.clientY - box.top) / box.height) * 1.94;
    const distance = spot => Math.hypot(spot.x - x, spot.y - y);
    point(spots.reduce((a, b) => distance(b) < distance(a) ? b : a));
  });

  /* ---------- scroll: how far the model is open, which section, which project ---------- */
  const sections = $$('.top-nav a').map(link => ({ link, target: $(link.hash) }));
  let projectTops = [];
  let sectionTops = [];
  let modelEnd = 1;
  let workEnd = 0;
  let queued = false;

  function lastAbove(tops, line) {
    let k = -1;
    while (k + 1 < tops.length && tops[k + 1] <= line) k++;
    return k;
  }

  function follow() {
    queued = false;
    const y = scrollY;
    header.classList.toggle('is-off', y > 8);
    relief?.scroll(Math.min(1, Math.max(0, y / (modelEnd * .75))));

    const current = lastAbove(sectionTops, y + innerHeight * .4);
    sections.forEach(({ link }, i) => {
      if (i === current) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    });

    if (!wide.matches) return;
    const line = y + innerHeight * .35;
    const k = lastAbove(projectTops, line);
    const before = reading;
    reading = k < 0 || line > workEnd ? null : projects[k];
    letGo(before);
    mark();
  }

  function measure() {
    const top = el => el.getBoundingClientRect().top + scrollY;
    projectTops = projects.map(spot => top(spot.target));
    sectionTops = sections.map(section => top(section.target));
    modelEnd = top(canvas) + canvas.offsetHeight;
    workEnd = top($('#work')) + $('#work').offsetHeight;
    follow();
  }

  addEventListener('scroll', () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(follow);
  }, { passive: true });
  new ResizeObserver(measure).observe(document.body);
})();
