import crypto from 'node:crypto';
import fs from 'node:fs';

// PIN lock. Once the owner sets a PIN, every API call needs a session that only entering the PIN opens
// (the report ingest keeps its own key, and the lock endpoints stay open so the lock screen can work).
// Only a scrypt hash of the PIN is kept, in system/configurations/lock.json — never the PIN itself.
// Sessions live in memory and end after a few minutes without requests (the open app asks every 10 s,
// so closing the tab or sleeping the Mac locks it), after 12 hours, or when Naveen Studio restarts.
// Until a PIN is set nothing is locked; the app asks for one on first open.

export const validPin = pin => typeof pin === 'string' && /^\d{4,8}$/.test(pin);
const COOKIE = 'studio_session';
const IDLE = 3 * 60 * 1000;
const LIFETIME = 12 * 60 * 60 * 1000;
const FREE_TRIES = 5;

export function pinLock({ file, disabled = false, now = () => Date.now() }) {
    let state = read();
    const sessions = new Map(); // token -> { seen, opened }

    function read() {
        try {
            const s = JSON.parse(fs.readFileSync(file, 'utf8'));
            if (/^[0-9a-f]{32}$/.test(s.salt) && /^[0-9a-f]{64}$/.test(s.hash)) return { failures: 0, until: 0, autoLock: 15, ...s };
        } catch { }
        return null;
    }
    function write() {
        const tmp = file + '.tmp';
        fs.writeFileSync(tmp, JSON.stringify(state), { mode: 0o600 });
        fs.renameSync(tmp, file);
    }
    const derive = (pin, salt) => crypto.scryptSync(pin, Buffer.from(salt, 'hex'), 32, { N: 16384, r: 8, p: 1 });
    const matches = pin => validPin(pin) && crypto.timingSafeEqual(derive(pin, state.salt), Buffer.from(state.hash, 'hex'));
    const hashed = pin => { const salt = crypto.randomBytes(16).toString('hex'); return { salt, hash: derive(pin, salt).toString('hex') }; };
    const wait = () => state && state.until > now() ? Math.ceil((state.until - now()) / 1000) : 0;
    const tokenOf = req => String(req.headers.cookie || '').match(/(?:^|;\s*)studio_session=([0-9a-f]{64})(?:;|$)/)?.[1];
    function open() {
        const token = crypto.randomBytes(32).toString('hex');
        sessions.set(token, { seen: now(), opened: now() });
        return token;
    }
    function session(req) {
        const token = tokenOf(req), s = token && sessions.get(token);
        if (!s) return null;
        if (now() - s.seen > IDLE || now() - s.opened > LIFETIME) { sessions.delete(token); return null; }
        s.seen = now();
        return token;
    }
    const active = () => !disabled && !!state;
    const fail = (message, status, extra = {}) => Object.assign(Error(message), { status, ...extra });

    return {
        /** What the app needs to decide between the PIN setup screen, the lock screen and the app. */
        status(req) {
            // length (how many digits) lets the keypad open as soon as the PIN is complete, like a phone; 0 = not known yet.
            return { required: !disabled, configured: !!state, unlocked: !active() || !!session(req), wait: wait(), autoLock: state?.autoLock ?? 15, length: active() ? state.length || 0 : 0 };
        },
        allowed: req => !active() || !!session(req),
        setup(pin) {
            if (disabled) throw fail('The PIN lock is switched off for this copy of Naveen Studio', 400);
            if (state) throw fail('A PIN is already set', 409);
            if (!validPin(pin)) throw fail('Use 4 to 8 digits', 400);
            state = { ...hashed(pin), length: pin.length, created: new Date(now()).toISOString(), failures: 0, until: 0, autoLock: 15 };
            write();
            return open();
        },
        unlock(pin) {
            if (!active()) throw fail('No PIN is set', 400);
            const w = wait();
            if (w) throw fail(`Too many wrong tries. Wait ${w} seconds.`, 429, { wait: w });
            if (!matches(pin)) {
                state.failures++;
                // Five free tries, then a pause that doubles with each miss: 30 s, 1 min, 2 min … up to 15 min.
                if (state.failures >= FREE_TRIES) state.until = now() + Math.min(15 * 60000, 30000 * 2 ** (state.failures - FREE_TRIES));
                write();
                throw fail('Wrong PIN', 401, { wait: wait() });
            }
            // A PIN set before the length was kept teaches it here, on its first right entry.
            if (state.failures || state.until || state.length !== pin.length) { state.failures = 0; state.until = 0; state.length = pin.length; write(); }
            return open();
        },
        /** A new PIN ends every other session. */
        change(req, current, pin) {
            if (!active() || !session(req)) throw fail('Naveen Studio is locked', 401, { locked: true });
            if (!matches(current)) throw fail('The current PIN is wrong', 400);
            if (!validPin(pin)) throw fail('Use 4 to 8 digits', 400);
            state = { ...state, ...hashed(pin), length: pin.length, failures: 0, until: 0 };
            write();
            sessions.clear();
            return open();
        },
        setAutoLock(req, minutes) {
            if (!active() || !session(req)) throw fail('Naveen Studio is locked', 401, { locked: true });
            if (![5, 15, 30, 60].includes(minutes)) throw fail('Invalid auto-lock time', 400);
            state.autoLock = minutes;
            write();
        },
        lock(req) { const token = tokenOf(req); if (token) sessions.delete(token); },
        cookie: token => `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/`,
        clearCookie: `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`
    };
}
