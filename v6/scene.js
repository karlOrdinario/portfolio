// Two ways to draw the same bench: in 3D with WebGL2, and as a flat plan in SVG for browsers without it.
// Both take the plain picture that bench.js describes. Nothing here decides anything.
import { SLOTS, PLATE, SOCKET, BALANCER, ALARM_LINE, plateZ } from './bench.js';

const LINE_Z = plateZ(ALARM_LINE - 1) + PLATE.h / 2; // the top of the fifth plate
const TRAY = { x: 0.72, w: 3.5, d: 0.74 };
const BASE = { w: 5.3, d: 2.75, h: 0.1 };

/* ── The flat plan ─────────────────────────────────────────────────────────────────────────────────── */

const px = x => 40 + (x + 2.3) * 140, py = (y, z) => 238 - (y / 0.86) * 122 - z * 165;
const n1 = v => +v.toFixed(1);
const bar = (cls, x, y, z, w, h, more = '') => `<rect class="${cls}" x="${n1(px(x - w / 2))}" y="${n1(py(y, z + h))}" width="${n1(w * 140)}" height="${n1(h * 165)}" ${more}/>`;

export function planMarkup(view) {
    const rows = [0.86, 0, -0.86].map((y, i) =>
        `<path class="plan-wire" d="M${n1(px(-1.94))} ${n1(py(y, 0.05))}H${n1(px(-1.03))}"/>` +
        bar('plan-tray', TRAY.x, y, -0.03, TRAY.w, 0.03) +
        `<text class="plan-text" text-anchor="end" x="${n1(px(-1.03) - 10)}" y="${n1(py(y, 0.05) - 9)}">Zone ${'ABC'[i]}</text>`).join('');
    const slots = Object.values(SLOTS).map(s => bar('plan-slot', s.x, s.y, 0.004, 1.06, 0.03)).join('');
    const sockets = view.sockets.map(s => {
        const h = SOCKET.h * s.lift, z = py(s.y, LINE_Z * s.lift);
        return bar('plan-socket', s.x, s.y, 0, SOCKET.w, h + 0.02) +
            `<path class="plan-line${s.lamp > 0.5 ? ' is-over' : ''}" d="M${n1(px(s.x - 0.6))} ${n1(z)}H${n1(px(s.x + 0.6))}"/>`;
    });
    const plates = view.plates.map(p => bar('plan-plate', p.x, p.y, p.z - PLATE.h / 2, p.w, PLATE.h, 'rx="1.5"')).join('');
    return rows + slots + plates + sockets.join('') +
        bar('plan-balancer', BALANCER.x, -0.86, -0.03, BALANCER.w, (122 * 2) / 165 + 0.62, 'rx="4"') +
        `<text class="plan-text" x="40" y="${n1(py(0.86, 0.68))}">Load balancer</text>`;
}

/* ── The bench in 3D ───────────────────────────────────────────────────────────────────────────────── */

const LIGHT_THEME = { base: '#CED3D7', tray: '#EDEFF0', slot: '#BEC4C9', groove: '#ACB3B9', balancer: '#66727D', mouth: '#2B323A', socket: '#2B323A', plate: '#D4501E', post: '#2B323A', dark: 0 };
const DARK_THEME = { base: '#4B545D', tray: '#66717B', slot: '#3B434B', groove: '#3B434B', balancer: '#87939E', mouth: '#1B1F24', socket: '#22282E', plate: '#EE6A35', post: '#E4E8EB', dark: 1 };
const linear = hex => [1, 3, 5].map(i => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2);
const palette = t => Object.fromEntries(Object.entries(t).map(([k, v]) => [k, typeof v === 'string' ? linear(v) : v]));

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = a => { const l = Math.hypot(...a); return a.map(v => v / l); };
const FLOATS = 12, MAX_BOXES = 96, SPAN = 3.1, DEPTH = 9;

// One slab with round corners and a softened top edge. Each vertex says which corner it belongs to and which
// way it points, so the shader can stretch the slab to any size without stretching its corners.
function slab(steps = 6) {
    const rim = [], v = [];
    for (let c = 0; c < 4; c++) for (let k = 0; k <= steps; k++) {
        const a = (c + k / steps) * Math.PI / 2;
        rim.push([c === 0 || c === 3 ? 1 : -1, c < 2 ? 1 : -1, Math.cos(a), Math.sin(a)]);
    }
    rim.forEach((p, i) => {
        const q = rim[(i + 1) % rim.length];
        v.push(...p, 0, ...q, 0, ...q, 1, ...p, 0, ...q, 1, ...p, 1); // side
        v.push(...p, 1, ...q, 1, ...q, 2, ...p, 1, ...q, 2, ...p, 2); // softened edge
        v.push(...p, 2, ...q, 2, 0, 0, 0, 0, 3); // top
    });
    return new Float32Array(v);
}

const SLAB_VS = `
layout(location=0) in vec4 rim; layout(location=1) in float ring;
layout(location=2) in vec3 at; layout(location=3) in vec3 half_; layout(location=4) in vec3 tint; layout(location=5) in vec3 form;
uniform mat4 M;
out vec3 world, normal, local, size, colour; out float carved;
void main() {
    float r = form.x, e = form.y;
    vec2 q = ring > 2.5 ? vec2(0) : rim.xy * (half_.xy - r) + rim.zw * (r - (ring > 1.5 ? e : 0.));
    float z = ring < .5 ? -half_.z : half_.z - (ring < 1.5 ? e : 0.);
    local = vec3(q, z); world = at + local; size = half_; colour = tint; carved = form.z;
    normal = ring < 1.5 ? vec3(rim.zw, 0) : vec3(0, 0, 1);
    gl_Position = M * vec4(world, 1);
}`;
// A wide, near lamp: shadows are sharp where things touch and soften with distance.
const SHADE = `
uniform sampler2DShadow near; uniform highp sampler2D depth; uniform mat4 lamp; uniform vec3 L, Lx, Ly; uniform float taps;
const float SPAN = ${SPAN.toFixed(1)}, DEPTH = ${DEPTH.toFixed(1)}, WIDE = .15;
vec2 disc(int i, float n, float turn) { float r = sqrt((float(i) + .5) / n), a = float(i) * 2.39996 + turn; return r * vec2(cos(a), sin(a)); }
float grain(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
float shade(vec3 w, vec3 n) {
    vec3 q = (lamp * vec4(w + n * .006, 1)).xyz * .5 + .5;
    vec2 tilt = clamp(vec2(dot(n, Lx), dot(n, Ly)) / max(dot(n, L), .12), -3., 3.) / DEPTH;
    float turn = grain(gl_FragCoord.xy) * 6.2832, found = 0., sum = 0.;
    for (int i = 0; i < 20; i++) {
        vec2 o = disc(i, 20., turn) * .13; float d = texture(depth, q.xy + o / (2. * SPAN)).r, z = q.z + dot(o, tilt) - .0006;
        if (d < z) { found++; sum += z - d; }
    }
    if (found < .5) return 1.;
    float r = clamp(sum / found * DEPTH * WIDE, .007, .13), lit = 0.;
    for (int i = 0; i < int(taps); i++) { vec2 o = disc(i, taps, turn) * r; lit += texture(near, vec3(q.xy + o / (2. * SPAN), q.z + dot(o, tilt) - .0005)); }
    return lit / taps;
}`;
const SLAB_FS = `
in vec3 world, normal, local, size, colour; in float carved; out vec4 o;
uniform vec3 eye; uniform float dark; uniform vec4 feet[8]; ${SHADE}
void main() {
    vec3 n = normalize(normal), V = normalize(eye - world), H = normalize(V + L);
    float facing = max(dot(n, L), 0.), lit = facing > 0. ? shade(world, n) : 0.;
    // Where something stands on a surface, less sky reaches it.
    float open_ = 1.;
    if (n.z > .5) for (int i = 0; i < 8; i++) {
        vec4 f = feet[i]; if (f.w <= 0. || world.z > f.z - .02) continue;
        vec2 h = i == 7 ? vec2(.18, 1.18) : vec2(.49, .23); float d = length(max(abs(world.xy - f.xy) - h, 0.));
        open_ *= 1. - f.w * (.34 * exp(-d / .035) + min(.3, .42 * f.z) * exp(-d / .16));
    }
    else open_ = mix(.66, 1., smoothstep(-1., .7, local.z / size.z)) * mix(.8, 1., smoothstep(0., .14, world.z));
    if (carved > .5) { vec2 e = size.xy + local.xy; open_ *= 1. - .34 * max(exp(-e.x / .022), exp(-e.y / .022)); }
    vec3 sky = mix(vec3(.51, .525, .545), vec3(.40, .425, .46), dark), sun = mix(vec3(.66, .635, .60), vec3(.80, .78, .75), dark);
    vec3 c = colour * (sky * (.62 + .38 * n.z + .10 * n.x) * open_ + sun * facing * lit);
    float gloss = pow(max(dot(n, H), 0.), 42.) * .10 * lit + pow(1. - max(dot(n, V), 0.), 4.) * .05 * open_;
    o = vec4(pow(c + gloss, vec3(1. / 2.2)) + (grain(gl_FragCoord.xy) - .5) / 255., 1);
}`;
const FLOOR_VS = `layout(location=0) in vec2 rim; uniform mat4 M; out vec3 world; void main() { world = vec3(rim * 6., ${(-BASE.h - 0.02).toFixed(2)}); gl_Position = M * vec4(world, 1); }`;
const FLOOR_FS = `
in vec3 world; out vec4 o; uniform float dark; ${SHADE}
void main() {
    float s = 1. - shade(world, vec3(0, 0, 1)); vec2 e = max(abs(world.xy) - vec2(${BASE.w / 2 - 0.06}, ${BASE.d / 2 - 0.06}), 0.); float d = max(length(e) - .06, 0.);
    float a = max(s, .55 * exp(-d / .05) + .22 * exp(-d / .2)) * (1. - smoothstep(.08, .32, d));
    o = vec4(0, 0, 0, a * mix(.30, .55, dark));
}`;

export function openStage(canvas) {
    const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true });
    if (!gl) return null;

    const program = (vs, fs) => {
        const p = gl.createProgram();
        for (const [type, text] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
            const s = gl.createShader(type);
            gl.shaderSource(s, `#version 300 es\nprecision highp float; precision highp sampler2DShadow;${text}`);
            gl.compileShader(s);
            gl.attachShader(p, s);
        }
        gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'shader');
        const seen = {};
        return { p, u: name => (seen[name] ??= gl.getUniformLocation(p, name)) };
    };
    const lit = program(SLAB_VS, SLAB_FS), floor = program(FLOOR_VS, FLOOR_FS), shadow = program(SLAB_VS, 'out vec4 o; void main() { o = vec4(1); }');

    // geometry
    const mesh = slab(), verts = mesh.length / 5, boxes = new Float32Array(MAX_BOXES * FLOATS);
    const buffer = (data, use) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, use); return b; };
    const attribute = (at, size, stride, offset, each) => { gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, size, gl.FLOAT, false, stride * 4, offset * 4); if (each) gl.vertexAttribDivisor(at, 1); };
    const slabs = gl.createVertexArray(); gl.bindVertexArray(slabs);
    buffer(mesh, gl.STATIC_DRAW); attribute(0, 4, 5, 0); attribute(1, 1, 5, 4);
    const live = buffer(boxes, gl.DYNAMIC_DRAW); for (let i = 0; i < 4; i++) attribute(2 + i, 3, FLOATS, i * 3, true);
    const ground = gl.createVertexArray(); gl.bindVertexArray(ground);
    buffer(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW); attribute(0, 2, 2, 0);

    // the lamp
    const L = unit([-0.55, -0.42, 0.95]), Lx = unit(cross([0, 1, 0], L)), Ly = cross(L, Lx), mapSize = innerWidth < 700 ? 1024 : 2048;
    const row = (a, k, t) => [a[0] * k, a[1] * k, a[2] * k, t];
    const columns = rows => new Float32Array([0, 1, 2, 3].flatMap(c => rows.map(r => r[c])));
    const lamp = columns([row(Lx, 1 / SPAN, 0), row(Ly, 1 / SPAN, 0), row(L, -2 / DEPTH, 0), [0, 0, 0, 1]]);
    const map = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, map); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT32F, mapSize, mapSize);
    const target = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, map, 0);
    const sampler = (filter, compare) => { const s = gl.createSampler(); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, compare]]) gl.samplerParameteri(s, k, v); return s; };
    [sampler(gl.LINEAR, gl.COMPARE_REF_TO_TEXTURE), sampler(gl.NEAREST, gl.NONE)].forEach((s, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, map); gl.bindSampler(i, s); });

    // the camera: a long lens that never moves, framed so the board fills the space it is given
    let M, eye, project, colours = palette(LIGHT_THEME), budget = Infinity; // pixels a frame may have
    function fit(width, height, pad) {
        const phone = innerWidth < 700, yaw = (phone ? 34 : 26) * Math.PI / 180, pitch = (phone ? 38 : 33) * Math.PI / 180;
        const scale = Math.min(devicePixelRatio || 1, phone ? 1.5 : 2, Math.max(1, Math.sqrt(budget / (width * height))));
        canvas.width = Math.round(width * scale); canvas.height = Math.round(height * scale);
        const f = [Math.sin(yaw) * Math.cos(pitch), Math.cos(yaw) * Math.cos(pitch), -Math.sin(pitch)], r = unit(cross(f, [0, 0, 1])), u = cross(r, f);
        eye = f.map(v => -v * 15);
        const flat = p => { const v = p.map((c, i) => c - eye[i]), w = dot(f, v); return [dot(r, v) / w, dot(u, v) / w]; };
        const edge = [-1, 1].flatMap(x => [-1, 1].flatMap(y => [-BASE.h, 0].map(z => flat([x * BASE.w / 2, y * BASE.d / 2, z]))));
        const [x0, x1, y0, y1] = [0, 1].flatMap(i => [Math.min(...edge.map(e => e[i])), Math.max(...edge.map(e => e[i]))]);
        const s = Math.min((width - pad.left - pad.right) / (x1 - x0), (height - pad.top - pad.bottom) / (y1 - y0));
        const cx = pad.left + (width - pad.left - pad.right - s * (x1 - x0)) * pad.lean - s * x0, cy = height - pad.bottom + s * y0; // where the axis meets the canvas
        const A = 2 * s / width, B = 2 * s / height, ox = 2 * cx / width - 1, oy = 1 - 2 * cy / height, near = 8, far = 22;
        const line = (a, k, o) => { const v = a.map((c, i) => c * k + f[i] * o); return [...v, -dot(v, eye)]; };
        const depthRow = [...f.map(c => c * (far + near) / (far - near)), -dot(f, eye) * (far + near) / (far - near) - 2 * far * near / (far - near)];
        M = columns([line(r, A, ox), line(u, B, oy), depthRow, [...f, -dot(f, eye)]]);
        project = p => { const [a, b] = flat(p); return [cx + s * a, cy - s * b]; };
        return project;
    }

    let count = 0;
    function box(x, y, z, w, d, h, tint, round = 0.012, edge = 0.006, carved = 0) {
        const r = Math.min(round, w / 2, d / 2);
        boxes.set([x, y, z, w / 2, d / 2, h / 2, ...tint, r, Math.min(edge, r, h / 2), carved], count++ * FLOATS);
    }
    function build(view) {
        const c = colours; count = 0;
        box(0, 0, -BASE.h / 2, BASE.w, BASE.d, BASE.h, c.base, 0.06, 0.014);
        box(BALANCER.x, 0, BALANCER.h / 2, BALANCER.w, BALANCER.d, BALANCER.h, c.balancer, 0.05, 0.014);
        box(BALANCER.x, 0, BALANCER.h, 0.2, 2.16, 0.004, c.mouth, 0.03, 0, 1);
        for (const y of [0.86, 0, -0.86]) {
            box(-1.485, y, 0.002, 0.95, 0.05, 0.006, c.groove, 0, 0, 1);
            box(BALANCER.x + BALANCER.w / 2, y, 0.13, 0.02, 0.26, 0.15, c.mouth, 0.008, 0.004);
            box(TRAY.x, y, 0.015, TRAY.w, TRAY.d, 0.03, c.tray, 0.05, 0.008);
            box(-0.815, y, 0.031, 0.43, 0.05, 0.004, c.groove, 0, 0, 1);
            box(0.7, y, 0.031, 0.56, 0.05, 0.004, c.groove, 0, 0, 1);
        }
        for (const s of Object.values(SLOTS)) box(s.x, s.y, 0.032, 1.06, 0.54, 0.005, c.slot, 0.06, 0, 1);
        const feet = new Float32Array(32);
        view.sockets.forEach((s, i) => {
            const { x, y, lift } = s, post = c.post.map((v, k) => v + (c.plate[k] - v) * s.lamp), top = SOCKET.z + (LINE_Z - SOCKET.z) * lift;
            box(x, y, SOCKET.z - SOCKET.h / 2 + SOCKET.h * lift - 0.002, SOCKET.w, SOCKET.d, SOCKET.h, c.socket, 0.055, 0.01);
            // the alarm line: a gauge at the near corner, one short mark per plate and a long one at the fifth
            if (lift > 0.02) {
                box(x + 0.63, y - 0.2, top / 2, 0.034, 0.034, top + 0.024, post, 0.017, 0.003);
                for (let k = 0; k < ALARM_LINE; k++) {
                    const last = k === ALARM_LINE - 1, w = last ? 0.16 : 0.06;
                    box(x + 0.63 - w / 2, y - 0.2, (plateZ(k) + PLATE.h / 2) * lift, w, last ? 0.044 : 0.026, last ? 0.026 : 0.014, post, 0.004, 0.003);
                }
            }
            const tall = view.plates.filter(p => Math.abs(p.x - x) < 0.05 && Math.abs(p.y - y) < 0.05).reduce((m, p) => Math.max(m, p.z), SOCKET.z + SOCKET.h * lift);
            feet.set([x, y, tall, lift], i * 4);
        });
        feet.set([BALANCER.x, 0, BALANCER.h, 1], 28);
        for (const p of view.plates) box(p.x, p.y, p.z, p.w, PLATE.d, PLATE.h, c.plate, 0.05, 0.011);
        return feet;
    }

    function draw(view) {
        if (gl.isContextLost()) return;
        const feet = build(view), D = colours.dark;
        gl.bindVertexArray(slabs); gl.bindBuffer(gl.ARRAY_BUFFER, live); gl.bufferSubData(gl.ARRAY_BUFFER, 0, boxes.subarray(0, count * FLOATS));
        gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
        gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.viewport(0, 0, mapSize, mapSize); gl.clear(gl.DEPTH_BUFFER_BIT);
        gl.useProgram(shadow.p); gl.uniformMatrix4fv(shadow.u('M'), false, lamp); gl.drawArraysInstanced(gl.TRIANGLES, 0, verts, count);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        for (const pass of [floor, lit]) {
            gl.useProgram(pass.p);
            gl.uniformMatrix4fv(pass.u('M'), false, M); gl.uniformMatrix4fv(pass.u('lamp'), false, lamp);
            gl.uniform1i(pass.u('near'), 0); gl.uniform1i(pass.u('depth'), 1); gl.uniform1f(pass.u('taps'), mapSize > 1024 ? 36 : 22); gl.uniform1f(pass.u('dark'), D);
            gl.uniform3fv(pass.u('L'), L); gl.uniform3fv(pass.u('Lx'), Lx); gl.uniform3fv(pass.u('Ly'), Ly);
        }
        gl.uniform3fv(lit.u('eye'), eye); gl.uniform4fv(lit.u('feet'), feet);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, verts, count);
        gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
        gl.useProgram(floor.p); gl.bindVertexArray(ground); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.depthMask(true);
    }

    // The first frame also pays for compiling the shaders, so the second one is timed.
    function measure(view) {
        const pixel = new Uint8Array(4), wait = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        draw(view); wait();
        const t = performance.now(); draw(view); wait();
        const cost = performance.now() - t;
        if (cost > 40) budget = 4e5;
        return cost;
    }
    return { fit, draw, measure, theme(dark) { colours = palette(dark ? DARK_THEME : LIGHT_THEME); }, point: p => project(p), broken: () => gl.isContextLost() || gl.getError() !== 0 };
}
