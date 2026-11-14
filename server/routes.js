// Community4You API: communities, posts + comments with AI moderation, roles, events, search,
// notifications and AI helpers. The kit (server/lib) handles auth, limits, AI providers and errors.

import express from 'express';
import { route } from './lib/http.js';
import { enforceLimit } from './lib/limits.js';
import { models, recount } from './models.js';
import { ensureSampleData, seedDemoData } from './seed.js';
import { communityRoutes } from './routes/communities.js';
import { postRoutes } from './routes/posts.js';
import { eventRoutes } from './routes/events.js';
import { aiRoutes } from './routes/ai.js';

/** Paths (inside /api) that parse their own larger JSON body. None here: everything is small text. */
export const BIG_BODY = [];

/** Sample data for a fresh "Try demo" account. */
export const seedDemo = (user) => seedDemoData(user);

/** Delete everything this app stores for a user (account deletion + demo sweep). */
export async function deleteUserData(userId) {
  const { Community, Membership, Post, Comment, Event, Notification, Profile } = models();
  const id = String(userId);

  // Communities they own go entirely.
  const owned = (await Community.find({ ownerId: id }).select('_id').lean()).map((c) => String(c._id));
  if (owned.length) {
    const scope = { communityId: { $in: owned } };
    await Promise.all([Post.deleteMany(scope), Comment.deleteMany(scope), Event.deleteMany(scope), Membership.deleteMany(scope)]);
    await Community.deleteMany({ _id: { $in: owned } });
  }

  // Their content and memberships elsewhere, then repair the counters they touched.
  const memberships = await Membership.find({ userId: id }).select('communityId').lean();
  const posts = await Post.find({ authorId: id }).select('_id communityId').lean();
  const comments = await Comment.find({ authorId: id }).select('postId').lean();
  const postIds = posts.map((p) => String(p._id));
  await Comment.deleteMany({ $or: [{ authorId: id }, { postId: { $in: postIds } }] });
  await Post.deleteMany({ authorId: id });
  await Membership.deleteMany({ userId: id });
  // Pipeline update: drop the like and recompute likeCount from the array in one step.
  await Post.updateMany({ likes: id }, [{ $set: { likes: { $setDifference: ['$likes', [id]] } } }, { $set: { likeCount: { $size: '$likes' } } }], { updatePipeline: true });
  await Event.updateMany({ rsvps: id }, { $pull: { rsvps: id } });
  await Promise.all([Notification.deleteMany({ userId: id }), Profile.deleteOne({ userId: id })]);
  await recount({
    communityIds: [...memberships.map((m) => m.communityId), ...posts.map((p) => p.communityId)].filter((c) => !owned.includes(String(c))),
    postIds: comments.map((c) => c.postId).filter((p) => !postIds.includes(String(p))),
  });
}

export function appRoutes({ ai, aiQuota, requireUser, optionalUser, counters }) {
  const r = express.Router();
  // Public sample communities exist from the first request on (created once per database).
  r.use(route(async (_req, _res, next) => { await ensureSampleData(); next(); }));
  const writeLimit = (req, _res, next) => {
    enforceLimit(counters, `write:${req.user._id}`, 60, 3600000, 'You are posting very fast. Please wait a few minutes.').then(() => next(), next);
  };
  const deps = { ai, aiQuota, requireUser, optionalUser, counters, writeLimit };
  r.use(communityRoutes(deps));
  r.use(postRoutes(deps));
  r.use(eventRoutes(deps));
  r.use(aiRoutes(deps));
  return r;
}
