// Two ways to draw the same bench: in 3D with WebGL2, and as a flat plan in SVG for browsers without it.
// Both take the plain picture that bench.js describes. Nothing here decides anything.
import { SLOTS, PLATE, SOCKET, BALANCER, ALARM_LINE, plateZ } from './bench.js';

const LINE_Z = plateZ(ALARM_LINE - 1) + PLATE.h / 2; // the top of the fifth plate
const TRAY = { x: 0.72, w: 3.5, d: 0.74 };
const BASE = { w: 5.3, d: 2.75, h: 0.1 };
const ROWS = [SLOTS.A1.y, SLOTS.B1.y, SLOTS.C1.y];

// Where the names belong on the board: the load balancer, then zones A, B and C.
export const LABELS = [
    [BALANCER.x, BALANCER.d / 2, BALANCER.h + 0.02],
    ...ROWS.map(y => [BASE.w / 2, y, 0]),
];

/* ── The flat plan ────────────────────────────────────────────────────────────────────────────────── */

const planX = x => 40 + (x + 2.3) * 140;
const planY = (y, z) => 238 - (y / 0.86) * 122 - z * 165;
const short = v => +v.toFixed(1);

function bar(name, x, y, z, w, h, more = '') {
    const left = short(planX(x - w / 2));
    const top = short(planY(y, z + h));
    const size = `width="${short(w * 140)}" height="${short(h * 165)}"`;
    return `<rect class="${name}" x="${left}" y="${top}" ${size} ${more}/>`;
}
function rowMarkup(y, i) {
    const from = short(planX(-1.94));
    const to = short(planX(-1.03));
    const wireY = planY(y, 0.05);
    return `<path class="plan-wire" d="M${from} ${short(wireY)}H${to}"/>` +
        bar('plan-tray', TRAY.x, y, -0.03, TRAY.w, 0.03) +
        `<text class="plan-text" text-anchor="end" x="${short(planX(-1.03) - 10)}" y="${short(wireY - 9)}">` +
        `Zone ${'ABC'[i]}</text>`;
}
function socketMarkup({ x, y, lift, lamp }) {
    const line = short(planY(y, LINE_Z * lift));
    return bar('plan-socket', x, y, 0, SOCKET.w, SOCKET.h * lift + 0.02) +
        `<path class="plan-line${lamp > 0.5 ? ' is-over' : ''}" ` +
        `d="M${short(planX(x - 0.6))} ${line}H${short(planX(x + 0.6))}"/>`;
}
export function planMarkup(view) {
    return ROWS.map(rowMarkup).join('') +
        Object.values(SLOTS).map(s => bar('plan-slot', s.x, s.y, 0.004, 1.06, 0.03)).join('') +
        view.plates.map(p => bar('plan-plate', p.x, p.y, p.z - PLATE.h / 2, p.w, PLATE.h, 'rx="1.5"')).join('') +
        view.sockets.map(socketMarkup).join('') +
        bar('plan-balancer', BALANCER.x, ROWS[2], -0.03, BALANCER.w, (122 * 2) / 165 + 0.62, 'rx="4"') +
        `<text class="plan-text" x="40" y="${short(planY(ROWS[0], 0.68))}">Load balancer</text>`;
}

/* ── The bench in 3D ──────────────────────────────────────────────────────────────────────────────── */

const LIGHT_THEME = {
    base: '#CED3D7',
    tray: '#EDEFF0',
    slot: '#BEC4C9',
    groove: '#ACB3B9',
    balancer: '#66727D',
    mouth: '#2B323A',
    socket: '#2B323A',
    plate: '#D4501E',
    post: '#2B323A',
};
const DARK_THEME = {
    base: '#4B545D',
    tray: '#66717B',
    slot: '#3B434B',
    groove: '#3B434B',
    balancer: '#87939E',
    mouth: '#1B1F24',
    socket: '#22282E',
    plate: '#EE6A35',
    post: '#E4E8EB',
};
const linear = hex => [1, 3, 5].map(i => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2);
const palette = theme => Object.fromEntries(Object.entries(theme).map(([part, hex]) => [part, linear(hex)]));

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
];
const unit = a => a.map(v => v / Math.hypot(...a));
const matrix = rows => new Float32Array([0, 1, 2, 3].flatMap(column => rows.map(row => row[column])));

const FLOATS = 12; // numbers that describe one slab
const MAX_SLABS = 96;
const MAX_FEET = 8;
const SPAN = 3.1; // half the width the lamp covers
const DEPTH = 9;

// One slab with round corners and a softened top edge. Each vertex says which corner it belongs to and which
// way it points, so the shader can stretch the slab to any size without stretching its corners.
function slabMesh(steps = 6) {
    const rim = [];
    for (let corner = 0; corner < 4; corner++) {
        const sideX = corner === 0 || corner === 3 ? 1 : -1;
        const sideY = corner < 2 ? 1 : -1;
        for (let k = 0; k <= steps; k++) {
            const angle = ((corner + k / steps) * Math.PI) / 2;
            rim.push([sideX, sideY, Math.cos(angle), Math.sin(angle)]);
        }
    }
    const vertices = [];
    rim.forEach((p, i) => {
        const q = rim[(i + 1) % rim.length];
        for (const ring of [0, 1]) { // the side, then the softened edge
            vertices.push(...p, ring, ...q, ring, ...q, ring + 1);
            vertices.push(...p, ring, ...q, ring + 1, ...p, ring + 1);
        }
        vertices.push(...p, 2, ...q, 2, 0, 0, 0, 0, 3); // the top
    });
    return new Float32Array(vertices);
}

const SLAB_VERTEX = `
layout(location = 0) in vec4 rim;
layout(location = 1) in float ring;
layout(location = 2) in vec3 at;
layout(location = 3) in vec3 halfSize;
layout(location = 4) in vec3 tint;
layout(location = 5) in vec3 form; // corner radius, softened edge, carved or not
uniform mat4 camera;
out vec3 world, normal, local, size, colour;
out float carved;
void main() {
    float round_ = form.x, edge = form.y;
    vec2 flat_ = rim.xy * (halfSize.xy - round_) + rim.zw * (round_ - (ring > 1.5 ? edge : 0.));
    float z = ring < .5 ? -halfSize.z : halfSize.z - (ring < 1.5 ? edge : 0.);
    local = vec3(ring > 2.5 ? vec2(0) : flat_, z);
    world = at + local;
    size = halfSize;
    colour = tint;
    carved = form.z;
    normal = ring < 1.5 ? vec3(rim.zw, 0) : vec3(0, 0, 1);
    gl_Position = camera * vec4(world, 1);
}`;

// A wide, near lamp: shadows are sharp where things touch and soften with distance.
const SHADE = `
uniform sampler2DShadow shadowMap;
uniform highp sampler2D depthMap; // the same texture, read as plain numbers
uniform mat4 lamp;
uniform vec3 L, Lx, Ly;
uniform float taps;
const float SPAN = ${SPAN.toFixed(1)}, DEPTH = ${DEPTH.toFixed(1)}, WIDE = .15;
vec2 disc(int i, float n, float turn) {
    float r = sqrt((float(i) + .5) / n), a = float(i) * 2.39996 + turn;
    return r * vec2(cos(a), sin(a));
}
float grain(vec2 p) {
    return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715))));
}
float shade(vec3 w, vec3 n) {
    vec3 q = (lamp * vec4(w + n * .006, 1)).xyz * .5 + .5;
    vec2 tilt = clamp(vec2(dot(n, Lx), dot(n, Ly)) / max(dot(n, L), .12), -3., 3.) / DEPTH;
    float turn = grain(gl_FragCoord.xy) * 6.2832;
    // How far away is whatever stands in the light?
    float found = 0., sum = 0.;
    for (int i = 0; i < 20; i++) {
        vec2 o = disc(i, 20., turn) * .13;
        float d = texture(depthMap, q.xy + o / (2. * SPAN)).r;
        float z = q.z + dot(o, tilt) - .0006;
        if (d < z) { found++; sum += z - d; }
    }
    if (found < .5) return 1.;
    // The further, the wider the soft edge.
    float r = clamp(sum / found * DEPTH * WIDE, .007, .13), lit = 0.;
    for (int i = 0; i < int(taps); i++) {
        vec2 o = disc(i, taps, turn) * r;
        lit += texture(shadowMap, vec3(q.xy + o / (2. * SPAN), q.z + dot(o, tilt) - .0005));
    }
    return lit / taps;
}`;

const SLAB_FRAGMENT = `
in vec3 world, normal, local, size, colour;
in float carved;
out vec4 pixel;
uniform vec3 eye;
uniform float dark;
uniform vec4 feet[${MAX_FEET}];
${SHADE}
void main() {
    vec3 n = normalize(normal), V = normalize(eye - world), H = normalize(V + L);
    float facing = max(dot(n, L), 0.);
    float lit = facing > 0. ? shade(world, n) : 0.;
    // Where something stands on a surface, less sky reaches it.
    float open_ = 1.;
    if (n.z > .5) {
        for (int i = 0; i < ${MAX_FEET}; i++) {
            vec4 foot = feet[i];
            if (foot.w <= 0. || world.z > foot.z - .02) continue;
            vec2 reach = i == ${MAX_FEET - 1} ? vec2(.18, 1.18) : vec2(.49, .23);
            float d = length(max(abs(world.xy - foot.xy) - reach, 0.));
            open_ *= 1. - foot.w * (.34 * exp(-d / .035) + min(.3, .42 * foot.z) * exp(-d / .16));
        }
    } else {
        open_ = mix(.66, 1., smoothstep(-1., .7, local.z / size.z)) * mix(.8, 1., smoothstep(0., .14, world.z));
    }
    if (carved > .5) {
        vec2 e = size.xy + local.xy;
        open_ *= 1. - .34 * max(exp(-e.x / .022), exp(-e.y / .022));
    }
    vec3 sky = mix(vec3(.51, .525, .545), vec3(.40, .425, .46), dark);
    vec3 sun = mix(vec3(.66, .635, .60), vec3(.80, .78, .75), dark);
    vec3 c = colour * (sky * (.62 + .38 * n.z + .10 * n.x) * open_ + sun * facing * lit);
    float gloss = pow(max(dot(n, H), 0.), 42.) * .10 * lit;
    gloss += pow(1. - max(dot(n, V), 0.), 4.) * .05 * open_;
    pixel = vec4(pow(c + gloss, vec3(1. / 2.2)) + (grain(gl_FragCoord.xy) - .5) / 255., 1);
}`;

const FLOOR_VERTEX = `
layout(location = 0) in vec2 rim;
uniform mat4 camera;
out vec3 world;
void main() {
    world = vec3(rim * 6., ${(-BASE.h - 0.02).toFixed(2)});
    gl_Position = camera * vec4(world, 1);
}`;
// The page itself is the table: only the shadow the board throws on it is drawn.
const FLOOR_FRAGMENT = `
in vec3 world;
out vec4 pixel;
uniform float dark;
${SHADE}
void main() {
    float shadow = 1. - shade(world, vec3(0, 0, 1));
    vec2 e = max(abs(world.xy) - vec2(${BASE.w / 2 - 0.06}, ${BASE.d / 2 - 0.06}), 0.);
    float d = max(length(e) - .06, 0.);
    float a = max(shadow, .55 * exp(-d / .05) + .22 * exp(-d / .2)) * (1. - smoothstep(.08, .32, d));
    pixel = vec4(0, 0, 0, a * mix(.30, .55, dark));
}`;
const DEPTH_FRAGMENT = 'out vec4 pixel; void main() { pixel = vec4(1); }';

function createProgram(gl, vertex, fragment) {
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
        const shader = gl.createShader(type);
        const head = '#version 300 es\nprecision highp float; precision highp sampler2DShadow;';
        gl.shaderSource(shader, head + source);
        gl.compileShader(shader);
        gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        throw new Error(gl.getProgramInfoLog(program) || 'shader');
    }
    const known = {};
    return { program, uniform: name => (known[name] ??= gl.getUniformLocation(program, name)) };
}

export function openStage(canvas) {
    const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true });
    if (!gl) return null;

    const slabs = createProgram(gl, SLAB_VERTEX, SLAB_FRAGMENT);
    const floor = createProgram(gl, FLOOR_VERTEX, FLOOR_FRAGMENT);
    const caster = createProgram(gl, SLAB_VERTEX, DEPTH_FRAGMENT);

    // ── geometry ──
    const mesh = slabMesh();
    const vertexCount = mesh.length / 5;
    const slabData = new Float32Array(MAX_SLABS * FLOATS);
    let slabCount = 0;

    function buffer(data, use) {
        const made = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, made);
        gl.bufferData(gl.ARRAY_BUFFER, data, use);
        return made;
    }
    function attribute(location, size, stride, offset) {
        gl.enableVertexAttribArray(location);
        gl.vertexAttribPointer(location, size, gl.FLOAT, false, stride * 4, offset * 4);
    }
    const slabArray = gl.createVertexArray();
    gl.bindVertexArray(slabArray);
    buffer(mesh, gl.STATIC_DRAW);
    attribute(0, 4, 5, 0);
    attribute(1, 1, 5, 4);
    const slabBuffer = buffer(slabData, gl.DYNAMIC_DRAW);
    for (let i = 0; i < 4; i++) {
        attribute(2 + i, 3, FLOATS, i * 3);
        gl.vertexAttribDivisor(2 + i, 1);
    }
    const floorArray = gl.createVertexArray();
    gl.bindVertexArray(floorArray);
    buffer(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    attribute(0, 2, 2, 0);

    // ── the lamp ──
    const L = unit([-0.55, -0.42, 0.95]);
    const Lx = unit(cross([0, 1, 0], L));
    const Ly = cross(L, Lx);
    const scaled = (axis, k) => [...axis.map(v => v * k), 0];
    const lamp = matrix([scaled(Lx, 1 / SPAN), scaled(Ly, 1 / SPAN), scaled(L, -2 / DEPTH), [0, 0, 0, 1]]);
    const mapSize = innerWidth < 700 ? 1024 : 2048;
    const map = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, map);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT32F, mapSize, mapSize);
    const target = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, map, 0);

    // One texture through two samplers: compared for the soft edge, and read as plain depth.
    const samplers = [[gl.LINEAR, gl.COMPARE_REF_TO_TEXTURE], [gl.NEAREST, gl.NONE]];
    samplers.forEach(([filter, compare], unitIndex) => {
        const sampler = gl.createSampler();
        gl.samplerParameteri(sampler, gl.TEXTURE_MIN_FILTER, filter);
        gl.samplerParameteri(sampler, gl.TEXTURE_MAG_FILTER, filter);
        gl.samplerParameteri(sampler, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.samplerParameteri(sampler, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.samplerParameteri(sampler, gl.TEXTURE_COMPARE_MODE, compare);
        gl.activeTexture(gl.TEXTURE0 + unitIndex);
        gl.bindTexture(gl.TEXTURE_2D, map);
        gl.bindSampler(unitIndex, sampler);
    });

    // ── the camera: a long lens that never moves, framed so the board fills the space it is given ──
    let camera = null;
    let eye = null;
    let budget = Infinity; // pixels a frame may have

    // Returns a function that says where on the canvas a point of the bench is.
    function fit(width, height, pad) {
        const phone = innerWidth < 700;
        const yaw = ((phone ? 34 : 26) * Math.PI) / 180;
        const pitch = ((phone ? 38 : 33) * Math.PI) / 180;
        const affordable = Math.max(1, Math.sqrt(budget / (width * height)));
        const scale = Math.min(devicePixelRatio || 1, phone ? 1.5 : 2, affordable);
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);

        const forward = [Math.sin(yaw) * Math.cos(pitch), Math.cos(yaw) * Math.cos(pitch), -Math.sin(pitch)];
        const right = unit(cross(forward, [0, 0, 1]));
        const up = cross(right, forward);
        eye = forward.map(v => -v * 15);
        const lens = point => {
            const ray = point.map((v, i) => v - eye[i]);
            const away = dot(forward, ray);
            return [dot(right, ray) / away, dot(up, ray) / away];
        };

        // The board's own outline decides the zoom.
        const corners = [-1, 1].flatMap(x => [-1, 1].flatMap(y => [-BASE.h, 0].map(z =>
            lens([(x * BASE.w) / 2, (y * BASE.d) / 2, z]))));
        const xs = corners.map(corner => corner[0]);
        const ys = corners.map(corner => corner[1]);
        const boardWidth = Math.max(...xs) - Math.min(...xs);
        const boardHeight = Math.max(...ys) - Math.min(...ys);
        const roomX = width - pad.left - pad.right;
        const roomY = height - pad.top - pad.bottom;
        const zoom = Math.min(roomX / boardWidth, roomY / boardHeight);
        // where the axis meets the canvas
        const centreX = pad.left + (roomX - zoom * boardWidth) * pad.lean - zoom * Math.min(...xs);
        const centreY = height - pad.bottom + zoom * Math.min(...ys);

        const near = 8;
        const far = 22;
        const line = (axis, k, shift) => {
            const v = axis.map((c, i) => c * k + forward[i] * shift);
            return [...v, -dot(v, eye)];
        };
        const deep = (far + near) / (far - near);
        camera = matrix([
            line(right, (2 * zoom) / width, (2 * centreX) / width - 1),
            line(up, (2 * zoom) / height, 1 - (2 * centreY) / height),
            [...forward.map(c => c * deep), -dot(forward, eye) * deep - (2 * far * near) / (far - near)],
            [...forward, -dot(forward, eye)],
        ]);
        return point => {
            const [x, y] = lens(point);
            return [centreX + zoom * x, centreY - zoom * y];
        };
    }

    // ── what stands on the board ──
    let dark = false;
    let colours = palette(LIGHT_THEME);

    function slab(at, size, tint, round = 0.012, edge = 0.006, carved = 0) {
        const [w, d, h] = size;
        const radius = Math.min(round, w / 2, d / 2);
        const soft = Math.min(edge, radius, h / 2);
        slabData.set([...at, w / 2, d / 2, h / 2, ...tint, radius, soft, carved], slabCount++ * FLOATS);
    }
    function addBoard() {
        const { base, balancer, mouth, groove, tray, slot } = colours;
        slab([0, 0, -BASE.h / 2], [BASE.w, BASE.d, BASE.h], base, 0.06, 0.014);
        slab([BALANCER.x, 0, BALANCER.h / 2], [BALANCER.w, BALANCER.d, BALANCER.h], balancer, 0.05, 0.014);
        slab([BALANCER.x, 0, BALANCER.h], [0.2, 2.16, 0.004], mouth, 0.03, 0, 1);
        for (const y of ROWS) {
            slab([-1.485, y, 0.002], [0.95, 0.05, 0.006], groove, 0, 0, 1);
            slab([BALANCER.x + BALANCER.w / 2, y, 0.13], [0.02, 0.26, 0.15], mouth, 0.008, 0.004);
            slab([TRAY.x, y, 0.015], [TRAY.w, TRAY.d, 0.03], tray, 0.05, 0.008);
            slab([-0.815, y, 0.031], [0.43, 0.05, 0.004], groove, 0, 0, 1);
            slab([0.7, y, 0.031], [0.56, 0.05, 0.004], groove, 0, 0, 1);
        }
        for (const { x, y } of Object.values(SLOTS)) slab([x, y, 0.032], [1.06, 0.54, 0.005], slot, 0.06, 0, 1);
    }
    // The alarm line: a post beside the stack, one short mark for each plate and a long one at the fifth.
    function addGauge({ x, y, lift, lamp: glow }) {
        const tint = colours.post.map((v, i) => v + (colours.plate[i] - v) * glow);
        const top = SOCKET.z + (LINE_Z - SOCKET.z) * lift;
        slab([x + 0.63, y - 0.2, top / 2], [0.034, 0.034, top + 0.024], tint, 0.017, 0.003);
        for (let k = 0; k < ALARM_LINE; k++) {
            const size = k === ALARM_LINE - 1 ? [0.16, 0.044, 0.026] : [0.06, 0.026, 0.014];
            const height = (plateZ(k) + PLATE.h / 2) * lift;
            slab([x + 0.63 - size[0] / 2, y - 0.2, height], size, tint, 0.004, 0.003);
        }
    }
    // Lists every slab, and returns the footprint and height of each stack for the shading at its foot.
    function build(view) {
        slabCount = 0;
        addBoard();
        const feet = new Float32Array(MAX_FEET * 4);
        view.sockets.forEach((socket, i) => {
            const { x, y, lift } = socket;
            const bottom = SOCKET.z - SOCKET.h / 2 + SOCKET.h * lift - 0.002;
            slab([x, y, bottom], [SOCKET.w, SOCKET.d, SOCKET.h], colours.socket, 0.055, 0.01);
            if (lift > 0.02) addGauge(socket);
            const above = view.plates.filter(p => Math.abs(p.x - x) < 0.05 && Math.abs(p.y - y) < 0.05);
            const height = Math.max(SOCKET.z + SOCKET.h * lift, ...above.map(p => p.z));
            feet.set([x, y, height, lift], i * 4);
        });
        feet.set([BALANCER.x, 0, BALANCER.h, 1], (MAX_FEET - 1) * 4);
        for (const p of view.plates) slab([p.x, p.y, p.z], [p.w, PLATE.d, PLATE.h], colours.plate, 0.05, 0.011);
        return feet;
    }

    // ── drawing ──
    function setLight({ program, uniform }) {
        gl.useProgram(program);
        gl.uniformMatrix4fv(uniform('camera'), false, camera);
        gl.uniformMatrix4fv(uniform('lamp'), false, lamp);
        gl.uniform1i(uniform('shadowMap'), 0);
        gl.uniform1i(uniform('depthMap'), 1);
        gl.uniform1f(uniform('taps'), mapSize > 1024 ? 36 : 22);
        gl.uniform1f(uniform('dark'), dark ? 1 : 0);
        gl.uniform3fv(uniform('L'), L);
        gl.uniform3fv(uniform('Lx'), Lx);
        gl.uniform3fv(uniform('Ly'), Ly);
    }
    function draw(view) {
        if (gl.isContextLost()) return;
        const feet = build(view);
        gl.bindVertexArray(slabArray);
        gl.bindBuffer(gl.ARRAY_BUFFER, slabBuffer);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, slabData.subarray(0, slabCount * FLOATS));
        gl.enable(gl.DEPTH_TEST);
        gl.disable(gl.BLEND);

        // what the lamp sees
        gl.bindFramebuffer(gl.FRAMEBUFFER, target);
        gl.viewport(0, 0, mapSize, mapSize);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        gl.useProgram(caster.program);
        gl.uniformMatrix4fv(caster.uniform('camera'), false, lamp);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, vertexCount, slabCount);

        // what the reader sees
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        setLight(slabs);
        gl.uniform3fv(slabs.uniform('eye'), eye);
        gl.uniform4fv(slabs.uniform('feet'), feet);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, vertexCount, slabCount);

        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        setLight(floor);
        gl.bindVertexArray(floorArray);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        gl.depthMask(true);
    }

    // The first frame also pays for compiling the shaders, so the second one is timed.
    function measure(view) {
        const pixel = new Uint8Array(4);
        const finish = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        draw(view);
        finish();
        const start = performance.now();
        draw(view);
        finish();
        const cost = performance.now() - start;
        if (cost > 40) budget = 4e5;
        return cost;
    }
    function setTheme(isDark) {
        dark = isDark;
        colours = palette(isDark ? DARK_THEME : LIGHT_THEME);
    }
    const broken = () => gl.isContextLost() || gl.getError() !== 0;

    return { fit, draw, measure, setTheme, broken };
}
