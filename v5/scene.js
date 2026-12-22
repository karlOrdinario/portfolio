/* The shelf: pick a pack up, turn it, put it back. CSS 3D, no library.
   Each pack has one degree of freedom, its angle. Position, light and shadow are all worked out from it,
   so a turn can be caught, reversed or dragged at any moment and nothing can fall out of step. */
(function () {
  'use strict';
  var shelf = document.getElementById('shelf');
  if (!shelf || !window.CSS || !CSS.supports('transform-style', 'preserve-3d')) return;

  var CAMERA = 2000, EYE = 520, EDGE = 34.7, LEAN = 8, READ = 300, PRINT = 1.32, OMEGA = 9.5, RAD = Math.PI / 180;
  var stage = shelf.querySelector('.stage'), hint = shelf.querySelector('.hint');
  var calm = matchMedia('(prefers-reduced-motion: reduce)'), mouse = matchMedia('(hover: hover) and (pointer: fine)');
  var packs = [].map.call(shelf.querySelectorAll('.slot'), setUp), frame = 0, last = 0;

  function setUp(slot) {
    var link = slot.querySelector('.pick'), b = document.createElement('button'), css = slot.style, q = function (s) { return slot.querySelector(s); };
    b.type = 'button'; b.className = 'pick';
    b.setAttribute('aria-expanded', 'false'); b.setAttribute('aria-controls', link.dataset.facts);
    b.setAttribute('aria-label', link.dataset.name + ': project facts');
    link.replaceWith(b);
    var k = {
      slot: slot, button: b, pack: q('.pack'), facts: q('.back'), more: q('.more'), tag: q('.tag'),
      wall: q('.sh-wall'), cast: q('.sh-cast'), base: q('.sh-base'),
      shades: [['.front', 0], ['.right', 90], ['.back', 180], ['.left', 270]].map(function (f) { return [q(f[0] + ' > i'), f[1]]; }),
      w: +css.getPropertyValue('--w'), h: +css.getPropertyValue('--h'), d: +css.getPropertyValue('--d'), rest: +css.getPropertyValue('--r'),
      speed: 0, open: false, over: false, grab: null
    };
    k.angle = k.home = k.target = k.rest;
    b.addEventListener('click', function () { if (k.dragged) k.dragged = false; else toggle(k, !k.open); });
    b.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse' && mouse.matches) { k.over = true; aim(k); } });
    b.addEventListener('pointerleave', function () { if (k.over) { k.over = false; aim(k); } });
    b.addEventListener('pointerdown', function (e) { grab(k, e); });
    b.addEventListener('pointermove', function (e) { drag(k, e); });
    b.addEventListener('pointerup', function (e) { release(k, e, false); });
    b.addEventListener('pointercancel', function (e) { release(k, e, true); });
    k.more.addEventListener('click', function () { toggle(k, false); });
    return k;
  }

  /* ----- State: changes on the click, the movement only follows ----- */
  function toggle(k, open) {
    if (open) packs.forEach(function (o) { if (o !== k && o.open) toggle(o, false); });
    k.open = open;
    k.button.setAttribute('aria-expanded', String(open));
    if (open) k.facts.removeAttribute('aria-hidden');
    k.slot.classList.toggle('is-open', open);
    aim(k);
  }
  function aim(k) {
    k.target = k.home + (k.open ? 180 : k.over && !calm.matches ? LEAN : 0);
    if (calm.matches && !k.grab) { k.angle = k.target; k.speed = 0; settle(k); draw(k); } else wake(k);
  }
  function settle(k) {
    k.slot.classList.remove('moving');
    if (!k.open) k.facts.setAttribute('aria-hidden', 'true');
  }

  /* ----- Movement: a critically damped spring, which keeps its speed when the target changes and never overshoots ----- */
  function wake(k) {
    k.slot.classList.add('moving');
    if (!frame) { last = performance.now(); frame = requestAnimationFrame(tick); }
  }
  function tick(now) {
    var dt = Math.min(.04, Math.max(.001, (now - last) / 1000)), busy = false; last = now; frame = 0;
    packs.forEach(function (k) {
      if (!k.slot.classList.contains('moving')) return;
      if (k.grab && k.dragged) { busy = true; draw(k); return; }
      var x = k.angle - k.target, step = (k.speed + OMEGA * x) * dt, fade = Math.exp(-OMEGA * dt);
      k.speed = (k.speed - OMEGA * step) * fade; k.angle = k.target + (x + step) * fade;
      if (Math.abs(k.angle - k.target) < .04 && Math.abs(k.speed) < .6) { k.angle = k.target; k.speed = 0; settle(k); } else busy = true;
      draw(k);
    });
    if (busy) frame = requestAnimationFrame(tick);
  }

  /* ----- Dragging: while held, the pack is the finger; let go and it carries on at the speed it had ----- */
  function grab(k, e) {
    if (e.button || k.grab) return;
    k.dragged = false; k.grab = { id: e.pointerId, x: e.clientX, from: k.angle, t: e.timeStamp, at: k.angle };
  }
  function drag(k, e) {
    var g = k.grab; if (!g || g.id !== e.pointerId) return;
    var dx = e.clientX - g.x;
    if (!k.dragged) {
      if (Math.abs(dx) < 6) return;
      k.dragged = true; g.x = e.clientX; g.from = g.at = k.angle; g.t = e.timeStamp; k.speed = 0; dx = 0;
      try { k.button.setPointerCapture(e.pointerId); } catch (_) {}
      k.facts.removeAttribute('aria-hidden'); wake(k);
    }
    k.angle = g.from + dx * 180 / (k.w * k.u * (k.open ? k.s : 1) * 1.15);
    var dt = (e.timeStamp - g.t) / 1000;
    if (dt > .004) { k.speed = .6 * (k.angle - g.at) / dt + .4 * k.speed; g.at = k.angle; g.t = e.timeStamp; }
  }
  function release(k, e, lost) {
    var g = k.grab; if (!g || g.id !== e.pointerId) return;
    k.grab = null; if (!k.dragged) return;
    if (e.timeStamp - g.t > 80) k.speed = 0;
    k.speed = Math.max(-900, Math.min(900, k.speed));
    var was = Math.round((g.from - k.rest) / 180), n = lost ? was : Math.round((k.angle + k.speed * .2 - k.rest) / 180);
    n = Math.max(was - 1, Math.min(was + 1, n));
    if (n % 2 === 0) k.home = k.rest + n * 180; else if (Math.abs(k.home - k.rest - n * 180) !== 180) k.home = k.rest + (n - 1) * 180;
    toggle(k, n % 2 !== 0);
    if (lost) k.dragged = false;
  }

  /* ----- Where things are: all measured from the vanishing point ----- */
  function measure() {
    var phone = getComputedStyle(shelf.querySelector('.bay')).display !== 'contents', gutter = parseFloat(getComputedStyle(hint).marginLeft);
    packs.forEach(function (k) {
      var room = (phone ? k.slot.parentNode : stage).getBoundingClientRect(), r = k.slot.getBoundingClientRect(), u = k.u = r.width / k.w;
      var half = room.width / 2, eye = r.bottom - EYE * u;
      k.x = r.left + r.width / 2 - room.left - half; k.y = (EYE - k.h / 2) * u; k.left = r.left - room.left - half; k.top = r.top - eye;
      // picked up: about as wide as a hand-held pack (READ), between the text above and the tags below. Its smallest
      // print must stay legible, so in a low window it may hang down over its own tag, and then rise over the text.
      var low = phone ? room.bottom - 10 : r.bottom + (EDGE - 5) * u, high = phone ? room.top + 4 : hint.getBoundingClientRect().bottom - 16;
      var fit = Math.min(READ / k.w, (room.width - 32) / (k.w * .97 + k.d * .36));
      k.s = Math.max(1.06 * u, Math.min(fit, Math.max(PRINT, (low - high) / k.h))) / u;
      var tall = k.h * u * k.s, wide = (k.w * .97 + k.d * .25) / 2 * u * k.s, edge = half - Math.max(12, gutter - 8) - wide;
      var foot = phone ? (low + high + tall) / 2 : Math.min(r.bottom + (EDGE + 44) * u, Math.max(low, high + tall));
      var sx = Math.max(-edge, Math.min(edge, k.x)), sy = foot - tall / 2 - eye;
      k.tz = CAMERA * u * (1 - 1 / k.s) - k.d * u / 2; k.tx = sx / k.s - k.x; k.ty = sy / k.s - k.y;
      var a = k.rest * RAD, cx = -k.w / 2 * Math.cos(a) + k.d / 2 * Math.sin(a), cz = k.w / 2 * Math.sin(a) + k.d / 2 * Math.cos(a) - 10;
      k.tag.style.left = ((k.x + cx * u) * CAMERA / (CAMERA - cz) - k.left).toFixed(2) + 'px';
      draw(k);
    });
  }
  function draw(k) {
    var a = k.angle, u = k.u, p = (1 - Math.cos((a - k.rest) * RAD)) / 2, x = k.tx * p, y = k.ty * p, z = -10 * u + (k.tz + 10 * u) * p, px = function (v) { return v.toFixed(2) + 'px'; };
    k.pack.style.transform = 'translate3d(' + px(x) + ',' + px(y) + ',' + px(z) + ') rotateY(' + a.toFixed(3) + 'deg)';
    k.shades.forEach(function (f) {
      var n = (a + f[1]) * RAD, lit = (.62 * Math.cos(n) - .5 * Math.sin(n)) / .722;
      f[0].style.opacity = (.5 * (1 - Math.max(0, Math.min(1, lit)))).toFixed(3);
    });
    var turn = ' rotateY(' + a.toFixed(3) + 'deg) rotateX(90deg)';
    k.base.style.transform = 'translate3d(' + px(2 * u + x * .4) + ',2px,' + px(-10 * u) + ')' + turn; k.base.style.opacity = (1 - .9 * p).toFixed(3);
    k.cast.style.transform = 'translate3d(' + px(26 * u + x * .6) + ',2px,' + px(-22 * u) + ')' + turn; k.cast.style.opacity = (1 - .35 * p).toFixed(3);
    k.wall.style.transform = 'translate3d(' + px((52 + 44 * p) * u + x) + ',' + px(10 * p * u) + ',' + px(-134 * u) + ')'; k.wall.style.opacity = (1 - .3 * p).toFixed(3);
    outline(k, x, y, z);
  }
  /* The flat control follows the outline of the pack, so what is pressed is what is seen */
  function outline(k, x, y, z) {
    var u = k.u, D = CAMERA * u, c = Math.cos(k.angle * RAD), s = Math.sin(k.angle * RAD), L = 1e9, R = -1e9, T = 1e9, B = -1e9;
    [-1, 1].forEach(function (i) { [-1, 1].forEach(function (j) {
      var ax = i * k.w / 2 * u, az = j * k.d / 2 * u, m = D / (D - z - az * c + ax * s), X = (k.x + x + ax * c + az * s) * m;
      L = Math.min(L, X); R = Math.max(R, X); T = Math.min(T, (k.y + y - k.h / 2 * u) * m); B = Math.max(B, (k.y + y + k.h / 2 * u) * m);
    }); });
    var zz = k.open ? Math.max(0, z) : 0, m = D / (D - zz), st = k.button.style;
    st.width = (R - L).toFixed(1) + 'px'; st.height = (B - T).toFixed(1) + 'px';
    st.transform = 'translate3d(' + (L / m - k.left).toFixed(2) + 'px,' + (T / m - k.top).toFixed(2) + 'px,' + zz.toFixed(2) + 'px) scale(' + (1 / m).toFixed(5) + ')';
  }

  /* ----- Putting it back ----- */
  function putBack() {
    var k = packs.filter(function (o) { return o.open; })[0]; if (!k) return false;
    if (k.facts.contains(document.activeElement)) k.button.focus({ preventScroll: true });
    toggle(k, false); return true;
  }
  document.addEventListener('click', function (e) { if (!e.target.closest('.slot')) putBack(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !e.defaultPrevented) putBack(); });

  measure();
  new ResizeObserver(measure).observe(stage.parentNode);
  addEventListener('resize', measure);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(measure);
})();
