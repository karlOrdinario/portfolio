/* The shelf: pick a pack up, turn it, put it back. CSS 3D, no library.
   Each pack has one degree of freedom, its angle. Position, light and shadow are all worked out from it,
   so a turn can be caught, reversed or dragged at any moment and nothing can fall out of step. */
(() => {
  'use strict';

  const shelf = document.getElementById('shelf');
  if (!shelf || !CSS.supports('transform-style', 'preserve-3d')) return;

  // The scene in shelf units, as in the style sheet
  const CAMERA_DISTANCE = 2000;
  const EYE_HEIGHT = 520;
  const BOARD_EDGE = 34.7;

  // The pack in hand: its ideal width in pixels, and the pixels per unit that keep its smallest print legible
  const READING_WIDTH = 300;
  const READING_SCALE = 1.32;

  // Movement, in degrees and seconds
  const HOVER_LEAN = 8;
  const SPRING = 9.5;
  const TOP_SPEED = 900;
  const FLICK_REACH = 0.2;
  const DRAG_THRESHOLD = 6; // pixels

  const stage = shelf.querySelector('.stage');
  const hint = shelf.querySelector('.hint');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const canHover = matchMedia('(hover: hover) and (pointer: fine)');
  const radians = degrees => degrees * Math.PI / 180;
  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
  const px = value => `${value.toFixed(2)}px`;

  const packs = [...shelf.querySelectorAll('.slot')].map(createPack);
  let frame = 0;
  let lastFrameTime = 0;
  let measuredWindowHeight = 0;

  function createPack(slot) {
    const link = slot.querySelector('.pick');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pick';
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-controls', link.dataset.facts);
    button.setAttribute('aria-label', `${link.dataset.name}: project facts`);
    link.replaceWith(button);

    const size = name => Number(slot.style.getPropertyValue(name));
    const rest = size('--r');
    const pack = {
      slot,
      button,
      box: slot.querySelector('.pack'),
      facts: slot.querySelector('.back'),
      tag: slot.querySelector('.tag'),
      wallShadow: slot.querySelector('.sh-wall'),
      castShadow: slot.querySelector('.sh-cast'),
      baseShadow: slot.querySelector('.sh-base'),
      shades: [['.front', 0], ['.right', 90], ['.back', 180], ['.left', 270]].map(([face, turn]) => ({
        element: slot.querySelector(`${face} > i`),
        turn,
      })),
      width: size('--w'),
      height: size('--h'),
      depth: size('--d'),
      rest, // the angle it stands at
      home: rest, // the same, give or take whole turns
      angle: rest,
      target: rest,
      speed: 0,
      isOpen: false,
      isHovered: false,
      wasDragged: false,
      hold: null,
    };

    button.addEventListener('click', event => {
      const endsDrag = pack.wasDragged && event.detail > 0; // a key press counts as no clicks
      pack.wasDragged = false;
      if (!endsDrag) setOpen(pack, !pack.isOpen);
    });
    button.addEventListener('pointerenter', event => {
      if (event.pointerType === 'mouse' && canHover.matches) setHovered(pack, true);
    });
    button.addEventListener('pointerleave', () => {
      if (pack.isHovered) setHovered(pack, false);
    });
    button.addEventListener('pointerdown', event => takeHold(pack, event));
    pack.facts.inert = true;
    slot.querySelector('.more').addEventListener('click', () => setOpen(pack, false));
    return pack;
  }

  /* -- State: it changes on the click, the movement only follows -- */

  function setOpen(pack, isOpen) {
    if (isOpen) {
      packs.filter(other => other !== pack && other.isOpen).forEach(other => setOpen(other, false));
      if (innerHeight !== measuredWindowHeight) measure();
      pack.facts.removeAttribute('aria-hidden');
    }
    pack.isOpen = isOpen;
    pack.facts.inert = !isOpen; // at once: its link must not take the focus while the pack turns back
    pack.button.setAttribute('aria-expanded', String(isOpen));
    pack.slot.classList.toggle('is-open', isOpen);
    aim(pack);
  }

  function setHovered(pack, isHovered) {
    pack.isHovered = isHovered;
    aim(pack);
  }

  function aim(pack) {
    const lean = pack.isHovered && !reducedMotion.matches ? HOVER_LEAN : 0;
    pack.target = pack.home + (pack.isOpen ? 180 : lean);
    if (reducedMotion.matches && !pack.hold) {
      settle(pack);
      draw(pack);
    } else {
      startMoving(pack);
    }
  }

  function settle(pack) {
    pack.angle = pack.target;
    pack.speed = 0;
    pack.slot.classList.remove('moving');
    if (!pack.isOpen) pack.facts.setAttribute('aria-hidden', 'true');
  }

  /* -- Movement: a critically damped spring, which keeps its speed when the target changes -- */

  function startMoving(pack) {
    pack.slot.classList.add('moving');
    if (frame) return;
    lastFrameTime = performance.now();
    frame = requestAnimationFrame(moveAll);
  }

  function moveAll(now) {
    const seconds = clamp((now - lastFrameTime) / 1000, 0.001, 0.04);
    lastFrameTime = now;
    const moving = packs.filter(pack => pack.slot.classList.contains('moving'));
    moving.forEach(pack => {
      const isHeld = pack.hold && pack.wasDragged;
      if (!isHeld) stepSpring(pack, seconds);
      draw(pack);
    });
    const isBusy = moving.some(pack => pack.slot.classList.contains('moving'));
    frame = isBusy ? requestAnimationFrame(moveAll) : 0;
  }

  function stepSpring(pack, seconds) {
    const offset = pack.angle - pack.target;
    const step = (pack.speed + SPRING * offset) * seconds;
    const decay = Math.exp(-SPRING * seconds);
    pack.speed = (pack.speed - SPRING * step) * decay;
    pack.angle = pack.target + (offset + step) * decay;
    if (Math.abs(pack.angle - pack.target) < 0.04 && Math.abs(pack.speed) < 0.6) settle(pack);
  }

  /* -- Dragging: while held, the pack follows the finger. Let go and it carries on at the speed it had -- */

  function takeHold(pack, event) {
    if (event.button || pack.hold) return;
    pack.wasDragged = false;
    pack.hold = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startAngle: pack.angle,
      lastAngle: pack.angle,
      lastTime: event.timeStamp,
    };
  }

  function drag(pack, event) {
    const { hold } = pack;
    if (!event.buttons) {
      letGo(pack, event.timeStamp, true); // the release was missed
      return;
    }

    if (!pack.wasDragged) {
      if (Math.abs(event.clientX - hold.startX) < DRAG_THRESHOLD) return;
      pack.wasDragged = true;
      pack.speed = 0;
      hold.startX = event.clientX;
      hold.startAngle = pack.angle;
      hold.lastAngle = pack.angle;
      hold.lastTime = event.timeStamp;
      try {
        pack.button.setPointerCapture(event.pointerId);
      } catch {
        // the pointer has already gone: the drag simply ends sooner
      }
      pack.facts.removeAttribute('aria-hidden');
      startMoving(pack);
    }

    const widthOnScreen = pack.width * pack.unit * (pack.isOpen ? pack.lift.scale : 1);
    pack.angle = hold.startAngle + (event.clientX - hold.startX) * 180 / (widthOnScreen * 1.15);

    const seconds = (event.timeStamp - hold.lastTime) / 1000;
    if (seconds > 0.004) {
      pack.speed = 0.6 * (pack.angle - hold.lastAngle) / seconds + 0.4 * pack.speed;
      hold.lastAngle = pack.angle;
      hold.lastTime = event.timeStamp;
    }
  }

  function letGo(pack, time, wasCancelled) {
    const { hold } = pack;
    pack.hold = null;
    if (!pack.wasDragged) return;

    const hasStopped = time - hold.lastTime > 80;
    pack.speed = hasStopped ? 0 : clamp(pack.speed, -TOP_SPEED, TOP_SPEED);

    // Count half turns from rest: even shows the front, odd the back. One drag moves by one at most.
    const halfTurns = angle => Math.round((angle - pack.rest) / 180);
    const before = halfTurns(hold.startAngle);
    const reached = halfTurns(pack.angle + pack.speed * FLICK_REACH);
    const after = wasCancelled ? before : clamp(reached, before - 1, before + 1);
    const showsBack = after % 2 !== 0;
    const angleAfter = pack.rest + after * 180;
    if (!showsBack) pack.home = angleAfter;
    else if (Math.abs(pack.home - angleAfter) !== 180) pack.home = angleAfter - 180;
    setOpen(pack, showsBack);
  }

  // Heard on the window: a press may end anywhere, not only on the pack it began on
  function onHeldPack(type, action) {
    addEventListener(type, event => {
      const pack = packs.find(({ hold }) => hold && hold.pointerId === event.pointerId);
      if (pack) action(pack, event);
    });
  }

  onHeldPack('pointermove', drag);
  onHeldPack('pointerup', (pack, event) => letGo(pack, event.timeStamp, false));
  onHeldPack('pointercancel', (pack, event) => letGo(pack, event.timeStamp, true));
  addEventListener('blur', event => {
    packs.filter(({ hold }) => hold).forEach(pack => letGo(pack, event.timeStamp, true));
  });

  /* -- Where things are, measured from the vanishing point -- */

  function measure() {
    measuredWindowHeight = innerHeight;
    const hasTwoShelves = getComputedStyle(shelf.querySelector('.bay')).display !== 'contents';
    const margin = parseFloat(getComputedStyle(hint).marginLeft);
    packs.forEach(pack => {
      const room = (hasTwoShelves ? pack.slot.parentNode : stage).getBoundingClientRect();
      const slot = pack.slot.getBoundingClientRect();
      const unit = slot.width / pack.width;
      const middle = room.left + room.width / 2;
      const eyeLevel = slot.bottom - EYE_HEIGHT * unit;
      pack.unit = unit;
      pack.x = slot.left + slot.width / 2 - middle;
      pack.y = (EYE_HEIGHT - pack.height / 2) * unit;
      pack.slotLeft = slot.left - middle;
      pack.slotTop = slot.top - eyeLevel;
      pack.lift = hasTwoShelves
        ? liftBetween(pack, room, margin, room.top + 4, room.bottom - 10)
        : liftFromShelf(pack, room, margin, slot);
      placeTag(pack);
      draw(pack);
    });
  }

  // On a phone the pack in hand is centred on its own shelf
  function liftBetween(pack, room, margin, top, bottom) {
    const scale = scaleInHand(pack, room, bottom - top);
    const height = pack.height * scale;
    return liftTo(pack, room, margin, scale, (top + bottom + height) / 2);
  }

  // On a wide screen it stands between the text above and the tags below. Where that is too low for legible
  // print it hangs down over its tag, as far as the window goes, so that the text above stays readable.
  function liftFromShelf(pack, room, margin, slot) {
    const textFoot = hint.getBoundingClientRect().bottom;
    const bottom = slot.bottom + (BOARD_EDGE - 5) * pack.unit;
    const scale = scaleInHand(pack, room, bottom - textFoot + 8);
    const windowFoot = Math.max(slot.bottom, innerHeight - scrollY - 12);
    const foot = Math.min(windowFoot, Math.max(bottom, textFoot + 14 + pack.height * scale));
    return liftTo(pack, room, margin, scale, foot);
  }

  function scaleInHand(pack, room, height) {
    const widest = (room.width - 32) / (pack.width * 0.97 + pack.depth * 0.36);
    const ideal = Math.min(READING_WIDTH / pack.width, widest);
    return Math.max(1.06 * pack.unit, Math.min(ideal, Math.max(READING_SCALE, height / pack.height)));
  }

  // The shift that puts the pack at this size on screen with its foot here, seen through the camera
  function liftTo(pack, room, margin, scaleOnScreen, foot) {
    const { unit } = pack;
    const scale = scaleOnScreen / unit;
    const slotBottom = pack.slot.getBoundingClientRect().bottom;
    const halfWidth = (pack.width * 0.97 + pack.depth * 0.25) / 2 * scaleOnScreen;
    const limit = room.width / 2 - Math.max(12, margin - 8) - halfWidth;
    const centreX = clamp(pack.x, -limit, limit);
    const centreY = foot - pack.height * scaleOnScreen / 2 - (slotBottom - EYE_HEIGHT * unit);
    return {
      scale,
      x: centreX / scale - pack.x,
      y: centreY / scale - pack.y,
      z: CAMERA_DISTANCE * unit * (1 - 1 / scale) - pack.depth * unit / 2,
    };
  }

  // The tag starts under the front left corner of its pack
  function placeTag(pack) {
    const angle = radians(pack.rest);
    const cornerX = pack.depth / 2 * Math.sin(angle) - pack.width / 2 * Math.cos(angle);
    const cornerZ = pack.depth / 2 * Math.cos(angle) + pack.width / 2 * Math.sin(angle) - 10;
    const perspective = CAMERA_DISTANCE / (CAMERA_DISTANCE - cornerZ);
    pack.tag.style.left = px((pack.x + cornerX * pack.unit) * perspective - pack.slotLeft);
  }

  function draw(pack) {
    const { unit, angle, lift } = pack;
    const raised = (1 - Math.cos(radians(angle - pack.rest))) / 2; // 0 on the shelf, 1 in hand
    const x = lift.x * raised;
    const y = lift.y * raised;
    const z = -10 * unit + (lift.z + 10 * unit) * raised;
    const turn = `rotateY(${angle.toFixed(3)}deg)`;
    pack.box.style.transform = `translate3d(${px(x)}, ${px(y)}, ${px(z)}) ${turn}`;

    // light from the upper left: the more a face turns away from it, the darker its shade
    pack.shades.forEach(shade => {
      const normal = radians(angle + shade.turn);
      const light = (0.62 * Math.cos(normal) - 0.5 * Math.sin(normal)) / 0.722;
      shade.element.style.opacity = (0.5 * (1 - clamp(light, 0, 1))).toFixed(3);
    });

    const flat = `${turn} rotateX(90deg)`;
    const { baseShadow, castShadow, wallShadow } = pack;
    baseShadow.style.transform = `translate3d(${px(2 * unit + x * 0.4)}, 2px, ${px(-10 * unit)}) ${flat}`;
    baseShadow.style.opacity = (1 - 0.9 * raised).toFixed(3);
    castShadow.style.transform = `translate3d(${px(26 * unit + x * 0.6)}, 2px, ${px(-22 * unit)}) ${flat}`;
    castShadow.style.opacity = (1 - 0.35 * raised).toFixed(3);
    const wallX = (52 + 44 * raised) * unit + x;
    wallShadow.style.transform = `translate3d(${px(wallX)}, ${px(10 * raised * unit)}, ${px(-134 * unit)})`;
    wallShadow.style.opacity = (1 - 0.3 * raised).toFixed(3);

    fitButton(pack, x, y, z);
  }

  // The flat button follows the outline of the pack, so what is pressed is what is seen
  function fitButton(pack, x, y, z) {
    const { unit } = pack;
    const camera = CAMERA_DISTANCE * unit;
    const cos = Math.cos(radians(pack.angle));
    const sin = Math.sin(radians(pack.angle));
    const halfWidth = pack.width / 2 * unit;
    const halfDepth = pack.depth / 2 * unit;
    const halfHeight = pack.height / 2 * unit;
    const corners = [[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([side, end]) => {
      const cornerX = side * halfWidth;
      const cornerZ = end * halfDepth;
      const perspective = camera / (camera - z - cornerZ * cos + cornerX * sin);
      return {
        x: (pack.x + x + cornerX * cos + cornerZ * sin) * perspective,
        top: (pack.y + y - halfHeight) * perspective,
        bottom: (pack.y + y + halfHeight) * perspective,
      };
    });
    const left = Math.min(...corners.map(corner => corner.x));
    const right = Math.max(...corners.map(corner => corner.x));
    const top = Math.min(...corners.map(corner => corner.top));
    const bottom = Math.max(...corners.map(corner => corner.bottom));

    const buttonZ = pack.isOpen ? Math.max(0, z) : 0;
    const perspective = camera / (camera - buttonZ);
    const buttonX = left / perspective - pack.slotLeft;
    const buttonY = top / perspective - pack.slotTop;
    const { style } = pack.button;
    style.width = px(right - left);
    style.height = px(bottom - top);
    style.transform = `translate3d(${px(buttonX)}, ${px(buttonY)}, ${px(buttonZ)}) scale(${1 / perspective})`;
  }

  /* -- Putting it back -- */

  function putBack() {
    const pack = packs.find(({ isOpen }) => isOpen);
    if (!pack) return;
    if (pack.facts.contains(document.activeElement)) pack.button.focus({ preventScroll: true });
    setOpen(pack, false);
  }

  document.addEventListener('click', event => {
    if (!event.target.closest('.slot')) putBack();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') putBack();
  });

  measure();
  const observer = new ResizeObserver(measure);
  observer.observe(shelf);
  observer.observe(shelf.previousElementSibling); // the text above: when its height changes, the shelf moves
})();
