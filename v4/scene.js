/* Exhibit 1: the option model, and the plaster block that shows it.
   The first half is arithmetic with no page in it, so it also runs outside a browser.
   The second half draws the block with WebGL2. No libraries. */

// ─── THE MODEL ──────────────────────────────────────────────────
// A European call: strike 100, rate 5%, volatility 20%, priced from 2,000 weekly paths.
const STRIKE = 100;
const RATE = 0.05;
const VOL = 0.2;
const PATHS = 2000;
const WEEKS = 52;

// The two shaded bands hold 90% and 50% of the paths. Three paths are drawn as lines, taken
// from these places in the order of where they end, so they show the spread.
const BANDS = [0.9, 0.5];
const DRAWN = [0.1, 0.5, 0.9];

const horner = (x, coefficients) => coefficients.reduce((sum, c) => sum * x + c, 0);
const ABOVE = [
    0.0352624965998911, 0.700383064443688, 6.37396220353165, 33.912866078383,
    112.079291497871, 221.213596169931, 220.206867912376,
];
const BELOW = [
    0.0883883476483184, 1.75566716318264, 16.064177579207, 86.7807322029461,
    296.564248779674, 637.333633378831, 793.826512519948, 440.413735824752,
];

// Standard normal distribution function: Hart's rational approximation (West, 2005), good to about 1e-15.
function normCdf(x) {
    const a = Math.abs(x);
    const e = Math.exp(-a * a / 2);
    let tail = 0;
    if (a < 7.07106781186547) {
        tail = e * horner(a, ABOVE) / horner(a, BELOW);
    } else if (a < 37) {
        tail = e / (a + 1 / (a + 2 / (a + 3 / (a + 4 / (a + 0.65))))) / 2.506628274631;
    }
    return x > 0 ? 1 - tail : tail;
}

// Black–Scholes price of the call with T years left, and its slopes in the stock price and in time.
export function call(S, T) {
    if (T <= 0) {
        const pays = S > STRIKE;
        return { price: Math.max(S - STRIKE, 0), delta: pays ? 1 : 0, decay: pays ? RATE * STRIKE : 0 };
    }
    const spread = VOL * Math.sqrt(T);
    const d1 = (Math.log(S / STRIKE) + (RATE + VOL * VOL / 2) * T) / spread;
    const delta = normCdf(d1);
    const bond = STRIKE * Math.exp(-RATE * T) * normCdf(d1 - spread);
    const density = Math.exp(-d1 * d1 / 2) / 2.5066282746310002;
    const decay = S * density * VOL / (2 * Math.sqrt(T)) + RATE * bond;
    return { price: S * delta - bond, delta, decay };
}

// Standard normal draws: mulberry32 for the uniform numbers, Box–Muller to make them normal.
function normals(seed) {
    let state = seed >>> 0;
    let spare = null;
    const uniform = () => {
        state = (state + 0x6D2B79F5) >>> 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return (((t ^ (t >>> 14)) >>> 0) + 0.5) / 4294967296;
    };
    return () => {
        if (spare !== null) {
            const kept = spare;
            spare = null;
            return kept;
        }
        const radius = Math.sqrt(-2 * Math.log(uniform()));
        const angle = 2 * Math.PI * uniform();
        spare = radius * Math.sin(angle);
        return radius * Math.cos(angle);
    };
}

// The randomness of 2,000 futures: for each week, the running total of every path's draws.
// It is kept, so moving a slider prices the same futures from a new start and the drawn paths follow the point.
// In any week the order of the prices is the order of these totals, whatever the sliders say. So the totals at
// the edges of the bands are looked up once here, and nothing is sorted while a slider moves.
export function futures(seed) {
    const draw = normals(seed);
    const totals = Array.from({ length: WEEKS + 1 }, () => new Float64Array(PATHS));
    for (let path = 0; path < PATHS; path++) {
        for (let week = 1; week <= WEEKS; week++) {
            totals[week][path] = totals[week - 1][path] + draw();
        }
    }
    const ranked = totals.map(week => week.slice().sort());
    const bands = BANDS.map(share => {
        const cut = Math.round((1 - share) / 2 * (PATHS - 1));
        return ranked.map(week => [week[cut], week[PATHS - 1 - cut]]);
    });
    const drawn = DRAWN.map(place => totals[WEEKS].indexOf(ranked[WEEKS][Math.floor(place * PATHS)]));
    return { totals, bands, drawn };
}

// Prices the call by simulation: weekly lognormal steps, then the average discounted payoff.
export function simulate(S, months, { totals, bands, drawn }) {
    const T = months / 12;
    const steps = Math.round(months * WEEKS / 12);
    const drift = (RATE - VOL * VOL / 2) * T / steps;
    const spread = VOL * Math.sqrt(T / steps);
    const discount = Math.exp(-RATE * T);
    const priceIn = (week, total) => S * Math.exp(drift * week + spread * total);

    let mean = 0;
    let squares = 0;
    let paid = 0;
    totals[steps].forEach((total, i) => {
        const payoff = discount * Math.max(priceIn(steps, total) - STRIKE, 0);
        const off = payoff - mean;
        if (payoff > 0) paid++;
        mean += off / (i + 1);
        squares += off * (payoff - mean);
    });
    const se = Math.sqrt(squares / (PATHS - 1) / PATHS);
    const exact = call(S, T).price;

    const weeks = Array.from({ length: steps + 1 }, (_, week) => week);
    return {
        T, steps, paid, mean, se, exact,
        gap: Math.abs(mean - exact) / se,
        paths: drawn.map(path => weeks.map(week => priceIn(week, totals[week][path]))),
        bands: bands.map(band => weeks.map(week => band[week].map(total => priceIn(week, total)))),
    };
}

// ─── WHERE THINGS ARE ───────────────────────────────────────────
// The block's own space: x is the stock price, y the time left (expiry at the front), z the option price.
export const LOW = 70;
export const HIGH = 140;
const FLOOR = -0.16;
const HALF_X = 1.5;
const HALF_Y = 1.05;
const UP = 1.35 / 50;
const SHADOW_AREA = [-2, -1.6, 3.6, 2.2];   // the part of the floor a shadow can reach: x, y to x, y

const xOf = S => ((S - LOW) / (HIGH - LOW) * 2 - 1) * HALF_X;
const yOf = T => (T * 2 - 1) * HALF_Y;
export const at = (S, T) => [xOf(S), yOf(T), call(S, T).price * UP];
export const floorAt = (S, T) => [xOf(S), yOf(T), FLOOR];

// The camera looks at a picture plane of 900 x 680. Every place on the page is worked out from that plane.
const PLANE_W = 900;
const PLANE_H = 680;
const FOCAL = 1 / 0.255;
const ZOOM = FOCAL * PLANE_H / 2;
const DISTANCE = 6.4;
const AIM = [0.02, 0, 0.42];
const PITCH = 29 * Math.PI / 180;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export function camera(degrees) {
    const yaw = degrees * Math.PI / 180;
    const forward = [-Math.sin(yaw) * Math.cos(PITCH), Math.cos(yaw) * Math.cos(PITCH), -Math.sin(PITCH)];
    const right = [Math.cos(yaw), Math.sin(yaw), 0];
    const up = [
        right[1] * forward[2],
        -right[0] * forward[2],
        right[0] * forward[1] - right[1] * forward[0],
    ];
    return { forward, right, up, eye: AIM.map((v, i) => v - forward[i] * DISTANCE) };
}

export function project(cam, point) {
    const ray = cam.eye.map((v, i) => point[i] - v);
    const depth = dot(ray, cam.forward);
    return [PLANE_W / 2 + dot(ray, cam.right) / depth * ZOOM, PLANE_H / 2 - dot(ray, cam.up) / depth * ZOOM];
}

// The point of the surface under a point of the picture, or null when there is none.
export function pick(cam, X, Y) {
    const across = (X - PLANE_W / 2) / ZOOM;
    const upward = (PLANE_H / 2 - Y) / ZOOM;
    const ray = cam.forward.map((v, i) => v + cam.right[i] * across + cam.up[i] * upward);
    const look = t => {
        const [x, y, z] = cam.eye.map((v, i) => v + ray[i] * t);
        const S = (x / HALF_X + 1) / 2 * (HIGH - LOW) + LOW;
        const T = (y / HALF_Y + 1) / 2;
        const over = Math.abs(x) <= HALF_X && Math.abs(y) <= HALF_Y;
        return { S, T, over, height: z - call(S, Math.max(T, 0)).price * UP };
    };
    // Between a place that passes the test and one that fails it, find where it changes.
    const split = (pass, fail, test) => {
        for (let i = 0; i < 20; i++) {
            const middle = (pass + fail) / 2;
            if (test(look(middle))) pass = middle;
            else fail = middle;
        }
        return [pass, fail];
    };
    const steps = 240;
    const start = (1.3 - cam.eye[2]) / ray[2];   // from above the highest point
    const step = -1.32 / ray[2] / steps;         // to just under z = 0, where the option is worth nothing
    let above = null;                            // the last place over the block and clear of it
    for (let i = 0; i <= steps; i++) {
        let t = start + step * i;
        let place = look(t);
        if (!place.over) {
            if (above === null) continue;
            t = split(above, t, p => p.over)[0];   // it just left the block: go back to the edge
            place = look(t);
            if (place.height > 0) {
                above = null;
                continue;
            }
        }
        if (place.height > 0) {
            above = t;
            continue;
        }
        if (above === null) {
            above = split(t, t - step, p => p.over)[0];   // it came over the edge within this step
            if (look(above).height <= 0) return null;     // and in through a wall
        }
        return look(split(above, t, p => p.height > 0)[1]);
    }
    return null;
}

// Prices week by week as a line on the surface. Each point is [x, y, z, share of the way along].
// The line stops where it leaves the block.
export function pathOnSurface(sim, prices) {
    const line = [];
    const pointAt = (S, week) => [...at(S, sim.T * (1 - week / sim.steps)), week / sim.steps];
    for (let week = 0; week <= sim.steps; week++) {
        const S = prices[week];
        if (S < LOW || S > HIGH) {
            const edge = S < LOW ? LOW : HIGH;
            const before = prices[week - 1];
            line.push(pointAt(edge, week - 1 + (edge - before) / (S - before)));
            break;
        }
        line.push(pointAt(S, week));
    }
    return line;
}

// A band as rows of points across it, one row a week, and the two lines that bound it.
export function bandOnSurface(sim, band) {
    const inside = S => Math.min(HIGH, Math.max(LOW, S));
    return band.map((ends, week) => {
        const [low, high] = ends.map(inside);
        const share = week / sim.steps;
        const T = sim.T * (1 - share);
        return Array.from({ length: 33 }, (_, i) => [...at(low + (high - low) * i / 32, T), share]);
    });
}
export const bandEdges = (sim, band) => [0, 1].map(side => pathOnSurface(sim, band.map(ends => ends[side])));

// The same points as an SVG path, for the drawing that stands in when there is no WebGL.
export const trace = (cam, points) => points
    .map((point, i) => (i ? 'L' : 'M') + project(cam, point).map(v => v.toFixed(1)).join(' '))
    .join('');

// ─── THE BLOCK ──────────────────────────────────────────────────
// walls: front, right, left, back. shade: how dark and how light the top gets.
const LOOK = {
    light: {
        low: '#FBFAF8', high: '#E7E6E6', ink: '#1B1D26', path: '#7E1433',
        walls: ['#E4E2E1', '#BDBBBE', '#EDEBE9', '#CFCDCF'],
        shade: [0.66, 1.03], shadow: 0.26, tint: 0.1, edge: 0.6,
    },
    dark: {
        low: '#CFCBC6', high: '#EDE9E3', ink: '#23252E', path: '#A51C44',
        walls: ['#8F8B88', '#6B686A', '#B9B5B0', '#7A7779'],
        shade: [0.52, 0.98], shadow: 0.55, tint: 0.13, edge: 0.75,
    },
};
const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);

const TOP_VERTEX = `
layout(location=0) in vec3 place;
layout(location=1) in vec3 normal;
layout(location=2) in vec3 reading;
uniform mat4 matrix;
out vec3 vNormal, vReading;
void main() {
    vNormal = normal;
    vReading = reading;
    gl_Position = matrix * vec4(place, 1);
}`;
const TOP_FRAGMENT = `
in vec3 vNormal, vReading;
out vec4 color;
uniform vec3 low, high, ink;
uniform vec2 shade;
uniform float px;
float line(float v, float every, float w) {
    float d = fwidth(v) * px;
    return 1. - smoothstep((w - .6) * d, (w + .6) * d, abs(fract(v / every - .5) - .5) * every);
}
void main() {
    float light = dot(normalize(vNormal), normalize(vec3(-.55, -.35, .8))) * .5 + .5;
    vec3 base = mix(low, high, pow(clamp(vReading.z / 55., 0., 1.), .8));
    base *= mix(shade.x, shade.y, smoothstep(.5, .98, light));
    float mark = max(line(vReading.x, 10., .5), line(vReading.y, .25, .5)) * .13;
    if (vReading.z > .6) {
        mark = max(mark, line(vReading.z, 5., .5) * .3);
        mark = max(mark, line(vReading.z, 10., .8) * .62);
    }
    color = vec4(mix(base, ink, mark), 1);
}`;

const WALL_VERTEX = `
layout(location=0) in vec3 place;
layout(location=1) in float side;
uniform mat4 matrix;
uniform vec3 walls[4];
out vec3 vColor;
void main() {
    vColor = walls[int(side)];
    gl_Position = matrix * vec4(place, 1);
}`;
const WALL_FRAGMENT = `
in vec3 vColor;
out vec4 color;
void main() { color = vec4(vColor, 1); }`;

const SHADOW_VERTEX = `
layout(location=0) in vec2 corner;
uniform mat4 matrix;
uniform vec4 area;
out vec2 vPlace, vCorner;
void main() {
    vPlace = mix(area.xy, area.zw, corner);
    vCorner = corner;
    gl_Position = matrix * vec4(vPlace, ${FLOOR}, 1);
}`;
const SHADOW_FRAGMENT = `
in vec2 vPlace, vCorner;
out vec4 color;
uniform sampler2D shadowMap;
uniform float strength;
uniform vec2 size;
void main() {
    vec2 away = max(abs(vPlace) - vec2(${HALF_X}, ${HALF_Y}), 0.);
    vec2 margin = min(gl_FragCoord.xy, size - gl_FragCoord.xy) / (size.x * .05);
    float dark = max(texture(shadowMap, vCorner).r, .55 * exp(-length(away) / .05));
    color = vec4(0, 0, 0, dark * strength * smoothstep(0., 1., margin.x) * smoothstep(0., 1., margin.y));
}`;

// A line is drawn piece by piece, each a thin capsule of constant width on screen, so sharp turns stay solid.
const LINE_VERTEX = `
layout(location=0) in vec2 corner;
layout(location=1) in vec4 from;
layout(location=2) in vec4 to;
uniform mat4 matrix;
uniform vec2 halfSize;
uniform float width;
out vec3 vPlace;
out float vShare;
void main() {
    vec4 a = matrix * vec4(from.xyz, 1);
    vec4 b = matrix * vec4(to.xyz, 1);
    vec2 start = a.xy / a.w * halfSize;
    vec2 along = b.xy / b.w * halfSize - start;
    float len = length(along);
    float reach = width * .5 + 1.;
    along = len > 1e-4 ? along / len : vec2(1, 0);
    float x = corner.x < .5 ? -reach : len + reach;
    vPlace = vec3(x, corner.y * reach, len);
    vShare = mix(from.w, to.w, clamp(x / max(len, 1e-4), 0., 1.));
    vec2 spot = start + along * x + vec2(-along.y, along.x) * corner.y * reach;
    gl_Position = vec4(spot / halfSize, 0, 1);
}`;
const LINE_FRAGMENT = `
in vec3 vPlace;
in float vShare;
out vec4 color;
uniform float width, until, alpha;
uniform vec3 tint;
void main() {
    if (vShare > until) discard;
    float away = length(vec2(vPlace.x - clamp(vPlace.x, 0., vPlace.z), vPlace.y));
    float cover = clamp(width * .5 + .5 - away, 0., 1.) * alpha;
    color = vec4(tint * cover, cover);
}`;

const BAND_VERTEX = `
layout(location=0) in vec4 point;
uniform mat4 matrix;
out float vShare;
void main() {
    vShare = point.w;
    gl_Position = matrix * vec4(point.xyz, 1);
}`;
const BAND_FRAGMENT = `
in float vShare;
out vec4 color;
uniform float until, alpha;
uniform vec3 tint;
void main() {
    if (vShare > until) discard;
    color = vec4(tint * alpha, alpha);
}`;

// The four sides of the block, each walked from 0 to 1 as [stock price, time left].
const SIDES = [
    u => [LOW + (HIGH - LOW) * u, 0],
    u => [HIGH, u],
    u => [LOW, u],
    u => [LOW + (HIGH - LOW) * u, 1],
];
const SIDE_STEPS = 70;

// The two triangles between vertex n, the one before it, and the two in the row above them.
const square = (n, columns) => [n - columns - 1, n - columns, n - 1, n - columns, n, n - 1];

// The top has a vertex every half unit of stock price, so the fold at the strike falls on one. Time is spaced
// as a square, so the fold at expiry stays crisp. The normals are the exact slopes.
function topMesh() {
    const columns = 141;
    const rows = 81;
    const vertices = [];
    const triangles = [];
    for (let row = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++) {
            const S = LOW + (HIGH - LOW) * column / (columns - 1);
            const T = (row / (rows - 1)) ** 2;
            const option = call(S, T);
            const nx = -option.delta * UP * (HIGH - LOW) / (2 * HALF_X);
            const ny = -option.decay * UP / (2 * HALF_Y);
            const length = Math.hypot(nx, ny, 1);
            vertices.push(...at(S, T), nx / length, ny / length, 1 / length, S, T, option.price);
            if (row && column) triangles.push(...square(row * columns + column, columns));
        }
    }
    return [vertices, triangles];
}

function wallMesh() {
    const vertices = [];
    const triangles = [];
    SIDES.forEach((walk, side) => {
        for (let i = 0; i <= SIDE_STEPS; i++) {
            const [x, y, z] = at(...walk(i / SIDE_STEPS));
            const n = vertices.length / 4;
            vertices.push(x, y, z, side, x, y, FLOOR, side);
            if (i) triangles.push(n - 2, n - 1, n, n - 1, n + 1, n);
        }
    });
    return [vertices, triangles];
}

// The shadow never changes, so it is worked out once: from each spot on the floor, walk toward the light.
function shadowMap(width, height) {
    const grid = 96;
    const heights = new Float32Array(grid * grid);
    for (let j = 0; j < grid; j++) {
        for (let i = 0; i < grid; i++) {
            heights[j * grid + i] = at(LOW + (HIGH - LOW) * i / (grid - 1), j / (grid - 1))[2];
        }
    }
    const nearest = v => Math.min(grid - 1, Math.max(0, Math.round((v + 1) / 2 * (grid - 1))));
    const soft = (blur, v) => {
        const t = Math.min(1, Math.max(0, (v + blur) / (2 * blur)));
        return t * t * (3 - 2 * t);
    };
    const light = [-0.72, -0.18, 0.62];
    const [lx, ly, lz] = light.map(v => v / Math.hypot(...light));
    const shadeAt = (x, y) => {
        let shade = 0;
        for (let i = 1; i <= 48 && shade < 1; i++) {
            const t = i * 0.045;
            const blur = 0.02 + t * 0.1;
            const px = x + lx * t;
            const py = y + ly * t;
            const inside = Math.min(HALF_X - Math.abs(px), HALF_Y - Math.abs(py));
            if (inside < -blur) continue;
            const surface = heights[nearest(py / HALF_Y) * grid + nearest(px / HALF_X)];
            shade = Math.max(shade, soft(blur, inside) * soft(blur, surface - FLOOR - lz * t));
        }
        return shade;
    };
    const [x0, y0, x1, y1] = SHADOW_AREA;
    const map = new Uint8Array(width * height);
    for (let j = 0; j < height; j++) {
        for (let i = 0; i < width; i++) {
            const x = x0 + (x1 - x0) * (i + 0.5) / width;
            const y = y0 + (y1 - y0) * (j + 0.5) / height;
            map[j * width + i] = shadeAt(x, y) * 255;
        }
    }
    return map;
}

// The camera as one matrix, for the part of the picture plane that the canvas shows: x, y, width, height.
function matrixFor({ forward, right, up, eye }, [left, top, width, height]) {
    const near = 1;
    const far = 20;
    const depth = (far + near) / (far - near);
    const onCanvas = (axis, zoom, shift) => axis.map((v, i) => v * zoom + forward[i] * shift);
    const rows = [
        onCanvas(right, 2 * ZOOM / width, (PLANE_W - 2 * left) / width - 1),
        onCanvas(up, 2 * ZOOM / height, 1 - (PLANE_H - 2 * top) / height),
        forward.map(v => v * depth),
        forward,
    ].map(row => [...row, -dot(row, eye)]);
    rows[2][3] -= 2 * far * near / (far - near);
    return new Float32Array([0, 1, 2, 3].flatMap(column => rows.map(row => row[column])));
}

// Returns null when the browser has no WebGL2.
export function createBlock(canvas) {
    const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true });
    if (!gl) return null;

    const shader = (type, source) => {
        const made = gl.createShader(type);
        gl.shaderSource(made, '#version 300 es\nprecision highp float;' + source);
        gl.compileShader(made);
        return made;
    };
    const program = (vertex, fragment) => {
        const made = gl.createProgram();
        gl.attachShader(made, shader(gl.VERTEX_SHADER, vertex));
        gl.attachShader(made, shader(gl.FRAGMENT_SHADER, fragment));
        gl.linkProgram(made);
        if (!gl.getProgramParameter(made, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(made));
        const uniforms = {};
        for (let i = 0; i < gl.getProgramParameter(made, gl.ACTIVE_UNIFORMS); i++) {
            const { name } = gl.getActiveUniform(made, i);
            uniforms[name.replace('[0]', '')] = gl.getUniformLocation(made, name);
        }
        return { made, uniforms };
    };

    // Triangles. widths are the sizes of the vertex attributes, in numbers.
    const mesh = widths => {
        const array = gl.createVertexArray();
        const vertexBuffer = gl.createBuffer();
        const indexBuffer = gl.createBuffer();
        const stride = widths.reduce((a, b) => a + b) * 4;
        let count = 0;
        let offset = 0;
        gl.bindVertexArray(array);
        gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
        widths.forEach((width, i) => {
            gl.enableVertexAttribArray(i);
            gl.vertexAttribPointer(i, width, gl.FLOAT, false, stride, offset);
            offset += width * 4;
        });
        return {
            set([vertices, triangles]) {
                gl.bindVertexArray(array);
                gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
                gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.DYNAMIC_DRAW);
                gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(triangles), gl.DYNAMIC_DRAW);
                count = triangles.length;
            },
            draw() {
                gl.bindVertexArray(array);
                gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);
            },
        };
    };

    // Lines. Each is a list of points [x, y, z, share of the way along].
    const strokes = () => {
        const array = gl.createVertexArray();
        const corners = gl.createBuffer();
        const pieces = gl.createBuffer();
        let count = 0;
        gl.bindVertexArray(array);
        gl.bindBuffer(gl.ARRAY_BUFFER, corners);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, -1, 1, -1, 0, 1, 1, 1]), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, pieces);
        for (const end of [1, 2]) {
            gl.enableVertexAttribArray(end);
            gl.vertexAttribPointer(end, 4, gl.FLOAT, false, 32, (end - 1) * 16);
            gl.vertexAttribDivisor(end, 1);
        }
        return {
            set(lines) {
                const values = lines.flatMap(line =>
                    line.slice(1).flatMap((point, i) => [...line[i], ...point]));
                gl.bindBuffer(gl.ARRAY_BUFFER, pieces);
                gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(values), gl.DYNAMIC_DRAW);
                count = values.length / 8;
            },
            draw() {
                gl.bindVertexArray(array);
                gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
            },
        };
    };

    const programs = {
        top: program(TOP_VERTEX, TOP_FRAGMENT),
        wall: program(WALL_VERTEX, WALL_FRAGMENT),
        shadow: program(SHADOW_VERTEX, SHADOW_FRAGMENT),
        line: program(LINE_VERTEX, LINE_FRAGMENT),
        band: program(BAND_VERTEX, BAND_FRAGMENT),
    };
    const top = mesh([3, 3, 3]);
    const walls = mesh([3, 1]);
    const ground = mesh([2]);
    const bands = mesh([4]);
    const outline = strokes();
    const bounds = strokes();
    const paths = strokes();
    const ends = strokes();
    const walked = walk => Array.from({ length: SIDE_STEPS + 1 }, (_, i) => [...at(...walk(i / SIDE_STEPS)), 0]);
    top.set(topMesh());
    walls.set(wallMesh());
    ground.set([[0, 0, 1, 0, 0, 1, 1, 1], [0, 1, 2, 1, 3, 2]]);
    outline.set(SIDES.map(walked));

    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 168, 114, 0, gl.RED, gl.UNSIGNED_BYTE, shadowMap(168, 114));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    return {
        // Waits until the drawing is really done, so that it can be timed.
        finish() {
            gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
        },

        setSimulation(sim) {
            const lines = sim.paths.map(path => pathOnSurface(sim, path));
            const arrived = lines.map(line => line.at(-1)).filter(point => point[3] > 0.999);
            paths.set(lines);
            ends.set(arrived.map(point => [point, point]));   // a dot where a path reaches expiry
            bounds.set(sim.bands.flatMap(band => bandEdges(sim, band)));

            const vertices = [];
            const triangles = [];
            for (const band of sim.bands) {
                bandOnSurface(sim, band).forEach((points, row) => points.forEach((point, column) => {
                    if (row && column) triangles.push(...square(vertices.length / 4, points.length));
                    vertices.push(...point);
                }));
            }
            bands.set([vertices, triangles]);
        },

        // until: how far along the paths are drawn, 0 to 1. px: canvas pixels to a CSS pixel.
        draw({ cam, view, dark, until, px }) {
            const look = LOOK[dark ? 'dark' : 'light'];
            const { width, height } = canvas;
            const matrix = matrixFor(cam, view);
            const use = ({ made, uniforms }) => {
                gl.useProgram(made);
                gl.uniformMatrix4fv(uniforms.matrix, false, matrix);
                return uniforms;
            };
            gl.viewport(0, 0, width, height);
            gl.clearColor(0, 0, 0, 0);
            gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
            gl.enable(gl.BLEND);
            gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

            gl.disable(gl.DEPTH_TEST);
            const shadow = use(programs.shadow);
            gl.uniform4f(shadow.area, ...SHADOW_AREA);
            gl.uniform1f(shadow.strength, look.shadow);
            gl.uniform2f(shadow.size, width, height);
            ground.draw();

            gl.enable(gl.DEPTH_TEST);
            const wall = use(programs.wall);
            gl.uniform3fv(wall.walls, look.walls.flatMap(rgb));
            walls.draw();
            const surface = use(programs.top);
            gl.uniform3fv(surface.low, rgb(look.low));
            gl.uniform3fv(surface.high, rgb(look.high));
            gl.uniform3fv(surface.ink, rgb(look.ink));
            gl.uniform2f(surface.shade, ...look.shade);
            gl.uniform1f(surface.px, px);
            top.draw();

            // From every angle the block can be turned to, the whole top faces the reader, so nothing on it is
            // ever hidden and its lines need no depth test. That keeps them from flickering in and out of it.
            gl.disable(gl.DEPTH_TEST);
            if (until > 0) {
                const band = use(programs.band);
                gl.uniform3fv(band.tint, rgb(look.path));
                gl.uniform1f(band.alpha, look.tint);
                gl.uniform1f(band.until, until);
                bands.draw();
            }
            const line = use(programs.line);
            gl.uniform2f(line.halfSize, width / 2, height / 2);
            const drawLines = (lines, color, lineWidth, alpha) => {
                gl.uniform3fv(line.tint, rgb(color));
                gl.uniform1f(line.width, lineWidth * px);
                gl.uniform1f(line.alpha, alpha);
                gl.uniform1f(line.until, until);
                lines.draw();
            };
            drawLines(outline, look.ink, 1, 0.55);
            if (until > 0) {
                drawLines(bounds, look.path, 1, look.edge);
                drawLines(paths, look.path, 1.25, 1);
                drawLines(ends, look.path, 5.5, 1);
            }
        },
    };
}
