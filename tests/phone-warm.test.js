import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { phoneWarm } from '../server/phone-warm.js';

// A fake https.request that records what would be sent and answers at once.
function fakeRequest(log) {
    return (opts, onResponse) => {
        log.push({ host: opts.host, path: opts.path, ip: opts.agent.options.lookup ? new Promise(r => opts.agent.options.lookup(opts.host, {}, (_e, ip) => r(ip))) : null });
        const req = new EventEmitter();
        req.end = () => { const res = new EventEmitter(); res.resume = () => { }; onResponse(res); res.emit('end'); };
        req.destroy = () => { };
        return req;
    };
}
const resolver = ips => ({ setServers() { }, resolve4: async () => ips });

test('phone keep-awake: one health check through each Funnel entry server, only while phone access is on', async () => {
    let origin = '';
    const log = [];
    const warm = phoneWarm({ origin: () => origin, resolver: resolver(['176.58.90.1', '176.58.90.2', '176.58.90.3']), request: fakeRequest(log) });
    await warm.tick();
    assert.equal(log.length, 0, 'phone access off: nothing is sent');
    origin = 'https://quiet-river-1234.trycloudflare.com';
    await warm.tick();
    assert.equal(log.length, 0, 'only a Tailscale Funnel address is kept awake');
    origin = 'https://naveen-studio.tail1234.ts.net';
    await warm.tick();
    assert.equal(log.length, 3, 'one check per entry server');
    assert.ok(log.every(l => l.host === 'naveen-studio.tail1234.ts.net' && l.path === '/api/health'), 'only the health check, which carries no data');
    assert.deepEqual((await Promise.all(log.map(l => l.ip))).sort(), ['176.58.90.1', '176.58.90.2', '176.58.90.3'], 'each check goes to its own entry server');
    origin = '';
    await warm.tick();
    assert.equal(log.length, 3, 'switched off again: nothing more is sent');
    warm.stop();
});
