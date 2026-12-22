// ═══════════════════════════════════════════════════════════════
// Terrain — the contour map behind the page, as a real surface.
// It opens as a flat map, lifts into relief in the hero, and lies flat
// again as you scroll, so it stays quiet behind the reading sections.
// Plain WebGL2, no library. It only draws when something changes.
// Without WebGL2 the flat SVG contours in script.js stay in place.
// ═══════════════════════════════════════════════════════════════

(function terrain() {
    const canvas = document.getElementById('terrain');
    if (!canvas) return;
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: true, powerPreference: 'low-power' });
    if (!gl) return;

    const rootEl = document.documentElement;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

    // Each page can ask for its own camera: <canvas data-tilt="56" data-relief="0.5">
    const TILT = parseFloat(canvas.dataset.tilt || '50') * Math.PI / 180;
    const RELIEF = parseFloat(canvas.dataset.relief || '0.46');
    const SCENE = canvas.dataset.scene || 'margins';
    const DROP = parseFloat(canvas.dataset.drop || '0');         // slide the view down so a summit clears the header
    const QUIET = parseFloat(canvas.dataset.quiet || '0.42');   // how far it fades behind reading text
    const OUTRO = 'outro' in canvas.dataset;                    // rise again at the end of the page
    // Labels pinned to the ground: <a data-spot="0.4,0.5"> (x as a share of the half width, y)
    const spots = [...document.querySelectorAll('[data-spot]')].map(el => {
        const [x, y] = el.dataset.spot.split(',').map(Number);
        return { el, x, y, h: 0 };
    });
    const FOV = 34 * Math.PI / 180;
    const DIST = 1 / Math.tan(FOV / 2);   // at this distance the flat map fills the window exactly
    const LEVELS = 17;

    // ─── height field ───────────────────────────────────────────
    // Value noise on a seeded lattice: the same hills on every visit.
    const perm = new Uint8Array(512);
    (function seed() {
        let s = 11;
        const rnd = () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
        const p = Array.from({ length: 256 }, (_, i) => i);
        for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
        for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
    })();
    const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
    function noise(x, y) {
        const xi = Math.floor(x), yi = Math.floor(y), u = fade(x - xi), v = fade(y - yi);
        const at = (i, j) => perm[perm[(xi + i) & 255] + ((yi + j) & 255)] / 127.5 - 1;
        const a = at(0, 0) + (at(1, 0) - at(0, 0)) * u, b = at(0, 1) + (at(1, 1) - at(0, 1)) * u;
        return a + (b - a) * v;
    }
    const bump = (x, y, cx, cy, r) => { const dx = x - cx, dy = y - cy; return Math.exp(-(dx * dx + dy * dy) / (r * r)); };

    function heightAt(x, y, a) {
        // bend the plane a little so the rings are not circles
        const wx = x + 0.20 * noise(x * 1.1 + 7, y * 1.1), wy = y + 0.20 * noise(x * 1.1, y * 1.1 + 19);
        let h;
        if (SCENE === 'peak') {
            // one massif to the right, foothills in front, calm ground on the left for the text
            const cx = a * 0.46;
            h = 0.98 * bump(wx, wy, cx, 0.52, 0.62)
              + 0.44 * bump(wx, wy, cx + 0.62, 0.16, 0.44)
              + 0.36 * bump(wx, wy, cx - 0.52, 0.98, 0.50)
              + 0.26 * bump(wx, wy, a * 0.08, -0.98, 0.46)
              + 0.30 * bump(wx, wy, -a * 0.98, -0.92, 0.52);
        } else {
            // the three hills the flat map has always had
            h = 0.92 * bump(wx, wy, a * 0.74, 0.74, 0.72)
              + 0.74 * bump(wx, wy, -a * 0.82, -0.78, 0.66)
              + 0.42 * bump(wx, wy, a * 0.06, -1.24, 0.58)
              + 0.30 * bump(wx, wy, -a * 0.30, 1.70, 0.70);
        }
        return h + 0.055 * noise(x * 2.1, y * 2.1) + 0.022 * noise(x * 4.7 + 3, y * 4.7) + 0.05;
    }

    // ─── GL program ─────────────────────────────────────────────
    const VS = `#version 300 es
    layout(location=0) in vec4 p;           // x, y, height, slope towards the light
    uniform float uAspect, uTilt, uYaw, uRelief, uDist, uDrop;
    out float vH; out float vS; out vec2 vP; out float vDepth;
    void main() {
        float cy = cos(uYaw), sy = sin(uYaw), ct = cos(uTilt), st = sin(uTilt);
        vec3 q = vec3(p.x * cy - p.y * sy, p.x * sy + p.y * cy, p.z * uRelief);
        vec3 v = vec3(q.x, q.y * ct + q.z * st, -q.y * st + q.z * ct - uDist);
        float n = 0.1, f = 14.0;
        gl_Position = vec4(v.x * uDist / uAspect, v.y * uDist + uDrop * v.z, (v.z * (f + n) + 2.0 * f * n) / (n - f), -v.z);
        vH = p.z; vS = p.w; vP = p.xy; vDepth = -v.z;
    }`;
    const FS = `#version 300 es
    precision highp float;
    in float vH; in float vS; in vec2 vP; in float vDepth;
    uniform vec3 uBg, uLow, uMid, uHigh, uShade;
    uniform vec2 uAlpha;                    // minor line, index line
    uniform float uLevels, uPx, uShadeAmt, uDist, uTilt;
    out vec4 outColor;
    float ring(float L, float w) {
        float d = max(fwidth(L), 1e-4);
        float line = 1.0 - smoothstep(w - 0.5, w + 0.5, abs(fract(L) - 0.5) / d);
        return line * (1.0 - smoothstep(0.45, 0.95, d));   // let lines dissolve before they clot
    }
    void main() {
        float L = vH * uLevels;
        float u = clamp(vH, 0.0, 1.0);
        vec3 ink = u < 0.45 ? mix(uLow, uMid, u / 0.45) : mix(uMid, uHigh, (u - 0.45) / 0.55);
        float minor = ring(L, 0.55 * uPx) * uAlpha.x;
        float index = ring((L + 1.5) / 4.0, 0.80 * uPx) * uAlpha.y;
        float shade = clamp(vS, -1.0, 1.0) * uShadeAmt;
        vec3 ground = mix(uBg, uShade, max(shade, 0.0));
        ground = mix(ground, mix(uBg, uHigh, 0.10), max(-shade, 0.0));
        // distance: far ground sinks back into the page
        float far = 1.0 - smoothstep(uDist + 0.5, uDist + 2.6, vDepth);
        outColor = vec4(mix(uBg, mix(ground, ink, max(minor, index)), far), 1.0);
    }`;
    function shader(type, src) {
        const s = gl.createShader(type);
        gl.shaderSource(s, src); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        return s;
    }

    let U = {}, count = 0;
    let vbo, ibo;
    function setup() {
        const prog = gl.createProgram();
        gl.attachShader(prog, shader(gl.VERTEX_SHADER, VS));
        gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FS));
        gl.linkProgram(prog);
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
        gl.useProgram(prog);
        ['uAspect', 'uTilt', 'uYaw', 'uRelief', 'uDist', 'uDrop', 'uBg', 'uLow', 'uMid', 'uHigh', 'uShade', 'uAlpha', 'uLevels', 'uPx', 'uShadeAmt']
            .forEach(n => { U[n] = gl.getUniformLocation(prog, n); });
        vbo = gl.createBuffer(); ibo = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
        gl.enable(gl.DEPTH_TEST);
    }

    function buildMesh(aspect) {
        const small = window.innerWidth < 760;
        const nx = small ? 150 : 280, ny = small ? 210 : 230;
        const x0 = -aspect * 2.3 - 0.4, x1 = -x0, y0 = -1.9, y1 = 3.6;
        const dx = (x1 - x0) / (nx - 1), dy = (y1 - y0) / (ny - 1);
        const h = new Float32Array(nx * ny);
        for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) h[j * nx + i] = heightAt(x0 + i * dx, y0 + j * dy, aspect);
        const v = new Float32Array(nx * ny * 4);
        for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
            const k = j * nx + i;
            const gx = (h[j * nx + Math.min(nx - 1, i + 1)] - h[j * nx + Math.max(0, i - 1)]) / (2 * dx);
            const gy = (h[Math.min(ny - 1, j + 1) * nx + i] - h[Math.max(0, j - 1) * nx + i]) / (2 * dy);
            v.set([x0 + i * dx, y0 + j * dy, h[k], -(gx * 0.75 - gy * 0.55) * 0.8], k * 4);   // light from the north-west, as on printed maps
        }
        const idx = new Uint32Array((nx - 1) * (ny - 1) * 6);
        let n = 0;
        for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
            const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
            idx[n++] = a; idx[n++] = b; idx[n++] = c; idx[n++] = b; idx[n++] = d; idx[n++] = c;
        }
        gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
        count = idx.length;
        spots.forEach(p => { p.h = heightAt(p.x * aspect, p.y, aspect); });
    }

    // ─── colours come from the stylesheet, so every theme just works ───
    function rgb(name) {
        const v = getComputedStyle(rootEl).getPropertyValue(name).trim();
        const m = /^#([0-9a-f]{6})$/i.exec(v);
        const n = m ? parseInt(m[1], 16) : 0x888888;
        return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
    }
    function readTheme() {
        const css = getComputedStyle(rootEl), num = n => parseFloat(css.getPropertyValue(n)) || 0;
        const bg = rgb('--bg');
        gl.clearColor(bg[0], bg[1], bg[2], 1);
        gl.uniform3fv(U.uBg, bg);
        gl.uniform3fv(U.uLow, rgb('--contour-low'));
        gl.uniform3fv(U.uMid, rgb('--contour-mid'));
        gl.uniform3fv(U.uHigh, rgb('--contour-high'));
        gl.uniform3fv(U.uShade, rgb('--contour-shade'));
        ink = [num('--contour-minor'), num('--contour-index'), num('--contour-relief')];
    }

    // ─── state ──────────────────────────────────────────────────
    let W = 0, H = 0, aspect = 1, builtFor = 0;
    let lift = reduced.matches ? 1 : 0;      // 0 flat map, 1 full relief (the opening move)
    let px = 0, py = 0, tx = 0, ty = 0;      // pointer: current and target
    let raf = 0, start = 0;
    let ink = [0, 0, 0];                     // minor line, index line, hill shading
    const OPEN = 1700;
    const easeInOut = t => t < 0.5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2;
    const smooth = t => t * t * (3 - 2 * t);

    function resize() {
        const w = window.innerWidth;
        // phones resize the window as the address bar hides; the layer itself does not change
        const h = canvas.clientHeight || window.innerHeight;
        if (w === W && Math.abs(h - H) < 2) return;
        W = w; H = h; aspect = W / H;
        const dpr = Math.min(window.devicePixelRatio || 1, W < 760 ? 2 : 1.75);
        canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.uniform1f(U.uAspect, aspect);
        gl.uniform1f(U.uPx, dpr);
        if (Math.abs(aspect - builtFor) > 0.01) { buildMesh(aspect); builtFor = aspect; }
    }

    function draw() {
        const y = window.scrollY;
        let s = smooth(Math.min(1, Math.max(0, y / (H * 0.95))));
        if (OUTRO) s = Math.min(s, smooth(Math.min(1, Math.max(0, (pageEnd - y) / (H * 0.8)))));
        const k = lift * (reduced.matches ? 1 : 1 - s);
        const quiet = 1 - QUIET * s;         // fainter once it sits behind reading text
        gl.uniform2f(U.uAlpha, ink[0] * quiet, ink[1] * quiet);
        gl.uniform1f(U.uShadeAmt, ink[2] * (1 - 0.65 * s));
        const tilt = TILT * k + py * 0.045 * k, yaw = px * 0.07 * k;
        gl.uniform1f(U.uTilt, tilt);
        gl.uniform1f(U.uDrop, DROP * k);
        gl.uniform1f(U.uYaw, yaw);
        placeSpots(tilt, yaw, RELIEF * k, DROP * k, k * (1 - Math.min(1, y / (H * 0.3))));
        gl.uniform1f(U.uRelief, RELIEF * k);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
    }

    // the same projection as the vertex shader, for the labels
    function placeSpots(tilt, yaw, relief, drop, show) {
        const cy = Math.cos(yaw), sy = Math.sin(yaw), ct = Math.cos(tilt), st = Math.sin(tilt);
        const alpha = Math.max(0, Math.min(1, (show - 0.72) / 0.28));
        spots.forEach(p => {
            const x = p.x * aspect, qx = x * cy - p.y * sy, qy = x * sy + p.y * cy, qz = p.h * relief;
            const w = -(-qy * st + qz * ct - DIST);
            const sx = (qx * DIST / aspect / w * 0.5 + 0.5) * W, sY = (0.5 - ((qy * ct + qz * st) * DIST / w - drop) * 0.5) * H;
            p.el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sY.toFixed(1)}px, 0)`;
            p.el.style.opacity = alpha.toFixed(3);
            p.el.style.visibility = alpha > 0.02 ? 'visible' : 'hidden';
        });
    }

    let pageEnd = Infinity;
    const measure = () => { pageEnd = document.documentElement.scrollHeight - window.innerHeight; };

    function frame(now) {
        raf = 0;
        let busy = false;
        if (lift < 1) {
            if (!start) start = now;
            const t = Math.min(1, (now - start) / OPEN);
            lift = easeInOut(t);
            if (t >= 1) lift = 1; else busy = true;
        }
        px += (tx - px) * 0.07; py += (ty - py) * 0.07;
        if (Math.abs(tx - px) > 0.002 || Math.abs(ty - py) > 0.002) busy = true;
        draw();
        if (busy) request();
    }
    function request() { if (!raf) raf = requestAnimationFrame(frame); }

    try { setup(); } catch (err) { console.warn('Terrain off:', err.message); return; }
    gl.uniform1f(U.uDist, DIST);
    gl.uniform1f(U.uLevels, LEVELS);
    measure(); resize(); readTheme(); draw();
    rootEl.classList.add('has-terrain');     // hides the flat SVG version
    if (lift < 1) setTimeout(request, 260);  // let the page settle first

    window.addEventListener('resize', () => { measure(); resize(); request(); });
    if ('ResizeObserver' in window) new ResizeObserver(() => { measure(); if (OUTRO) request(); }).observe(document.body);
    let wasPast = false;
    window.addEventListener('scroll', () => {
        const past = window.scrollY > H && (!OUTRO || window.scrollY < pageEnd - H);   // flat: nothing to draw
        if (past && wasPast) return;
        wasPast = past;
        request();
    }, { passive: true });
    if (finePointer) window.addEventListener('pointermove', e => {
        if (reduced.matches || (window.scrollY > H && (!OUTRO || window.scrollY < pageEnd - H))) return;
        tx = (e.clientX / W) * 2 - 1; ty = (e.clientY / H) * 2 - 1;
        request();
    }, { passive: true });
    // draw straight away on a theme change, so the switch animation captures the new colours
    new MutationObserver(() => { readTheme(); draw(); }).observe(rootEl, { attributes: true, attributeFilter: ['class', 'data-theme'] });
    reduced.addEventListener('change', () => { lift = 1; tx = ty = 0; request(); });
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); rootEl.classList.remove('has-terrain'); });
    canvas.addEventListener('webglcontextrestored', () => {
        W = H = builtFor = 0; setup();
        gl.uniform1f(U.uDist, DIST); gl.uniform1f(U.uLevels, LEVELS);
        resize(); readTheme(); draw(); rootEl.classList.add('has-terrain');
    });
})();
