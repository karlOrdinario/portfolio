// The bench: which plate belongs to which server, and when it gets there.
// No DOM, no drawing and no clock of its own, so it can be tested in Node. Time is passed in, in milliseconds.
//
// A plate is one share of the traffic. It belongs to exactly one server from the moment a decision is made;
// its `move` only describes the trip to the place it already belongs to.

const TRAFFIC = {
    quiet: { plates: 6, servers: 2 },
    normal: { plates: 12, servers: 3 },
    busy: { plates: 20, servers: 4 },
};
export const ALARM_LINE = 5; // more plates than this on one server set off the alarm

export const SLOTS = {
    A1: { zone: 'A', x: -0.1, y: 0.86 },
    A2: { zone: 'A', x: 1.5, y: 0.86 },
    B1: { zone: 'B', x: -0.1, y: 0 },
    B2: { zone: 'B', x: 1.5, y: 0 },
    C1: { zone: 'C', x: -0.1, y: -0.86 },
    C2: { zone: 'C', x: 1.5, y: -0.86 },
};
// Oldest first. C2 stands nearest the reader, so the first server they take out is the one they see best.
const OPENING = ['C2', 'A1', 'B1', 'B2'];
const ZONES = ['B', 'C', 'A']; // who gains or loses first when zones are level

// Bench units, shared by the 3D scene and the flat plan.
export const PLATE = { w: 0.9, d: 0.4, h: 0.062, gap: 0.016 };
export const SOCKET = { w: 0.98, d: 0.46, h: 0.09, z: 0.036 };
export const BALANCER = { x: -2.12, w: 0.36, d: 2.36, h: 0.34 };
export const plateZ = level =>
    SOCKET.z + SOCKET.h + PLATE.gap + level * (PLATE.h + PLATE.gap) + PLATE.h / 2;

const TIME = {
    flight: 540, // one plate's trip
    gap: 70, // the wait between two plates
    spread: 400, // the most all waits may add up to
    turn: 140, // how long a plate that is turned round in the air keeps some of its speed
    rise: 300,
    sink: 240,
    clear: 150,
    lamp: 160,
    // counted from the press
    alarm: 1000,
    launch: 2000,
    join: 2350,
};
const LIFT = 0.25;

const clamp = v => Math.min(1, Math.max(0, v));
const mix = (a, b, t) => a + (b - a) * t;
function bezier(x1, y1, x2, y2) {
    const at = (a, b, t) => ((1 - 3 * b + 3 * a) * t + (3 * b - 6 * a)) * t * t + 3 * a * t;
    return x => {
        if (x <= 0 || x >= 1) return clamp(x);
        let low = 0;
        let high = 1;
        for (let i = 0; i < 22; i++) {
            const middle = (low + high) / 2;
            if (at(x1, x2, middle) < x) low = middle;
            else high = middle;
        }
        return at(y1, y2, (low + high) / 2);
    };
}
const out = bezier(0.23, 1, 0.32, 1);
const travel = bezier(0.6, 0, 0.3, 1);
const settle = bezier(0.45, 0, 0.3, 1);

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export function createBench(traffic = 'normal') {
    let ids = 0;
    let lastLost = null;
    let servers = [];
    let plates = [];
    let leaving = [];
    let script = [];
    let log = [];
    let failing = false;

    // ── reading ──
    const zoneOf = server => SLOTS[server.slot].zone;
    const running = () => servers.filter(server => !server.gone);
    const runningIn = zone => running().filter(server => zoneOf(server) === zone);
    const stack = host => plates.filter(p => p.host === host).sort((a, b) => a.level - b.level);
    const home = (host, level) => [SLOTS[host.slot].x, SLOTS[host.slot].y, plateZ(level), PLATE.w];
    // Inside the balancer's slot, narrow enough to fit.
    const mouth = y => [BALANCER.x, y, BALANCER.h - 0.12, 0.28];
    const waiting = (p, now) => p.move.start > now;
    const flying = (p, now) => p.move.start <= now && now < p.move.end;

    function lift(server, now) {
        const { from, to, start, end } = server.lift;
        const curve = to ? out : settle;
        return mix(from, to, curve(clamp((now - start) / (end - start || 1))));
    }
    function lamp(server, now) {
        return clamp((now - server.lit) / TIME.lamp) - clamp((now - server.unlit) / TIME.lamp);
    }

    function place(p, now) {
        const { from, to, start, end, peak, drift } = p.move;
        if (now >= end) return to;
        if (now <= start) return from;
        // straight up, across, straight down: a careful hand, not a throw
        const t = now - start;
        const u = t / (end - start);
        const across = travel(clamp((u - 0.06) / 0.86));
        const up = settle(clamp(u / 0.42));
        const down = settle(clamp((u - 0.58) / 0.42));
        const carry = drift && t < TIME.turn ? t * (1 - t / TIME.turn) ** 2 : 0;
        return [
            mix(from[0], to[0], across) + (carry && drift[0] * carry),
            mix(from[1], to[1], across) + (carry && drift[1] * carry),
            mix(mix(from[2], peak, up), to[2], down),
            mix(from[3], to[3], across),
        ];
    }

    // ── writing ──
    const still = at => ({ from: at, to: at, start: -Infinity, end: -Infinity });
    function open(slot, now) {
        const server = {
            id: ids++,
            slot,
            inService: true,
            gone: false,
            lift: { from: 0, to: 1, start: now, end: now + TIME.rise },
            lit: Infinity,
            unlit: Infinity,
        };
        servers.push(server);
        return server;
    }

    // Plates that have not left yet simply stay where they stand and are dealt again.
    function recall(now) {
        plates.push(...leaving.filter(p => waiting(p, now)));
        leaving = leaving.filter(p => !waiting(p, now));
        plates = plates.filter(p => !(waiting(p, now) && !p.origin));
        for (const p of plates) {
            if (!waiting(p, now)) continue;
            p.host = p.origin.host;
            p.level = p.origin.level;
            p.move = still(p.move.from);
        }
        for (const server of servers) {
            if (server.unlit > now) server.unlit = Infinity;
        }
    }

    // Decide which plates change hands, so that every server in service ends with an even share.
    function deal(hosts) {
        const trips = [];
        const load = new Map(hosts.map(host => [host, stack(host).length]));
        const least = () => hosts.reduce((a, b) => (load.get(b) < load.get(a) ? b : a));
        const most = () => hosts.reduce((a, b) => (load.get(b) > load.get(a) ? b : a));
        const top = host => stack(host).at(-1);
        const send = (p, to) => {
            const from = p.host;
            if (load.has(from)) load.set(from, load.get(from) - 1);
            if (to) load.set(to, load.get(to) + 1);
            const nth = trips.filter(trip => trip.from === from).length;
            trips.push({ p, from, to, nth, level: p.level });
            p.host = to;
        };

        const wanted = TRAFFIC[traffic].plates;
        let extra = plates.length - wanted;
        for (const server of servers) {
            if (!server.gone) continue;
            for (const p of stack(server).reverse()) send(p, extra-- > 0 ? null : least());
        }
        for (; extra > 0; extra--) send(top(most()), null);
        for (let short = wanted - plates.filter(p => p.host).length; short > 0; short--) {
            const p = { id: ids++, host: null, level: -1, origin: null, move: null };
            plates.push(p);
            send(p, least());
        }
        while (load.get(most()) - load.get(least()) > 1) send(top(most()), least());
        return trips;
    }

    // A plate already in the air turns at once. The rest leave top first, a little apart, and the stack with
    // the shortest way to go starts, so plates from further off never have to pass through its own.
    function stagger(trips, now, wait) {
        const distance = trip => {
            const from = trip.from ? SLOTS[trip.from.slot] : BALANCER;
            const to = trip.to ? SLOTS[trip.to.slot] : BALANCER;
            // The balancer has no y of its own: it is as wide as the board.
            return Math.hypot(from.x - to.x, (from.y ?? to.y) - (to.y ?? from.y));
        };
        const nearest = new Map();
        for (const trip of trips) {
            nearest.set(trip.from, Math.min(nearest.get(trip.from) ?? Infinity, distance(trip)));
        }
        const queue = trips.filter(trip => !(trip.p.move && flying(trip.p, now)));
        queue.sort((a, b) => nearest.get(a.from) - nearest.get(b.from) || a.nth - b.nth);
        const gap = Math.min(TIME.gap, TIME.spread / Math.max(1, queue.length - 1));
        for (const trip of trips) {
            const turn = queue.indexOf(trip);
            trip.start = turn < 0 ? now : now + wait + turn * gap;
        }
    }

    // Every plate goes to its new place in one decision; the timings only stagger the trips.
    function share(now, wait = 0) {
        recall(now);
        const hosts = running().filter(server => server.inService);
        const trips = deal(hosts);
        stagger(trips, now, wait);

        // Whoever starts first lands first, and so lies lower.
        for (const host of hosts) {
            const coming = trips.filter(trip => trip.to === host).sort((a, b) => a.start - b.start);
            let level = stack(host).length - coming.length;
            for (const trip of coming) trip.p.level = level++;
        }

        for (const { p, from, to, start, level } of trips) {
            const inAir = p.move && flying(p, now);
            const here = p.move ? place(p, now) : mouth(SLOTS[to.slot].y);
            const there = to ? home(to, p.level) : mouth(here[1]);
            const before = inAir && place(p, now - 4);
            p.origin = p.move && !inAir ? { host: from, level } : null;
            p.move = {
                from: here,
                to: there,
                start,
                end: start + TIME.flight,
                peak: Math.max(inAir ? p.move.peak : here[2] + LIFT, there[2] + LIFT),
                drift: inAir && [(here[0] - before[0]) / 4, (here[1] - before[1]) / 4],
            };
            if (from && level === ALARM_LINE && from.lit <= now) from.unlit = start + 90;
        }
        leaving.push(...plates.filter(p => !p.host));
        plates = plates.filter(p => p.host);

        // An emptied socket sinks once its last plate is clear.
        for (const server of servers) {
            const sinking = server.lift.to === 0 && server.lift.start <= now;
            if (!server.gone || sinking) continue;
            const departures = trips
                .filter(trip => trip.from === server && trip.p.origin)
                .map(trip => trip.start);
            const start = Math.max(now - TIME.clear, ...departures) + TIME.clear;
            server.lift = { from: lift(server, now), to: 0, start, end: start + TIME.sink };
        }
    }

    // Add one server where the fewest run. One still on its way out after a drop in traffic turns round.
    function add(now, prefer) {
        const fewest = Math.min(...ZONES.map(zone => runningIn(zone).length));
        for (const zone of [prefer, ...ZONES]) {
            if (!zone || runningIn(zone).length !== fewest) continue;
            const back = servers.find(server => server.gone === 'scaled' && zoneOf(server) === zone);
            if (back) {
                back.gone = false;
                back.lift = { from: lift(back, now), to: 1, start: now, end: now + TIME.rise };
                return back;
            }
            const taken = servers.map(server => server.slot);
            const free = Object.keys(SLOTS).filter(slot => SLOTS[slot].zone === zone && !taken.includes(slot));
            free.sort((a, b) =>
                (a === lastLost) - (b === lastLost) || OPENING.includes(b) - OPENING.includes(a));
            if (free.length) return open(free[0], now);
        }
        throw new Error('no free slot');
    }
    function drop() {
        const most = Math.max(...ZONES.map(zone => runningIn(zone).length));
        const zone = ZONES.find(name => runningIn(name).length === most);
        runningIn(zone).at(-1).gone = 'scaled';
    }

    function where() {
        const zones = new Set(running().map(zoneOf)).size;
        return `${plural(running().length, 'server', 'servers')} in ${plural(zones, 'zone', 'zones')}`;
    }
    const steady = () => [where(), `${plates.length} of ${TRAFFIC[traffic].plates} plates carried`];

    const steps = {
        alarm(now) {
            for (const server of running()) {
                if (stack(server).length <= ALARM_LINE) continue;
                server.lit = now;
                server.unlit = Infinity;
            }
            log.push(['Over the alarm line', 'Starting a replacement']);
        },
        launch(now) {
            add(now, SLOTS[lastLost].zone).inService = false;
        },
        join(now) {
            for (const server of running()) server.inService = true;
            share(now);
            log.push(['Replacement in service', where()]);
        },
    };

    function active(now) {
        const busy = plates.some(p => p.move.end > now) || servers.some(s => s.lift.end > now || s.gone);
        return script.length > 0 || leaving.length > 0 || busy;
    }
    function advance(now) {
        while (script.length && script[0].at <= now) {
            const { step, at } = script.shift();
            steps[step](at);
        }
        leaving = leaving.filter(p => p.move.end > now);
        servers = servers.filter(s => !(s.gone && s.lift.to === 0 && s.lift.end <= now));
        if (!active(now)) failing = false;
    }

    for (const slot of OPENING.slice(0, TRAFFIC[traffic].servers)) {
        open(slot, -Infinity).lift = { from: 1, to: 1, start: -Infinity, end: -Infinity };
    }
    share(-Infinity);
    for (const p of plates) {
        p.origin = null;
        p.move = still(home(p.host, p.level));
    }
    log = [steady()];

    return {
        advance,
        active,
        failing: () => failing,
        get traffic() { return traffic; },
        get log() { return log; },
        nextStep: () => script[0]?.at,

        // Take the oldest running server out. Ignored until the last failover has come to rest.
        terminate(now) {
            advance(now);
            if (failing) return false;
            failing = true;
            const victim = running()[0];
            lastLost = victim.slot;
            victim.gone = 'terminated';
            share(now);
            const left = running().length;
            log = [['1 server out', `${plural(left, 'carries', 'carry')} all ${plates.length} plates`]];
            script = ['alarm', 'launch', 'join'].map(step => ({ step, at: now + TIME[step] }));
            return true;
        },

        // Allowed at any moment. A run in progress is folded into the new decision.
        setTraffic(name, now) {
            advance(now);
            if (name === traffic) return;
            traffic = name;
            script = [];
            for (const server of running()) server.inService = true;
            const newest = ids;
            while (running().length < TRAFFIC[name].servers) add(now);
            while (running().length > TRAFFIC[name].servers) drop();
            // Losing a server and changing traffic in one breath can leave a zone empty while another has two.
            const counts = () => ZONES.map(zone => runningIn(zone).length);
            while (Math.max(...counts()) - Math.min(...counts()) > 1) {
                drop();
                add(now);
            }
            share(now, ids > newest ? 120 : 0); // a new socket gets a head start
            for (const server of servers) {
                if (server.lit <= now && server.unlit === Infinity) server.unlit = now;
            }
            log = [steady()];
        },

        // What the picture shows. `rest` skips the travelling: everything stands where it belongs.
        view(now, rest = false) {
            const shown = rest ? plates : [...plates, ...leaving].filter(p => p.origin || p.move.start <= now);
            const standing = rest ? running() : servers;
            return {
                plates: shown.map(p => {
                    const [x, y, z, w] = rest ? p.move.to : place(p, now);
                    return { id: p.id, x, y, z, w };
                }),
                sockets: standing.map(server => ({
                    id: server.id,
                    slot: server.slot,
                    x: SLOTS[server.slot].x,
                    y: SLOTS[server.slot].y,
                    lift: rest ? 1 : lift(server, now),
                    lamp: rest ? Number(server.lit <= now && server.unlit > now) : lamp(server, now),
                })),
            };
        },
    };
}
