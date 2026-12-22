import { createBench } from './bench.js';
import { openStage, planMarkup, LABELS } from './scene.js';

const root = document.documentElement;
const $ = selector => document.querySelector(selector);
const wide = matchMedia('(min-width: 900px)');
const calm = matchMedia('(prefers-reduced-motion: reduce)');

/* ── Theme ────────────────────────────────────────────────────────────────────────────────────────── */

const themeToggle = $('#themeToggle');
const isDark = () => root.dataset.theme === 'dark';
function nameTheme() {
    themeToggle.setAttribute('aria-label', `Switch to ${isDark() ? 'light' : 'dark'} theme`);
    $('meta[name="theme-color"]').content = isDark() ? '#1C2024' : '#E6E9EC';
}
themeToggle.addEventListener('click', () => {
    root.dataset.theme = isDark() ? 'light' : 'dark';
    try {
        sessionStorage.setItem('ko-theme', root.dataset.theme);
    } catch {
        // private mode: the choice lasts for this page only
    }
    nameTheme();
    stage?.setTheme(isDark());
    paint(true);
});
nameTheme();

/* ── Header and menu ──────────────────────────────────────────────────────────────────────────────── */

const header = $('#siteHeader');
const menu = $('#mobileMenu');
const menuToggle = $('#menuToggle');

function setMenu(open) {
    menu.hidden = !open;
    menuToggle.setAttribute('aria-expanded', open);
    menuToggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
}
menuToggle.addEventListener('click', () => setMenu(menu.hidden));
menu.addEventListener('click', event => {
    if (event.target.closest('a')) setMenu(false);
});
document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || menu.hidden) return;
    setMenu(false);
    menuToggle.focus();
});
document.addEventListener('click', event => {
    if (!menu.hidden && !header.contains(event.target)) setMenu(false);
});
header.addEventListener('focusout', event => {
    if (event.relatedTarget && !header.contains(event.relatedTarget)) setMenu(false);
});

const markScroll = () => header.classList.toggle('is-stuck', scrollY > 8);
addEventListener('scroll', markScroll, { passive: true });
markScroll();

/* ── Long evidence: open on a wide screen, folded on a phone, always printed ──────────────────────── */

const evidence = [...document.querySelectorAll('.evidence')];
let beforePrint = null; // what was open when printing began

function fold() {
    if (beforePrint) return; // a sheet of paper is narrow too, but nothing on it can be unfolded
    for (const details of evidence) details.open = wide.matches;
}
fold();
wide.addEventListener('change', () => {
    fold();
    setMenu(false);
});
addEventListener('beforeprint', () => {
    beforePrint ??= evidence.map(details => details.open);
    for (const details of evidence) details.open = true;
});
addEventListener('afterprint', () => {
    evidence.forEach((details, i) => { details.open = beforePrint?.[i] ?? details.open; });
    beforePrint = null;
});

/* ── The bench ────────────────────────────────────────────────────────────────────────────────────── */

const box = $('.stage');
const canvas = $('.stage canvas');
const plan = $('.stage .plan');
const names = [...document.querySelectorAll('.tags span')];
const terminate = $('#terminate');
const traffic = $('#traffic');
const readout = $('#readout');
const bench = createBench();
const STANDING = {
    quiet: 'Two servers each carry three of six plates of traffic.',
    normal: 'Three servers each carry four of twelve plates of traffic.',
    busy: 'Four servers each carry five of twenty plates of traffic.',
};

let stage = null;
let slow = false;
let seen = true;
let frame = 0;
let timer = 0;
let drawn = '';
let said = readout.textContent.trim();
const still = () => calm.matches || slow || !stage; // steps instead of travel

function paint(force = false) {
    const view = bench.view(performance.now(), still());
    const key = JSON.stringify(view);
    if (!force && key === drawn) return;
    drawn = key;
    if (stage) stage.draw(view);
    else plan.innerHTML = planMarkup(view);
}

// Only new lines are added, so a screen reader hears each step once.
function say() {
    const now = bench.log.map(lines => lines.join(' ')).join(' ');
    if (now === said) return;
    if (!now.startsWith(said) || readout.children.length !== bench.log.length - 1) readout.replaceChildren();
    for (const lines of bench.log.slice(readout.children.length)) {
        const item = document.createElement('li');
        for (const text of lines) {
            const line = document.createElement('span');
            line.textContent = text;
            item.append(line, ' ');
        }
        readout.append(item);
    }
    said = now;
}

function tick() {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    const now = performance.now();
    const looking = seen && !document.hidden;
    bench.advance(now);
    say();
    terminate.setAttribute('aria-disabled', bench.failing());
    if (looking) paint();
    if (!bench.active(now)) {
        const about = 'Bench model of a load balancer and three zones.';
        box.setAttribute('aria-label', `${about} ${STANDING[bench.traffic]}`);
        return;
    }
    // Off screen, or drawing in steps, the bench only needs to wake for the next step.
    if (looking && !still()) {
        frame = requestAnimationFrame(tick);
    } else {
        const next = (bench.nextStep() ?? Infinity) - now + 1;
        timer = setTimeout(tick, Math.min(250, Math.max(16, next)));
    }
}

function followTraffic() {
    bench.setTraffic(traffic.querySelector(':checked').value, performance.now());
    tick();
}
terminate.addEventListener('click', () => {
    bench.terminate(performance.now());
    tick();
});
traffic.addEventListener('change', followTraffic);
addEventListener('pageshow', followTraffic); // Back and reload can bring the reader's last choice with them
document.addEventListener('visibilitychange', tick);
calm.addEventListener('change', tick);
new IntersectionObserver(([entry]) => {
    seen = entry.isIntersecting;
    if (seen) tick();
}).observe(box);

// The board fills the stage's content box; the canvas is larger, so shadows and travelling plates are never cut.
function arrange() {
    const outer = canvas.getBoundingClientRect();
    const inner = box.getBoundingClientRect();
    const style = getComputedStyle(box);
    if (!outer.width) return;
    const pad = side => parseFloat(style[`padding${side}`]);
    const whereIs = stage.fit(outer.width, outer.height, {
        left: inner.left - outer.left + pad('Left'),
        right: outer.right - inner.right + pad('Right'),
        top: inner.top - outer.top + pad('Top'),
        bottom: outer.bottom - inner.bottom + pad('Bottom'),
        lean: wide.matches ? 0 : 0.5,
    });
    LABELS.forEach((point, i) => {
        const [x, y] = whereIs(point);
        const left = x + outer.left - inner.left;
        const top = y + outer.top - inner.top;
        // The first name stands above the load balancer, inside the page margin; the zones are named beside the board.
        names[i].style.transform = i === 0
            ? `translate(${Math.max(pad('Left'), left - names[i].offsetWidth / 2)}px, ${top - 12}px) translateY(-100%)`
            : `translate(${left + 22}px, ${top - 2}px) translateY(-50%)`;
    });
}

function drawFlat() {
    stage = null;
    box.dataset.view = 'plan';
    paint(true);
    tick();
}
function openBench() {
    try {
        stage = openStage(canvas);
    } catch (error) {
        console.warn('The bench is drawn flat:', error.message);
    }
    if (!stage) return drawFlat();
    canvas.addEventListener('webglcontextlost', drawFlat);
    stage.setTheme(isDark());
    arrange();
    const cost = stage.measure(bench.view(performance.now(), true));
    if (stage.broken()) return drawFlat();
    slow = cost > 150; // a computer that draws in software gets still pictures, not a slide show
    new ResizeObserver(() => {
        if (!stage) return;
        arrange();
        paint(true);
    }).observe(canvas);
    arrange(); // the drawing may have been given fewer pixels
    box.dataset.view = '3d';
    paint(true);
    tick();
}
requestAnimationFrame(() => setTimeout(openBench)); // let the words appear first
