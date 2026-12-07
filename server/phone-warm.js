import https from 'node:https';
import { Resolver } from 'node:dns/promises';

// Keeps the fixed phone address quick (Tailscale Funnel, bin/studio-share.mjs). Funnel reaches this Mac through a few
// entry servers; when one has carried no traffic for a couple of minutes, its link to the Mac goes to sleep and the next
// phone request through it can wait up to ~30 s (measured 7 Dec 2026). So while phone access is on, this sends one tiny
// health check through each entry server every 30 s, over kept-open connections (a few hundred bytes each).
// It reads only /api/health, which carries no data, and stops as soon as phone access is switched off.
export function phoneWarm({ origin, everyMs = 30000, resolver = new Resolver(), request = https.request }) {
    resolver.setServers?.(['1.1.1.1', '8.8.8.8']); // the public answer: some networks' DNS doesn't know new ts.net names
    const agents = new Map(); // ip → keep-alive agent
    let timer = null, busy = false;
    const host = () => {
        const o = origin();
        try { const u = new URL(o); return u.protocol === 'https:' && u.hostname.endsWith('.ts.net') ? u.hostname : ''; } catch { return ''; }
    };
    const ping = (name, ip) => new Promise(resolve => {
        let agent = agents.get(ip);
        if (!agent) { agent = new https.Agent({ keepAlive: true, maxSockets: 1, lookup: (_h, opts, cb) => opts?.all ? cb(null, [{ address: ip, family: 4 }]) : cb(null, ip, 4) }); agents.set(ip, agent); }
        const req = request({ host: name, servername: name, path: '/api/health', agent, timeout: 25000, headers: { 'User-Agent': 'naveen-studio-keepwarm' } }, res => { res.resume(); res.on('end', resolve); });
        req.on('timeout', () => req.destroy());
        req.on('error', resolve);
        req.end();
    });
    async function tick() {
        const name = host();
        if (!name) { for (const a of agents.values()) a.destroy(); agents.clear(); return; }
        if (busy) return;
        busy = true;
        try {
            const ips = (await resolver.resolve4(name).catch(() => [])).slice(0, 8);
            for (const [ip, a] of agents) if (!ips.includes(ip)) { a.destroy(); agents.delete(ip); }
            await Promise.all(ips.map(ip => ping(name, ip)));
        } finally { busy = false; }
    }
    return {
        start() { if (!timer) { timer = setInterval(() => void tick(), everyMs); timer.unref?.(); void tick(); } },
        stop() { clearInterval(timer); timer = null; for (const a of agents.values()) a.destroy(); agents.clear(); },
        tick,
    };
}
