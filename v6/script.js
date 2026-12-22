import { createBench } from './bench.js';
import { openStage, planMarkup } from './scene.js';

const root = document.documentElement;
const $ = selector => document.querySelector(selector);
const wide = matchMedia('(min-width: 900px)');
const calm = matchMedia('(prefers-reduced-motion: reduce)');

/* ── Theme ─────────────────────────────────────────────────────────────────────────────────────────── */

const themeToggle = $('#themeToggle');
const isDark = () => root.dataset.theme === 'dark';
function nameTheme() {
    themeToggle.setAttribute('aria-label', `Switch to ${isDark() ? 'light' : 'dark'} theme`);
    $('meta[name="theme-color"]').content = isDark() ? '#1C2024' : '#E6E9EC';
}
themeToggle.addEventListener('click', () => {
    root.dataset.theme = isDark() ? 'light' : 'dark';
    try { sessionStorage.setItem('ko-theme', root.dataset.theme); } catch { /* private mode: the choice lasts for this page only */ }
    nameTheme();
    stage?.theme(isDark());
    paint(true);
});
nameTheme();

/* ── Header and menu ───────────────────────────────────────────────────────────────────────────────── */

const menu = $('#mobileMenu'), menuToggle = $('#menuToggle');
function setMenu(open, focus = false) {
    menu.hidden = !open;
    menuToggle.setAttribute('aria-expanded', open);
    menuToggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    if (focus) menuToggle.focus();
}
menuToggle.addEventListener('click', () => setMenu(menu.hidden));
menu.addEventListener('click', e => e.target.closest('a') && setMenu(false));
document.addEventListener('keydown', e => e.key === 'Escape' && !menu.hidden && setMenu(false, true));
document.addEventListener('click', e => !menu.hidden && !e.target.closest('#siteHeader') && setMenu(false));
$('#siteHeader').addEventListener('focusout', e => e.relatedTarget && !e.relatedTarget.closest('#siteHeader') && setMenu(false));

const header = $('#siteHeader'), markScroll = () => header.classList.toggle('is-stuck', scrollY > 8);
addEventListener('scroll', markScroll, { passive: true });
markScroll();

// Long evidence is open on a wide screen and folded on a phone.
const fold = () => document.querySelectorAll('.evidence').forEach(d => { d.open = wide.matches; });
fold();
wide.addEventListener('change', () => { fold(); setMenu(false); });

/* ── The bench ─────────────────────────────────────────────────────────────────────────────────────── */

const box = $('.stage'), canvas = $('.stage canvas'), plan = $('.stage .plan'), tags = [...document.querySelectorAll('.tags span')];
const terminate = $('#terminate'), traffic = $('#traffic'), readout = $('#readout');
const bench = createBench(traffic.querySelector(':checked')?.value); // a reload may bring back the reader's last choice
const STANDING = {
    quiet: 'Two servers each carry three of six plates of traffic.',
    normal: 'Three servers each carry four of twelve plates of traffic.',
    busy: 'Four servers each carry five of twenty plates of traffic.',
};

let stage = null, slow = false, seen = true, frame = 0, timer = 0, drawn = '', said = readout.textContent.trim();
const still = () => calm.matches || slow || !stage; // steps instead of travel

function paint(force = false) {
    const view = bench.view(performance.now(), still()), key = JSON.stringify(view);
    if (!force && key === drawn) return;
    drawn = key;
    if (stage) stage.draw(view); else plan.innerHTML = planMarkup(view);
}

function say() {
    const lines = bench.log.map(pair => pair.join(' ')), now = lines.join(' ');
    if (now === said) return;
    if (!now.startsWith(said) || readout.children.length !== lines.length - 1) readout.replaceChildren();
    for (const [a, b] of bench.log.slice(readout.children.length)) {
        const item = document.createElement('li');
        for (const text of [a, b]) { const line = document.createElement('span'); line.textContent = text; item.append(line, ' '); }
        readout.append(item);
    }
    said = now;
}

function tick() {
    cancelAnimationFrame(frame); clearTimeout(timer); frame = timer = 0;
    const now = performance.now(), looking = seen && !document.hidden;
    bench.advance(now);
    say();
    terminate.setAttribute('aria-disabled', bench.failing());
    if (looking) paint();
    if (!bench.active(now)) { box.setAttribute('aria-label', `Bench model of a load balancer and three zones. ${STANDING[bench.traffic]}`); return; }
    // Off screen, or drawing in steps, the bench only needs to wake for the next step.
    if (looking && !still()) frame = requestAnimationFrame(tick);
    else timer = setTimeout(tick, Math.min(250, Math.max(16, (bench.nextStep() ?? Infinity) - now + 1)));
}

terminate.addEventListener('click', () => { bench.terminate(performance.now()); tick(); });
traffic.addEventListener('change', e => { bench.setTraffic(e.target.value, performance.now()); tick(); });
document.addEventListener('visibilitychange', tick);
calm.addEventListener('change', tick);
new IntersectionObserver(([entry]) => { seen = entry.isIntersecting; if (seen) tick(); }).observe(box);

// The board fills the stage's content box; the canvas is larger, so shadows and travelling plates are never cut.
function place() {
    const c = canvas.getBoundingClientRect(), b = box.getBoundingClientRect(), s = getComputedStyle(box);
    if (!c.width) return;
    const pad = side => parseFloat(s[`padding${side}`]);
    const at = stage.fit(c.width, c.height, {
        left: b.left - c.left + pad('Left'), right: c.right - b.right + pad('Right'),
        top: b.top - c.top + pad('Top'), bottom: c.bottom - b.bottom + pad('Bottom'), lean: wide.matches ? 0 : 0.5,
    });
    const dx = c.left - b.left, dy = c.top - b.top;
    [[-2.12, 1.18, 0.36], [2.65, 0.86, 0], [2.65, 0, 0], [2.65, -0.86, 0]].forEach((p, i) => {
        const [x, y] = at(p), left = i ? x + dx + 22 : Math.max(pad('Left'), x + dx - tags[0].offsetWidth / 2); // never outside the page margin
        tags[i].style.transform = `translate(${left.toFixed(1)}px, ${(y + dy - (i ? 2 : 12)).toFixed(1)}px) translateY(${i ? -50 : -100}%)`;
    });
}
function flat() {
    stage = null;
    box.dataset.view = 'plan';
    paint(true);
    tick();
}
function open() {
    try { stage = openStage(canvas); } catch (e) { console.warn('The bench is drawn flat:', e.message); }
    if (!stage) return flat();
    canvas.addEventListener('webglcontextlost', flat);
    stage.theme(isDark());
    place();
    const cost = stage.measure(bench.view(performance.now(), true));
    if (stage.broken()) return flat();
    place(); // the drawing may have been given fewer pixels
    slow = cost > 150; // a computer that draws in software gets still pictures, not a slide show
    new ResizeObserver(() => { if (stage) { place(); paint(true); } }).observe(canvas);
    box.dataset.view = '3d';
    tick();
}
say();
requestAnimationFrame(() => setTimeout(open)); // let the words appear first
