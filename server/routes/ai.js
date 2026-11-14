// AI routes: thread + community summaries (stored on the document, reused until it changes),
// a post-writing helper, and "Communities for you".

import express from 'express';
import { z } from 'zod';
import { route, parse } from '../lib/http.js';
import { enforceLimit } from '../lib/limits.js';
import { models } from '../models.js';
import {
  aiCall, fresh, summarySchema, draftSchema, threadPrompt, communityPrompt, THREAD_SYSTEM, COMMUNITY_SYSTEM, DRAFT_SYSTEM,
  rankCommunities, reasonFor,
} from '../ai-features.js';
import { uid, communityBySlug, loadPost, namesOf, communityView } from './helpers.js';

const DAY = 86400000;
const summaryOut = (s, cached) => ({ summary: { tldr: s.tldr, points: s.points || [], at: s.at }, cached });

export function aiRoutes({ ai, aiQuota, requireUser, counters }) {
  const r = express.Router();
  const { Community, Membership, Post, Comment, Profile } = models();

  r.post('/posts/:id/summary', requireUser, route(async (req, res) => {
    const { post } = await loadPost(req.params.id, uid(req));
    if (fresh(post.summary, post.commentCount, 7 * DAY)) return res.json(summaryOut(post.summary, true));
    const out = await aiCall(ai, async () => {
      await aiQuota(req.user);
      const comments = await Comment.find({ postId: String(post._id), status: 'published' }).sort({ createdAt: 1 }).limit(40).lean();
      const names = await namesOf(comments.map((c) => c.authorId));
      return ai.json(summarySchema, { label: 'thread', system: THREAD_SYSTEM, prompt: threadPrompt(post, comments.map((c) => ({ ...c, authorName: names.get(c.authorId) || 'Member' }))), maxTokens: 400, budgetMs: 7000 });
    });
    const summary = { ...out, basis: post.commentCount, at: new Date() };
    await Post.updateOne({ _id: post._id }, { $set: { summary } });
    res.json(summaryOut(summary, false));
  }));

  r.post('/communities/:slug/summary', requireUser, route(async (req, res) => {
    const c = await communityBySlug(req.params.slug, uid(req));
    if (fresh(c.summary, c.postCount, DAY)) return res.json(summaryOut(c.summary, true));
    const out = await aiCall(ai, async () => {
      await aiQuota(req.user);
      const posts = await Post.find({ communityId: String(c._id), status: 'published' }).sort({ createdAt: -1 }).limit(15).lean();
      return ai.json(summarySchema, { label: 'community', system: COMMUNITY_SYSTEM, prompt: communityPrompt(c, posts), maxTokens: 400, budgetMs: 7000 });
    });
    const summary = { ...out, basis: c.postCount, at: new Date() };
    await Community.updateOne({ _id: c._id }, { $set: { summary } });
    res.json(summaryOut(summary, false));
  }));

  r.post('/ai/draft', requireUser, route(async (req, res) => {
    const { slug, idea, tone } = parse(z.object({
      slug: z.string().trim().max(120),
      idea: z.string().trim().min(5, 'Describe your idea in a few words.').max(800),
      tone: z.enum(['friendly', 'professional', 'excited']).default('friendly'),
    }), req.body);
    const c = await communityBySlug(slug, uid(req));
    const draft = await aiCall(ai, async () => {
      await aiQuota(req.user);
      return ai.json(draftSchema, { label: 'draft', system: DRAFT_SYSTEM, prompt: `Community: ${c.name} (${c.tagline})\nTone: ${tone}\nIdea:\n<<<\n${idea}\n>>>`, maxTokens: 500, temperature: 0.5, budgetMs: 7000 });
    });
    res.json({ draft });
  }));

  r.get('/recommendations', requireUser, route(async (req, res) => {
    const me = uid(req);
    await enforceLimit(counters, `rec:${me}`, 60, 3600000);
    const [profile, memberships] = await Promise.all([
      Profile.findOne({ userId: me }).lean(),
      Membership.find({ userId: me }).select('communityId').limit(200).lean(),
    ]);
    const joinedIds = memberships.map((m) => m.communityId);
    const [joined, candidates] = await Promise.all([
      Community.find({ _id: { $in: joinedIds } }).select('name tags category').lean(),
      Community.find({ sandboxOf: null, _id: { $nin: joinedIds } }).sort({ memberCount: -1 }).limit(40).lean(),
    ]);
    const interests = profile?.interests ?? [];
    const userTags = [...new Set([...interests, ...joined.flatMap((c) => c.tags || [])])];
    const userText = [
      interests.length ? `Interests: ${interests.join(', ')}.` : '',
      profile?.bio ? `About me: ${profile.bio}` : '',
      joined.length ? `Member of: ${joined.map((c) => `${c.name} (${(c.tags || []).join(', ')})`).join('; ')}.` : '',
    ].filter(Boolean).join(' ');
    const { method, items } = await rankCommunities(ai, { userText, userTags, userCategories: new Set(joined.map((c) => c.category)), candidates });
    res.json({
      method,
      items: items.map((it) => ({ community: communityView(it.community), score: Number(it.score.toFixed(3)), reason: reasonFor(it, method) })),
    });
  }));

  return r;
}
