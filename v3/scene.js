/* The relief model: five hills cut from stacked card, drawn by one fragment shader.
   Heights are counted, not drawn by hand. The Nestlé internship and each main project add three
   sheets to their hill, every other project adds one, so the sheets on a hill can be counted
   back to the work. The same field makes the flat map in index.html. */
const Relief = (() => {
  // item: [x, y, sheets, spread]
  // flag: where the label stands on the hill
  // gain: scales the hill so its summit carries exactly the sum of its sheets
  const HILLS = [
    {
      key: 'commercial', gain: 1.3769, warp: [-5.9, 3.4], flag: [-.56, .33],
      items: [[-.66, .42, 3, .22], [-.40, .20, 3, .20]],
    },
    {
      key: 'finance', gain: 1.4823, warp: [2.3, 3.2], flag: [.38, .36],
      items: [[.26, .40, 3, .23], [.56, .24, 3, .21]],
    },
    {
      key: 'data', gain: 2.1699, warp: [6.7, -3.2], flag: [.76, -.40],
      items: [
        [.74, -.40, 3, .20], [.98, -.58, 1, .17], [.50, -.62, 1, .17],
        [1.04, -.24, 1, .16], [.60, -.18, 1, .16],
      ],
    },
    {
      key: 'cloud', gain: 2.1291, warp: [-2.7, -2.9], flag: [-.10, -.46],
      items: [[-.30, -.36, 1, .19], [-.02, -.52, 1, .20], [-.24, -.70, 1, .18], [.10, -.28, 1, .17]],
    },
    {
      key: 'coursework', gain: 2.3431, warp: [-9.2, -2.4], flag: [-.94, -.42],
      items: [[-1.02, -.30, 1, .19], [-.80, -.52, 1, .19], [-1.08, -.66, 1, .18], [-.86, -.12, 1, .16]],
    },
  ];

  // The board, half its width and height, and the slightly larger area the height field covers.
  const BOARD = [1.25, .97];
  const SPAN = [1.35, 1.07];
  const SHEETS = 8;     // the board and seven sheets
  const THICK = .030;   // of one sheet
  const GAP = .13;      // between two sheets when the stack is fully open

  // The camera: distance, half the field of view, and the two angles it looks from.
  const DIST = 5.2;
  const TAN = .285;
  const YAW = -30;
  const PITCH = 50;
  const RAD = Math.PI / 180;

  // How far the stack is open, 0 to 1: at rest, scrolled away, while arriving, without motion.
  const REST = .24;
  const OPEN = .85;
  const ENTER = .60;
  const STILL = .45;

  const sheetZ = (i, open) => i * (THICK + open * GAP);

  // One hill: smooth mounds on a gently bent grid, so the cut lines look hand drawn.
  function mound(hill, x, y) {
    const bentX = x + .045 * Math.sin(y * 6 + hill.warp[0]);
    const bentY = y + .045 * Math.sin(x * 7 + hill.warp[1]);
    let height = 0;
    for (let i = 0; i < hill.items.length; i++) {
      const item = hill.items[i];
      const dx = bentX - item[0];
      const dy = bentY - item[1];
      const k = 1 - (dx * dx + dy * dy) / (7.4 * item[3] * item[3]);
      if (k > 0) height += item[2] * k * k * k;
    }
    return height * hill.gain;
  }

  // Height in sheets. Sheet i covers every place where this is at least i - 0.5.
  function field(x, y) {
    let sum = 0;
    for (let i = 0; i < HILLS.length; i++) {
      const height = mound(HILLS[i], x, y);
      if (height) sum += height * Math.sqrt(height);
    }
    if (!sum) return 0;
    const ripple = 1 + .07 * Math.sin(x * 7.4 + 1.7 * Math.sin(y * 5.3)) + .05 * Math.sin(y * 10.3 + x * 4.6);
    return Math.cbrt(sum * sum) * ripple;
  }

  // How much of a place belongs to each hill, 0 to 1. Soft borders run along the valleys.
  function shares(x, y) {
    const weights = HILLS.map(hill => {
      let most = 0;
      for (const [a, b, , spread] of hill.items) {
        most = Math.max(most, 1 / (.02 + ((x - a) ** 2 + (y - b) ** 2) / (spread * spread)));
      }
      return most ** 3;
    });
    const total = weights.reduce((a, b) => a + b);
    return weights.map(w => w / total);
  }

  // The top sheet at a place: 0 is the board, -1 is beside it.
  function sheetAt(x, y) {
    if (Math.abs(x) >= BOARD[0] || Math.abs(y) >= BOARD[1]) return -1;
    return Math.max(0, Math.min(SHEETS - 1, Math.floor(field(x, y) + .5)));
  }

  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

  function camera(open, yaw, pitch) {
    const y = yaw * RAD;
    const p = pitch * RAD;
    const aim = .05 + open * .42;
    const forward = [-Math.sin(y) * Math.cos(p), Math.cos(y) * Math.cos(p), -Math.sin(p)];
    const right = [Math.cos(y), Math.sin(y), 0];
    const up = [
      right[1] * forward[2] - right[2] * forward[1],
      right[2] * forward[0] - right[0] * forward[2],
      right[0] * forward[1] - right[1] * forward[0],
    ];
    const eye = [-forward[0] * DIST, -forward[1] * DIST, aim - forward[2] * DIST];

    // A point of the model to 0..1 across and down the canvas.
    function project(x, y, z, aspect) {
      const q = [x - eye[0], y - eye[1], z - eye[2]];
      const k = dot(q, forward) * TAN * 2;
      return [dot(q, right) / k / aspect + .5, .5 - dot(q, up) / k];
    }

    // A place on the canvas, 0..1, to the hill under it, or -1.
    function hillAt(u, v, aspect) {
      const a = (u * 2 - 1) * TAN * aspect;
      const b = (1 - v * 2) * TAN;
      const ray = [0, 1, 2].map(i => forward[i] + right[i] * a + up[i] * b);
      for (let i = SHEETS - 1; i > 0; i--) {
        const t = (sheetZ(i, open) + THICK - eye[2]) / ray[2];
        const x = eye[0] + ray[0] * t;
        const y = eye[1] + ray[1] * t;
        if (sheetAt(x, y) >= i) {
          const part = shares(x, y);
          return part.indexOf(Math.max(...part));
        }
      }
      return -1;
    }

    return { eye, right, up, forward, project, hillAt };
  }

  const VERTEX = `#version 300 es
in vec2 corner;
out vec2 v;
void main() {
  v = corner;
  gl_Position = vec4(corner, 0., 1.);
}`;

  // Every number has a decimal point: the Windows shader compiler refuses vec2(x, 0).
  const FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 v;
out vec4 result;

uniform sampler2D heights;   // height in sheets, and its two slopes
uniform sampler2D borders;   // which hill a place belongs to
uniform vec3 eye, right, up, forward;
uniform vec3 page;           // page colour
uniform vec3 card[${SHEETS}];
uniform vec2 lens;
uniform float open, pixel, dark;
uniform float picked[5];

const int N = ${SHEETS};
const vec2 BOARD = vec2(${BOARD});
const vec2 SPAN = vec2(${SPAN});
const float THICK = ${THICK.toFixed(3)};

vec3 heightAt(vec2 p) {
  return textureLod(heights, p / SPAN * .5 + .5, 0.).xyz;
}
float bottomOf(int i) {
  return float(i) * (THICK + open * ${GAP});
}
float onBoard(vec2 p, float w) {
  vec2 d = BOARD - abs(p);
  return smoothstep(-w, w, min(d.x, d.y));
}
// 1 where sheet i covers the place, with an edge w wide
float onSheet(vec3 h, int i, float w) {
  return i == 0 ? 1. : smoothstep(-w, w, (h.x - float(i) + .5) / max(length(h.yz), 1.4));
}
float covers(vec2 p, int i, float w) {
  float board = onBoard(p, w);
  return board <= 0. ? 0. : board * onSheet(heightAt(p), i, w);
}
float grain(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

void main() {
  vec3 ray = normalize(forward + right * v.x * lens.x + up * v.y * lens.y);
  vec3 light = normalize(vec3(-.62, .50, .95));
  vec2 slant = light.xy / light.z;
  vec3 color = vec3(0.);
  float alpha = 0.;

  // From the highest sheet down, until the picture is opaque.
  for (int i = N - 1; i >= 0; i--) {
    float top = bottomOf(i) + THICK;
    float t = (top - eye.z) / ray.z;
    float w = t * pixel;
    vec2 p = (eye + ray * t).xy;
    vec2 p2 = (eye + ray * ((bottomOf(i) - eye.z) / ray.z)).xy;
    float board = onBoard(p, w);
    float board2 = onBoard(p2, w);
    if (board <= 0. && board2 <= 0.) continue;

    // the face of the sheet
    vec3 h = heightAt(p);
    float face = board * onSheet(h, i, w);
    if (face > .001) {
      float shade = 0.;
      for (int j = i + 1; j < N; j++) {
        float rise = bottomOf(j) + THICK * .5 - top;
        shade = max(shade, covers(p + slant * rise, j, .004 + rise * .20));
        if (shade > .98) break;
      }
      float slope = length(h.yz);
      float crease = 0.;
      if (i < N - 1) {
        float away = max(0., (float(i) + .5 - h.x) / max(slope, 1.4));
        crease = exp(-away / .028) * .30 * smoothstep(1.4, 5., slope) / (1. + open * 7.);
      }
      vec3 paper = card[i] * (1. + (grain(floor(p * 420.)) - .5) * .022);
      vec3 shadow = mix(vec3(.50, .56, .60), vec3(.30, .36, .36), dark);
      paper *= mix(vec3(1.), shadow, shade * .86) * (1. - crease);
      color += (1. - alpha) * face * paper;
      alpha += (1. - alpha) * face;
      if (alpha > .995) break;
    }

    // the cut edge: the ray passed the face but meets the sheet lower down
    vec3 h2 = heightAt(p2);
    float edge = max(board2 * onSheet(h2, i, w), covers((p + p2) * .5, i, w));
    if (edge > .001) {
      vec2 d = BOARD - abs(p2);
      vec2 normal = -normalize(h2.yz + 1e-5);
      if (min(d.x, d.y) < .012) normal = d.x < d.y ? vec2(sign(p2.x), 0.) : vec2(0., sign(p2.y));
      float lit = clamp(dot(normal, normalize(light.xy)) * .5 + .5, 0., 1.);
      vec3 core = mix(card[i], vec3(.98, .97, .93), mix(.42, .16, dark)) * mix(.55, 1.02, lit);
      color += (1. - alpha) * edge * core;
      alpha += (1. - alpha) * edge;
      if (alpha > .995) break;
    }
  }

  // the shadow on the table
  if (alpha < .995) {
    vec2 p = (eye + ray * (-eye.z / ray.z)).xy;
    float shade = 0.;
    for (int j = 0; j < N; j++) {
      float rise = bottomOf(j) + THICK * .5;
      float w = .010 + rise * .16;
      vec2 q = p + slant * rise;
      float board = onBoard(q, w);
      if (board > shade) {
        shade = max(shade, board * onSheet(heightAt(clamp(q, -BOARD + .01, BOARD - .01)), j, w));
      }
    }
    alpha += (1. - alpha) * shade * mix(.34, .6, dark);
  }

  // when one hill is picked, the others step back toward the page
  float strongest = 0.;
  for (int i = 0; i < 5; i++) strongest = max(strongest, picked[i]);
  if (strongest > 0.) {
    vec2 p = (eye + ray * ((bottomOf(2) - eye.z) / ray.z)).xy;
    vec4 k = textureLod(borders, p / SPAN * .5 + .5, 0.);
    float mine = k.x * picked[0] + k.y * picked[1] + k.z * picked[2] + k.w * picked[3];
    mine += (1. - k.x - k.y - k.z - k.w) * picked[4];
    color = mix(color, page * alpha, .45 * clamp(strongest - mine, 0., 1.));
  }
  result = vec4(color, alpha);
}`;

  const UNIFORMS = [
    'eye', 'right', 'up', 'forward', 'page', 'card', 'lens',
    'open', 'pixel', 'dark', 'picked', 'heights', 'borders',
  ];

  // The height grid, with slopes, sampled once.
  function heightGrid(w, h) {
    const data = new Float32Array(w * h * 4);
    const dx = SPAN[0] * 2 / (w - 1);
    const dy = SPAN[1] * 2 / (h - 1);
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) data[(j * w + i) * 4] = field(i * dx - SPAN[0], j * dy - SPAN[1]);
    }
    for (let j = 1; j < h - 1; j++) {
      for (let i = 1; i < w - 1; i++) {
        const k = (j * w + i) * 4;
        data[k + 1] = (data[k + 4] - data[k - 4]) / (2 * dx);
        data[k + 2] = (data[k + w * 4] - data[k - w * 4]) / (2 * dy);
      }
    }
    return data;
  }

  // The first four hills in four channels. The fifth is whatever is left.
  function borderGrid(w, h) {
    const data = new Uint8Array(w * h * 4);
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const part = shares((i / (w - 1) * 2 - 1) * SPAN[0], (j / (h - 1) * 2 - 1) * SPAN[1]);
        for (let n = 0; n < 4; n++) data[(j * w + i) * 4 + n] = Math.round(part[n] * 255);
      }
    }
    return data;
  }

  const rgb = hex => [1, 3, 5].map(i => parseInt(hex.trim().slice(i, i + 2), 16) / 255);
  const easeOut = t => 1 - (1 - t) ** 5;

  /* Runs the model on a canvas. Draws only when something changed, and only while it is on screen.
     onFrame(place) gets a function that turns a spot on a hill into canvas pixels, so labels can follow.
     onReady() fires after the first good frame, onFail() if there is no usable WebGL2. */
  function mount(canvas, { onFrame, onReady, onFail }) {
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    const at = { scroll: 0, enter: 0, lift: 0, yaw: 0, pitch: 0, pick: [0, 0, 0, 0, 0] };
    const tweens = new Map();
    let gl;
    let uniform;
    let view;
    let aspect = 1;
    let ready = false;
    let still = false;   // a very slow chip gets one still picture
    let seen = true;
    let dirty = true;
    let moving = 1;      // canvas pixels per CSS pixel while something moves
    let sharp = 1;       // and once it rests
    let aim = [0, 0];
    let lastTime = 0;
    let frame = 0;
    let restTimer = 0;
    let resizeTimer = 0;

    const live = () => ready && !still && !calm.matches;

    function openness() {
      if (calm.matches) return STILL;
      if (still) return REST;
      const lifted = at.lift * .10 * (1 - at.scroll);
      return REST + at.scroll * (OPEN - REST) + at.enter * (ENTER - REST) + lifted;
    }

    function compile(type, source, program) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      return shader;
    }

    function start() {
      gl = canvas.getContext('webgl2', { antialias: false, depth: false });
      if (!gl) return onFail();
      const parallel = gl.getExtension('KHR_parallel_shader_compile');
      const program = gl.createProgram();
      compile(gl.VERTEX_SHADER, VERTEX, program);
      const fragment = compile(gl.FRAGMENT_SHADER, FRAGMENT, program);
      gl.linkProgram(program);
      const size = canvas.clientWidth < 700 ? [192, 152] : [256, 203];
      const heights = heightGrid(...size);
      const borders = borderGrid(48, 38);
      // Compiling can take a moment on Windows. Let the browser do it aside instead of freezing the page.
      (function wait() {
        if (gl.isContextLost()) return;
        if (parallel && !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)) {
          setTimeout(wait, 20);
          return;
        }
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
          console.warn('relief shader', gl.getShaderInfoLog(fragment));
          onFail();
          return;
        }
        begin(program, heights, size, borders);
      })();
    }

    function texture(unit, format, w, h, type, data) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texImage2D(gl.TEXTURE_2D, 0, format, w, h, 0, gl.RGBA, type, data);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }

    function begin(program, heights, size, borders) {
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const corner = gl.getAttribLocation(program, 'corner');
      gl.enableVertexAttribArray(corner);
      gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
      texture(0, gl.RGBA16F, ...size, gl.FLOAT, heights);
      texture(1, gl.RGBA8, 48, 38, gl.UNSIGNED_BYTE, borders);
      uniform = Object.fromEntries(UNIFORMS.map(name => [name, gl.getUniformLocation(program, name)]));
      gl.uniform1i(uniform.heights, 0);
      gl.uniform1i(uniform.borders, 1);
      setColors();

      // While something moves, the picture is as fine as this chip can draw in 16 ms. Once it rests,
      // one more frame is drawn at full resolution.
      const cost = timeFrame();
      const wanted = Math.min(devicePixelRatio || 1, canvas.clientWidth < 700 ? 1.5 : 2);
      still = cost > 60;
      moving = still ? 1 : Math.max(1, Math.min(wanted, Math.sqrt(16 / cost)));
      sharp = still ? 1 : Math.max(moving, Math.min(wanted, Math.sqrt(90 / cost)));
      ready = true;
      if (live() && cost < 40 && scrollY < 40) {
        at.enter = 1;
        tween('enter', 0, 900);
      }
      draw(sharp);
      onReady();
    }

    // Time a quarter-size picture, after one tiny warm-up, and work out what a full one costs in ms.
    // Page load is a busy moment, so a slow reading is only believed if it comes back twice more.
    function timeFrame() {
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      const pixel = new Uint8Array(4);
      const drawAndWait = () => {
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      };
      canvas.width = w;
      canvas.height = h;
      setView(w, h);
      gl.viewport(0, 0, 16, 16);
      drawAndWait();
      gl.viewport(0, 0, w / 2, h / 2);
      let best = Infinity;
      for (let n = 0; n < 3 && best > 5; n++) {
        const from = performance.now();
        drawAndWait();
        best = Math.min(best, performance.now() - from);
      }
      gl.clear(gl.COLOR_BUFFER_BIT);
      return best * 4;
    }

    function setColors() {
      const css = getComputedStyle(document.documentElement);
      const sheets = Array.from({ length: SHEETS }, (_, i) => rgb(css.getPropertyValue('--s' + i)));
      gl.uniform3fv(uniform.card, sheets.flat());
      gl.uniform3fv(uniform.page, rgb(css.getPropertyValue('--bg')));
      gl.uniform1f(uniform.dark, document.documentElement.dataset.theme === 'dark' ? 1 : 0);
      dirty = true;
    }

    function setView(w, h) {
      const open = openness();
      aspect = w / h;
      view = camera(open, YAW + at.yaw, PITCH + at.pitch);
      gl.uniform3fv(uniform.eye, view.eye);
      gl.uniform3fv(uniform.right, view.right);
      gl.uniform3fv(uniform.up, view.up);
      gl.uniform3fv(uniform.forward, view.forward);
      gl.uniform2f(uniform.lens, TAN * aspect, TAN);
      gl.uniform1f(uniform.pixel, TAN * 2 / h * .9);
      gl.uniform1f(uniform.open, open);
      gl.uniform1fv(uniform.picked, at.pick);
    }

    function draw(scale) {
      const cssWidth = canvas.clientWidth;
      const cssHeight = canvas.clientHeight;
      if (!cssWidth) return;
      const w = Math.round(cssWidth * scale);
      const h = Math.round(cssHeight * scale);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      setView(w, h);
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      dirty = false;

      clearTimeout(restTimer);
      if (scale < sharp) {
        restTimer = setTimeout(() => {
          if (ready && seen && !dirty) draw(sharp);
        }, 160);
      }

      const open = openness();
      onFrame(([x, y]) => {
        const z = sheetZ(Math.max(0, sheetAt(x, y)), open) + THICK;
        const [u, v] = view.project(x, y, z, aspect);
        return [u * cssWidth, v * cssHeight];
      });
    }

    // One value on its way somewhere. It starts from where it is now, so every change can be interrupted.
    function tween(key, to, ms) {
      const isHill = typeof key === 'number';
      const from = isHill ? at.pick[key] : at[key];
      if (from === to) {
        tweens.delete(key);
        return;
      }
      tweens.set(key, { from, to, ms, isHill, started: performance.now() });
      wake();
    }

    function advanceTweens(now) {
      for (const [key, w] of tweens) {
        const t = Math.min(1, Math.max(0, (now - w.started) / w.ms));
        const value = w.from + (w.to - w.from) * easeOut(t);
        if (w.isHill) at.pick[key] = value;
        else at[key] = value;
        if (t === 1) tweens.delete(key);
        dirty = true;
      }
    }

    function step(now) {
      frame = 0;
      if (!ready || !seen) return;
      const seconds = Math.min(.05, (now - lastTime) / 1000 || .016);
      lastTime = now;
      advanceTweens(now);

      const follow = 1 - Math.exp(-seconds * 5);
      const yawLeft = aim[0] - at.yaw;
      const pitchLeft = aim[1] - at.pitch;
      const leaning = Math.abs(yawLeft) + Math.abs(pitchLeft) > .02;
      if (leaning) {
        at.yaw += yawLeft * follow;
        at.pitch += pitchLeft * follow;
        dirty = true;
      }

      if (dirty) draw(moving);
      if (tweens.size || leaning) wake();
    }

    function wake() {
      if (frame || !ready || !seen) return;
      lastTime = performance.now();
      frame = requestAnimationFrame(step);
    }

    canvas.addEventListener('webglcontextlost', e => {
      e.preventDefault();
      ready = false;
      onFail();
    });
    canvas.addEventListener('webglcontextrestored', start);

    new IntersectionObserver(([entry]) => {
      seen = entry.isIntersecting;
      if (seen && dirty) wake();
    }).observe(canvas);

    new ResizeObserver(() => {
      dirty = true;
      clearTimeout(resizeTimer);
      if (still) resizeTimer = setTimeout(wake, 160);
      else wake();
    }).observe(canvas);

    calm.addEventListener('change', () => {
      dirty = true;
      wake();
    });

    start();

    return {
      repaint() {
        if (!ready) return;
        setColors();
        wake();
      },
      scroll(progress) {
        if (at.scroll === progress || !live()) return;
        at.scroll = progress;
        dirty = true;
        wake();
      },
      lean(x, y) {
        if (!live()) return;
        aim = [x * 5, y * 2];
        wake();
      },
      pick(hill) {
        if (live()) {
          for (let i = 0; i < 5; i++) tween(i, i === hill ? 1 : 0, 220);
          tween('lift', hill < 0 ? 0 : 1, 220);
        } else if (ready && !still) {
          at.pick = at.pick.map((_, i) => +(i === hill));
          dirty = true;
          wake();
        }
      },
      hillAt: (u, v) => view ? view.hillAt(u, v, aspect) : -1,
    };
  }

  return { HILLS, mount };
})();
