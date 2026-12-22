/* Exhibit 1: the option model, and the plaster block that shows it.
   The first half is plain arithmetic with no page in it, so it also runs in Node, where it is tested.
   The second half draws the block with WebGL2. No libraries. */

// ─── THE MODEL ──────────────────────────────────────────────────
// A European call: strike 100, rate 5%, volatility 20%, the same inputs as the live check on the main site.
export const STRIKE = 100, RATE = 0.05, VOL = 0.2, PATHS = 2000, DRAWN = 5, WEEKS = 52;

// Standard normal distribution function, Hart's rational approximation (as in West, 2005), good to about 1e-15.
export function normCdf(x) {
    const a = Math.abs(x), e = Math.exp(-a * a / 2);
    let p = 0;
    if (a < 7.07106781186547) {
        const n = (((((0.0352624965998911 * a + 0.700383064443688) * a + 6.37396220353165) * a + 33.912866078383) * a + 112.079291497871) * a + 221.213596169931) * a + 220.206867912376;
        const d = ((((((0.0883883476483184 * a + 1.75566716318264) * a + 16.064177579207) * a + 86.7807322029461) * a + 296.564248779674) * a + 637.333633378831) * a + 793.826512519948) * a + 440.413735824752;
        p = e * n / d;
    } else if (a < 37) {
        p = e / (a + 1 / (a + 2 / (a + 3 / (a + 4 / (a + 0.65))))) / 2.506628274631;
    }
    return x > 0 ? 1 - p : p;
}

// Black–Scholes price of the call, T in years, with its slopes in the stock price and in time.
export function call(S, T) {
    if (T <= 0) return { price: Math.max(S - STRIKE, 0), delta: S > STRIKE ? 1 : 0, decay: S > STRIKE ? RATE * STRIKE : 0 };
    const v = VOL * Math.sqrt(T), d1 = (Math.log(S / STRIKE) + (RATE + VOL * VOL / 2) * T) / v;
    const delta = normCdf(d1), bond = STRIKE * Math.exp(-RATE * T) * normCdf(d1 - v);
    const density = Math.exp(-d1 * d1 / 2) / 2.5066282746310002;
    return { price: S * delta - bond, delta, decay: S * density * VOL / (2 * Math.sqrt(T)) + RATE * bond };
}

// 2,000 rows of 52 standard normal draws, one row for each possible future. The draws are kept, so moving a
// slider prices the same 2,000 futures from a new start and the drawn paths follow the point.
// Five of the 2,000 are drawn: ranked by where they end, one from the middle of each fifth, so they show the spread.
export function futures(seed) {
    const z = new Float64Array(PATHS * WEEKS), ends = [];
    let a = seed >>> 0;
    const u = () => {   // mulberry32, on (0, 1)
        a = (a + 0x6D2B79F5) >>> 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return (((t ^ (t >>> 14)) >>> 0) + 0.5) / 4294967296;
    };
    for (let i = 0; i < z.length; i += 2) {   // Box–Muller
        const r = Math.sqrt(-2 * Math.log(u())), w = 2 * Math.PI * u();
        z[i] = r * Math.cos(w); z[i + 1] = r * Math.sin(w);
    }
    for (let i = 0; i < PATHS; i++) { let sum = 0; for (let j = 0; j < WEEKS; j++) sum += z[i * WEEKS + j]; ends.push([sum, i]); }
    ends.sort((p, q) => p[0] - q[0]);
    return { z, drawn: Array.from({ length: DRAWN }, (_, k) => ends[Math.floor((k + 0.5) / DRAWN * PATHS)][1]) };
}

// Prices the call by simulation: weekly steps, each the exact lognormal step, then the average discounted payoff.
export function simulate(S, months, { z, drawn }) {
    const T = months / 12, steps = Math.round(months * WEEKS / 12), dt = T / steps;
    const drift = (RATE - VOL * VOL / 2) * dt, vol = VOL * Math.sqrt(dt), disc = Math.exp(-RATE * T);
    const weeks = Array.from({ length: steps + 1 }, () => new Float32Array(PATHS).fill(S));
    let mean = 0, m2 = 0, paid = 0;
    for (let i = 0; i < PATHS; i++) {
        let x = 0;
        for (let j = 0; j < steps; j++) weeks[j + 1][i] = S * Math.exp(x += drift + vol * z[i * WEEKS + j]);
        const payoff = disc * Math.max(S * Math.exp(x) - STRIKE, 0), d = payoff - mean;
        if (payoff > 0) paid++;
        mean += d / (i + 1); m2 += d * (payoff - mean);
    }
    const se = Math.sqrt(m2 / (PATHS - 1) / PATHS), exact = call(S, T).price;
    return { S, T, steps, weeks, paid, mean, se, exact, gap: Math.abs(mean - exact) / se, paths: drawn.map(i => weeks.map(w => w[i])) };
}

// ─── WHERE THINGS ARE ───────────────────────────────────────────
// The block's own space: x is the stock price, y the time left (expiry at the front), z the option price.
export const LOW = 70, HIGH = 140, FLOOR = -0.16;
const HX = 1.5, HY = 1.05, UP = 1.35 / 50;
export const at = (S, T) => [((S - LOW) / (HIGH - LOW) * 2 - 1) * HX, (T * 2 - 1) * HY, call(S, T).price * UP];
export const floorAt = (S, T) => [at(S, 1)[0], (T * 2 - 1) * HY, FLOOR];

// The camera looks at a picture plane of 900 x 680. Every place on the page is worked out from that plane.
const PW = 900, PH = 680, FOCAL = 1 / 0.255, DIST = 6.4, AIM = [0.02, 0, 0.42], PITCH = 29 * Math.PI / 180;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export function camera(degrees) {
    const yaw = degrees * Math.PI / 180, cp = Math.cos(PITCH), sp = Math.sin(PITCH);
    const f = [-Math.sin(yaw) * cp, Math.cos(yaw) * cp, -sp], r = [Math.cos(yaw), Math.sin(yaw), 0];
    const u = [r[1] * f[2], -r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
    return { f, r, u, eye: AIM.map((v, i) => v - f[i] * DIST) };
}
export function project(cam, p) {
    const d = [p[0] - cam.eye[0], p[1] - cam.eye[1], p[2] - cam.eye[2]], w = dot(d, cam.f);
    return [PW / 2 + dot(d, cam.r) / w * FOCAL * PH / 2, PH / 2 - dot(d, cam.u) / w * FOCAL * PH / 2];
}
// The point of the surface under a point of the picture, or null when there is none.
export function pick(cam, X, Y) {
    const a = (X - PW / 2) / (FOCAL * PH / 2), b = (PH / 2 - Y) / (FOCAL * PH / 2);
    const d = [0, 1, 2].map(i => cam.f[i] + cam.r[i] * a + cam.u[i] * b);
    const here = t => {
        const x = cam.eye[0] + d[0] * t, y = cam.eye[1] + d[1] * t, S = (x / HX + 1) / 2 * (HIGH - LOW) + LOW, T = (y / HY + 1) / 2;
        return { S, T, on: Math.abs(x) <= HX && Math.abs(y) <= HY, gap: cam.eye[2] + d[2] * t - call(S, Math.max(T, 0)).price * UP };
    };
    const from = (1.3 - cam.eye[2]) / d[2], step = -1.32 / d[2] / 240;   // from above the highest point to just under z = 0, where the option is worth nothing
    const split = (lo, hi, test) => { for (let k = 0; k < 20; k++) { const m = (lo + hi) / 2; if (test(here(m))) lo = m; else hi = m; } return [lo, hi]; };
    let above = null;                                     // the last place on the ray that was over the block and clear of it
    for (let i = 0; i <= 240; i++) {
        let t = from + step * i, p = here(t);
        if (!p.on) {                                      // not over the block, or just gone past its edge
            if (above === null) continue;
            t = split(above, t, q => q.on)[0]; p = here(t);
            if (p.gap > 0) { above = null; continue; }
        }
        if (p.gap > 0) { above = t; continue; }
        if (above === null) {                             // it came over the edge within this step: find where
            above = split(t, t - step, q => q.on)[0];
            if (here(above).gap <= 0) return null;        // and in through a wall
        }
        return here(split(above, t, q => q.gap > 0)[1]);
    }
    return null;
}

// A simulated path as a line on the surface: the stock price then, the time left, the price of the option then.
// It stops where it leaves the block.
export function pathOnSurface(sim, path) {
    const line = [];
    for (let j = 0; j <= sim.steps; j++) {
        const T = sim.T * (1 - j / sim.steps), S = path[j];
        if (S < LOW || S > HIGH) {
            const edge = S < LOW ? LOW : HIGH, k = (edge - path[j - 1]) / (S - path[j - 1]);
            if (j) line.push([...at(edge, sim.T * (1 - (j - 1 + k) / sim.steps)), (j - 1 + k) / sim.steps]);
            break;
        }
        line.push([...at(S, T), j / sim.steps]);
    }
    return line;
}

// The band between two shares of the 2,000 paths, week by week, laid on the surface.
export function bandOnSurface(sim, share) {
    const n = Math.round((1 - share) / 2 * (PATHS - 1)), clip = S => Math.min(HIGH, Math.max(LOW, S));
    return sim.weeks.map((w, j) => {
        const v = w.slice().sort(), T = sim.T * (1 - j / sim.steps), s = j / sim.steps;
        const lo = clip(v[n]), hi = clip(v[PATHS - 1 - n]);
        return Array.from({ length: 33 }, (_, i) => [...at(lo + (hi - lo) * i / 32, T), s]);
    });
}

// The same points as an SVG path, for the drawing that stands in when there is no WebGL.
export const trace = (cam, points) => points.map((p, i) => (i ? 'L' : 'M') + project(cam, p).map(v => v.toFixed(1)).join(' ')).join('');

// ─── THE BLOCK ──────────────────────────────────────────────────
const LOOK = {
    light: { lo: '#FBFAF8', hi: '#E7E6E6', ink: '#1B1D26', path: '#7E1433', walls: ['#E4E2E1', '#BDBBBE', '#EDEBE9', '#CFCDCF'], shade: [0.66, 1.03], shadow: 0.26, tint: 0.1 },
    dark: { lo: '#CFCBC6', hi: '#EDE9E3', ink: '#23252E', path: '#A51C44', walls: ['#8F8B88', '#6B686A', '#B9B5B0', '#7A7779'], shade: [0.52, 0.98], shadow: 0.55, tint: 0.13 },
};
const rgb = s => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16) / 255);

const TOP_V = `layout(location=0) in vec3 a; layout(location=1) in vec3 n; layout(location=2) in vec3 q; uniform mat4 M; out vec3 N, Q;
void main() { N = n; Q = q; gl_Position = M * vec4(a, 1); }`;
const TOP_F = `in vec3 N, Q; out vec4 o; uniform vec3 lo, hi, ink; uniform vec2 shade; uniform float px;
float line(float v, float every, float w) { float d = fwidth(v) * px; return 1. - smoothstep((w - .6) * d, (w + .6) * d, abs(fract(v / every - .5) - .5) * every); }
void main() {
    float l = dot(normalize(N), normalize(vec3(-.55, -.35, .8))) * .5 + .5;
    vec3 c = mix(lo, hi, pow(clamp(Q.z / 55., 0., 1.), .8)) * mix(shade.x, shade.y, smoothstep(.5, .98, l));
    float k = max(line(Q.x, 10., .5) * .13, line(Q.y, .25, .5) * .13);
    if (Q.z > .6) k = max(k, max(line(Q.z, 5., .5) * .3, line(Q.z, 10., .8) * .62));
    o = vec4(mix(c, ink, k), 1);
}`;
const WALL_V = `layout(location=0) in vec3 a; layout(location=1) in float i; uniform mat4 M; uniform vec3 walls[4]; out vec3 C;
void main() { C = walls[int(i)]; gl_Position = M * vec4(a, 1); }`;
const WALL_F = `in vec3 C; out vec4 o; void main() { o = vec4(C, 1); }`;
const SHADOW_V = `layout(location=0) in vec2 a; uniform mat4 M; uniform vec4 box; out vec2 P, U;
void main() { P = mix(box.xy, box.zw, a); U = a; gl_Position = M * vec4(P, ${FLOOR}, 1); }`;
const SHADOW_F = `in vec2 P, U; out vec4 o; uniform sampler2D T; uniform float k; uniform vec2 size;
void main() {
    vec2 e = max(abs(P) - vec2(${HX}, ${HY}), 0.), c = min(gl_FragCoord.xy, size - gl_FragCoord.xy) / (size.x * .05);
    float s = max(texture(T, U).r, .55 * exp(-length(e) / .05));
    o = vec4(0, 0, 0, s * k * smoothstep(0., 1., c.x) * smoothstep(0., 1., c.y));
}`;
// A line is drawn piece by piece, each piece a thin capsule of constant width on screen, so sharp turns stay solid.
const LINE_V = `layout(location=0) in vec2 c; layout(location=1) in vec4 a; layout(location=2) in vec4 b; uniform mat4 M; uniform vec2 R; uniform float w; out vec3 V; out float S;
void main() {
    vec4 A = M * vec4(a.xyz, 1), B = M * vec4(b.xyz, 1);
    vec2 p = A.xy / A.w * R, q = B.xy / B.w * R, d = q - p; float l = length(d), h = w * .5 + 1.;
    d = l > 1e-4 ? d / l : vec2(1, 0);
    float x = c.x < .5 ? -h : l + h;
    V = vec3(x, c.y * h, l); S = mix(a.w, b.w, clamp(x / max(l, 1e-4), 0., 1.));
    gl_Position = vec4((p + d * x + vec2(-d.y, d.x) * c.y * h) / R, 0, 1);
}`;
const LINE_F = `in vec3 V; in float S; out vec4 o; uniform float w, until, alpha; uniform vec3 col;
void main() { if (S > until) discard; float k = clamp(w * .5 + .5 - length(vec2(V.x - clamp(V.x, 0., V.z), V.y)), 0., 1.) * alpha; o = vec4(col * k, k); }`;
// The band that holds most of the paths is a flat tint laid on the surface.
const BAND_V = `layout(location=0) in vec4 a; uniform mat4 M; out float S; void main() { S = a.w; gl_Position = M * vec4(a.xyz, 1); }`;
const BAND_F = `in float S; out vec4 o; uniform float until, alpha; uniform vec3 col; void main() { if (S > until) discard; o = vec4(col * alpha, alpha); }`;

export function createBlock(canvas) {
    const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true });
    if (!gl) return null;

    const shader = (type, src) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, '#version 300 es\nprecision highp float;\n' + src); gl.compileShader(s);
        return s;
    };
    const program = (v, f) => {
        const p = gl.createProgram(), at = {};
        gl.attachShader(p, shader(gl.VERTEX_SHADER, v)); gl.attachShader(p, shader(gl.FRAGMENT_SHADER, f)); gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'link');
        for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; at[n.replace('[0]', '')] = gl.getUniformLocation(p, n); }
        return { p, at };
    };
    // one vertex array per thing drawn; sizes are the widths of its attributes
    const mesh = (sizes) => {
        const m = { va: gl.createVertexArray(), vb: gl.createBuffer(), ib: gl.createBuffer(), n: 0 }, stride = sizes.reduce((a, b) => a + b) * 4;
        gl.bindVertexArray(m.va); gl.bindBuffer(gl.ARRAY_BUFFER, m.vb); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.ib);
        let off = 0;
        sizes.forEach((s, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, s, gl.FLOAT, false, stride, off); off += s * 4; });
        m.set = (v, idx, use = gl.STATIC_DRAW) => {
            gl.bindVertexArray(m.va); gl.bindBuffer(gl.ARRAY_BUFFER, m.vb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), use);
            gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), use); m.n = idx.length;
        };
        m.draw = () => { gl.bindVertexArray(m.va); gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_SHORT, 0); };
        return m;
    };
    // lines are lists of points [x, y, z, share of the way along]
    const pieces = () => {
        const va = gl.createVertexArray(), quad = gl.createBuffer(), vb = gl.createBuffer(); let n = 0;
        gl.bindVertexArray(va); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, -1, 1, -1, 0, 1, 1, 1]), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, vb);
        for (const i of [1, 2]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, (i - 1) * 16); gl.vertexAttribDivisor(i, 1); }
        return {
            set(lines) { const v = []; for (const l of lines) for (let i = 1; i < l.length; i++) v.push(...l[i - 1], ...l[i]); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.DYNAMIC_DRAW); n = v.length / 8; },
            draw() { gl.bindVertexArray(va); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n); },
        };
    };

    let top, walls, ground, edges, paths, ends, band, P;
    function build() {
        P = { top: program(TOP_V, TOP_F), wall: program(WALL_V, WALL_F), shadow: program(SHADOW_V, SHADOW_F), line: program(LINE_V, LINE_F), band: program(BAND_V, BAND_F) };

        // the top: a vertex every half unit of stock price, so the fold at the strike falls on one, and time
        // spaced as a square, so the fold at expiry stays crisp. The normals are the exact slopes.
        const N = 141, R = 81, v = [], idx = [];
        for (let j = 0; j < R; j++) for (let i = 0; i < N; i++) {
            const S = LOW + (HIGH - LOW) * i / (N - 1), T = (j / (R - 1)) ** 2, c = call(S, T);
            const nx = -c.delta * UP * (HIGH - LOW) / (2 * HX), ny = -c.decay * UP / (2 * HY), l = Math.hypot(nx, ny, 1);
            v.push(...at(S, T), nx / l, ny / l, 1 / l, S, T, c.price);
            if (i && j) { const n = j * N + i; idx.push(n - N - 1, n - N, n - 1, n - N, n, n - 1); }
        }
        top = mesh([3, 3, 3]); top.set(v, idx);

        const rim = [u => [LOW + (HIGH - LOW) * u, 0], u => [HIGH, u], u => [LOW, u], u => [LOW + (HIGH - LOW) * u, 1]];
        const wv = [], wi = [];
        rim.forEach((f, side) => {
            for (let i = 0; i <= 70; i++) {
                const [S, T] = f(i / 70), p = at(S, T), n = wv.length / 4;
                wv.push(...p, side, p[0], p[1], FLOOR, side);
                if (i) wi.push(n - 2, n - 1, n, n - 1, n + 1, n);
            }
        });
        walls = mesh([3, 1]); walls.set(wv, wi);
        edges = pieces(); edges.set(rim.map(f => Array.from({ length: 71 }, (_, i) => [...at(...f(i / 70)), 0])));
        ground = mesh([2]); ground.set([0, 0, 1, 0, 0, 1, 1, 1], [0, 1, 2, 1, 3, 2]);
        paths = pieces(); ends = pieces(); band = mesh([4]);

        // The shadow never changes, so it is worked out once: from each spot on the floor, walk toward the light.
        const W = 168, H = 114, tex = new Uint8Array(W * H), L = [-0.72, -0.18, 0.62], len = Math.hypot(...L), G = 96, top_ = new Float32Array(G * G);
        for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) top_[j * G + i] = at(LOW + (HIGH - LOW) * i / (G - 1), j / (G - 1))[2];
        const step = (w, x) => { const t = Math.min(1, Math.max(0, (x + w) / (2 * w))); return t * t * (3 - 2 * t); };
        for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
            const x = BOX[0] + (BOX[2] - BOX[0]) * (i + 0.5) / W, y = BOX[1] + (BOX[3] - BOX[1]) * (j + 0.5) / H;
            let s = 0;
            for (let k = 1; k <= 48 && s < 1; k++) {
                const t = k * 0.045, px = x + L[0] / len * t, py = y + L[1] / len * t, pz = FLOOR + L[2] / len * t, w = 0.02 + t * 0.1;
                const e = Math.min(HX - Math.abs(px), HY - Math.abs(py));
                if (e < -w) continue;
                const gi = Math.min(G - 1, Math.max(0, Math.round((px / HX + 1) / 2 * (G - 1)))), gj = Math.min(G - 1, Math.max(0, Math.round((py / HY + 1) / 2 * (G - 1))));
                s = Math.max(s, step(w, e) * step(w, top_[gj * G + gi] - pz));
            }
            tex[j * W + i] = s * 255;
        }
        gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, W, H, 0, gl.RED, gl.UNSIGNED_BYTE, tex);
        for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR);
        for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
    }
    build();

    return {
        finish() { gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); },
        setPaths(lines, bands) {
            paths.set(lines);
            ends.set(lines.map(l => l[l.length - 1]).filter(p => p[3] > 0.999).map(p => [p, p]));   // a dot where a path reaches expiry
            const v = [], idx = [];
            for (const b of bands) b.forEach((row, j) => row.forEach((q, i) => { const n = v.length / 4, w = row.length; v.push(...q); if (i && j) idx.push(n - w - 1, n - w, n - 1, n - w, n, n - 1); }));
            band.set(v, idx, gl.DYNAMIC_DRAW);
        },
        // view is the part of the picture plane the canvas shows, as [x, y, width, height]
        draw({ cam, view: [vx, vy, vw, vh], dark, until, px, thin }) {
            const look = LOOK[dark ? 'dark' : 'light'], W = canvas.width, H = canvas.height, { f, r, u, eye } = cam;
            const n = 1, z = 20, k = FOCAL * PH, sx = k / vw, sy = k / vh, ox = (PW - 2 * vx) / vw - 1, oy = 1 - (PH - 2 * vy) / vh;
            const row = [[r, sx, ox], [u, sy, oy]].map(([v, s, o]) => [0, 1, 2].map(i => v[i] * s + f[i] * o).concat(-dot(v, eye) * s - dot(f, eye) * o));
            row.push([0, 1, 2].map(i => f[i] * (z + n) / (z - n)).concat(-dot(f, eye) * (z + n) / (z - n) - 2 * z * n / (z - n)), [...f, -dot(f, eye)]);
            const M = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) M[j * 4 + i] = row[i][j];
            const use = q => { gl.useProgram(q.p); gl.uniformMatrix4fv(q.at.M, false, M); return q.at; };
            gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
            gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

            gl.disable(gl.DEPTH_TEST);
            let a = use(P.shadow); gl.uniform4f(a.box, ...BOX); gl.uniform1f(a.k, look.shadow); gl.uniform2f(a.size, W, H); ground.draw();
            gl.enable(gl.DEPTH_TEST);
            a = use(P.wall); gl.uniform3fv(a.walls, look.walls.flatMap(rgb)); walls.draw();
            a = use(P.top); gl.uniform3fv(a.lo, rgb(look.lo)); gl.uniform3fv(a.hi, rgb(look.hi)); gl.uniform3fv(a.ink, rgb(look.ink)); gl.uniform2f(a.shade, ...look.shade); gl.uniform1f(a.px, px); top.draw();

            // From every angle the block can be turned to, the whole top faces the reader, so nothing on it is ever
            // hidden and its lines need no depth test. That is what keeps them from flickering in and out of the surface.
            gl.disable(gl.DEPTH_TEST);
            if (until > 0) { a = use(P.band); gl.uniform3fv(a.col, rgb(look.path)); gl.uniform1f(a.alpha, look.tint); gl.uniform1f(a.until, until); band.draw(); }
            a = use(P.line); gl.uniform2f(a.R, W / 2, H / 2);
            const lines = (m, col, w, alpha, end) => { gl.uniform3fv(a.col, rgb(col)); gl.uniform1f(a.w, w * px); gl.uniform1f(a.alpha, alpha); gl.uniform1f(a.until, end); m.draw(); };
            lines(edges, look.ink, 1, 0.55, 2);
            if (until > 0) { lines(paths, look.path, thin ? 1.2 : 1.5, 1, until); lines(ends, look.path, thin ? 5 : 6, 1, until); }
        },
    };
}
const BOX = [-2, -1.6, 3.6, 2.2];   // the part of the floor a shadow can reach
