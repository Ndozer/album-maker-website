import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from './server.js';

const browserOrigin = 'https://album.example';
const password = 'a long passphrase for testing';
const credentials = { name: 'Sam', email: 'sam@example.com', password };
const httpFetch = globalThis.fetch;

async function open(t, options = {}) {
    const folder = await mkdtemp(join(tmpdir(), 'memsalbum-test-'));
    const database = join(folder, 'test.sqlite');
    const server = createApp({ origin: browserOrigin, database, ...options });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(async () => {
        await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
        await rm(folder, { recursive: true, force: true });
    });
    const base = 'http://127.0.0.1:' + server.address().port;
    const call = (path, { method = 'GET', origin = browserOrigin, cookie, body } = {}) => httpFetch(base + path, {
        method, redirect: 'manual',
        headers: { ...(method !== 'GET' && origin ? { Origin: origin } : {}), ...(cookie ? { Cookie: cookie } : {}),
            ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
    });
    const signup = body => call('/api/signup', { method: 'POST', body });
    const login = body => call('/api/login', { method: 'POST', body });
    return { call, signup, login, database };
}

const cookieFrom = (response, index = 0) => response.headers.getSetCookie()[index].split(';')[0];

test('registration validates credentials and stores salted password hashes outside public routes', async t => {
    const { call, signup, database } = await open(t);
    assert.equal((await signup({ ...credentials, password: 'short' })).status, 400);
    assert.equal((await signup({ ...credentials, email: 'invalid' })).status, 400);
    const created = await signup(credentials);
    assert.equal(created.status, 201);
    const { user } = await created.json();
    assert.deepEqual(Object.keys(user).sort(), ['email', 'google', 'hasPassword', 'id', 'name']);
    assert.equal((await signup({ ...credentials, email: 'SAM@example.com' })).status, 409);
    assert.equal((await signup({ ...credentials, email: 'another@example.com' })).status, 201);
    const db = new DatabaseSync(database, { readOnly: true });
    try {
        const accounts = db.prepare('SELECT salt, password FROM users').all();
        assert.ok(accounts.every(account => account.salt && account.password !== password));
        assert.notEqual(accounts[0].salt, accounts[1].salt);
        assert.notEqual(accounts[0].password, accounts[1].password);
        assert.notEqual(db.prepare('SELECT token FROM sessions WHERE user_id = ?').get(user.id).token,
            cookieFrom(created).split('=')[1]);
    } finally {
        db.close();
    }
    assert.equal((await call('/data/albums.sqlite')).status, 404);
});

test('sign-in protects credentials, rotates sessions, and invalidates them on sign-out', async t => {
    const { call, signup, login } = await open(t);
    const original = await signup(credentials);
    const wrong = await login({ ...credentials, password: 'wrong' });
    const missing = await login({ ...credentials, email: 'unknown@example.com' });
    assert.equal(wrong.status, 401);
    assert.equal(missing.status, 401);
    assert.deepEqual(await wrong.json(), await missing.json());
    const signedIn = await call('/api/login', { method: 'POST', body: credentials, cookie: cookieFrom(original) });
    assert.equal(signedIn.status, 200);
    assert.match(signedIn.headers.get('set-cookie'), /HttpOnly; SameSite=Lax; Max-Age=\d+; Secure/);
    assert.match(signedIn.headers.get('set-cookie'), /^__Host-album_session=/);
    const cookie = cookieFrom(signedIn);
    assert.notEqual(cookie, cookieFrom(original));
    assert.equal((await (await call('/api/session', { cookie: cookieFrom(original) })).json()).user, null);
    assert.equal((await (await call('/api/session', { cookie })).json()).user.email, credentials.email);
    assert.equal((await call('/api/logout', { method: 'POST', cookie })).status, 200);
    assert.equal((await call('/api/albums', { cookie })).status, 401);
});

test('rejects cross-origin writes and serves security headers on both auth pages', async t => {
    const { call, signup } = await open(t);
    const cookie = cookieFrom(await signup(credentials));
    for (const path of ['/api/signup', '/api/login', '/api/logout']) {
        for (const origin of ['https://other.example', '']) {
            assert.equal((await call(path, { method: 'POST', origin, cookie, body: credentials })).status, 403);
        }
    }
    for (const path of ['/login.html', '/signup.html']) {
        const response = await call(path);
        assert.equal(response.status, 200);
        assert.equal(response.headers.get('cache-control'), 'no-store');
        assert.match(response.headers.get('content-security-policy'), /frame-ancestors 'none'/);
        assert.match(response.headers.get('strict-transport-security'), /max-age=/);
    }
});

test('limits repeated sign-in attempts and expires sessions', async t => {
    const { call, signup, login, database } = await open(t);
    const cookie = cookieFrom(await signup(credentials));
    const db = new DatabaseSync(database);
    db.exec('UPDATE sessions SET expires = 0');
    db.close();
    assert.equal((await call('/api/albums', { cookie })).status, 401);
    for (let attempt = 0; attempt < 8; attempt++) {
        assert.equal((await login({ ...credentials, password: 'wrong' })).status, 401);
    }
    assert.equal((await login(credentials)).status, 429);
});

test('password changes require the current password and revoke other sessions', async t => {
    const { call, signup, login } = await open(t);
    const original = cookieFrom(await signup(credentials));
    const second = cookieFrom(await login(credentials));
    const newPassword = 'a different long passphrase';
    assert.equal((await call('/api/password', {
        method: 'PUT', cookie: original, body: { current: 'incorrect', password: newPassword },
    })).status, 403);
    const changed = await call('/api/password', {
        method: 'PUT', cookie: original, body: { current: password, password: newPassword },
    });
    assert.equal(changed.status, 200);
    assert.equal((await call('/api/albums', { cookie: second })).status, 401);
    assert.equal((await call('/api/albums', { cookie: cookieFrom(changed) })).status, 200);
    assert.equal((await login(credentials)).status, 401);
    assert.equal((await login({ ...credentials, password: newPassword })).status, 200);
});

test('albums stay private, reject stale saves, and preserve photos and styles', async t => {
    const { call, signup } = await open(t);
    const owner = cookieFrom(await signup(credentials));
    const other = cookieFrom(await signup({ ...credentials, email: 'another@example.com' }));
    const photos = Array(20).fill(null);
    photos[0] = { image: 'data:image/png;base64,aGVsbG8=', caption: 'Summer' };
    const body = { title: '<b>Trip</b>', subtitle: '', ending: '', style: 'digicam', photos };
    assert.equal((await call('/api/albums', { method: 'POST', body })).status, 401);
    const created = await call('/api/albums', { method: 'POST', cookie: owner, body });
    assert.equal(created.status, 201);
    const { id, updated } = await created.json();
    const path = '/api/albums/' + id;
    const otherAlbums = await call('/api/albums', { cookie: other });
    assert.deepEqual(await otherAlbums.json(), { albums: [] });
    for (const method of ['GET', 'PUT', 'DELETE']) {
        assert.equal((await call(path, { cookie: other, method, body: method === 'PUT' ? body : undefined })).status, 404);
    }
    const read = await call(path, { cookie: owner });
    assert.deepEqual(await read.json(), { ...body, id, updated });
    for (const style of ['photobooth', 'polaroid']) {
        const current = await (await call(path, { cookie: owner })).json();
        assert.equal((await call(path, { method: 'PUT', cookie: owner, body: { ...current, style } })).status, 200);
    }
    assert.equal((await call(path, { method: 'PUT', cookie: owner, body: { ...body, updated } })).status, 409);
    assert.equal((await call(path, { method: 'DELETE', cookie: owner })).status, 200);
    assert.equal((await call(path, { cookie: owner })).status, 404);
});

test('Google callback binds state to the browser, consumes it once, and keeps existing accounts separate', async t => {
    const { call, signup } = await open(t, { googleId: 'example-id', googleSecret: 'test-secret' });
    await signup(credentials);
    let requests = 0;
    let providerEmail = 'google@example.com';
    t.mock.method(globalThis, 'fetch', async (url, options) => {
        requests++;
        if (url === 'https://oauth2.googleapis.com/token') {
            const { code_verifier: verifier } = Object.fromEntries(options.body);
            assert.ok(verifier.length >= 43);
            return Response.json({ access_token: 'test-token' });
        }
        assert.equal(url, 'https://openidconnect.googleapis.com/v1/userinfo');
        assert.equal(options.headers.Authorization, 'Bearer test-token');
        return Response.json({ sub: providerEmail, email: providerEmail, email_verified: true, name: 'Google User' });
    });
    async function begin() {
        const start = await call('/api/google', { method: 'POST' });
        const auth = new URL((await start.json()).url);
        assert.equal(auth.origin, 'https://accounts.google.com');
        assert.equal(auth.searchParams.get('code_challenge_method'), 'S256');
        return { cookie: cookieFrom(start), path: '/api/google/callback?code=test&state=' + auth.searchParams.get('state') };
    }
    const first = await begin();
    assert.match((await call(first.path)).headers.get('location'), /google=failed/);
    assert.equal(requests, 0);
    const complete = await call(first.path, { cookie: first.cookie });
    assert.equal(complete.headers.get('location'), '/memory-bank.html');
    const { user } = await (await call('/api/session', { cookie: cookieFrom(complete, 1) })).json();
    assert.equal(user.email, providerEmail);
    assert.equal(user.google, true);
    assert.match((await call(first.path, { cookie: first.cookie })).headers.get('location'), /google=failed/);
    assert.equal(requests, 2);
    providerEmail = credentials.email;
    const collision = await begin();
    assert.match((await call(collision.path, { cookie: collision.cookie })).headers.get('location'), /google=existing/);
});
