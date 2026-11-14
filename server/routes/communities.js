// Communities: explore, search, create/edit/delete, join/leave, roles.

import express from 'express';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { route, parse, ApiError } from '../lib/http.js';
import { models } from '../models.js';
import {
  CATEGORIES, uid, visibleTo, communityBySlug, roleOf, isMod, requireRole, namesOf, notify, objectId,
  communityView, postView, eventView, communityInput, escapeRegex, slugify,
} from './helpers.js';

const listQuery = z.object({
  q: z.string().trim().max(80).optional(),
  category: z.string().trim().max(40).optional(),
  sort: z.enum(['recent', 'popular']).default('recent'),
});

const ROLE_RANK = { owner: 0, mod: 1, member: 2 };

export function communityRoutes({ requireUser, optionalUser, writeLimit }) {
  const r = express.Router();
  const { Community, Membership, Post, Comment, Event } = models();

  r.get('/communities', optionalUser, route(async (req, res) => {
    const { q, category, sort } = parse(listQuery, req.query);
    const filter = { ...visibleTo(uid(req)), ...(category && category !== 'All' ? { category } : {}) };
    let list;
    if (q && q.length >= 2) {
      list = await Community.find({ ...filter, $text: { $search: q } }, { score: { $meta: 'textScore' } }).sort({ score: { $meta: 'textScore' } }).limit(60).lean();
      // $text matches whole words only; fall back to a prefix match on the name ("pyth" → Python).
      if (!list.length) list = await Community.find({ ...filter, name: { $regex: escapeRegex(q), $options: 'i' } }).limit(60).lean();
    } else {
      list = await Community.find(filter).sort(sort === 'popular' ? { memberCount: -1, createdAt: -1 } : { createdAt: -1 }).limit(60).lean();
    }
    res.json({ communities: list.map((c) => communityView(c)) });
  }));

  r.get('/communities/categories', route(async (_req, res) => {
    const rows = await Community.aggregate([{ $match: { sandboxOf: null } }, { $group: { _id: '$category', count: { $sum: 1 } } }, { $sort: { count: -1, _id: 1 } }]);
    res.json({ categories: rows.map((x) => ({ category: x._id, count: x.count })), all: CATEGORIES });
  }));

  r.get('/communities/stats', route(async (_req, res) => {
    const [agg] = await Community.aggregate([{ $match: { sandboxOf: null } }, { $group: { _id: null, communities: { $sum: 1 }, members: { $sum: '$memberCount' }, posts: { $sum: '$postCount' } } }]);
    const events = await Event.countDocuments({ startsAt: { $gte: new Date() } });
    res.json({ stats: { communities: agg?.communities ?? 0, members: agg?.members ?? 0, posts: agg?.posts ?? 0, events } });
  }));

  r.get('/communities/trending', route(async (_req, res) => {
    const list = await Community.find({ sandboxOf: null }).sort({ postCount: -1, memberCount: -1 }).limit(5).lean();
    res.json({ communities: list.map((c) => communityView(c)) });
  }));

  r.post('/communities', requireUser, writeLimit, route(async (req, res) => {
    const body = parse(communityInput, req.body);
    const me = uid(req);
    let slug = slugify(body.name);
    if (await Community.exists({ slug })) slug = `${slug}-${randomBytes(3).toString('hex')}`;
    const c = await Community.create({ ...body, slug, ownerId: me, memberCount: 1, sandboxOf: req.user.demo ? me : null });
    await Membership.create({ communityId: String(c._id), userId: me, role: 'owner' });
    res.status(201).json({ community: communityView(c.toObject(), { myRole: 'owner' }) });
  }));

  r.get('/communities/:slug', optionalUser, route(async (req, res) => {
    const me = uid(req);
    const c = await communityBySlug(req.params.slug, me);
    const id = String(c._id);
    const role = await roleOf(id, me);
    const [memberships, posts, events] = await Promise.all([
      Membership.find({ communityId: id }).sort({ createdAt: 1 }).limit(100).lean(),
      Post.find({ communityId: id, $or: [{ status: 'published' }, ...(me ? [{ status: 'held', authorId: me }] : [])] }).sort({ createdAt: -1 }).limit(50).lean(),
      Event.find({ communityId: id, startsAt: { $gte: new Date(Date.now() - 3 * 3600000) } }).sort({ startsAt: 1 }).limit(10).lean(),
    ]);
    const names = await namesOf([...memberships.map((m) => m.userId), ...posts.map((p) => p.authorId)]);
    const members = memberships
      .map((m) => ({ id: m.userId, name: names.get(m.userId) || 'Former member', role: m.role, joinedAt: m.createdAt }))
      .sort((a, b) => ROLE_RANK[a.role] - ROLE_RANK[b.role]);
    const queueCount = isMod(role)
      ? (await Post.countDocuments({ communityId: id, $or: [{ status: 'held' }, { status: 'published', 'reports.0': { $exists: true } }] }))
        + (await Comment.countDocuments({ communityId: id, $or: [{ status: 'held' }, { status: 'published', 'reports.0': { $exists: true } }] }))
      : 0;
    res.json({
      community: communityView(c, { myRole: role, queueCount, summary: c.summary?.tldr ? c.summary : null }),
      members,
      posts: posts.map((p) => postView(p, { viewerId: me, names, role })),
      events: events.map((e) => eventView(e, me)),
    });
  }));

  r.patch('/communities/:slug', requireUser, route(async (req, res) => {
    const c = await communityBySlug(req.params.slug, uid(req));
    requireRole(await roleOf(c._id, uid(req)), 'owner', 'Only the owner can edit this community.');
    const body = parse(communityInput.partial(), req.body);
    const updated = await Community.findOneAndUpdate({ _id: c._id }, { $set: body }, { returnDocument: 'after', lean: true });
    res.json({ community: communityView(updated, { myRole: 'owner' }) });
  }));

  r.delete('/communities/:slug', requireUser, route(async (req, res) => {
    const c = await communityBySlug(req.params.slug, uid(req));
    requireRole(await roleOf(c._id, uid(req)), 'owner', 'Only the owner can delete this community.');
    const id = String(c._id);
    await Promise.all([Post.deleteMany({ communityId: id }), Comment.deleteMany({ communityId: id }), Event.deleteMany({ communityId: id }), Membership.deleteMany({ communityId: id })]);
    await Community.deleteOne({ _id: id });
    res.json({ ok: true });
  }));

  r.post('/communities/:slug/join', requireUser, route(async (req, res) => {
    const c = await communityBySlug(req.params.slug, uid(req));
    try {
      await Membership.create({ communityId: String(c._id), userId: uid(req), role: 'member' });
      await Community.updateOne({ _id: c._id }, { $inc: { memberCount: 1 } });
    } catch (err) {
      if (err?.code !== 11000) throw err; // already a member: fine
    }
    res.json({ myRole: await roleOf(c._id, uid(req)) });
  }));

  r.delete('/communities/:slug/join', requireUser, route(async (req, res) => {
    const c = await communityBySlug(req.params.slug, uid(req));
    if ((await roleOf(c._id, uid(req))) === 'owner') throw new ApiError(400, 'The owner cannot leave their own community.');
    const { deletedCount } = await Membership.deleteOne({ communityId: String(c._id), userId: uid(req) });
    if (deletedCount) await Community.updateOne({ _id: c._id }, { $inc: { memberCount: -1 } });
    res.json({ myRole: null });
  }));

  // Owner promotes or demotes a member.
  r.patch('/communities/:slug/members/:userId', requireUser, route(async (req, res) => {
    const c = await communityBySlug(req.params.slug, uid(req));
    requireRole(await roleOf(c._id, uid(req)), 'owner', 'Only the owner can change roles.');
    const { role } = parse(z.object({ role: z.enum(['mod', 'member']) }), req.body);
    const target = objectId(req.params.userId, 'Member');
    const current = await roleOf(c._id, target);
    if (!current) throw new ApiError(404, 'Member was not found.');
    if (current === 'owner') throw new ApiError(400, 'The owner role cannot be changed.');
    await Membership.updateOne({ communityId: String(c._id), userId: target }, { $set: { role } });
    if (current !== role) await notify([target], { type: 'role', text: role === 'mod' ? `You are now a moderator of ${c.name}.` : `You are no longer a moderator of ${c.name}.`, link: `/c/${c.slug}` });
    res.json({ member: { id: target, role } });
  }));

  // Owner removes anyone; a moderator removes plain members only.
  r.delete('/communities/:slug/members/:userId', requireUser, route(async (req, res) => {
    const c = await communityBySlug(req.params.slug, uid(req));
    const mine = await roleOf(c._id, uid(req));
    requireRole(mine, 'mod');
    const target = objectId(req.params.userId, 'Member');
    const theirs = await roleOf(c._id, target);
    if (!theirs) throw new ApiError(404, 'Member was not found.');
    if (theirs === 'owner' || (theirs === 'mod' && mine !== 'owner')) throw new ApiError(403, 'You cannot remove this member.');
    const { deletedCount } = await Membership.deleteOne({ communityId: String(c._id), userId: target });
    if (deletedCount) await Community.updateOne({ _id: c._id }, { $inc: { memberCount: -1 } });
    res.json({ ok: true });
  }));

  return r;
}
