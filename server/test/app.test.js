// Platform basics from the starter: health, auth, sessions, origin check, readable errors.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { setup } from './setup.js';

let t;
before(async () => { t = await setup({ aiPerDay: 2 }); });
after(async () => { await t.close(); });

test('health is public and says whether a database is configured', async () => {
  const res = await request(t.app).get('/api/health').expect(200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.app, 'community4you');
  assert.equal(typeof res.body.db, 'boolean');
});

test('the Netlify function path works too', async () => {
  await request(t.app).get('/.netlify/functions/api/health').expect(200);
});

test('register, wrong password, login, delete account', async () => {
  const agent = request.agent(t.app);
  await agent.post('/api/auth/register').send({ name: 'Asha', email: 'asha@example.com', password: 'longpassword' }).expect(201);
  await agent.post('/api/auth/register').send({ name: 'Asha', email: 'asha@example.com', password: 'longpassword' }).expect(409);
  await request(t.app).post('/api/auth/login').send({ email: 'asha@example.com', password: 'wrongpassword' }).expect(401);
  await request(t.app).post('/api/auth/login').send({ email: 'asha@example.com', password: 'longpassword' }).expect(200);
  await agent.delete('/api/auth/account').send({ password: 'wrongpassword' }).expect(403);
  await agent.delete('/api/auth/account').send({ password: 'longpassword' }).expect(200);
  await request(t.app).post('/api/auth/login').send({ email: 'asha@example.com', password: 'longpassword' }).expect(401);
});

test('session is an httpOnly cookie holding an opaque token (no JWT)', async () => {
  const res = await request(t.app).post('/api/auth/register').send({ name: 'Cookie', email: 'cookie@example.com', password: 'longpassword' }).expect(201);
  const cookie = res.headers['set-cookie'].join(';');
  assert.match(cookie, /community4you_session=[A-Za-z0-9_-]{43}/);
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=Lax/i);
  assert.equal(res.body.token, undefined, 'the token is never sent in the body');
});

test('sample accounts have no password, so nobody can sign in as them', async () => {
  await request(t.app).get('/api/communities').expect(200); // creates the sample data
  await request(t.app).post('/api/auth/login').send({ email: 'aria@sample.community4you.invalid', password: 'anythinglong' }).expect(401);
});

test('cross-site writes are blocked and there is no open CORS', async () => {
  await request(t.app).post('/api/auth/demo').set('Origin', 'https://evil.example').send({}).expect(403);
  const res = await request(t.app).get('/api/communities').set('Origin', 'https://evil.example').expect(200);
  assert.equal(res.headers['access-control-allow-origin'], undefined);
});

test('bad input gets a readable 400', async () => {
  const res = await request(t.app).post('/api/auth/register').send({ name: 'A', email: 'nope', password: 'x' }).expect(400);
  assert.ok(res.body.error);
});

test('signed out: me is null, writes need a login', async () => {
  const me = await request(t.app).get('/api/auth/me').expect(200);
  assert.equal(me.body.user, null);
  await request(t.app).post('/api/communities').send({ name: 'Nope community' }).expect(401);
  await request(t.app).post('/api/ai/draft').send({ slug: 'codess-cafe', idea: 'hello there' }).expect(401);
});
