/* v4: theme, menu, and the controls of Exhibit 1. Plain JavaScript, no libraries. */
import { LOW, HIGH, at, bandOnSurface, call, camera, createBlock, floorAt, futures, pathOnSurface, pick, project, simulate, trace } from '/v4/scene.js';

const root = document.documentElement, $ = id => document.getElementById(id);
const still = matchMedia('(prefers-reduced-motion: reduce)');

// ─── THEME ──────────────────────────────────────────────────────
const themeButton = $('themeToggle'), themeColor = document.querySelector('meta[name="theme-color"]');
const isDark = () => root.getAttribute('data-theme') === 'dark';
function showTheme() {
    themeButton.setAttribute('aria-label', isDark() ? 'Switch to light theme' : 'Switch to dark theme');
    themeColor.content = isDark() ? '#5E1028' : '#7E1433';   // the bar, so the browser's own bar joins it
}
themeButton.addEventListener('click', () => {
    const t = isDark() ? 'light' : 'dark';
    root.setAttribute('data-theme', t);
    try { sessionStorage.setItem('ko-theme', t); } catch (e) { /* private mode: the choice lasts for this page only */ }
    showTheme();
    exhibit.redraw();
});
showTheme();

// ─── MENU ───────────────────────────────────────────────────────
const menu = $('mobileMenu'), menuButton = $('menuToggle');
let menuTimer = 0;
const menuOpen = () => menuButton.getAttribute('aria-expanded') === 'true';
function setMenu(open) {
    if (open === menuOpen()) return;
    clearTimeout(menuTimer);
    menuButton.setAttribute('aria-expanded', String(open));
    if (open) {
        if (menu.hidden) { menu.classList.add('is-off'); menu.hidden = false; menu.offsetHeight; }
        menu.classList.remove('is-off');
    } else {
        menu.classList.add('is-off');
        menuTimer = setTimeout(() => { menu.hidden = true; }, 130);
    }
}
menuButton.addEventListener('click', () => setMenu(!menuOpen()));
menu.addEventListener('click', e => { if (e.target.closest('a')) setMenu(false); });
document.addEventListener('pointerdown', e => { if (menuOpen() && !menu.contains(e.target) && !menuButton.contains(e.target)) setMenu(false); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && menuOpen()) { setMenu(false); menuButton.focus(); } });
matchMedia('(min-width: 900px)').addEventListener('change', () => setMenu(false));

// ─── EXHIBIT 1 ──────────────────────────────────────────────────
// One state (the stock price, the months left, the angle, the 2,000 futures) and one function that shows it.
// The picture, the sliders, the prices and the sentence under them are all written from that state.
const exhibit = (() => {
    const stage = $('stage'), canvas = $('block'), marks = $('marks'), head = document.querySelector('.option-head');
    const stock = $('stock'), months = $('months'), turn = $('turn');
    const TURN = [-44, -8];
    const state = { S: 100, months: 12, yaw: -36, seed: 0, until: 0, sim: null };
    let future = null, block = null, pace = 'full', view = [0, 0, 900, 715], size = [0, 0, 1], scale = 1, small = false;
    let visible = false, dirty = true, frame = 0, clock = 0, slide = null;

    // ── marks on the picture: axis numbers, the chosen point and its price ──
    const mark = (cls, html = '') => { const e = document.createElement('span'); e.className = cls; e.innerHTML = html; marks.append(e); return e; };
    const axis = [];
    for (let s = LOW; s <= HIGH; s += 10) axis.push([mark('tick', s), () => floorAt(s, -0.045), -50, 0]);
    for (const m of [0, 6, 12]) axis.push([mark('tick', m), () => floorAt(LOW - 2.2, m / 12), -100, -30]);
    for (let v = 0; v <= 40; v += 10) axis.push([mark('tick', v), () => { const p = at(HIGH, 0); return [p[0] + 0.06, p[1], p[2] * v / 40]; }, 0, -50]);
    const names = axis.length;
    axis.push(
        [mark('name', 'Stock price'), () => floorAt(110, small ? -0.27 : -0.16), -8, 0],
        [mark('name', 'Months<em> to expiry</em>'), () => floorAt(LOW - 8, 0.44), -100, -20],
        [mark('name', 'Option price'), () => { const p = at(HIGH, 0); return [p[0] + 0.06, p[1], p[2] + (small ? 0.28 : 0.1)]; }, 0, -100]);
    const stem = mark('stem'), dot = mark('dot'), tag = mark('tag'), ring = mark('ring'), peek = mark('tag peek');
    ring.hidden = peek.hidden = true;
    const put = (e, x, y, ax = 0, ay = 0) => { e.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(${ax}%, ${ay}%)`; };
    const toStage = (cam, p) => { const q = project(cam, p); return [(q[0] - view[0]) * scale, (q[1] - view[1]) * scale]; };

    const term = m => m === 12 ? 'one-year call' : `${m}-month call`;
    let tagSize = [0, 0], tagText = '', words = [], widths = [], keyTop = 0;
    function placeMarks(cam, S, T) {
        axis.forEach(([e, p, ax, ay], i) => {
            let [x, y] = toStage(cam, p());
            if (i >= names) x = Math.max(4 - ax / 100 * widths[i - names], Math.min(size[0] - 4 - (1 + ax / 100) * widths[i - names], x));   // the names stay inside a narrow screen
            if (i === names + 1) y = Math.min(y, keyTop - 18);   // clear of the key in the corner below it
            if (small && i === axis.length - 1) {   // and this one stays above the edge it would otherwise cross
                const a = toStage(cam, at(HIGH, 0)), b = toStage(cam, at(HIGH, 1)), k = (x - a[0]) / (b[0] - a[0]);
                if (k > 0 && k < 1) y = Math.min(y, a[1] + (b[1] - a[1]) * k - 2);
            }
            put(e, x, y, ax, ay);
        });

        const text = `<b>${call(state.S, state.months / 12).price.toFixed(2)}</b><span>${term(state.months)}, struck at 100</span>`.replace(', ', ',<br> ');
        if (text !== tagText) { tag.innerHTML = tagText = text; tagSize = [tag.offsetWidth, tag.offsetHeight]; }
        const [x, y] = toStage(cam, at(S, T)), [w, h] = tagSize;

        // The price stands on a stem above the outline of the block, on whichever side of the stem it sits lower.
        const rim = [];
        for (let i = 0; i <= 20; i++) rim.push(toStage(cam, at(LOW, i / 20)));
        for (let i = 1; i <= 40; i++) rim.push(toStage(cam, at(LOW + (HIGH - LOW) * i / 40, 1)));
        for (let i = 1; i <= 20; i++) rim.push(toStage(cam, at(HIGH, 1 - i / 20)));
        const o = [x - 9 - w, x + 9, Math.max(3, Math.min(size[0] - w - 3, x - w / 2))].map((left, i) => {   // left of the stem, right of it, or on top of it
            const right = left + w, a = Math.min(left, x) - 6, b = Math.max(right, x) + 6;
            const bottom = rim.reduce((top, p) => p[0] > a && p[0] < b ? Math.min(top, p[1]) : top, y) - 14;
            const out = Math.max(0, -left) + Math.max(0, right - size[0]);
            // how far the label or its stem runs into words, in pixels
            const over = words.reduce((sum, k) => sum + Math.max(0, Math.min(k.bottom, bottom) - Math.max(k.top, bottom - h)) * (left < k.right && right > k.left)
                + Math.max(0, Math.min(k.bottom, y) - Math.max(k.top, bottom - h)) * (x > k.left && x < k.right), 0);
            return { left, bottom, atLeft: !i, from: i < 2 ? bottom - h + 4 : bottom + 2, cost: out * 50 + over * 100 + y - bottom + (i > 1) * 40 };
        }).sort((p, q) => p.cost - q.cost)[0];
        tag.classList.toggle('at-left', o.atLeft);
        put(tag, o.left, o.bottom - h);
        put(dot, x, y);
        const edge = rim.reduce((m, p, i) => {
            const q = rim[i - 1];
            return q && (q[0] - x) * (p[0] - x) <= 0 && q[0] !== p[0] ? Math.min(m, q[1] + (p[1] - q[1]) * (x - q[0]) / (p[0] - q[0])) : m;
        }, y);
        stem.style.setProperty('--cut', Math.max(0, edge - o.from).toFixed(1) + 'px');   // where the stem meets the block it turns to ink
        stem.style.height = Math.max(0, y - o.from).toFixed(1) + 'px'; put(stem, x - 0.5, o.from);
    }

    // ── drawing: only when something changed, and only while it can be seen ──
    function draw() {
        frame = 0; dirty = false;
        const now = performance.now();
        let { S } = state, T = state.months / 12;
        if (slide) {   // the point travels to where it was sent
            const k = Math.min(1, (now - slide.start) / 180), e = 1 - (1 - k) ** 4;
            S = slide.S + (S - slide.S) * e; T = slide.T + (T - slide.T) * e;
            dirty = true;
            if (k === 1) { slide = null; clock = now; }
        } else if (state.until < 1) {
            const k = Math.min(1, (now - clock) / 900);
            state.until = 1 - (1 - k) ** 2.4;
            if (k < 1) dirty = true; else { state.until = 1; report(); }
        }
        const cam = camera(state.yaw);
        if (block) block.draw({ cam, view, dark: isDark(), until: slide ? 0 : state.until, px: size[2], thin: small });
        else drawFlat(cam);
        placeMarks(cam, S, T);
        if (dirty) ask();
    }
    function ask() { dirty = true; if (!frame && visible && !document.hidden && size[0]) frame = requestAnimationFrame(draw); }

    // without WebGL the drawing in the page is kept true to the sliders instead
    function drawFlat(cam) {
        const svg = stage.querySelector('.fallback'), set = (n, d) => svg.querySelector(n).setAttribute('d', d);
        svg.setAttribute('viewBox', view.map(v => v.toFixed(1)).join(' '));
        const outline = b => [...b.map(r => r[0]), ...b[b.length - 1], ...b.map(r => r[r.length - 1]).reverse()];
        [0.9, 0.5].forEach((share, i) => set(i ? '.fb-half' : '.fb-most', trace(cam, outline(bandOnSurface(state.sim, share))) + 'Z'));
        set('.fb-paths', state.sim.paths.map(p => trace(cam, pathOnSurface(state.sim, p))).join(''));
    }

    // ── the numbers ──
    const say = (() => { let t = 0; return s => { clearTimeout(t); t = setTimeout(() => { $('verdictLive').textContent = s; }, 500); }; })();
    function report() {
        const { sim } = state, n = sim.paid;
        $('mc').innerHTML = `${sim.mean.toFixed(2)} <small>± ${(1.96 * sim.se).toFixed(2)}</small>`;
        // With only a handful of payoffs the standard error is itself a poor guess, so no verdict is given.
        const verdict = n === 0 ? 'None of the 2,000 paths ends above the strike, so there is nothing to check here.'
            : n < 50 ? `Only ${n} of the 2,000 paths ${n === 1 ? 'ends' : 'end'} above the strike, too few for a fair check.`
            : (sim.gap <= 1.96 ? "The exact price falls inside the simulation's 95% interval." : 'Outside the 95% interval this time. That should happen about 1 run in 20.')
                + ` ${sim.gap.toFixed(1)} standard errors apart. mcquant allows four.`;
        $('verdict').textContent = verdict;
        say(verdict);
    }
    function showInputs() {
        const price = state.sim.exact.toFixed(2);
        stock.value = state.S; months.value = state.months;
        $('stockOut').textContent = state.S; $('monthsOut').textContent = state.months; $('bs').textContent = price;
        $('termText').textContent = `${state.months === 8 || state.months === 11 ? 'an' : 'a'} ${term(state.months).slice(0, -5)}`;
        stock.style.setProperty('--fill', (state.S - LOW) / (HIGH - LOW) * 100 + '%');
        months.style.setProperty('--fill', (state.months - 1) / 11 * 100 + '%');
        stock.setAttribute('aria-valuetext', `${state.S}, exact price ${price}`);
        months.setAttribute('aria-valuetext', `${state.months} ${state.months === 1 ? 'month' : 'months'}, exact price ${price}`);
    }
    function price() {
        state.sim = simulate(state.S, state.months, future);
        if (block) block.setPaths(state.sim.paths.map(p => pathOnSurface(state.sim, p)), [0.9, 0.5].map(b => bandOnSurface(state.sim, b)));
        showInputs();
    }
    // fresh random numbers; the paths draw themselves and the figure appears when they land
    function rerun() {
        state.seed = Math.floor(Math.random() * 4294967296);
        $('exhibit-1').dataset.seed = state.seed;
        future = futures(state.seed);
        price();
        if (still.matches || pace !== 'full' || !visible) { slide = null; state.until = 1; report(); }
        else { state.until = 0; clock = performance.now(); $('mc').textContent = '…'; $('verdict').textContent = 'Simulating…'; }
        ask();
    }
    // a slider moved: the same random numbers from a new start, so everything follows at once
    function move() {
        state.S = +stock.value; state.months = +months.value;
        slide = null; state.until = 1;
        price(); report(); ask();
    }
    stock.addEventListener('input', move);
    months.addEventListener('input', move);
    turn.addEventListener('input', () => { state.yaw = +turn.value; ask(); });
    $('rerun').addEventListener('click', rerun);

    // ── pointing, choosing and turning ──
    let drag = null, turned = false, settle = 0;
    const wide = matchMedia('(min-width: 640px)');
    const spot = e => {
        const r = stage.getBoundingClientRect(), p = pick(camera(state.yaw), (e.clientX - r.left) / scale + view[0], (e.clientY - r.top) / scale + view[1]);
        return p && { S: Math.round(p.S), months: Math.max(1, Math.round(p.T * 12)) };
    };
    const hidePeek = () => { ring.hidden = peek.hidden = true; };
    function showPeek(e) {
        const s = spot(e);
        if (!s) return hidePeek();
        const [x, y] = toStage(camera(state.yaw), at(s.S, s.months / 12));
        peek.innerHTML = `<b>${call(s.S, s.months / 12).price.toFixed(2)}</b><span>at ${s.S}, ${s.months} ${s.months === 1 ? 'month' : 'months'}</span>`;
        ring.hidden = peek.hidden = false;
        put(ring, x, y); put(peek, Math.min(size[0] - peek.offsetWidth, x + 14), y - 14, 0, -100);
    }
    stage.addEventListener('pointerdown', e => {
        turned = false;
        if (e.button || drag || !wide.matches || pace === 'still') return;
        cancelAnimationFrame(settle);
        drag = { id: e.pointerId, x: e.clientX, y: e.clientY, yaw: state.yaw };
    });
    stage.addEventListener('pointermove', e => {
        if (drag && e.pointerId === drag.id) {
            const dx = e.clientX - drag.x;
            if (!turned && Math.abs(dx) > 5 && Math.abs(dx) > Math.abs(e.clientY - drag.y)) {
                turned = true; drag.x = e.clientX; hidePeek();
                stage.setPointerCapture(e.pointerId); stage.classList.add('is-turning');
            } else if (turned) {
                const want = drag.yaw - dx / 5, held = Math.min(TURN[1], Math.max(TURN[0], want));
                state.yaw = held + Math.max(-4, Math.min(4, (want - held) * 0.2));   // it gives a little at the ends
                turn.value = held; ask();
            }
        }
        if (!turned && e.pointerType === 'mouse') showPeek(e);
    });
    const release = () => {
        drag = null; stage.classList.remove('is-turning');
        const from = state.yaw, to = turned ? +turn.value : from, start = performance.now();
        if (from !== to) (function back() { const k = Math.min(1, (performance.now() - start) / 180); state.yaw = from + (to - from) * (1 - (1 - k) ** 4); ask(); if (k < 1) settle = requestAnimationFrame(back); })();
    };
    stage.addEventListener('pointerup', release);
    stage.addEventListener('pointercancel', release);
    stage.addEventListener('pointerleave', hidePeek);
    stage.addEventListener('click', e => {
        const s = !turned && spot(e);
        if (!s) return;
        const from = { S: state.S, T: state.months / 12, start: performance.now() };
        state.S = s.S; state.months = s.months;
        hidePeek(); rerun();
        if (state.until < 1) slide = from;
    });

    // ── size ──
    function layout() {
        const w = stage.clientWidth, h = stage.clientHeight;
        small = innerWidth < 768;
        if (!w) return;
        const dpr = pace === 'full' ? Math.min(devicePixelRatio || 1, small ? 1.5 : 2) : 1;
        const need = small ? [-6, -132, 936, 858] : [-34, 6, 990, 724];   // what must be seen: the block at every angle, its numbers and its shadow
        scale = Math.min(w / need[2], h / need[3]);
        view = [need[0] - (w / scale - need[2]) * (small ? 0.5 : 0.8), need[1] - (h / scale - need[3]) * 0.5, w / scale, h / scale];
        size = [w, h, dpr];
        canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
        const a = stage.getBoundingClientRect();   // the title and key that the price must keep clear of
        words = [document.querySelector('.front h1'), ...head.children].map(e => { const k = e.getBoundingClientRect(); return { left: k.left - a.left - 10, right: k.right - a.left + 10, top: k.top - a.top - 6, bottom: k.bottom - a.top + 6 }; });
        marks.classList.toggle('is-small', small);
        keyTop = document.querySelector('.key').getBoundingClientRect().top - a.top;
        widths = axis.slice(names).map(k => k[0].offsetWidth);
        tagText = '';
        if (visible && block) { cancelAnimationFrame(frame); draw(); } else ask();   // in the same frame, so a resize never shows a blank
    }

    // ── start ──
    function begin() {
        try { block = createBlock(canvas); } catch (e) { block = null; }
        if (!block) return;
        price();
        const once = () => { const t = performance.now(); block.draw({ cam: camera(state.yaw), view, dark: isDark(), until: 0, px: size[2] }); block.finish(); return performance.now() - t; };
        once();
        const ms = once();
        pace = ms > 150 ? 'still' : ms > 40 ? 'plain' : 'full';   // a slow machine gets one pixel per pixel and no intro; a very slow one gets still pictures
        stage.classList.add('has-gl'); stage.dataset.pace = pace;
        if (pace !== 'full') layout();
    }
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); block = null; stage.classList.remove('has-gl'); state.until = 1; report(); ask(); });
    canvas.addEventListener('webglcontextrestored', () => { begin(); ask(); });

    future = futures(1);
    state.sim = simulate(state.S, state.months, future);
    layout();
    begin();
    new ResizeObserver(layout).observe(stage);
    if (document.fonts) document.fonts.ready.then(layout);
    document.addEventListener('visibilitychange', ask);
    let seen = false;
    new IntersectionObserver(([e]) => {
        visible = e.isIntersecting;
        if (visible && !seen) { seen = true; rerun(); }
        if (!visible) { cancelAnimationFrame(frame); frame = 0; if (state.until < 1 || slide) { slide = null; state.until = 1; report(); } }
        else ask();
    }, { rootMargin: '-1px' }).observe(stage);

    return { redraw: ask };
})();
