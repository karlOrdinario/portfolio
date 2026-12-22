/* The relief model: five hills cut from stacked card, drawn by one fragment shader.
   Heights are counted, not drawn by hand. The Nestlé internship and each main project add three
   sheets to their hill, every other project adds one, so the sheets on a hill can be counted
   back to the work. The same field makes the flat map in index.html. */
const Relief = (() => {
  // item: [x, y, sheets, spread]. flag: where the hero label stands, and how tall its pole is.
  // gain scales each hill so its summit carries exactly the sum of its sheets.
  const HILLS = [
    { key: 'finance', sheets: 6, gain: 1.4823, warp: [2.3, 3.2], flag: [.38, .36, 54], items: [[.26, .40, 3, .23], [.56, .24, 3, .21]] },
    { key: 'commercial', sheets: 6, gain: 1.3769, warp: [-5.9, 3.4], flag: [-.56, .33, 50], items: [[-.66, .42, 3, .22], [-.40, .20, 3, .20]] },
    { key: 'data', sheets: 7, gain: 2.1699, warp: [6.7, -3.2], flag: [.76, -.40, 44], items: [[.74, -.40, 3, .20], [.98, -.58, 1, .17], [.50, -.62, 1, .17], [1.04, -.24, 1, .16], [.60, -.18, 1, .16]] },
    { key: 'cloud', sheets: 4, gain: 2.1291, warp: [-2.7, -2.9], flag: [-.10, -.46, 60], items: [[-.30, -.36, 1, .19], [-.02, -.52, 1, .20], [-.24, -.70, 1, .18], [.10, -.28, 1, .17]] },
    { key: 'coursework', sheets: 4, gain: 2.3431, warp: [-9.2, -2.4], flag: [-.94, -.42, 56], items: [[-1.02, -.30, 1, .19], [-.80, -.52, 1, .19], [-1.08, -.66, 1, .18], [-.86, -.12, 1, .16]] },
  ];
  const BOARD = [1.25, .97], SPAN = [1.35, 1.07], SHEETS = 8, THICK = .030, GAP = .13;
  const DIST = 5.2, TAN = .285, RAD = Math.PI / 180, YAW = -30, PITCH = 50;
  const REST = .24, OPEN = .85, ENTER = .60, STILL = .45;
  const sheetZ = (i, s) => i * (THICK + s * GAP);

  // One hill: smooth mounds on a gently bent grid, so the cut lines look hand drawn.
  function mound(h, x, y) {
    const q = x + .045 * Math.sin(y * 6 + h.warp[0]), r = y + .045 * Math.sin(x * 7 + h.warp[1]);
    let v = 0;
    for (let i = 0; i < h.items.length; i++) {
      const m = h.items[i], a = q - m[0], b = r - m[1], k = 1 - (a * a + b * b) / (7.4 * m[3] * m[3]);
      if (k > 0) v += m[2] * k * k * k;
    }
    return v * h.gain;
  }
  const ripple = (x, y) => 1 + .07 * Math.sin(x * 7.4 + 1.7 * Math.sin(y * 5.3)) + .05 * Math.sin(y * 10.3 + x * 4.6);
  const hill = (h, x, y) => mound(h, x, y) * ripple(x, y);
  // Height in sheets. Sheet i covers every place where this is at least i - 0.5.
  function field(x, y) {
    let sum = 0;
    for (let i = 0; i < HILLS.length; i++) { const v = mound(HILLS[i], x, y); if (v) sum += v * Math.sqrt(v); }
    return sum && Math.cbrt(sum * sum) * ripple(x, y);
  }
  // How much of a place belongs to each hill, 0 to 1. Soft borders run along the valleys.
  function shares(x, y) {
    const w = HILLS.map(h => { let m = 0; for (const [a, b, , s] of h.items) m = Math.max(m, 1 / (.02 + ((x - a) ** 2 + (y - b) ** 2) / (s * s))); return m ** 3; });
    const t = w.reduce((a, b) => a + b);
    return w.map(v => v / t);
  }
  const inside = (x, y) => Math.abs(x) < BOARD[0] && Math.abs(y) < BOARD[1];
  const sheetAt = (x, y) => inside(x, y) ? Math.max(0, Math.min(SHEETS - 1, Math.floor(field(x, y) + .5))) : -1;

  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  function camera(s, yaw, pitch) {
    const y = yaw * RAD, p = pitch * RAD, tz = .05 + s * .42;
    const F = [-Math.sin(y) * Math.cos(p), Math.cos(y) * Math.cos(p), -Math.sin(p)], R = [Math.cos(y), Math.sin(y), 0];
    const U = [R[1] * F[2] - R[2] * F[1], R[2] * F[0] - R[0] * F[2], R[0] * F[1] - R[1] * F[0]];
    const E = [-F[0] * DIST, -F[1] * DIST, tz - F[2] * DIST];
    return {
      F, R, U, E,
      // world point to 0..1 across and down the canvas
      project(x, y, z, aspect) { const q = [x - E[0], y - E[1], z - E[2]], k = dot(q, F) * TAN * 2; return [dot(q, R) / k / aspect + .5, .5 - dot(q, U) / k]; },
      // canvas position 0..1 to the hill under it, or -1
      hillAt(u, v, aspect) {
        const a = (u * 2 - 1) * TAN * aspect, b = (1 - v * 2) * TAN, d = [0, 1, 2].map(i => F[i] + R[i] * a + U[i] * b);
        for (let i = SHEETS - 1; i > 0; i--) {
          const t = (sheetZ(i, s) + THICK - E[2]) / d[2], x = E[0] + d[0] * t, y = E[1] + d[1] * t;
          if (sheetAt(x, y) >= i) { const w = shares(x, y); return w.indexOf(Math.max(...w)); }
        }
        return -1;
      },
    };
  }

  const VERT = `#version 300 es
in vec2 a;out vec2 v;void main(){v=a;gl_Position=vec4(a,0.,1.);}`;
  // Decimal points on every number: the Windows shader compiler refuses vec2(x, 0).
  const FRAG = `#version 300 es
precision highp float;precision highp sampler2D;
in vec2 v;out vec4 o;
uniform sampler2D T,K;            // T: height in sheets and its two slopes. K: which hill a place belongs to.
uniform vec3 E,R,U,F,G;           // camera, page colour
uniform vec2 asp;uniform float sp,px,dk;
uniform vec3 C[${SHEETS}];uniform float pick[5];
const int N=${SHEETS};const vec2 B=vec2(${BOARD});const vec2 S=vec2(${SPAN});const float TH=${THICK.toFixed(3)};
vec3 hg(vec2 p){return textureLod(T,p/S*.5+.5,0.).xyz;}
float zb(int i){return float(i)*(TH+sp*${GAP});}
float box(vec2 p,float w){vec2 d=B-abs(p);return smoothstep(-w,w,min(d.x,d.y));}
float over(vec3 q,int i,float w){return i==0?1.:smoothstep(-w,w,(q.x-float(i)+.5)/max(length(q.yz),1.4));}
float cov(vec2 p,int i,float w){float b=box(p,w);return b<=0.?0.:b*over(hg(p),i,w);}
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
void main(){
  vec3 d=normalize(F+R*v.x*asp.x+U*v.y*asp.y),L=normalize(vec3(-.62,.50,.95)),col=vec3(0.);vec2 l=L.xy/L.z;
  float a=0.;
  for(int i=N-1;i>=0;i--){
    float zt=zb(i)+TH,t=(zt-E.z)/d.z,w=t*px;vec2 p=(E+d*t).xy,p2=(E+d*((zb(i)-E.z)/d.z)).xy;
    float bx=box(p,w),b2=box(p2,w);
    if(bx<=0.&&b2<=0.)continue;
    vec3 q=hg(p);float ct=bx*over(q,i,w);
    if(ct>.001){
      float sh=0.;
      for(int j=i+1;j<N;j++){float dz=zb(j)+TH*.5-zt;sh=max(sh,cov(p+l*dz,j,.004+dz*.20));if(sh>.98)break;}
      float g=length(q.yz),ao=0.;
      if(i<N-1){float e=max(0.,(float(i)+.5-q.x)/max(g,1.4));ao=exp(-e/.028)*.30*smoothstep(1.4,5.,g)/(1.+sp*7.);}
      vec3 b=C[i]*(1.+(hash(floor(p*420.))-.5)*.022);
      b*=mix(vec3(1.),mix(vec3(.50,.56,.60),vec3(.30,.36,.36),dk),sh*.86)*(1.-ao);
      col+=(1.-a)*ct*b;a+=(1.-a)*ct;
      if(a>.995)break;
    }
    // the cut edge: the ray passed the top but meets the sheet lower down
    vec3 q2=hg(p2);float cw=max(b2*over(q2,i,w),cov((p+p2)*.5,i,w));
    if(cw>.001){
      vec2 f=B-abs(p2),n=min(f.x,f.y)<.012?(f.x<f.y?vec2(sign(p2.x),0.):vec2(0.,sign(p2.y))):-normalize(q2.yz+1e-5);
      float lit=clamp(dot(n,normalize(L.xy))*.5+.5,0.,1.);
      vec3 k=mix(C[i],vec3(.98,.97,.93),mix(.42,.16,dk))*mix(.55,1.02,lit);
      col+=(1.-a)*cw*k;a+=(1.-a)*cw;
      if(a>.995)break;
    }
  }
  if(a<.995){ // the shadow on the table
    vec2 p=(E+d*(-E.z/d.z)).xy;float sh=0.;
    for(int j=0;j<N;j++){
      float dz=zb(j)+TH*.5,w=.010+dz*.16;vec2 q=p+l*dz,e=B-abs(q);float m=smoothstep(-w,w,min(e.x,e.y));
      if(m>sh)sh=max(sh,m*over(hg(clamp(q,-B+.01,B-.01)),j,w));
    }
    a+=(1.-a)*sh*mix(.34,.6,dk);
  }
  // when one hill is picked, the others step back toward the page
  float on=0.;for(int i=0;i<5;i++)on=max(on,pick[i]);
  if(on>0.){
    vec2 p=(E+d*((zb(2)-E.z)/d.z)).xy;vec4 k=textureLod(K,p/S*.5+.5,0.);
    float mine=k.x*pick[0]+k.y*pick[1]+k.z*pick[2]+k.w*pick[3]+(1.-k.x-k.y-k.z-k.w)*pick[4];
    col=mix(col,G*a,.45*clamp(on-mine,0.,1.));
  }
  o=vec4(col,a);
}`;

  // The height grid, with slopes, sampled once.
  function grid(w, h) {
    const D = new Float32Array(w * h * 4), dx = SPAN[0] * 2 / (w - 1), dy = SPAN[1] * 2 / (h - 1);
    for (let j = 0, k = 0; j < h; j++) for (let i = 0; i < w; i++, k += 4) D[k] = field(i * dx - SPAN[0], j * dy - SPAN[1]);
    for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) { const k = (j * w + i) * 4; D[k + 1] = (D[k + 4] - D[k - 4]) / (2 * dx); D[k + 2] = (D[k + w * 4] - D[k - w * 4]) / (2 * dy); }
    return D;
  }
  function borders(w, h) {
    const D = new Uint8Array(w * h * 4);
    for (let j = 0, k = 0; j < h; j++) for (let i = 0; i < w; i++) { const s = shares((i / (w - 1) * 2 - 1) * SPAN[0], (j / (h - 1) * 2 - 1) * SPAN[1]); for (let n = 0; n < 4; n++) D[k++] = Math.round(s[n] * 255); }
    return D;
  }
  const rgb = s => [1, 3, 5].map(i => parseInt(s.trim().slice(i, i + 2), 16) / 255);
  const easeOut = t => 1 - (1 - t) ** 5;

  /* Runs the model on a canvas. Draws only when something changed, and only while it is on screen.
     onFrame(place) gets a function that turns a hill into canvas pixels, so labels can follow.
     onReady() fires after the first good frame, onFail() if there is no usable WebGL2. */
  function mount(canvas, { onFrame, onReady, onFail }) {
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    const at = { scroll: 0, enter: 0, lift: 0, yaw: 0, pitch: 0, pick: [0, 0, 0, 0, 0] };
    const tweens = new Map();
    let gl, loc, ready = false, still = false, scale = 1, sharp = 1, seen = true, dirty = true, raf = 0, aim = [0, 0], last = 0, rest = 0, cam, aspect = 1;

    const spread = () => still || calm.matches ? (calm.matches ? STILL : REST) : REST + at.scroll * (OPEN - REST) + at.enter * (ENTER - REST) + at.lift * .10 * (1 - at.scroll);
    const live = () => ready && !still && !calm.matches;

    function start() {
      gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false });
      if (!gl) return onFail();
      const par = gl.getExtension('KHR_parallel_shader_compile'), prog = gl.createProgram(), parts = [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]].map(([t, s]) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); gl.attachShader(prog, x); return x; });
      gl.linkProgram(prog);
      const small = canvas.clientWidth < 700, size = small ? [192, 152] : [256, 203], data = grid(...size), edge = borders(48, 38);
      // Compiling can take a moment on Windows. Let the browser do it aside instead of freezing the page.
      (function wait() {
        if (gl.isContextLost()) return;
        if (par && !gl.getProgramParameter(prog, par.COMPLETION_STATUS_KHR)) return setTimeout(wait, 20);
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.warn('relief shader', gl.getShaderInfoLog(parts[1])); return onFail(); }
        begin(prog, data, size, edge);
      })();
    }
    function begin(prog, data, size, edge) {
      gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const a = gl.getAttribLocation(prog, 'a'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
      const tex = (unit, inner, w, h, type, d) => {
        gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texImage2D(gl.TEXTURE_2D, 0, inner, w, h, 0, gl.RGBA, type, d);
        for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      };
      tex(0, gl.RGBA16F, ...size, gl.FLOAT, data); tex(1, gl.RGBA8, 48, 38, gl.UNSIGNED_BYTE, edge);
      loc = Object.fromEntries(['E', 'R', 'U', 'F', 'G', 'asp', 'sp', 'px', 'dk', 'C', 'pick', 'T', 'K'].map(n => [n, gl.getUniformLocation(prog, n)]));
      gl.uniform1i(loc.T, 0); gl.uniform1i(loc.K, 1);
      paint();
      // While something moves, the picture is as fine as this chip can draw in 16 ms. Once it rests,
      // one more frame is drawn at full resolution. A very slow chip gets a single still picture.
      const ms = probe(), want = Math.min(devicePixelRatio || 1, canvas.clientWidth < 700 ? 1.5 : 2);
      still = ms > 60 && !window.reliefForceLive;
      scale = still ? 1 : Math.max(1, Math.min(want, Math.sqrt(16 / ms)));
      sharp = still ? 1 : Math.max(scale, Math.min(want, Math.sqrt(90 / ms)));
      canvas.dataset.ms = ms.toFixed(1); canvas.dataset.scale = scale.toFixed(2) + ' ' + sharp.toFixed(2);
      ready = true;
      if (live() && ms < 40 && scrollY < 40) { at.enter = 1; tween('enter', 0, 900); }
      draw(sharp); onReady();
    }
    // Time a quarter-size picture (after one tiny warm-up) and work out what a full one costs at 1x.
    // Page load is a busy moment, so a slow reading is only believed if it comes back twice more.
    function probe() {
      const w = canvas.clientWidth, h = canvas.clientHeight, p = new Uint8Array(4), read = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, p);
      canvas.width = w; canvas.height = h; uniforms(w, h);
      gl.viewport(0, 0, 16, 16); gl.drawArrays(gl.TRIANGLES, 0, 3); read();
      gl.viewport(0, 0, w / 2, h / 2);
      let best = Infinity;
      for (let n = 0; n < 3 && best > 5; n++) { const t = performance.now(); gl.drawArrays(gl.TRIANGLES, 0, 3); read(); best = Math.min(best, performance.now() - t); }
      gl.clear(gl.COLOR_BUFFER_BIT); return best * 4;
    }
    function paint() {
      const css = getComputedStyle(document.documentElement);
      gl.uniform3fv(loc.C, Array.from({ length: SHEETS }, (_, i) => rgb(css.getPropertyValue('--s' + i))).flat());
      gl.uniform3fv(loc.G, rgb(css.getPropertyValue('--bg')));
      gl.uniform1f(loc.dk, document.documentElement.dataset.theme === 'dark' ? 1 : 0);
      dirty = true;
    }
    function uniforms(w, h) {
      const s = spread(); aspect = w / h; cam = camera(s, YAW + at.yaw, PITCH + at.pitch);
      gl.uniform3fv(loc.E, cam.E); gl.uniform3fv(loc.R, cam.R); gl.uniform3fv(loc.U, cam.U); gl.uniform3fv(loc.F, cam.F);
      gl.uniform2f(loc.asp, TAN * aspect, TAN); gl.uniform1f(loc.px, TAN * 2 / h * .9); gl.uniform1f(loc.sp, s); gl.uniform1fv(loc.pick, at.pick);
    }
    function draw(size) {
      const cw = canvas.clientWidth, ch = canvas.clientHeight; if (!cw) return;
      const w = Math.round(cw * size), h = Math.round(ch * size);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      uniforms(w, h); gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.drawArrays(gl.TRIANGLES, 0, 3);
      dirty = false; clearTimeout(rest);
      if (size < sharp) rest = setTimeout(() => { if (ready && seen && !dirty) draw(sharp); }, 160);
      const s = spread();
      onFrame(([x, y]) => { const [u, v] = cam.project(x, y, sheetZ(Math.max(0, sheetAt(x, y)), s) + THICK, aspect); return [u * cw, v * ch]; });
    }
    // One value on its way somewhere. Starting again from where it is makes every change interruptible.
    function tween(key, to, ms) { const pick = typeof key === 'number', from = pick ? at.pick[key] : at[key]; if (from === to) { tweens.delete(key); return; } tweens.set(key, { from, to, t0: performance.now(), ms, pick }); wake(); }
    function step(now) {
      raf = 0; if (!ready || !seen) return;
      const dt = Math.min(.05, (now - last) / 1000 || .016); last = now;
      for (const [k, w] of tweens) { const t = Math.min(1, Math.max(0, (now - w.t0) / w.ms)), val = w.from + (w.to - w.from) * easeOut(t); if (w.pick) at.pick[k] = val; else at[k] = val; if (t === 1) tweens.delete(k); dirty = true; }
      const f = 1 - Math.exp(-dt * 5), dy = aim[0] - at.yaw, dp = aim[1] - at.pitch, lean = Math.abs(dy) + Math.abs(dp) > .02;
      if (lean) { at.yaw += dy * f; at.pitch += dp * f; dirty = true; }
      if (dirty) draw(scale);
      if (tweens.size || lean) wake();
    }
    function wake() { if (!raf && ready && seen) { last = performance.now(); raf = requestAnimationFrame(step); } }

    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); ready = false; onFail(); });
    canvas.addEventListener('webglcontextrestored', start);
    new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen && dirty) wake(); }).observe(canvas);
    let idle; new ResizeObserver(() => { dirty = true; clearTimeout(idle); if (still) idle = setTimeout(wake, 160); else wake(); }).observe(canvas);
    calm.addEventListener('change', () => { dirty = true; wake(); });
    start();
    return {
      paint() { if (ready) { paint(); wake(); } },
      scroll(p) { if (at.scroll === p || !live()) return; at.scroll = p; dirty = true; wake(); },
      lean(x, y) { if (live()) { aim = [x * 5, y * 2]; wake(); } },
      pick(k) { if (live()) { for (let i = 0; i < 5; i++) tween(i, i === k ? 1 : 0, 220); tween('lift', k < 0 ? 0 : 1, 220); } else if (ready && calm.matches && !still) { at.pick = at.pick.map((_, i) => +(i === k)); dirty = true; wake(); } },
      hillAt(u, v) { return cam ? cam.hillAt(u, v, aspect) : -1; },
      get live() { return live(); },
    };
  }
  return { HILLS, BOARD, SPAN, SHEETS, THICK, GAP, REST, YAW, PITCH, sheetZ, hill, field, sheetAt, camera, mount };
})();
