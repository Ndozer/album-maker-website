import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const derive = promisify(scrypt);
const token = () => randomBytes(32).toString('base64url');
const digest = value => createHash('sha256').update(value).digest('base64url');
const dummySalt = token();
const hash = (password, salt) => derive(password, salt, 64, { N: 65536, r: 8, p: 2, maxmem: 96 * 1024 * 1024 });
const sessionAge = 7 * 24 * 60 * 60;
const emailAddress = value => typeof value === 'string' && value.length <= 254
    && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()) ? value.trim().toLowerCase() : '';
const validPassword = value => typeof value === 'string' && value.length <= 128 && [...value].length >= 15;
const cleanName = value => typeof value === 'string' && value.trim().length <= 80 ? value.trim() : '';
const files = new Map([
    ['album.html', 'text/html'], ['login.html', 'text/html'], ['signup.html', 'text/html'],
    ['upgrade.html', 'text/html'], ['memory-bank.html', 'text/html'], ['album.css', 'text/css'],
    ['album.js', 'text/javascript'], ['account.js', 'text/javascript'], ['site.js', 'text/javascript'],
]);
const styles = ['classic', 'digicam', 'photobooth', 'polaroid'];

class HttpError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

async function readJson(req, limit = 8192) {
    if (req.headers['content-type']?.split(';')[0] !== 'application/json') {
        throw new HttpError(415, 'Expected JSON.');
    }
    const bytes = [];
    let size = 0;
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        size += chunk.length;
        if (size > limit) {
            req.resume();
            throw new HttpError(413, 'This upload is too large.');
        }
        bytes.push(chunk);
    }
    try {
        const body = JSON.parse(Buffer.concat(bytes).toString());
        if (body && typeof body === 'object' && !Array.isArray(body)) return body;
    } catch {
        // Report malformed JSON without reflecting input.
    }
    throw new HttpError(400, 'Invalid request.');
}

function albumPayload(body) {
    const { title, subtitle, ending, style, photos } = body;
    if (typeof title !== 'string' || !title.trim() || title.length > 90
        || typeof subtitle !== 'string' || subtitle.length > 140
        || typeof ending !== 'string' || ending.length > 140 || !styles.includes(style)
        || !Array.isArray(photos) || photos.length !== 20) {
        throw new HttpError(400, 'Check the album details and try again.');
    }
    for (const photo of photos) {
        if (photo === null) continue;
        if (!photo || typeof photo.caption !== 'string' || photo.caption.length > 100
            || typeof photo.image !== 'string' || photo.image.length > 420000
            || !/^data:image\/(?:jpeg|webp|png);base64,[A-Za-z0-9+/]+={0,2}$/.test(photo.image)) {
            throw new HttpError(400, 'Use a smaller JPEG, PNG or WebP photo.');
        }
    }
    return { title: title.trim(), subtitle, ending, style, photos: photos.map(photo =>
        photo ? { image: photo.image, caption: photo.caption } : null) };
}

export function createApp({ origin = 'http://localhost:8000', database = ':memory:',
    googleId, googleSecret } = {}) {
    const appUrl = new URL(origin);
    origin = appUrl.origin;
    if (appUrl.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(appUrl.hostname)) {
        throw new Error('APP_ORIGIN must use HTTPS outside localhost.');
    }
    const db = new DatabaseSync(database);
    db.exec(`
        PRAGMA journal_mode = WAL;
        PRAGMA foreign_keys = ON;
        CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL,
            salt TEXT, password TEXT, google_id TEXT UNIQUE
        );
        CREATE TABLE IF NOT EXISTS sessions (
            token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS albums (
            id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), title TEXT NOT NULL,
            style TEXT NOT NULL, photo_count INTEGER NOT NULL, payload TEXT NOT NULL, updated TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS albums_owner ON albums(owner, updated);
        CREATE TABLE IF NOT EXISTS oauth (
            state TEXT PRIMARY KEY, verifier TEXT NOT NULL, expires INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL);
    `);
    const google = Boolean(googleId && googleSecret);
    const secure = appUrl.protocol === 'https:';
    const sessionCookie = secure ? '__Host-album_session' : 'album_session';
    const googleCookie = secure ? '__Host-album_google' : 'album_google';
    const callback = origin + '/api/google/callback';
    const now = () => Math.floor(Date.now() / 1000);
    const cookie = (name, value, age) =>
        `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure ? '; Secure' : ''}`;
    const getCookie = (req, name) => (req.headers.cookie || '').split(';').map(part => part.trim())
        .find(part => part.startsWith(name + '='))?.slice(name.length + 1) || '';
    const json = (res, status, value) => res.writeHead(status, { 'Content-Type': 'application/json' })
        .end(JSON.stringify(value));
    const redirect = (res, location) => res.writeHead(303, { Location: location }).end();
    const profile = ({ id, name, email, password, google_id }) =>
        ({ id, name, email, hasPassword: Boolean(password), google: Boolean(google_id) });
    function startSession(req, res, user) {
        const secret = token();
        db.prepare('DELETE FROM sessions WHERE token = ? OR expires <= ?')
            .run(digest(getCookie(req, sessionCookie)), now());
        db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(digest(secret), user.id, now() + sessionAge);
        res.appendHeader('Set-Cookie', cookie(sessionCookie, secret, sessionAge));
    }
    function limit(req, action, maximum, duration, identity = '') {
        const key = digest(action + '/' + (identity || req.socket.remoteAddress));
        db.prepare('DELETE FROM limits WHERE expires <= ?').run(now());
        const entry = db.prepare(`INSERT INTO limits VALUES (?, 1, ?)
            ON CONFLICT(key) DO UPDATE SET count = MIN(count + 1, ?) RETURNING count`)
            .get(key, now() + duration, maximum + 1);
        if (entry.count > maximum) throw new HttpError(429, 'Too many attempts. Try again in a few minutes.');
    }
    let activeHashes = 0;
    async function passwordHash(password, salt) {
        if (activeHashes >= 2) throw new HttpError(503, 'Sign-in is busy. Try again shortly.');
        activeHashes++;
        try {
            return await hash(password, salt);
        } finally {
            activeHashes--;
        }
    }
    async function verifyPassword(user, password) {
        const computed = await passwordHash(password, user?.salt || dummySalt);
        return Boolean(user?.password && timingSafeEqual(computed, Buffer.from(user.password, 'base64url')));
    }

    const server = createServer(async (req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Referrer-Policy', 'no-referrer');
        if (secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
        try {
            const url = new URL(req.url, origin);
            const path = url.pathname;
            const method = req.method;
            if (method === 'GET' && !path.startsWith('/api/')) {
                const file = path === '/' ? 'album.html' : path.slice(1);
                if (!files.has(file)) throw new HttpError(404, 'Page unavailable.');
                return res.writeHead(200, { 'Content-Type': files.get(file) + '; charset=utf-8' })
                    .end(readFileSync(new URL(file, import.meta.url)));
            }
            if (!['GET', 'POST', 'PUT', 'DELETE'].includes(method)) throw new HttpError(405, 'Method unavailable.');
            if (method !== 'GET' && req.headers.origin !== origin) throw new HttpError(403, 'Invalid request origin.');

            const user = db.prepare(`SELECT users.* FROM sessions
                JOIN users ON users.id = sessions.user_id WHERE token = ? AND expires > ?`)
                .get(digest(getCookie(req, sessionCookie)), now());
            if (method === 'GET' && path === '/api/session') {
                return json(res, 200, { user: user ? profile(user) : null, google });
            }
            if (method === 'POST' && ['/api/signup', '/api/login'].includes(path)) {
                const signup = path === '/api/signup';
                limit(req, path, signup ? 8 : 25, 900);
                const body = await readJson(req);
                const email = emailAddress(body.email);
                if (signup) {
                    const name = cleanName(body.name);
                    if (!name || !email || !validPassword(body.password)) {
                        throw new HttpError(400, 'Enter your name, a valid email and a password of 15–128 characters.');
                    }
                    const salt = token();
                    const password = (await passwordHash(body.password, salt)).toString('base64url');
                    const account = { id: randomUUID(), name, email, password };
                    if (!db.prepare('INSERT OR IGNORE INTO users (id, name, email, salt, password) VALUES (?, ?, ?, ?, ?)')
                        .run(account.id, name, email, salt, password).changes) {
                        throw new HttpError(409, 'Could not create an account with those details.');
                    }
                    startSession(req, res, account);
                    return json(res, 201, { user: profile(account) });
                }
                if (!email || typeof body.password !== 'string' || body.password.length > 128) {
                    throw new HttpError(401, 'Email or password is incorrect.');
                }
                limit(req, 'login-email', 8, 900, email);
                const account = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
                if (!await verifyPassword(account, body.password)
                    || !db.prepare('SELECT id FROM users WHERE id = ? AND password = ?').get(account.id, account.password)) {
                    throw new HttpError(401, 'Email or password is incorrect.');
                }
                startSession(req, res, account);
                return json(res, 200, { user: profile(account) });
            }
            if (method === 'POST' && path === '/api/google') {
                if (!google) throw new HttpError(503, 'Google sign-in is unavailable.');
                limit(req, path, 20, 900);
                const oldState = getCookie(req, googleCookie);
                db.prepare('DELETE FROM oauth WHERE expires <= ? OR state = ?').run(now(), digest(oldState));
                const state = token();
                const verifier = token();
                db.prepare('INSERT INTO oauth VALUES (?, ?, ?)').run(digest(state), verifier, now() + 600);
                res.appendHeader('Set-Cookie', cookie(googleCookie, state, 600));
                const params = new URLSearchParams({
                    client_id: googleId, redirect_uri: callback, response_type: 'code', scope: 'openid email profile',
                    state, code_challenge: digest(verifier), code_challenge_method: 'S256',
                });
                return json(res, 200, { url: 'https://accounts.google.com/o/oauth2/v2/auth?' + params });
            }
            if (method === 'GET' && path === '/api/google/callback') {
                const state = url.searchParams.get('state');
                const code = url.searchParams.get('code');
                if (!google || !state || state !== getCookie(req, googleCookie)) return redirect(res, '/login.html?google=failed');
                const attempt = db.prepare('DELETE FROM oauth WHERE state = ? AND expires > ? RETURNING verifier')
                    .get(digest(state), now());
                res.appendHeader('Set-Cookie', cookie(googleCookie, '', 0));
                if (!attempt || !code) return redirect(res, '/login.html?google=failed');
                try {
                    const exchange = await fetch('https://oauth2.googleapis.com/token', {
                        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
                        body: new URLSearchParams({
                            code, client_id: googleId, client_secret: googleSecret, redirect_uri: callback,
                            grant_type: 'authorization_code', code_verifier: attempt.verifier,
                        }),
                    });
                    if (!exchange.ok) return redirect(res, '/login.html?google=failed');
                    const access = (await exchange.json()).access_token;
                    if (typeof access !== 'string' || !access) return redirect(res, '/login.html?google=failed');
                    const info = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
                        headers: { Authorization: 'Bearer ' + access }, redirect: 'error', signal: AbortSignal.timeout(10000),
                    });
                    if (!info.ok) return redirect(res, '/login.html?google=failed');
                    const { sub, name, email, email_verified } = await info.json();
                    if (!email_verified || !emailAddress(email) || typeof sub !== 'string' || !sub) {
                        return redirect(res, '/login.html?google=failed');
                    }
                    let account = db.prepare('SELECT * FROM users WHERE google_id = ?').get(sub);
                    if (!account) {
                        account = { id: randomUUID(), name: cleanName(name) || 'Album maker', email: emailAddress(email) };
                        if (!db.prepare('INSERT OR IGNORE INTO users (id, name, email, google_id) VALUES (?, ?, ?, ?)')
                            .run(account.id, account.name, account.email, sub).changes) {
                            return redirect(res, '/login.html?google=existing');
                        }
                    }
                    startSession(req, res, account);
                    return redirect(res, '/memory-bank.html');
                } catch {
                    return redirect(res, '/login.html?google=failed');
                }
            }

            if (!user) throw new HttpError(401, 'Sign in to continue.');
            if (method === 'POST' && path === '/api/logout') {
                db.prepare('DELETE FROM sessions WHERE token = ?').run(digest(getCookie(req, sessionCookie)));
                res.appendHeader('Set-Cookie', cookie(sessionCookie, '', 0));
                return json(res, 200, {});
            }
            if (method === 'PUT' && path === '/api/profile') {
                const name = cleanName((await readJson(req)).name);
                if (!name) throw new HttpError(400, 'Enter a display name of up to 80 characters.');
                db.prepare('UPDATE users SET name = ? WHERE id = ?').run(name, user.id);
                return json(res, 200, { user: profile({ ...user, name }) });
            }
            if (method === 'PUT' && path === '/api/password') {
                limit(req, path, 8, 900, user.id);
                const { current, password } = await readJson(req);
                if (!validPassword(password) || typeof current !== 'string' || current.length > 128) {
                    throw new HttpError(400, 'Enter your current password and a new password of 15–128 characters.');
                }
                if (!await verifyPassword(user, current)) throw new HttpError(403, 'Current password is incorrect.');
                const salt = token();
                const hashed = (await passwordHash(password, salt)).toString('base64url');
                if (!db.prepare('UPDATE users SET salt = ?, password = ? WHERE id = ? AND password = ?')
                    .run(salt, hashed, user.id, user.password).changes) throw new HttpError(409, 'Password already changed.');
                db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
                startSession(req, res, user);
                return json(res, 200, {});
            }
            if (path === '/api/albums') {
                if (method === 'GET') return json(res, 200, { albums: db.prepare(`
                    SELECT id, title, style, photo_count AS photoCount, updated FROM albums WHERE owner = ?
                    ORDER BY updated DESC`).all(user.id) });
                if (method === 'POST') {
                    const id = randomUUID();
                    const album = albumPayload(await readJson(req, 9 * 1024 * 1024));
                    const updated = new Date().toISOString();
                    db.prepare('INSERT INTO albums VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, user.id, album.title,
                        album.style, album.photos.filter(Boolean).length, JSON.stringify(album), updated);
                    return json(res, 201, { id, updated });
                }
            }
            const id = /^\/api\/albums\/([a-f0-9-]{36})$/.exec(path)?.[1];
            if (id) {
                const row = db.prepare('SELECT payload, updated FROM albums WHERE id = ? AND owner = ?').get(id, user.id);
                if (!row) throw new HttpError(404, 'Album unavailable.');
                if (method === 'GET') return json(res, 200, { ...JSON.parse(row.payload), id, updated: row.updated });
                if (method === 'DELETE') {
                    db.prepare('DELETE FROM albums WHERE id = ? AND owner = ?').run(id, user.id);
                    return json(res, 200, {});
                }
                if (method === 'PUT') {
                    const body = await readJson(req, 9 * 1024 * 1024);
                    const album = albumPayload(body);
                    if (body.updated !== row.updated) throw new HttpError(409, 'This album changed in another tab. Reopen it before saving.');
                    const updated = new Date(Math.max(Date.now(), Date.parse(row.updated) + 1)).toISOString();
                    if (!db.prepare(`UPDATE albums SET title = ?, style = ?, photo_count = ?, payload = ?, updated = ?
                        WHERE id = ? AND owner = ? AND updated = ?`).run(album.title, album.style,
                        album.photos.filter(Boolean).length, JSON.stringify(album), updated, id, user.id,
                        row.updated).changes) {
                        throw new HttpError(409, 'This album changed in another tab. Reopen it before saving.');
                    }
                    return json(res, 200, { id, updated });
                }
            }
            throw new HttpError(404, 'Page unavailable.');
        } catch (error) {
            if (!(error instanceof HttpError)) console.error(error.code || error.name);
            if (!res.destroyed) json(res, error.status || 500, { error: error.status ? error.message : 'Something went wrong.' });
        }
    });
    server.on('close', () => db.close());
    return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const origin = process.env.APP_ORIGIN || process.env.RENDER_EXTERNAL_URL || 'http://localhost:8000';
    const port = Number(process.env.PORT || new URL(origin).port || 8000);
    const database = process.env.ALBUM_DB || fileURLToPath(new URL('data/albums.sqlite', import.meta.url));
    mkdirSync(dirname(database), { recursive: true });
    createApp({ origin, database, googleId: process.env.GOOGLE_CLIENT_ID, googleSecret: process.env.GOOGLE_CLIENT_SECRET })
        .listen(port, process.env.BIND_HOST || 'localhost', () => console.log('Album Maker running at ' + origin));
}
