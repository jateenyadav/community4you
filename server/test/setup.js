// Shared test setup: in-memory Mongo, the fake AI with this app's fixtures, and small helpers.
import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { startFakeAi } from '../dev/fake-ai.mjs';
import fixtures from '../dev/fixtures.mjs';
import { createAi, providersFromEnv } from '../lib/ai.js';
import { memoryCounterStore } from '../lib/limits.js';
import { connectDb } from '../lib/db.js';
import { createApp } from '../app.js';

/** @param {{aiKeys?: boolean, aiPerDay?: number}} [opts] aiKeys:false = no AI configured */
export async function setup({ aiKeys = true, aiPerDay = 20 } = {}) {
  const mem = await MongoMemoryServer.create();
  const fake = await startFakeAi({ fixtures });
  // Groq for chat/JSON, Gemini (the only one with embeddings) behind it.
  const env = aiKeys ? { GROQ_API_KEY: 'x', GROQ_BASE_URL: fake.url, GEMINI_API_KEY: 'x', GEMINI_BASE_URL: fake.url } : {};
  const ai = createAi({ providers: providersFromEnv(env) });
  const app = createApp({ ai, counters: memoryCounterStore(), db: () => connectDb(mem.getUri(), 'c4y-test'), limits: { aiPerDay } });
  let n = 0;
  return {
    app,
    fake,
    /** A signed-in agent with a fresh real account. */
    async user(name = 'Member') {
      const agent = request.agent(app);
      n += 1;
      const res = await agent.post('/api/auth/register').send({ name, email: `u${n}-${Date.now()}@example.com`, password: 'longpassword' }).expect(201);
      agent.id = res.body.user.id;
      return agent;
    },
    async demo() {
      const agent = request.agent(app);
      const res = await agent.post('/api/auth/demo').send({}).expect(201);
      agent.id = res.body.user.id;
      return agent;
    },
    async close() { await mongoose.disconnect(); await mem.stop(); await fake.close(); },
  };
}

/** Create a community owned by `agent` and return its slug. */
export async function makeCommunity(agent, name = 'Test Builders', extra = {}) {
  const res = await agent.post('/api/communities').send({ name, tagline: 'We test things', category: 'Open Source', tags: ['testing', 'node'], ...extra }).expect(201);
  return res.body.community.slug;
}
