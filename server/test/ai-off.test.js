// AI features with no AI configured at all, plus the pure moderation / ranking helpers.
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { setup, makeCommunity } from './setup.js';
import { ruleScores, moderate, rankCommunities, moderationSchema } from '../ai-features.js';
import { createAi } from '../lib/ai.js';

describe('without AI keys', () => {
  let t, owner, slug;
  before(async () => {
    t = await setup({ aiKeys: false });
    owner = await t.user('No Keys');
    slug = await makeCommunity(owner, 'Offline Club');
  });
  after(async () => { await t.close(); });

  test('AI features answer a friendly 503', async () => {
    const res = await owner.post(`/api/communities/${slug}/summary`).send({}).expect(503);
    assert.match(res.body.error, /AI switches on soon/);
    assert.equal(res.body.code, 'ai_off');
    await owner.post('/api/ai/draft').send({ slug, idea: 'hello everyone' }).expect(503);
  });

  test('moderation falls back to rules, so spam is still held', async () => {
    const res = await owner.post(`/api/communities/${slug}/posts`).send({ title: 'Deal', body: 'Buy now! Cheap followers https://a.example https://b.example https://c.example' }).expect(201);
    assert.equal(res.body.held, true);
    assert.equal(res.body.post.moderation.by, 'rules');
  });

  test('recommendations fall back to tag overlap', async () => {
    await owner.patch('/api/me/profile').send({ interests: ['kubernetes', 'docker'] }).expect(200);
    const res = await owner.get('/api/recommendations').expect(200);
    assert.equal(res.body.method, 'tags');
    assert.equal(res.body.items[0].community.slug, 'cloud-native-circle');
    assert.match(res.body.items[0].reason, /kubernetes|docker/);
  });
});

describe('moderation helpers', () => {
  test('rules score obvious spam and insults, and leave normal text alone', () => {
    assert.ok(ruleScores('BUY NOW cheap followers https://x.example https://y.example https://z.example').spam >= 0.9);
    assert.ok(ruleScores('you are an idiot').toxicity >= 0.8);
    const fine = ruleScores('This PR breaks the build, please add a test before merging.');
    assert.equal(fine.spam, 0);
    assert.equal(fine.toxicity, 0);
  });

  test('model output that fails the zod schema falls back to rules', async () => {
    assert.equal(moderationSchema.safeParse({ spam: 3, toxicity: 0 }).success, false);
    const badAi = createAi({ providers: [{ name: 'groq', baseUrl: 'http://127.0.0.1:9', apiKey: 'x', model: 'm' }], fetch: async () => new Response(JSON.stringify({ choices: [{ message: { content: '{"spam": "lots"}' } }] })) });
    const out = await moderate(badAi, 'you are an idiot');
    assert.equal(out.by, 'rules');
    assert.ok(out.toxicity >= 0.8);
  });

  test('tag ranking prefers shared tags', async () => {
    const noAi = createAi({ providers: [] });
    const candidates = [{ name: 'A', tags: ['go'], memberCount: 9 }, { name: 'B', tags: ['react', 'node'], memberCount: 1 }];
    const out = await rankCommunities(noAi, { userText: '', userTags: ['react'], userCategories: new Set(), candidates, limit: 2 });
    assert.equal(out.method, 'tags');
    assert.equal(out.items[0].community.name, 'B');
  });
});
