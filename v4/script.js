/* Theme, menu, and the controls of Exhibit 1. Plain JavaScript, no libraries. */
import {
    LOW, HIGH, at, bandEdges, bandOnSurface, call, camera, createBlock, floorAt, futures,
    pathOnSurface, pick, project, simulate, trace,
} from '/v4/scene.js';

const root = document.documentElement;
const byId = id => document.getElementById(id);
const clamp = (v, low, high) => Math.min(high, Math.max(low, v));
const easeOut = k => 1 - (1 - k) ** 4;

// ─── THEME ──────────────────────────────────────────────────────
const themeButton = byId('themeToggle');
const themeColor = document.querySelector('meta[name="theme-color"]');
const isDark = () => root.dataset.theme === 'dark';

function showTheme() {
    themeButton.setAttribute('aria-label', isDark() ? 'Switch to light theme' : 'Switch to dark theme');
    themeColor.content = isDark() ? '#5E1028' : '#7E1433';   // the bar, so the browser's own bar joins it
}
themeButton.addEventListener('click', () => {
    root.dataset.theme = isDark() ? 'light' : 'dark';
    try {
        sessionStorage.setItem('ko-theme', root.dataset.theme);
    } catch {
        // private browsing: the choice lasts for this page only
    }
    showTheme();
    exhibit.redraw();
});
showTheme();

// ─── MENU ───────────────────────────────────────────────────────
const menu = byId('mobileMenu');
const menuButton = byId('menuToggle');
const menuIsOpen = () => menuButton.getAttribute('aria-expanded') === 'true';
let menuTimer = 0;

function setMenu(open) {
    if (open === menuIsOpen()) return;
    clearTimeout(menuTimer);
    menuButton.setAttribute('aria-expanded', String(open));
    if (open) {
        if (menu.hidden) {
            menu.classList.add('is-off');
            menu.hidden = false;
            menu.getBoundingClientRect();   // apply the starting position, so there is something to move from
        }
        menu.classList.remove('is-off');
    } else {
        menu.classList.add('is-off');
        menuTimer = setTimeout(() => { menu.hidden = true; }, 130);
    }
}
const closeFromOutside = event => {
    if (!menu.contains(event.target) && !menuButton.contains(event.target)) setMenu(false);
};
menuButton.addEventListener('click', () => setMenu(!menuIsOpen()));
menu.addEventListener('click', event => {
    if (event.target.closest('a')) setMenu(false);
});
document.addEventListener('pointerdown', closeFromOutside);
document.addEventListener('focusin', closeFromOutside);
document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !menuIsOpen()) return;
    setMenu(false);
    menuButton.focus();
});
matchMedia('(min-width: 900px)').addEventListener('change', () => setMenu(false));

// ─── MOVING AROUND THE PAGE ─────────────────────────────────────
// Sliding to a section waits until the page has loaded. Before that a shared link jumps to its section, because
// a slide aims at the place the section had when the slide began, and late fonts still move it.
addEventListener('load', () => document.fonts.ready.then(() => root.classList.add('is-settled')));

// The section under the middle of the window is marked in both menus.
const sectionLinks = [...document.querySelectorAll('.nav a, .mobile-menu a[href^="#"]')];
const sectionWatcher = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
        for (const link of sectionLinks.filter(a => a.hash === `#${target.id}`)) {
            if (isIntersecting) link.setAttribute('aria-current', 'true');
            else link.removeAttribute('aria-current');
        }
    }
}, { rootMargin: '-50% 0px -50% 0px' });
for (const link of sectionLinks) sectionWatcher.observe(document.querySelector(link.hash));

// ─── EXHIBIT 1 ──────────────────────────────────────────────────
// One state (the stock price, the months left, the angle, the 2,000 futures) and one function that shows it.
// The picture, the sliders, the prices and the sentence under them are all written from that state.
const exhibit = (() => {
    const EXAMPLE = { S: 100, months: 12, yaw: -36 };
    const TURN = [-44, -8];
    const stage = byId('stage');
    const canvas = byId('block');
    const marks = byId('marks');
    const stock = byId('stock');
    const months = byId('months');
    const turn = byId('turn');
    const name = document.querySelector('.front h1');
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

    const state = { ...EXAMPLE, until: 0 };   // until: how far along the paths are drawn, 0 to 1
    let future = null;
    let sim = null;
    let block = null;
    let pace = 'full';          // full, plain (no intro) or still (no turning either)
    let view = [0, 0, 1, 1];    // the part of the picture plane on show: x, y, width, height
    let scale = 1;              // CSS pixels to a unit of that plane
    let width = 0;
    let height = 0;
    let pixels = 1;             // canvas pixels to a CSS pixel
    let small = false;
    let visible = false;
    let changed = false;
    let frame = 0;
    let introStart = 0;
    let slide = null;           // the point on its way to where it was sent: { S, T, start }

    // ── marks on the picture: axis numbers, the chosen point and its price ──
    function mark(className, html = '') {
        const element = document.createElement('span');
        element.className = className;
        element.innerHTML = html;
        marks.append(element);
        return element;
    }
    const put = (element, x, y, shiftX = 0, shiftY = 0) => {
        element.style.transform =
            `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(${shiftX}%, ${shiftY}%)`;
    };
    const toStage = (cam, point) => {
        const [x, y] = project(cam, point);
        return [(x - view[0]) * scale, (y - view[1]) * scale];
    };

    // Each axis mark has a place on the block and a shift, in percent of its own size.
    const axis = [];
    for (let S = LOW; S <= HIGH; S += 10) {
        const element = mark(S % 20 ? 'tick is-minor' : 'tick', S);
        axis.push({ element, place: () => floorAt(S, -0.045), shift: [-50, 0] });
    }
    for (const m of [0, 6, 12]) {
        axis.push({ element: mark('tick', m), place: () => floorAt(LOW - 2.2, m / 12), shift: [-100, -30] });
    }
    const beside = (part, above = 0) => {   // beside the edge at expiry, where the option price is read
        const [x, y, z] = at(HIGH, 0);
        return [x + 0.06, y, z * part + above];
    };
    for (let price = 0; price <= 40; price += 10) {
        axis.push({ element: mark('tick', price), place: () => beside(price / 40), shift: [0, -50] });
    }
    const stockName = {
        element: mark('name', 'Stock price'),
        place: () => floorAt(110, small ? -0.27 : -0.16),
        shift: [-8, 0],
    };
    const monthsName = {
        element: mark('name', 'Months<em> to expiry</em>'),
        place: () => floorAt(LOW - 8, small ? 0.8 : 0.44),
        shift: [-100, -20],
    };
    const priceName = {
        element: mark('name', 'Option price'),
        place: () => beside(1, small ? 0.28 : 0.1),
        shift: [0, -100],
    };
    const names = [stockName, monthsName, priceName];
    axis.push(...names);

    const stem = mark('stem');
    const dot = mark('dot');
    const tag = mark('tag');
    const ring = mark('ring');
    const peek = mark('tag peek');
    ring.hidden = true;
    peek.hidden = true;

    const termName = m => (m === 12 ? 'one-year' : `${m}-month`);
    let tagText = '';
    let tagSize = [0, 0];
    let headings = [];   // the name and the title, which the price label keeps clear of
    let keyTop = 0;

    // Puts the axis marks in place and returns the boxes they take up.
    function placeAxis(cam) {
        return axis.map(item => {
            const { element, place, shift, size: [w, h] } = item;
            let [x, y] = toStage(cam, place());
            if (names.includes(item)) {   // the names stay inside a narrow screen
                x = clamp(x, 4 - shift[0] / 100 * w, width - 4 - (1 + shift[0] / 100) * w);
            }
            if (item === monthsName) y = Math.min(y, keyTop - 18);
            if (small && item === priceName) {   // stays above the edge it would otherwise cross
                const [x0, y0] = toStage(cam, at(HIGH, 0));
                const [x1, y1] = toStage(cam, at(HIGH, 1));
                const along = (x - x0) / (x1 - x0);
                if (along > 0 && along < 1) y = Math.min(y, y0 + (y1 - y0) * along - 2);
            }
            put(element, x, y, ...shift);
            const left = x + shift[0] / 100 * w;
            const top = y + shift[1] / 100 * h;
            return { left: left - 6, right: left + w + 6, top, bottom: top + h };
        });
    }

    // The outline of the block behind the chosen point, as places on the stage.
    function skyline(cam) {
        const line = [];
        for (let i = 0; i <= 20; i++) line.push(at(LOW, i / 20));
        for (let i = 1; i <= 40; i++) line.push(at(LOW + (HIGH - LOW) * i / 40, 1));
        for (let i = 1; i <= 20; i++) line.push(at(HIGH, 1 - i / 20));
        return line.map(point => toStage(cam, point));
    }

    // The price stands on a stem above the block: left of the stem, right of it or on top of it,
    // wherever it sits lowest without running into other words.
    function placeMarks(cam, S, T) {
        const words = [...headings, ...placeAxis(cam)];
        const text = `<b>${call(state.S, state.months / 12).price.toFixed(2)}</b>`
            + `<span>${termName(state.months)} call,<br> struck at 100</span>`;
        if (text !== tagText) {
            tagText = text;
            tag.innerHTML = text;
            tagSize = [tag.offsetWidth, tag.offsetHeight];
        }
        const [w, h] = tagSize;
        const [x, y] = toStage(cam, at(S, T));
        const rim = skyline(cam);

        const overlap = (a, b) => Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
        const lefts = [x - 9 - w, x + 9, clamp(x - w / 2, 3, Math.max(3, width - w - 3))];
        const choices = lefts.map((left, i) => {
            const right = left + w;
            const near = rim.filter(([px]) => px > Math.min(left, x) - 6 && px < Math.max(right, x) + 6);
            const bottom = Math.min(y, ...near.map(([, py]) => py)) - 14;
            const box = { top: bottom - h, bottom };
            const stemBox = { top: bottom - h, bottom: y };
            const outside = Math.max(0, -left) + Math.max(0, right - width);
            let covered = 0;
            for (const word of words) {
                if (left < word.right && right > word.left) covered += overlap(word, box);
                if (x > word.left && x < word.right) covered += overlap(word, stemBox);
            }
            const onTop = i === 2;
            return {
                left, bottom,
                atLeft: i === 0,
                stemTop: onTop ? bottom + 2 : bottom - h + 4,
                cost: outside * 50 + covered * 100 + y - bottom + (onTop ? 40 : 0),
            };
        });
        const best = choices.reduce((a, b) => (b.cost < a.cost ? b : a));

        tag.classList.toggle('at-left', best.atLeft);
        put(tag, best.left, best.bottom - h);
        put(dot, x, y);
        put(stem, x - 0.5, best.stemTop);
        stem.style.height = Math.max(0, y - best.stemTop).toFixed(1) + 'px';

        // Where the stem meets the block it turns to ink.
        let meets = y;
        for (let i = 1; i < rim.length; i++) {
            const [x0, y0] = rim[i - 1];
            const [x1, y1] = rim[i];
            const crosses = x0 !== x1 && (x0 - x) * (x1 - x) <= 0;
            if (crosses) meets = Math.min(meets, y0 + (y1 - y0) * (x - x0) / (x1 - x0));
        }
        stem.style.setProperty('--cut', Math.max(0, meets - best.stemTop).toFixed(1) + 'px');
    }

    // ── drawing: only when something changed, and only while it can be seen ──
    function ask() {
        changed = true;
        if (!frame && visible && !document.hidden && width) frame = requestAnimationFrame(draw);
    }
    function draw() {
        const now = performance.now();
        let { S } = state;
        let T = state.months / 12;
        frame = 0;
        changed = false;
        if (slide) {
            const k = Math.min(1, (now - slide.start) / 180);
            S = slide.S + (S - slide.S) * easeOut(k);
            T = slide.T + (T - slide.T) * easeOut(k);
            changed = true;
            if (k === 1) {
                slide = null;
                introStart = now;
            }
        } else if (state.until < 1) {
            const k = Math.min(1, (now - introStart) / 900);
            state.until = 1 - (1 - k) ** 2.4;
            changed = k < 1;
            if (k === 1) report();
        }
        const cam = camera(state.yaw);
        if (block) block.draw({ cam, view, dark: isDark(), until: slide ? 0 : state.until, px: pixels });
        else drawStill(cam);
        placeMarks(cam, S, T);
        if (changed) ask();
    }

    // Without WebGL the drawing in the page is kept true to the sliders instead.
    const drawing = stage.querySelector('.fallback');
    const paperView = drawing.getAttribute('viewBox').split(' ').map(Number);
    function drawStill(cam, shown = view) {
        const set = (selector, d) => drawing.querySelector(selector).setAttribute('d', d);
        const shape = rows => [
            ...rows.map(row => row[0]),
            ...rows.at(-1),
            ...rows.map(row => row.at(-1)).reverse(),
        ];
        const lines = points => points.map(line => trace(cam, line)).join('');
        drawing.setAttribute('viewBox', shown.map(v => v.toFixed(1)).join(' '));
        set('.fb-most', trace(cam, shape(bandOnSurface(sim, sim.bands[0]))) + 'Z');
        set('.fb-half', trace(cam, shape(bandOnSurface(sim, sim.bands[1]))) + 'Z');
        set('.fb-edges', lines(sim.bands.flatMap(band => bandEdges(sim, band))));
        set('.fb-paths', lines(sim.paths.map(path => pathOnSurface(sim, path))));
    }

    // ── the numbers ──
    // With only a handful of payoffs the standard error is itself a poor guess, so no verdict is given.
    function verdictOn({ paid, gap }) {
        if (paid === 0) {
            return 'None of the 2,000 paths ends above the strike, so there is nothing to check here.';
        }
        if (paid < 50) {
            const ends = paid === 1 ? 'ends' : 'end';
            return `Only ${paid} of the 2,000 paths ${ends} above the strike, too few for a fair check.`;
        }
        const place = gap <= 1.96
            ? "inside the simulation's 95% interval."
            : 'outside the 95% interval, which should happen about 1 run in 20.';
        const distance = gap <= 4
            ? `${gap.toFixed(1)} standard errors apart, and my engine allows four.`
            : `${gap.toFixed(2)} standard errors apart, more than the four my engine allows.`;
        return `The exact price falls ${place} The two are ${distance}`;
    }
    let announceTimer = 0;
    function report() {
        const verdict = verdictOn(sim);
        byId('mc').innerHTML = `${sim.mean.toFixed(2)} <small>± ${(1.96 * sim.se).toFixed(2)}</small>`;
        byId('verdict').textContent = verdict;
        clearTimeout(announceTimer);
        announceTimer = setTimeout(() => { byId('verdictLive').textContent = verdict; }, 500);
    }
    function showInputs() {
        const exact = sim.exact.toFixed(2);
        const article = state.months === 8 || state.months === 11 ? 'an' : 'a';
        const unit = state.months === 1 ? 'month' : 'months';
        stock.value = state.S;
        months.value = state.months;
        turn.value = state.yaw;
        byId('stockOut').textContent = state.S;
        byId('monthsOut').textContent = state.months;
        byId('bs').textContent = exact;
        byId('termText').textContent = `${article} ${termName(state.months)}`;
        stock.style.setProperty('--fill', (state.S - LOW) / (HIGH - LOW) * 100 + '%');
        months.style.setProperty('--fill', (state.months - 1) / 11 * 100 + '%');
        stock.setAttribute('aria-valuetext', `${state.S}, exact price ${exact}`);
        months.setAttribute('aria-valuetext', `${state.months} ${unit}, exact price ${exact}`);
    }
    function price() {
        sim = simulate(state.S, state.months, future);
        if (block) block.setSimulation(sim);
        showInputs();
    }
    function finishRun() {
        slide = null;
        state.until = 1;
        report();
    }
    function drawNumbers() {
        future = futures(Math.floor(Math.random() * 4294967296));
        price();
    }
    // The paths draw themselves, and the figure appears when they land.
    function play() {
        if (reducedMotion.matches || pace !== 'full' || !visible) {
            finishRun();
        } else {
            state.until = 0;
            introStart = performance.now();
            byId('mc').textContent = '…';
            byId('verdict').textContent = 'Simulating…';
        }
        ask();
    }
    // A slider moved: the same random numbers from a new start, so everything follows at once.
    function move(next) {
        Object.assign(state, next);
        price();
        finishRun();
        ask();
    }
    stock.addEventListener('input', () => move({ S: +stock.value }));
    months.addEventListener('input', () => move({ months: +months.value }));
    turn.addEventListener('input', () => {
        state.yaw = +turn.value;
        ask();
    });
    byId('rerun').addEventListener('click', () => {
        drawNumbers();
        play();
    });

    // ── pointing, choosing and turning ──
    const wide = matchMedia('(min-width: 640px)');
    let drag = null;
    let turned = false;
    let settling = 0;

    // The stock price and the months under the pointer, or null beside the block.
    function spotUnder(event) {
        const box = stage.getBoundingClientRect();
        const x = (event.clientX - box.left) / scale + view[0];
        const y = (event.clientY - box.top) / scale + view[1];
        const spot = pick(camera(state.yaw), x, y);
        return spot && { S: Math.round(spot.S), months: Math.max(1, Math.round(spot.T * 12)) };
    }
    function hidePeek() {
        ring.hidden = true;
        peek.hidden = true;
    }
    function showPeek(event) {
        const spot = spotUnder(event);
        if (!spot) {
            hidePeek();
            return;
        }
        const T = spot.months / 12;
        const [x, y] = toStage(camera(state.yaw), at(spot.S, T));
        const unit = spot.months === 1 ? 'month' : 'months';
        const price = call(spot.S, T).price.toFixed(2);
        peek.innerHTML = `<b>${price}</b><span>at ${spot.S}, ${spot.months} ${unit}</span>`;
        ring.hidden = false;
        peek.hidden = false;
        put(ring, x, y);
        put(peek, Math.min(width - peek.offsetWidth, x + 14), y - 14, 0, -100);
    }
    stage.addEventListener('pointerdown', event => {
        turned = false;
        if (event.button || drag || !wide.matches || pace === 'still') return;
        cancelAnimationFrame(settling);
        drag = { id: event.pointerId, x: event.clientX, y: event.clientY, yaw: state.yaw };
    });
    stage.addEventListener('pointermove', event => {
        if (drag && event.pointerId === drag.id) {
            const across = event.clientX - drag.x;
            const down = event.clientY - drag.y;
            if (turned) {
                const wanted = drag.yaw - across / 5;
                const held = clamp(wanted, ...TURN);
                state.yaw = held + clamp((wanted - held) * 0.2, -4, 4);   // it gives a little at the ends
                turn.value = held;
                ask();
            } else if (Math.abs(across) > 5 && Math.abs(across) > Math.abs(down)) {
                turned = true;
                drag.x = event.clientX;
                hidePeek();
                stage.setPointerCapture(event.pointerId);
                stage.classList.add('is-turning');
            }
        }
        if (!turned && event.pointerType === 'mouse') showPeek(event);
    });
    function release() {
        drag = null;
        stage.classList.remove('is-turning');
        if (!turned || state.yaw === +turn.value) return;
        const from = state.yaw;
        const start = performance.now();
        const settle = () => {
            const k = Math.min(1, (performance.now() - start) / 180);
            state.yaw = from + (+turn.value - from) * easeOut(k);
            ask();
            if (k < 1) settling = requestAnimationFrame(settle);
        };
        settle();
    }
    stage.addEventListener('pointerup', release);
    stage.addEventListener('pointercancel', release);
    stage.addEventListener('pointerleave', hidePeek);
    stage.addEventListener('click', event => {
        const spot = turned ? null : spotUnder(event);
        if (!spot) return;
        const from = { S: state.S, T: state.months / 12, start: performance.now() };
        Object.assign(state, spot);
        hidePeek();
        drawNumbers();
        play();
        if (state.until < 1) slide = from;
    });

    // ── size ──
    // The name shrinks when its longest word is wider than the page, as with text enlarged to twice its size.
    function fitName() {
        const page = getComputedStyle(name.parentElement);
        const room = name.parentElement.clientWidth - parseFloat(page.paddingLeft) - parseFloat(page.paddingRight);
        name.style.fontSize = '';
        const excess = name.scrollWidth / room;
        if (excess > 1) name.style.fontSize = parseFloat(getComputedStyle(name).fontSize) / excess + 'px';
    }
    function layout() {
        fitName();
        width = stage.clientWidth;
        height = stage.clientHeight;
        small = innerWidth < 768;
        if (!width) return;

        // What must be seen: the block at every angle, its numbers and its shadow.
        const [x, y, w, h] = small ? [-6, -132, 936, 858] : [-34, 6, 990, 724];
        scale = Math.min(width / w, height / h);
        const spareX = width / scale - w;
        const spareY = height / scale - h;
        view = [x - spareX * (small ? 0.5 : 0.8), y - spareY * 0.5, width / scale, height / scale];
        pixels = pace === 'full' ? Math.min(devicePixelRatio || 1, small ? 1.5 : 2) : 1;
        canvas.width = Math.round(width * pixels);
        canvas.height = Math.round(height * pixels);

        marks.classList.toggle('is-small', small);
        for (const item of axis) item.size = [item.element.offsetWidth, item.element.offsetHeight];
        const box = stage.getBoundingClientRect();
        keyTop = document.querySelector('.key').getBoundingClientRect().top - box.top;
        headings = [name, ...document.querySelector('.option-head').children].map(element => {
            const { left, right, top, bottom } = element.getBoundingClientRect();
            return {
                left: left - box.left - 10,
                right: right - box.left + 10,
                top: top - box.top - 6,
                bottom: bottom - box.top + 6,
            };
        });
        tagText = '';
        if (visible && block) {   // in the same frame, so a resize never shows a blank
            cancelAnimationFrame(frame);
            draw();
        } else {
            placeMarks(camera(state.yaw), state.S, state.months / 12);
            ask();
        }
    }

    // ── start ──
    // A slow machine gets one canvas pixel to a pixel and no intro. A very slow one gets still pictures.
    function startBlock() {
        try {
            block = createBlock(canvas);
        } catch (error) {
            console.warn('Exhibit 1 stays a still drawing, because the 3D block could not be made:', error);
        }
        if (!block) return;
        block.setSimulation(sim);
        const timeOneFrame = () => {
            const start = performance.now();
            block.draw({ cam: camera(state.yaw), view, dark: isDark(), until: 0, px: pixels });
            block.finish();
            return performance.now() - start;
        };
        timeOneFrame();   // the first frame also pays for the shaders, so the second one counts
        const ms = timeOneFrame();
        if (ms > 150) pace = 'still';
        else if (ms > 40) pace = 'plain';
        else pace = 'full';
        stage.classList.add('has-gl');
        if (pace !== 'full') layout();
    }
    canvas.addEventListener('webglcontextlost', event => {
        event.preventDefault();
        block = null;
        stage.classList.remove('has-gl');
        finishRun();
        ask();
    });
    canvas.addEventListener('webglcontextrestored', () => {
        startBlock();
        ask();
    });

    // On paper the exhibit shows the example it opens with, which is what the still drawing shows.
    let beforePrint = null;
    addEventListener('beforeprint', () => {
        beforePrint ??= { S: state.S, months: state.months, yaw: state.yaw };
        move(EXAMPLE);
        if (!block) drawStill(camera(state.yaw), paperView);
    });
    addEventListener('afterprint', () => {
        move(beforePrint);
        beforePrint = null;
    });

    drawNumbers();
    layout();
    const resizes = new ResizeObserver(layout);
    resizes.observe(stage);
    resizes.observe(name);
    document.fonts.ready.then(layout);
    document.addEventListener('visibilitychange', ask);

    // The words come first: WebGL starts once the browser reports that they have been painted.
    function afterFirstPaint(start) {
        if (!PerformanceObserver.supportedEntryTypes?.includes('paint')) {
            requestAnimationFrame(() => setTimeout(start));
            return;
        }
        new PerformanceObserver((list, observer) => {
            if (!list.getEntriesByName('first-contentful-paint').length) return;
            observer.disconnect();
            start();
        }).observe({ type: 'paint', buffered: true });
    }
    afterFirstPaint(() => {
        startBlock();
        let seen = false;
        new IntersectionObserver(([entry]) => {
            visible = entry.isIntersecting;
            if (!visible) {
                cancelAnimationFrame(frame);
                frame = 0;
                if (state.until < 1) finishRun();
            } else if (seen) {
                ask();
            } else {
                seen = true;
                play();
            }
        }, { rootMargin: '-1px' }).observe(stage);
    });

    return { redraw: ask };
})();
