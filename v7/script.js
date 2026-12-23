import { weigh, WIDE, NARROW } from '/v7/model.js';

const root = document.documentElement;
const byId = (id) => document.getElementById(id);
const calmMotion = matchMedia('(prefers-reduced-motion: reduce)');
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
  settlePlank();
  drawFlat(NARROW);
});
addEventListener('afterprint', () => {
  openBeforePrint?.forEach((open, i) => { foldable[i].open = open; });
  openBeforePrint = null;
  requestDraw();
});

/* The balance: what the reader has set, in words and figures */

const inputs = { price: byId('price'), lost: byId('volume') };
const margins = [...document.querySelectorAll('input[name=margin]')];
const setting = { price: 0, lost: 0, margin: 0 };
const stage = byId('stage');
let result = null;
let announceTimer = 0;

function readControls() {
  const next = {
    price: Number(inputs.price.value),
    lost: Number(inputs.lost.value),
    margin: Number(margins.find((input) => input.checked).value),
  };
  const changed = Object.keys(next).some((key) => next[key] !== setting[key]);
  Object.assign(setting, next);
  return changed;
}

function write(id, text) {
  byId(id).textContent = text;
}

function writeResult() {
  result = weigh(setting);
  for (const input of Object.values(inputs)) {
    input.setAttribute('aria-valuetext', `${input.value} percent`);
    input.style.setProperty('--filled', (input.value - input.min) / (input.max - input.min));
  }
  write('priceShown', `${setting.price}%`);
  write('volumeShown', `${setting.lost}%`);
  write('gained', result.gained);
  write('lost', result.lost);
  write('verdict', result.verdict);
  write('detail', result.detail);
  write('gainLine', result.gainLine);
  write('lossLine', result.lossLine);
  write('formula', result.formula);
  stage.setAttribute('aria-label', result.picture);
  drawWorking();
}

function place(id, attributes) {
  const element = byId(id);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
}

// One scale in both directions: 4.6 units for every percent of volume and of price.
function drawWorking() {
  const scale = 4.6;
  const left = 100;
  const today = 116;
  const { price, lost, margin } = setting;
  const kept = (100 - lost) * scale;
  const slice = lost * scale;
  const layer = price * scale;
  const tall = margin * scale;
  const gap = lost > 0 ? 14 : 0;
  const right = left + kept + gap + slice;
  const bottom = today + tall;
  place('drawKept', { x: left, y: today, width: kept, height: tall });
  place('drawGain', { x: left, y: today - layer, width: kept, height: layer });
  place('drawLoss', { x: left + kept + gap, y: today, width: slice, height: tall });
  place('drawGainText', { y: today - layer - 11 });
  place('drawLossText', { x: right, y: bottom + 24 });
  place('drawMarginText', { y: today + tall / 2 - 2 });
  place('drawMarginWord', { y: today + tall / 2 + 18 });
  place('drawVolumeText', { x: (left + right) / 2, y: bottom + 66 });
  place('drawMeasure', {
    d: `M82 ${today}h8M86 ${today}V${bottom}M82 ${bottom}h8`
      + `M${left} ${bottom + 40}v8M${left} ${bottom + 44}H${right}M${right} ${bottom + 40}v8`,
  });
  place('drawing', { viewBox: `0 0 640 ${bottom + 76}` });
  byId('drawLoss').style.display = lost > 0 ? '' : 'none';
  write('drawGainText', result.gainLine);
  write('drawLossText', result.lossLine);
  write('drawMarginText', `${margin}%`);
}

/* The balance: how the plank moves. A critically damped spring, so it settles once and never swings past. */

const OPENING_PACE = 6;
const ANSWER_PACE = 13;
const plank = { tilt: 0, speed: 0, pace: ANSWER_PACE };

function stepPlank(seconds) {
  const { pace } = plank;
  const away = plank.tilt - result.tilt;
  const push = plank.speed + pace * away;
  const fade = Math.exp(-pace * seconds);
  const next = (away + push * seconds) * fade;
  plank.speed = (plank.speed - pace * push * seconds) * fade;
  const passed = next * away < 0;
  const settled = Math.abs(next) < 0.004 && Math.abs(plank.speed) < 0.02;
  if (passed || settled) {
    settlePlank();
    return;
  }
  plank.tilt = result.tilt + next;
}

function settlePlank() {
  plank.tilt = result.tilt;
  plank.speed = 0;
  plank.pace = ANSWER_PACE;
}

/* The balance: the flat drawing, used on paper, until the solid one is ready and wherever it cannot run */

const shapeInUse = () => (roomy.matches ? WIDE : NARROW);

function drawFlat(shape) {
  const { price, lost, margin } = setting;
  const point = shape.point * 100;
  const arm = shape.arm * 100;
  const half = shape.plank.length * 50;
  const thick = shape.plank.thickness * 100;
  const foot = thick + shape.wedge.height * 100;
  const width = shape.span * 100;
  const gain = { wide: (100 - lost) * point, tall: price * point };
  const loss = { wide: lost * point, tall: margin * point };
  const gainLeft = -arm - gain.wide / 2;
  const lossLeft = arm - loss.wide / 2;
  const ten = point * 10;
  const everyTen = (size) => Array.from({ length: Math.ceil(size / ten) - 1 }, (_, i) => (i + 1) * ten);
  const marks = [
    ...everyTen(gain.wide).map((x) => `M${gainLeft + x} ${-gain.tall}V0`),
    ...everyTen(gain.tall).map((y) => `M${gainLeft} ${-y}h${gain.wide}`),
  ];
  if (lost > 0) {
    marks.push(
      ...everyTen(loss.wide).map((x) => `M${lossLeft + x} ${-loss.tall}V0`),
      ...everyTen(loss.tall).map((y) => `M${lossLeft} ${-y}h${loss.wide}`),
    );
  }
  place('flatBalance', {
    viewBox: `${-width / 2} ${-shape.above * 100} ${width} ${(shape.above + shape.below) * 100}`,
  });
  place('flatWood', { x: -half, width: half * 2, height: thick });
  place('flatWedge', { d: `M0 ${thick}L${shape.wedge.width * 50} ${foot}H${-shape.wedge.width * 50}Z` });
  place('flatTable', { d: `M${-half - 20} ${foot}H${half + 20}` });
  place('flatGain', { x: gainLeft, y: -gain.tall, width: gain.wide, height: gain.tall });
  place('flatLoss', { x: lossLeft, y: -loss.tall, width: loss.wide, height: loss.tall });
  byId('flatLoss').style.display = lost > 0 ? '' : 'none';
  place('flatMarks', { d: marks.join('') });
  place('flatPlank', { transform: `rotate(${-plank.tilt} 0 ${thick})` });
}

/* The balance: the solid drawing */

const canvas = byId('balance');
const phone = matchMedia('(max-width: 699px)');
const SLOW_FRAME = 40;
const VERY_SLOW_FRAME = 150;
const solid = { scene: null, palette: null, slow: false, still: false };

function readPalette() {
  const style = getComputedStyle(root);
  const colour = (name) => {
    const hex = style.getPropertyValue(name).trim();
    return [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);
  };
  return { gain: colour('--gain'), loss: colour('--loss'), plank: colour('--beech'), wedge: colour('--steel') };
}

function fitCanvas() {
  const sharpest = phone.matches ? 1.5 : 2;
  const ratio = solid.slow ? 1 : Math.min(devicePixelRatio, sharpest);
  const width = Math.round(canvas.clientWidth * ratio);
  const height = Math.round(canvas.clientHeight * ratio);
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
}

function drawSolid() {
  solid.palette ??= readPalette();
  fitCanvas();
  solid.scene.draw({
    setting, tilt: plank.tilt, shape: shapeInUse(), palette: solid.palette, dark: isDark(),
  });
}

/* The balance: drawing only when something has changed and somebody can see it */

let inView = false;
let dirty = false;
let frame = 0;
let lastTime = 0;
let stillTimer = 0;

const isMoving = () => plank.tilt !== result.tilt;

function draw() {
  dirty = false;
  if (solid.scene) drawSolid();
  else drawFlat(shapeInUse());
}

function tick(now) {
  frame = 0;
  if (!inView) return;
  if (calmMotion.matches || solid.still) settlePlank();
  else if (isMoving()) stepPlank(Math.min(Math.max(now - lastTime, 0), 33) / 1000);
  lastTime = now;
  draw();
  if (isMoving()) requestDraw();
}

function requestDraw() {
  dirty = true;
  if (frame || !inView) return;
  if (!isMoving() || plank.speed === 0) lastTime = performance.now();
  frame = requestAnimationFrame(tick);
}

// A computer that needs long for one picture gets one picture, after the last change.
function changePicture() {
  clearTimeout(stillTimer);
  if (solid.scene && solid.still) stillTimer = setTimeout(requestDraw, 140);
  else requestDraw();
}

function repaint() {
  solid.palette = null;
  requestDraw();
}

function controlsChanged() {
  if (!readControls()) return;
  writeResult();
  plank.pace = ANSWER_PACE;
  changePicture();
  clearTimeout(announceTimer);
  announceTimer = setTimeout(() => write('announcer', result.announcement), 400);
}

for (const input of [...Object.values(inputs), ...margins]) input.addEventListener('input', controlsChanged);

readControls();
writeResult();
settlePlank();

// Browsers put earlier choices back after this script has run.
addEventListener('pageshow', () => {
  if (!readControls()) return;
  writeResult();
  settlePlank();
  requestDraw();
});

new IntersectionObserver(([entry]) => {
  inView = entry.isIntersecting;
  if (!inView) {
    cancelAnimationFrame(frame);
    frame = 0;
    settlePlank();
    dirty = true;
  } else if (dirty) {
    requestDraw();
  }
}).observe(stage);

new ResizeObserver(() => {
  if (inView) draw();
  else dirty = true;
}).observe(stage);

/* Start the solid drawing after the first paint. Until then, and if it fails, the flat drawing stands in. */

function showFlat() {
  stage.classList.add('is-flat');
  stage.classList.remove('is-solid');
  requestDraw();
}

function showSolid({ opening }) {
  if (opening) {
    plank.tilt = 0;
    plank.speed = 0;
    plank.pace = OPENING_PACE;
  }
  draw();
  stage.classList.add('is-solid');
  stage.classList.remove('is-flat');
  if (opening) setTimeout(requestDraw, 260);
}

function timeOneFrame(scene) {
  const start = performance.now();
  drawSolid();
  scene.finish();
  return performance.now() - start;
}

async function startSolid() {
  const patience = setTimeout(showFlat, 1200);
  try {
    const { createScene } = await import('/v7/scene.js');
    solid.scene = createScene(canvas, { small: phone.matches });
    if (!solid.scene) throw new Error('WebGL 2 is not available.');
    timeOneFrame(solid.scene);
    const cost = timeOneFrame(solid.scene);
    solid.slow = cost > SLOW_FRAME;
    solid.still = cost > VERY_SLOW_FRAME;
    clearTimeout(patience);
    const late = stage.classList.contains('is-flat');
    showSolid({ opening: !late && !solid.slow && !calmMotion.matches });
  } catch {
    clearTimeout(patience);
    solid.scene = null;
    showFlat();
  }
}

canvas.addEventListener('webglcontextlost', (event) => {
  event.preventDefault();
  solid.scene = null;
  showFlat();
});
canvas.addEventListener('webglcontextrestored', startSolid);

// The timer is for browsers that do not report their first paint.
const firstPaint = new Promise((resolve) => {
  new PerformanceObserver((list, observer) => {
    if (!list.getEntriesByName('first-contentful-paint').length) return;
    observer.disconnect();
    resolve();
  }).observe({ type: 'paint', buffered: true });
  setTimeout(resolve, 1500);
});
firstPaint.then(startSolid);

/* A shared link to a section still lands on it after late fonts have moved the page */

const target = location.hash.length > 1 && byId(location.hash.slice(1));
if (target) {
  let moved = false;
  for (const type of ['wheel', 'touchstart', 'keydown', 'pointerdown']) {
    addEventListener(type, () => { moved = true; }, { once: true, passive: true });
  }
  document.fonts.ready.then(() => {
    if (!moved) target.scrollIntoView();
  });
}
