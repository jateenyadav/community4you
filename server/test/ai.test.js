// AI features with the fake AI: summaries (cached), the writing helper, the daily cap, recommendations.
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { setup, makeCommunity } from './setup.js';

describe('with AI', () => {
  let t, owner, member, slug, postId;
  before(async () => {
    t = await setup({ aiPerDay: 6 });
    owner = await t.user('Ann Owner');
    member = await t.user('Ben Member');
    slug = await makeCommunity(owner, 'Summary Club', { tags: ['react', 'testing'] });
    await member.post(`/api/communities/${slug}/join`).send({}).expect(200);
    postId = (await owner.post(`/api/communities/${slug}/posts`).send({ title: 'Sunday pairing', body: 'Who wants to pair on Sunday at 10?' }).expect(201)).body.post.id;
    await member.post(`/api/posts/${postId}/comments`).send({ body: 'Me! 10 works.' }).expect(201);
  });
  after(async () => { await t.close(); });

  test('thread summary is cached until the thread changes', async () => {
    const first = await member.post(`/api/posts/${postId}/summary`).send({}).expect(200);
    assert.equal(first.body.cached, false);
    assert.match(first.body.summary.tldr, /from 1 replies/);
    assert.equal(first.body.summary.points.length, 2);
    const calls = t.fake.calls.length;
    const second = await member.post(`/api/posts/${postId}/summary`).send({}).expect(200);
    assert.equal(second.body.cached, true);
    assert.equal(t.fake.calls.length, calls, 'no AI call for a cached summary');
    await owner.post(`/api/posts/${postId}/comments`).send({ body: 'Great, see you then.' }).expect(201);
    const third = await member.post(`/api/posts/${postId}/summary`).send({}).expect(200);
    assert.equal(third.body.cached, false);
    assert.match(third.body.summary.tldr, /from 2 replies/);
  });

  test('community summary', async () => {
    const res = await member.post(`/api/communities/${slug}/summary`).send({}).expect(200);
    assert.match(res.body.summary.tldr, /Fake community summary/);
    const again = await member.post(`/api/communities/${slug}/summary`).send({}).expect(200);
    assert.equal(again.body.cached, true);
  });

  test('post-writing helper returns a zod-checked title and body', async () => {
    const res = await member.post('/api/ai/draft').send({ slug, idea: 'a study group for system design', tone: 'friendly' }).expect(200);
    assert.match(res.body.draft.title, /system design/);
    assert.ok(res.body.draft.body.length > 10);
    await member.post('/api/ai/draft').send({ slug, idea: 'x' }).expect(400);
  });

  test('the daily AI cap gives a clear 429', async () => {
    const capped = await t.user('Cap Tester');
    for (let i = 0; i < 6; i++) await capped.post('/api/ai/draft').send({ slug: 'codess-cafe', idea: `idea number ${i}` }).expect(200);
    const res = await capped.post('/api/ai/draft').send({ slug: 'codess-cafe', idea: 'one more idea' }).expect(429);
    assert.match(res.body.error, /today/);
  });

  test('communities for you: embeddings rank, joined ones are excluded', async () => {
    await member.patch('/api/me/profile').send({ interests: ['python', 'data-science', 'pandas'] }).expect(200);
    const res = await member.get('/api/recommendations').expect(200);
    assert.equal(res.body.method, 'embeddings');
    assert.equal(res.body.items.length, 4);
    assert.equal(res.body.items[0].community.slug, 'pyladies-global');
    assert.match(res.body.items[0].reason, /python/);
    assert.ok(!res.body.items.some((i) => i.community.slug === slug));
    assert.ok(t.fake.calls.some((c) => c.path === '/embeddings'));
  });
});
