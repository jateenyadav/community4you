// Posts, comments, likes, reports and the moderator queue.
// New posts and comments are scored for spam and toxicity; high scores are held for a moderator.

import express from 'express';
import { z } from 'zod';
import { route, parse, ApiError } from '../lib/http.js';
import { models } from '../models.js';
import { moderate, shouldHold } from '../ai-features.js';
import {
  uid, communityBySlug, roleOf, isMod, requireRole, loadPost, namesOf, notify, moderatorIds, objectId,
  postView, commentView, postInput, commentInput, reportInput,
} from './helpers.js';

const flagged = { $or: [{ status: 'held' }, { status: 'published', 'reports.0': { $exists: true } }] };

export function postRoutes({ ai, requireUser, optionalUser, writeLimit }) {
  const r = express.Router();
  const { Community, Post, Comment } = models();

  r.post('/communities/:slug/posts', requireUser, writeLimit, route(async (req, res) => {
    const me = uid(req);
    const c = await communityBySlug(req.params.slug, me);
    const role = await roleOf(c._id, me);
    requireRole(role, 'member', 'Join this community to post.');
    const body = parse(postInput, req.body);
    const moderation = await moderate(ai, `${body.title}\n\n${body.body}`);
    const held = shouldHold(moderation);
    const post = await Post.create({ ...body, communityId: String(c._id), authorId: me, status: held ? 'held' : 'published', moderation });
    if (held) {
      await notify((await moderatorIds(c._id)).filter((id) => id !== me), { type: 'queue', text: `A post in ${c.name} is waiting for review.`, link: `/c/${c.slug}?tab=queue` });
    } else {
      await Community.updateOne({ _id: c._id }, { $inc: { postCount: 1 } });
    }
    res.status(201).json({ post: postView(post.toObject(), { viewerId: me, names: new Map([[me, req.user.name]]), role }), held });
  }));

  // Only the author can edit. Edits are moderated again.
  r.patch('/posts/:id', requireUser, route(async (req, res) => {
    const me = uid(req);
    const { post, community, role } = await loadPost(req.params.id, me);
    if (post.authorId !== me) throw new ApiError(403, 'Only the author can edit this post.');
    if (post.status === 'removed') throw new ApiError(403, 'A removed post cannot be edited.');
    const body = parse(postInput, req.body);
    const moderation = await moderate(ai, `${body.title}\n\n${body.body}`);
    const status = shouldHold(moderation) ? 'held' : post.status === 'held' ? 'held' : 'published';
    const updated = await Post.findOneAndUpdate({ _id: post._id }, { $set: { ...body, moderation, status, editedAt: new Date() }, $unset: { summary: 1 } }, { returnDocument: 'after', lean: true });
    if (post.status === 'published' && status === 'held') await Community.updateOne({ _id: community._id }, { $inc: { postCount: -1 } });
    res.json({ post: postView(updated, { viewerId: me, names: new Map([[me, req.user.name]]), role }), held: status === 'held' });
  }));

  // The author, a moderator or the owner can delete.
  r.delete('/posts/:id', requireUser, route(async (req, res) => {
    const me = uid(req);
    const { post, community, role } = await loadPost(req.params.id, me);
    if (post.authorId !== me && !isMod(role)) throw new ApiError(403, 'You cannot delete this post.');
    await Comment.deleteMany({ postId: String(post._id) });
    await Post.deleteOne({ _id: post._id });
    if (post.status === 'published') await Community.updateOne({ _id: community._id }, { $inc: { postCount: -1 } });
    res.json({ ok: true });
  }));

  r.post('/posts/:id/like', requireUser, route(async (req, res) => {
    const me = uid(req);
    const { post } = await loadPost(req.params.id, me);
    if (post.status !== 'published') throw new ApiError(400, 'This post is not published yet.');
    // Two conditional updates instead of read-then-write, so double clicks can't double count.
    let doc = await Post.findOneAndUpdate({ _id: post._id, likes: { $ne: me } }, { $addToSet: { likes: me }, $inc: { likeCount: 1 } }, { returnDocument: 'after', lean: true });
    if (!doc) doc = await Post.findOneAndUpdate({ _id: post._id, likes: me }, { $pull: { likes: me }, $inc: { likeCount: -1 } }, { returnDocument: 'after', lean: true });
    res.json({ liked: Boolean(doc?.likes?.includes(me)), likeCount: doc?.likeCount ?? post.likeCount });
  }));

  r.post('/posts/:id/report', requireUser, route(async (req, res) => {
    const me = uid(req);
    const { post } = await loadPost(req.params.id, me);
    const { reason } = parse(reportInput, req.body ?? {});
    await Post.updateOne({ _id: post._id, 'reports.userId': { $ne: me } }, { $push: { reports: { userId: me, reason } } });
    res.json({ ok: true });
  }));

  r.get('/posts/:id/comments', optionalUser, route(async (req, res) => {
    const me = uid(req);
    const { post, role } = await loadPost(req.params.id, me);
    const comments = await Comment.find({ postId: String(post._id), $or: [{ status: 'published' }, ...(me ? [{ status: 'held', authorId: me }] : [])] }).sort({ createdAt: 1 }).limit(200).lean();
    const names = await namesOf(comments.map((c) => c.authorId));
    res.json({ comments: comments.map((c) => commentView(c, { viewerId: me, names, role })) });
  }));

  r.post('/posts/:id/comments', requireUser, writeLimit, route(async (req, res) => {
    const me = uid(req);
    const { post, community, role } = await loadPost(req.params.id, me);
    requireRole(role, 'member', 'Join this community to comment.');
    if (post.status !== 'published') throw new ApiError(400, 'This post is not published yet.');
    const { body } = parse(commentInput, req.body);
    const moderation = await moderate(ai, body);
    const held = shouldHold(moderation);
    const comment = await Comment.create({ postId: String(post._id), communityId: post.communityId, authorId: me, body, status: held ? 'held' : 'published', moderation });
    if (held) {
      await notify((await moderatorIds(post.communityId)).filter((id) => id !== me), { type: 'queue', text: `A comment in ${community.name} is waiting for review.`, link: `/c/${community.slug}?tab=queue` });
    } else {
      await Post.updateOne({ _id: post._id }, { $inc: { commentCount: 1 } });
      if (post.authorId !== me) await notify([post.authorId], { type: 'comment', text: `${req.user.name} replied to "${post.title}".`, link: `/c/${community.slug}` });
    }
    res.status(201).json({ comment: commentView(comment.toObject(), { viewerId: me, names: new Map([[me, req.user.name]]), role }), held });
  }));

  r.delete('/comments/:id', requireUser, route(async (req, res) => {
    const me = uid(req);
    const comment = await Comment.findById(objectId(req.params.id, 'Comment')).lean();
    if (!comment) throw new ApiError(404, 'Comment was not found.');
    const role = await roleOf(comment.communityId, me);
    if (comment.authorId !== me && !isMod(role)) throw new ApiError(403, 'You cannot delete this comment.');
    await Comment.deleteOne({ _id: comment._id });
    if (comment.status === 'published') await Post.updateOne({ _id: comment.postId }, { $inc: { commentCount: -1 } });
    res.json({ ok: true });
  }));

  r.post('/comments/:id/report', requireUser, route(async (req, res) => {
    const me = uid(req);
    const comment = await Comment.findById(objectId(req.params.id, 'Comment')).lean();
    if (!comment || comment.status === 'removed') throw new ApiError(404, 'Comment was not found.');
    const { reason } = parse(reportInput, req.body ?? {});
    await Comment.updateOne({ _id: comment._id, 'reports.userId': { $ne: me } }, { $push: { reports: { userId: me, reason } } });
    res.json({ ok: true });
  }));

  /* ---------------- moderator queue ---------------- */

  r.get('/communities/:slug/queue', requireUser, route(async (req, res) => {
    const me = uid(req);
    const c = await communityBySlug(req.params.slug, me);
    const role = await roleOf(c._id, me);
    requireRole(role, 'mod', 'Only moderators can see the queue.');
    const id = String(c._id);
    const [posts, comments] = await Promise.all([
      Post.find({ communityId: id, ...flagged }).sort({ createdAt: -1 }).limit(50).lean(),
      Comment.find({ communityId: id, ...flagged }).sort({ createdAt: -1 }).limit(50).lean(),
    ]);
    const names = await namesOf([...posts.map((p) => p.authorId), ...comments.map((x) => x.authorId)]);
    const reasons = (x) => (x.reports || []).map((rep) => rep.reason).filter(Boolean).slice(0, 3);
    const items = [
      ...posts.map((p) => ({ kind: 'post', ...postView(p, { viewerId: me, names, role }), reportReasons: reasons(p) })),
      ...comments.map((x) => ({ kind: 'comment', ...commentView(x, { viewerId: me, names, role }), reportReasons: reasons(x) })),
    ].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    res.json({ items });
  }));

  r.post('/queue/:kind/:id', requireUser, route(async (req, res) => {
    const me = uid(req);
    const kind = parse(z.enum(['post', 'comment']), req.params.kind);
    const { action } = parse(z.object({ action: z.enum(['approve', 'remove']) }), req.body);
    const Model = kind === 'post' ? Post : Comment;
    const item = await Model.findById(objectId(req.params.id, 'Item')).lean();
    if (!item || item.status === 'removed') throw new ApiError(404, 'That item was not found.');
    const role = await roleOf(item.communityId, me);
    requireRole(role, 'mod', 'Only moderators can review the queue.');
    const status = action === 'approve' ? 'published' : 'removed';
    // Conditional on the old status, so two moderators clicking at once only count once.
    const done = await Model.findOneAndUpdate(
      { _id: item._id, status: item.status },
      { $set: { status, reports: [], 'moderation.reviewedBy': me, 'moderation.reviewedAt': new Date() } },
      { returnDocument: 'after', lean: true },
    );
    if (done && item.status !== status) {
      const delta = status === 'published' ? 1 : item.status === 'published' ? -1 : 0;
      if (delta && kind === 'post') await Community.updateOne({ _id: item.communityId }, { $inc: { postCount: delta } });
      if (delta && kind === 'comment') await Post.updateOne({ _id: item.postId }, { $inc: { commentCount: delta } });
      const community = await Community.findById(item.communityId).select('slug name').lean();
      const what = kind === 'post' ? `Your post "${item.title}"` : 'Your comment';
      await notify([item.authorId], { type: 'moderation', text: `${what} in ${community?.name} was ${action === 'approve' ? 'approved' : 'removed'} by a moderator.`, link: `/c/${community?.slug}` });
    }
    res.json({ ok: true, status });
  }));

  return r;
}
