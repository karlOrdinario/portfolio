// Draws the plank, the wedge and the two pieces. It keeps no state: every call draws the view it is given.

const LIGHT = normalize([-0.4, -0.86, 0.92]);
const EYE_DISTANCE = 34;
const FLOATS_PER_BOX = 12;
const PIECE = 0;
const WOOD = 1;
const STEEL = 2;

const VERTEX = `#version 300 es
precision highp float;
layout(location=0) in vec3 corner;
layout(location=1) in vec3 normal;
layout(location=2) in vec3 centre;
layout(location=3) in vec3 halfSize;
layout(location=4) in vec3 colour;
layout(location=5) in vec3 traits;
uniform mat4 view;
uniform vec2 turn;
uniform float pivot;
out vec3 world, local, face, size, paint, kind;
void main() {
  local = corner * halfSize;
  face = normal;
  size = halfSize;
  paint = colour;
  kind = traits;
  vec3 p = centre + local;
  if (traits.y > .5) p = vec3(p.x * turn.x - p.z * turn.y, p.y, p.x * turn.y + p.z * turn.x + pivot);
  world = p;
  gl_Position = view * vec4(p, 1.);
}`;

const SOLID = (reach) => `#version 300 es
precision highp float;
precision highp sampler2DShadow;
in vec3 world, local, face, size, paint, kind;
uniform sampler2DShadow shadowMap;
uniform mat4 lightView;
uniform vec3 eye, light;
uniform vec2 turn;
uniform float dark, cell;
out vec4 result;

vec3 turned(vec3 v) {
  return kind.y > .5 ? vec3(v.x * turn.x - v.z * turn.y, v.y, v.x * turn.y + v.z * turn.x) : v;
}
float hash(vec2 p) {
  return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3. - 2. * f);
  float low = mix(hash(i), hash(i + vec2(1., 0.)), f.x);
  float high = mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), f.x);
  return mix(low, high, f.y);
}
float lit(vec3 p) {
  float sum = 0.;
  for (int i = -${reach}; i <= ${reach}; i++) {
    for (int j = -${reach}; j <= ${reach}; j++) {
      vec2 offset = vec2(float(i), float(j)) * ${(0.0033 / reach).toFixed(5)};
      sum += textureLod(shadowMap, vec3(p.xy + offset, p.z - .0008), 0.);
    }
  }
  return sum / ${((2 * reach + 1) ** 2).toFixed(1)};
}
float sawMark(float along) {
  float away = abs(fract(along / cell + .5) - .5) * cell;
  float blur = fwidth(along) * 1.2;
  return 1. - smoothstep(.006, .006 + blur, away);
}
void main() {
  vec3 n = face;
  vec3 c = paint;
  vec3 toEdge = size - abs(local);
  float across = sawMark(local.x + size.x);
  float up = sawMark(local.z + size.z);
  if (kind.x > 0.) {
    vec3 bend = clamp(1. - toEdge / kind.x, 0., 1.) * (1. - abs(face));
    n = normalize(face + sign(local) * bend * bend * 1.1);
  }
  if (kind.z < .5) {
    across *= step(abs(face.x), .5) * step(.03, toEdge.x);
    up *= step(abs(face.z), .5) * step(.03, toEdge.z);
    c *= 1. - .26 * max(across, up);
    c *= mix(.84, 1., smoothstep(0., .09, local.z + size.z));
  } else if (kind.z < 1.5) {
    vec2 g = abs(face.y) > .5 ? local.xz : local.xy;
    float grain = noise(vec2(g.x * .9, g.y * 26.)) * .6 + noise(vec2(g.x * 5., g.y * 90.)) * .4;
    c *= .90 + .17 * grain;
  }
  n = turned(n);
  vec4 shade = lightView * vec4(world + turned(face) * .05, 1.);
  float visible = lit(shade.xyz / shade.w * .5 + .5);
  float facing = max(dot(n, light), 0.);
  vec3 halfway = normalize(normalize(eye - world) + light);
  float shine = pow(max(dot(n, halfway), 0.), 50.) * (kind.z > 1.5 ? .35 : .10) * visible;
  vec3 ambient = mix(vec3(.53, .56, .60), vec3(.36, .39, .45), dark) * (.84 + .22 * n.z);
  vec3 key = mix(vec3(.66, .64, .60), vec3(.74, .72, .68), dark);
  result = vec4(c * (ambient + key * facing * visible) + shine, 1.);
}`;

const DEPTH = `#version 300 es
precision highp float;
out vec4 result;
void main() {
  result = vec4(1.);
}`;

const TABLE_VERTEX = `#version 300 es
precision highp float;
layout(location=0) in vec2 spot;
uniform mat4 view, lightView;
out vec4 shade;
out vec2 place;
void main() {
  place = spot;
  shade = lightView * vec4(spot, 0., 1.);
  gl_Position = view * vec4(spot, 0., 1.);
}`;

const TABLE = (reach) => `#version 300 es
precision highp float;
precision highp sampler2DShadow;
in vec4 shade;
in vec2 place;
uniform sampler2DShadow shadowMap;
uniform vec2 foot;
uniform float strength;
out vec4 result;
void main() {
  vec3 p = shade.xyz / shade.w * .5 + .5;
  float sum = 0.;
  for (int i = -${reach}; i <= ${reach}; i++) {
    for (int j = -${reach}; j <= ${reach}; j++) {
      vec2 offset = vec2(float(i), float(j)) * ${(0.016 / reach).toFixed(5)};
      sum += textureLod(shadowMap, vec3(p.xy + offset, p.z - .001), 0.);
    }
  }
  float covered = 1. - sum / ${((2 * reach + 1) ** 2).toFixed(1)};
  float contact = .7 * exp(-length(max(abs(place) - foot, vec2(0.))) / .05);
  result = vec4(0., 0., 0., max(covered, contact) * strength);
}`;

function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function normalize(a) {
  const length = Math.hypot(...a);
  return a.map((v) => v / length);
}

function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function multiply(a, b) {
  const out = new Float32Array(16);
  for (let column = 0; column < 4; column++) {
    for (let row = 0; row < 4; row++) {
      for (let k = 0; k < 4; k++) out[column * 4 + row] += a[k * 4 + row] * b[column * 4 + k];
    }
  }
  return out;
}

function lookFrom(eye, forward, above) {
  const right = normalize(cross(forward, above));
  const up = cross(right, forward);
  const columns = [0, 1, 2].flatMap((i) => [right[i], up[i], -forward[i], 0]);
  return [...columns, -dot(right, eye), -dot(up, eye), dot(forward, eye), 1];
}

// The camera is nearly level and far away, so the plank reads as a line drawn across the page.
// The level plank's top edge lands on the same page line as in the flat drawing.
function camera(shape, width, height) {
  const pitch = (shape.pitch * Math.PI) / 180;
  const forward = [0, Math.cos(pitch), -Math.sin(pitch)];
  const plankTop = shape.wedge.height + shape.plank.thickness;
  const tall = shape.above + shape.below;
  const aim = [0, 0, plankTop + (shape.above - tall / 2) / Math.cos(pitch)];
  const eye = aim.map((v, i) => v - forward[i] * EYE_DISTANCE);
  const zoom = (2 * EYE_DISTANCE) / tall;
  const near = 20;
  const far = 60;
  const depth = [(far + near) / (near - far), (2 * far * near) / (near - far)];
  const lens = [(zoom * height) / width, 0, 0, 0, 0, zoom, 0, 0, 0, 0, depth[0], -1, 0, 0, depth[1], 0];
  return { eye, view: multiply(lens, lookFrom(eye, forward, [0, 0, 1])) };
}

function lamp(shape) {
  const reach = 1 / (shape.plank.length * 0.585);
  const lens = [reach, 0, 0, 0, 0, reach, 0, 0, 0, 0, -1 / 11, 0, 0, 0, -12 / 11, 1];
  return multiply(lens, lookFrom(LIGHT.map((v) => v * 12), LIGHT.map((v) => -v), [0, 1, 0]));
}

function boxMesh() {
  const out = [];
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]];
  for (const axis of [0, 1, 2]) {
    for (const side of [-1, 1]) {
      const normal = [0, 0, 0];
      normal[axis] = side;
      for (const [a, b] of corners) {
        const point = [...normal];
        point[(axis + 1) % 3] = a;
        point[(axis + 2) % 3] = b;
        out.push(...point, ...normal);
      }
    }
  }
  return out;
}

function wedgeMesh({ width, height }) {
  const out = [];
  const slope = normalize([height, 0, width / 2]);
  const triangle = (points, normal) => points.forEach((p) => out.push(...p, ...normal));
  for (const y of [-1, 1]) triangle([[-1, y, -1], [1, y, -1], [0, y, 1]], [0, y, 0]);
  for (const x of [-1, 1]) {
    const normal = [x * slope[0], 0, slope[2]];
    triangle([[x, -1, -1], [x, 1, -1], [0, 1, 1]], normal);
    triangle([[x, -1, -1], [0, 1, 1], [0, -1, 1]], normal);
  }
  return out;
}

const halves = (sizes) => sizes.map((v) => v / 2);

function boxesFor({ price, lost, margin }, shape, palette) {
  const { point, arm, depth, plank } = shape;
  const boxes = [
    0, 0, plank.thickness / 2, ...halves([plank.length, plank.width, plank.thickness]),
    ...palette.plank, 0.02, 1, WOOD,
  ];
  const addPiece = (x, long, tall, colour) => {
    if (long === 0) return;
    const sizes = halves([long * point, depth, tall * point]);
    boxes.push(x, 0, plank.thickness + sizes[2], ...sizes, ...colour, 0.014, 1, PIECE);
  };
  addPiece(-arm, 100 - lost, price, palette.gain);
  addPiece(arm, lost, margin, palette.loss);
  return new Float32Array(boxes);
}

function wedgeFor({ wedge }, palette) {
  const sizes = halves([wedge.width, wedge.depth, wedge.height]);
  return new Float32Array([0, 0, sizes[2], ...sizes, ...palette.wedge, 0, 0, STEEL]);
}

function createProgram(gl, vertexSource, fragmentSource) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertexSource], [gl.FRAGMENT_SHADER, fragmentSource]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) console.warn(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('The balance could not be prepared for 3D.');
  const uniforms = {};
  for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
    const { name } = gl.getActiveUniform(program, i);
    uniforms[name] = gl.getUniformLocation(program, name);
  }
  return { program, uniforms };
}

function createShadowMap(gl, size) {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT32F, size, size);
  const settings = [
    [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
    [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
    [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE],
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
  ];
  for (const [name, value] of settings) gl.texParameteri(gl.TEXTURE_2D, name, value);
  const frame = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, texture, 0);
  return { frame, size };
}

function createSolid(gl) {
  const vao = gl.createVertexArray();
  const mesh = gl.createBuffer();
  const instances = gl.createBuffer();
  let vertices = 0;
  let count = 0;
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, mesh);
  for (const slot of [0, 1]) {
    gl.enableVertexAttribArray(slot);
    gl.vertexAttribPointer(slot, 3, gl.FLOAT, false, 24, slot * 12);
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, instances);
  for (const slot of [2, 3, 4, 5]) {
    gl.enableVertexAttribArray(slot);
    gl.vertexAttribPointer(slot, 3, gl.FLOAT, false, FLOATS_PER_BOX * 4, (slot - 2) * 12);
    gl.vertexAttribDivisor(slot, 1);
  }
  return {
    setMesh(data) {
      gl.bindBuffer(gl.ARRAY_BUFFER, mesh);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
      vertices = data.length / 6;
    },
    setInstances(data) {
      gl.bindBuffer(gl.ARRAY_BUFFER, instances);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
      count = data.length / FLOATS_PER_BOX;
    },
    draw() {
      gl.bindVertexArray(vao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, vertices, count);
    },
  };
}

function createTable(gl) {
  const vao = gl.createVertexArray();
  const buffer = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  return {
    fit({ plank }) {
      const left = -plank.length / 2 - 0.8;
      const right = plank.length / 2 + 1.9;
      const near = -1.4;
      const far = 4.8;
      const corners = new Float32Array([left, near, right, near, left, far, right, far]);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, corners, gl.STATIC_DRAW);
    },
    draw() {
      gl.bindVertexArray(vao);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
  };
}

// Returns null when the browser cannot draw it, so the page keeps its flat drawing.
export function createScene(canvas, { small }) {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true });
  if (!gl) return null;

  const reach = small ? 2 : 3;
  const solid = createProgram(gl, VERTEX, SOLID(reach));
  const depth = createProgram(gl, VERTEX, DEPTH);
  const table = createProgram(gl, TABLE_VERTEX, TABLE(small ? 4 : 5));
  const shadow = createShadowMap(gl, small ? 1024 : 2048);
  const boxes = createSolid(gl);
  const wedge = createSolid(gl);
  const ground = createTable(gl);
  boxes.setMesh(boxMesh());
  gl.enable(gl.DEPTH_TEST);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  let shape = null;
  let lightView = null;

  const setShape = (next) => {
    if (next === shape) return;
    shape = next;
    lightView = lamp(shape);
    wedge.setMesh(wedgeMesh(shape.wedge));
    ground.fit(shape);
  };

  const use = ({ program, uniforms }, view, angle) => {
    gl.useProgram(program);
    gl.uniformMatrix4fv(uniforms.view, false, view);
    if (uniforms.lightView) gl.uniformMatrix4fv(uniforms.lightView, false, lightView);
    if (uniforms.turn) gl.uniform2f(uniforms.turn, Math.cos(angle), Math.sin(angle));
    if (uniforms.pivot) gl.uniform1f(uniforms.pivot, shape.wedge.height);
    return uniforms;
  };

  return {
    // `tilt` is in degrees, positive when the left end is down.
    draw({ setting, tilt, shape: nextShape, palette, dark }) {
      setShape(nextShape);
      const angle = (tilt * Math.PI) / 180;
      const { eye, view } = camera(shape, canvas.width, canvas.height);
      boxes.setInstances(boxesFor(setting, shape, palette));
      wedge.setInstances(wedgeFor(shape, palette));

      gl.disable(gl.BLEND);
      gl.bindFramebuffer(gl.FRAMEBUFFER, shadow.frame);
      gl.viewport(0, 0, shadow.size, shadow.size);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      use(depth, lightView, angle);
      boxes.draw();
      wedge.draw();

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const lit = use(solid, view, angle);
      gl.uniform3fv(lit.eye, eye);
      gl.uniform3fv(lit.light, LIGHT);
      gl.uniform1f(lit.dark, dark ? 1 : 0);
      gl.uniform1f(lit.cell, shape.point * 10);
      boxes.draw();
      wedge.draw();

      gl.enable(gl.BLEND);
      const cast = use(table, view, angle);
      gl.uniform2f(cast.foot, ...halves([shape.wedge.width, shape.wedge.depth]));
      gl.uniform1f(cast.strength, dark ? 0.55 : 0.3);
      ground.draw();
    },
    // Waits for the graphics chip, so the time a frame really takes can be measured.
    finish() {
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    },
  };
}
