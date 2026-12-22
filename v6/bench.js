// The bench: which plate belongs to which server, and when it gets there.
// No DOM, no drawing and no clock of its own, so Node can test it. Time is passed in, in milliseconds.
//
// A plate is one share of the traffic. It belongs to exactly one instance from the moment a decision is
// made; its `move` only describes the trip to the place it already belongs to.

export const TRAFFIC = {
    quiet: { plates: 6, instances: 2 },
    normal: { plates: 12, instances: 3 },
    busy: { plates: 20, instances: 4 },
};
export const ALARM_LINE = 5; // plates on one instance

export const SLOTS = {
    A1: { zone: 'A', x: -0.1, y: 0.86 }, A2: { zone: 'A', x: 1.5, y: 0.86 },
    B1: { zone: 'B', x: -0.1, y: 0 }, B2: { zone: 'B', x: 1.5, y: 0 },
    C1: { zone: 'C', x: -0.1, y: -0.86 }, C2: { zone: 'C', x: 1.5, y: -0.86 },
};
// Oldest first. C2 stands nearest the reader, so the first server they take out is the one they see best.
const OPENING = ['C2', 'A1', 'B1', 'B2'];
const ZONES = ['B', 'C', 'A']; // who gains or loses first when zones are level

// Bench units, shared by the 3D scene and the flat plan.
export const PLATE = { w: 0.9, d: 0.4, h: 0.062, gap: 0.016 };
export const SOCKET = { w: 0.98, d: 0.46, h: 0.09, z: 0.036 };
export const BALANCER = { x: -2.12, w: 0.36, d: 2.36, h: 0.34 };
export const plateZ = level => SOCKET.z + SOCKET.h + PLATE.gap + level * (PLATE.h + PLATE.gap) + PLATE.h / 2;

export const TIME = {
    flight: 540, gap: 70, spread: 400, // one plate's trip, the wait between two plates, the most all waits may add up to
    turn: 140, // how long a plate that is turned round in the air keeps some of its speed
    rise: 300, sink: 240, clear: 150, lamp: 160,
    alarm: 1000, launch: 2000, join: 2350, // counted from the press
};
const LIFT = 0.25;

const clamp = v => Math.min(1, Math.max(0, v));
const mix = (a, b, t) => a + (b - a) * t;
function bezier(x1, y1, x2, y2) {
    const at = (a, b, t) => ((1 - 3 * b + 3 * a) * t + (3 * b - 6 * a)) * t * t + 3 * a * t;
    return x => {
        if (x <= 0 || x >= 1) return clamp(x);
        let lo = 0, hi = 1;
        for (let i = 0; i < 22; i++) { const t = (lo + hi) / 2; if (at(x1, x2, t) < x) lo = t; else hi = t; }
        return at(y1, y2, (lo + hi) / 2);
    };
}
const out = bezier(0.23, 1, 0.32, 1), travel = bezier(0.6, 0, 0.3, 1), settle = bezier(0.45, 0, 0.3, 1);

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export function createBench(traffic = 'normal') {
    let ids = 0, lastLost = null;
    let instances = [], plates = [], leaving = [], script = [], log = [], failing = false;

    // ── reading ──
    const zoneOf = i => SLOTS[i.slot].zone;
    const running = () => instances.filter(i => !i.gone);
    const stack = host => plates.filter(p => p.host === host).sort((a, b) => a.level - b.level);
    const home = (host, level) => [SLOTS[host.slot].x, SLOTS[host.slot].y, plateZ(level), PLATE.w];
    const mouth = y => [BALANCER.x, y, BALANCER.h - 0.12, 0.28]; // inside the balancer's slot, narrow enough to fit
    const waiting = (p, now) => p.move.start > now;
    const flying = (p, now) => p.move.start <= now && now < p.move.end;
    const lift = (i, now) => { const l = i.lift; return mix(l.from, l.to, (l.to ? out : settle)(clamp((now - l.start) / (l.end - l.start || 1)))); };
    const lamp = (i, now) => clamp((now - i.lit) / TIME.lamp) - clamp((now - i.unlit) / TIME.lamp);

    function place(p, now) {
        const m = p.move;
        if (now >= m.end) return m.to;
        if (now <= m.start) return m.from;
        // straight up, across, straight down: a careful hand, not a throw
        const u = (now - m.start) / (m.end - m.start);
        const across = travel(clamp((u - 0.06) / 0.86)), up = settle(clamp(u / 0.42)), down = settle(clamp((u - 0.58) / 0.42));
        const t = now - m.start, carry = m.drift && t < TIME.turn ? t * (1 - t / TIME.turn) ** 2 : 0;
        return [
            mix(m.from[0], m.to[0], across) + (carry && m.drift[0] * carry),
            mix(m.from[1], m.to[1], across) + (carry && m.drift[1] * carry),
            mix(mix(m.from[2], m.peak, up), m.to[2], down),
            mix(m.from[3], m.to[3], across),
        ];
    }

    // ── writing ──
    const still = at => ({ from: at, to: at, start: -Infinity, end: -Infinity });
    function open(slot, now) {
        const i = { id: ids++, slot, inService: true, gone: false, lift: { from: 0, to: 1, start: now, end: now + TIME.rise }, lit: Infinity, unlit: Infinity };
        instances.push(i);
        return i;
    }
    function retire(i, why) { i.gone = why; }

    // Every plate goes to its new place in one decision; the timings below only stagger the trips.
    function share(now, wait = 0) {
        // Plates that have not left yet simply stay where they stand and are dealt again.
        for (const p of leaving.filter(p => waiting(p, now))) { leaving.splice(leaving.indexOf(p), 1); plates.push(p); }
        plates = plates.filter(p => !(waiting(p, now) && !p.origin));
        for (const p of plates) if (waiting(p, now)) { p.host = p.origin.host; p.level = p.origin.level; p.move = still(p.move.from); }
        for (const i of instances) if (i.unlit > now) i.unlit = Infinity;

        const hosts = instances.filter(i => i.inService && !i.gone), trips = [];
        const load = new Map(hosts.map(h => [h, stack(h).length]));
        const least = () => hosts.reduce((a, b) => (load.get(b) < load.get(a) ? b : a));
        const most = () => hosts.reduce((a, b) => (load.get(b) > load.get(a) ? b : a));
        const send = (p, to) => {
            const from = p.host;
            if (load.has(from)) load.set(from, load.get(from) - 1);
            if (to) load.set(to, load.get(to) + 1);
            trips.push({ p, from, to, nth: trips.filter(t => t.from === from).length, level: p.level });
            p.host = to;
        };
        const top = host => stack(host).at(-1);
        let extra = plates.length - TRAFFIC[traffic].plates;
        for (const i of instances) if (i.gone) for (const p of stack(i).reverse()) send(p, extra-- > 0 ? null : least());
        for (; extra > 0; extra--) send(top(most()), null);
        for (let short = TRAFFIC[traffic].plates - plates.filter(p => p.host).length; short > 0; short--) {
            const p = { id: ids++, host: null, level: -1, origin: null, move: null };
            plates.push(p);
            send(p, least());
        }
        while (load.get(most()) - load.get(least()) > 1) send(top(most()), least());

        // A plate already in the air turns at once. The rest leave top first, a little apart, and the stack with
        // the shortest way to go starts, so plates from further off never have to pass through its own.
        const point = host => (host ? SLOTS[host.slot] : BALANCER), way = t => Math.hypot(point(t.from).x - point(t.to).x, (point(t.from).y ?? point(t.to).y) - (point(t.to).y ?? point(t.from).y));
        const nearest = new Map();
        for (const t of trips) nearest.set(t.from, Math.min(nearest.get(t.from) ?? Infinity, way(t)));
        const queue = trips.filter(t => !(t.p.move && flying(t.p, now))).sort((a, b) => nearest.get(a.from) - nearest.get(b.from) || a.nth - b.nth);
        const gap = Math.min(TIME.gap, TIME.spread / Math.max(1, queue.length - 1));
        for (const t of trips) { const k = queue.indexOf(t); t.start = k < 0 ? now : now + wait + k * gap; }
        // Whoever starts first lands first, and so lies lower.
        for (const h of hosts) {
            const coming = trips.filter(t => t.to === h).sort((a, b) => a.start - b.start);
            let level = stack(h).length - coming.length;
            for (const t of coming) t.p.level = level++;
        }
        for (const t of trips) {
            const { p, from, to } = t, air = p.move && flying(p, now);
            const a = p.move ? place(p, now) : mouth(SLOTS[to.slot].y);
            const b = to ? home(to, p.level) : mouth(a[1]);
            p.origin = p.move && !air ? { host: from, level: t.level } : null;
            const was = air && place(p, now - 4), drift = air && [(a[0] - was[0]) / 4, (a[1] - was[1]) / 4];
            p.move = { from: a, to: b, start: t.start, end: t.start + TIME.flight, peak: Math.max(air ? p.move.peak : a[2] + LIFT, b[2] + LIFT), drift };
            if (from && t.level === ALARM_LINE && from.lit <= now) from.unlit = t.start + 90;
        }
        leaving.push(...plates.filter(p => !p.host));
        plates = plates.filter(p => p.host);

        // An emptied socket sinks once its last plate is clear.
        for (const i of instances) if (i.gone && !(i.lift.to === 0 && i.lift.start <= now)) {
            const last = Math.max(now - TIME.clear, ...trips.filter(t => t.from === i && t.p.origin).map(t => t.start));
            i.lift = { from: lift(i, now), to: 0, start: last + TIME.clear, end: last + TIME.clear + TIME.sink };
        }
    }

    // Add one instance where the fewest run. One that is still on its way out after a drop in traffic turns round.
    function add(now, prefer) {
        const count = z => running().filter(i => zoneOf(i) === z).length;
        const fewest = Math.min(...ZONES.map(count));
        for (const zone of [prefer, ...ZONES]) {
            if (!zone || count(zone) !== fewest) continue;
            const back = instances.find(i => i.gone === 'scaled' && zoneOf(i) === zone);
            if (back) { back.gone = false; back.lift = { from: lift(back, now), to: 1, start: now, end: now + TIME.rise }; return back; }
            const free = Object.keys(SLOTS).filter(s => SLOTS[s].zone === zone && !instances.some(i => i.slot === s));
            free.sort((a, b) => (a === lastLost) - (b === lastLost) || OPENING.includes(b) - OPENING.includes(a));
            if (free.length) return open(free[0], now);
        }
        throw new Error('no free slot');
    }
    function drop() {
        const count = z => running().filter(i => zoneOf(i) === z).length;
        const most = Math.max(...ZONES.map(count)), zone = ZONES.find(z => count(z) === most);
        retire(running().filter(i => zoneOf(i) === zone).at(-1), 'scaled');
    }

    const where = () => `${plural(running().length, 'instance', 'instances')} in ${plural(new Set(running().map(zoneOf)).size, 'zone', 'zones')}`;
    const steady = () => [where(), `${plates.length} of ${TRAFFIC[traffic].plates} plates carried`];

    const steps = {
        alarm(now) {
            for (const i of running()) if (stack(i).length > ALARM_LINE) { i.lit = now; i.unlit = Infinity; }
            log.push(['Over the alarm line', 'Starting a replacement']);
        },
        launch(now) { add(now, SLOTS[lastLost].zone).inService = false; },
        join(now) {
            for (const i of running()) i.inService = true;
            share(now);
            log.push(['Replacement in service', where()]);
        },
    };

    function advance(now) {
        while (script.length && script[0].at <= now) { const s = script.shift(); steps[s.step](s.at); }
        leaving = leaving.filter(p => p.move.end > now);
        instances = instances.filter(i => !(i.gone && i.lift.to === 0 && i.lift.end <= now));
        if (!active(now)) failing = false;
    }
    const active = now => !!(script.length || leaving.length || plates.some(p => p.move.end > now) || instances.some(i => i.lift.end > now || i.gone));

    for (const slot of OPENING.slice(0, TRAFFIC[traffic].instances)) open(slot, -Infinity).lift = { from: 1, to: 1, start: -Infinity, end: -Infinity };
    share(-Infinity);
    for (const p of plates) { p.origin = null; p.move = still(home(p.host, p.level)); }
    log = [steady()];

    return {
        advance, active,
        failing: () => failing,
        get traffic() { return traffic; },
        get log() { return log; },
        nextStep: () => script[0]?.at,

        // Take the oldest running instance out. Ignored until the last failover has come to rest.
        terminate(now) {
            advance(now);
            if (failing) return false;
            failing = true;
            const victim = running()[0];
            lastLost = victim.slot;
            retire(victim, 'terminated');
            share(now);
            const n = running().length;
            log = [['1 instance terminated', `${n} ${n === 1 ? 'carries' : 'carry'} all ${plates.length} plates`]];
            script = ['alarm', 'launch', 'join'].map(step => ({ step, at: now + TIME[step] }));
            return true;
        },
        // Allowed at any moment. A run in progress is folded into the new decision.
        setTraffic(name, now) {
            advance(now);
            if (name === traffic) return;
            traffic = name;
            script = [];
            for (const i of running()) i.inService = true;
            const newest = ids;
            while (running().length < TRAFFIC[name].instances) add(now);
            while (running().length > TRAFFIC[name].instances) drop();
            // Losing a server and changing traffic in one breath can leave a zone empty while another holds two.
            const counts = () => ZONES.map(z => running().filter(i => zoneOf(i) === z).length);
            while (Math.max(...counts()) - Math.min(...counts()) > 1) { drop(); add(now); }
            share(now, ids > newest ? 120 : 0); // a new socket gets a head start
            for (const i of instances) if (i.lit <= now && i.unlit === Infinity) i.unlit = now;
            log = [steady()];
        },

        // What the picture shows. `rest` skips the travelling: everything stands where it belongs.
        view(now, rest = false) {
            const shown = rest ? plates : [...plates, ...leaving].filter(p => p.origin || p.move.start <= now);
            return {
                plates: shown.map(p => { const [x, y, z, w] = rest ? p.move.to : place(p, now); return { id: p.id, x, y, z, w }; }),
                sockets: instances.filter(i => !rest || !i.gone).map(i => ({ id: i.id, slot: i.slot, x: SLOTS[i.slot].x, y: SLOTS[i.slot].y, lift: rest ? 1 : lift(i, now), lamp: rest ? +(i.lit <= now && i.unlit > now) : lamp(i, now) })),
            };
        },
        // For the test: who carries what.
        ledger: () => ({
            instances: instances.map(i => ({ slot: i.slot, gone: i.gone, inService: i.inService, levels: stack(i).map(p => p.level) })),
            plates: plates.map(p => ({ id: p.id, slot: p.host.slot, level: p.level })), leaving: leaving.length,
        }),
    };
}
