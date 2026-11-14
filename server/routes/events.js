// Events with RSVP, search, the signed-in user's profile/dashboard and notifications.

import express from 'express';
import { z } from 'zod';
import { kitModels } from '../lib/db.js';
import { route, parse, ApiError } from '../lib/http.js';
import { models } from '../models.js';
import {
  uid, visibleTo, communityBySlug, communityById, roleOf, requireRole, namesOf, notify, objectId,
  communityView, eventView, tag,
} from './helpers.js';

const YEAR = 365 * 86400000;
const eventInput = z.object({
  title: z.string().trim().min(3).max(120),
  description: z.string().trim().max(1000).default(''),
  startsAt: z.coerce.date().refine((d) => d.getTime() > Date.now() - 60000 && d.getTime() < Date.now() + YEAR, 'Pick a date in the next 12 months.'),
  location: z.string().trim().min(2).max(120).default('Online'),
  capacity: z.coerce.number().int().min(0).max(10000).default(0),
});

export function eventRoutes({ requireUser, optionalUser, writeLimit }) {
  const r = express.Router();
  const { Community, Membership, Post, Event, Profile, Notification } = models();

  /* ---------------- events ---------------- */

  r.get('/communities/:slug/events', optionalUser, route(async (req, res) => {
    const c = await communityBySlug(req.params.slug, uid(req));
    const events = await Event.find({ communityId: String(c._id), startsAt: { $gte: new Date(Date.now() - 3 * 3600000) } }).sort({ startsAt: 1 }).limit(20).lean();
    res.json({ events: events.map((e) => eventView(e, uid(req))) });
  }));

  r.post('/communities/:slug/events', requireUser, writeLimit, route(async (req, res) => {
    const me = uid(req);
    const c = await communityBySlug(req.params.slug, me);
    requireRole(await roleOf(c._id, me), 'mod', 'Only moderators can create events.');
    const body = parse(eventInput, req.body);
    const event = await Event.create({ ...body, communityId: String(c._id), createdBy: me, rsvps: [me] });
    const members = await Membership.find({ communityId: String(c._id), userId: { $ne: me } }).select('userId').limit(500).lean();
    await notify(members.map((m) => m.userId), { type: 'event', text: `New event in ${c.name}: ${event.title}.`, link: `/c/${c.slug}?tab=events` });
    res.status(201).json({ event: eventView(event.toObject(), me) });
  }));

  r.post('/events/:id/rsvp', requireUser, route(async (req, res) => {
    const me = uid(req);
    const event = await Event.findById(objectId(req.params.id, 'Event')).lean();
    if (!event) throw new ApiError(404, 'Event was not found.');
    await communityById(event.communityId, me);
    requireRole(await roleOf(event.communityId, me), 'member', 'Join this community to RSVP.');
    let doc;
    if (event.rsvps.includes(me)) {
      doc = await Event.findOneAndUpdate({ _id: event._id }, { $pull: { rsvps: me } }, { returnDocument: 'after', lean: true });
    } else {
      // The capacity check and the add are one atomic update: the last seat can't be given twice.
      const room = event.capacity ? { $expr: { $lt: [{ $size: '$rsvps' }, event.capacity] } } : {};
      doc = await Event.findOneAndUpdate({ _id: event._id, rsvps: { $ne: me }, ...room }, { $addToSet: { rsvps: me } }, { returnDocument: 'after', lean: true });
      if (!doc) throw new ApiError(409, 'This event is full.');
    }
    res.json({ event: eventView(doc, me) });
  }));

  r.delete('/events/:id', requireUser, route(async (req, res) => {
    const me = uid(req);
    const event = await Event.findById(objectId(req.params.id, 'Event')).lean();
    if (!event) throw new ApiError(404, 'Event was not found.');
    requireRole(await roleOf(event.communityId, me), 'mod', 'Only moderators can cancel events.');
    await Event.deleteOne({ _id: event._id });
    res.json({ ok: true });
  }));

  /* ---------------- search ---------------- */

  r.get('/search', optionalUser, route(async (req, res) => {
    const { q } = parse(z.object({ q: z.string().trim().min(2, 'Type at least 2 characters.').max(80) }), req.query);
    const me = uid(req);
    const text = { $text: { $search: q } };
    const score = { score: { $meta: 'textScore' } };
    const [communities, posts] = await Promise.all([
      Community.find({ ...visibleTo(me), ...text }, score).sort(score).limit(8).lean(),
      Post.find({ status: 'published', ...text }, score).sort(score).limit(30).lean(),
    ]);
    // Drop posts from communities this viewer can't see (other visitors' demo sandboxes).
    const ids = [...new Set(posts.map((p) => p.communityId))];
    const homes = new Map((await Community.find({ _id: { $in: ids }, ...visibleTo(me) }).select('slug name').lean()).map((c) => [String(c._id), c]));
    const visiblePosts = posts.filter((p) => homes.has(p.communityId)).slice(0, 10);
    const names = await namesOf(visiblePosts.map((p) => p.authorId));
    res.json({
      communities: communities.map((c) => communityView(c)),
      posts: visiblePosts.map((p) => {
        const home = homes.get(p.communityId);
        return { id: String(p._id), title: p.title, snippet: p.body.slice(0, 160), authorName: names.get(p.authorId) || 'Former member', community: { slug: home.slug, name: home.name }, likeCount: p.likeCount, commentCount: p.commentCount, createdAt: p.createdAt };
      }),
    });
  }));

  /* ---------------- me ---------------- */

  r.get('/me/profile', requireUser, route(async (req, res) => {
    const p = await Profile.findOne({ userId: uid(req) }).lean();
    res.json({ profile: { name: req.user.name, bio: p?.bio ?? '', interests: p?.interests ?? [] } });
  }));

  r.patch('/me/profile', requireUser, route(async (req, res) => {
    const body = parse(z.object({
      name: z.string().trim().min(1).max(80).optional(),
      bio: z.string().trim().max(280).optional(),
      interests: z.array(tag).max(10).optional(),
    }), req.body);
    if (body.name) await kitModels().User.updateOne({ _id: req.user._id }, { $set: { name: body.name } });
    const set = { ...(body.bio !== undefined ? { bio: body.bio } : {}), ...(body.interests ? { interests: [...new Set(body.interests)] } : {}) };
    const p = await Profile.findOneAndUpdate({ userId: uid(req) }, { $set: set }, { upsert: true, returnDocument: 'after', lean: true });
    res.json({ profile: { name: body.name ?? req.user.name, bio: p.bio, interests: p.interests } });
  }));

  r.get('/me/communities', requireUser, route(async (req, res) => {
    const memberships = await Membership.find({ userId: uid(req) }).sort({ createdAt: -1 }).limit(100).lean();
    const role = new Map(memberships.map((m) => [m.communityId, m.role]));
    const list = await Community.find({ _id: { $in: [...role.keys()] } }).lean();
    const views = list.map((c) => communityView(c, { myRole: role.get(String(c._id)) }));
    res.json({ owned: views.filter((c) => c.myRole === 'owner'), joined: views.filter((c) => c.myRole !== 'owner') });
  }));

  r.get('/me/events', requireUser, route(async (req, res) => {
    const me = uid(req);
    const ids = (await Membership.find({ userId: me }).select('communityId').limit(200).lean()).map((m) => m.communityId);
    const events = await Event.find({ communityId: { $in: ids }, startsAt: { $gte: new Date() } }).sort({ startsAt: 1 }).limit(10).lean();
    const homes = new Map((await Community.find({ _id: { $in: [...new Set(events.map((e) => e.communityId))] } }).select('slug name').lean()).map((c) => [String(c._id), c]));
    res.json({ events: events.map((e) => ({ ...eventView(e, me), community: { slug: homes.get(e.communityId)?.slug, name: homes.get(e.communityId)?.name } })) });
  }));

  /* ---------------- notifications ---------------- */

  r.get('/notifications', requireUser, route(async (req, res) => {
    const me = uid(req);
    const [items, unread] = await Promise.all([
      Notification.find({ userId: me }).sort({ createdAt: -1 }).limit(30).lean(),
      Notification.countDocuments({ userId: me, read: false }),
    ]);
    res.json({ items: items.map((n) => ({ id: String(n._id), type: n.type, text: n.text, link: n.link, read: n.read, createdAt: n.createdAt })), unread });
  }));

  r.post('/notifications/read', requireUser, route(async (req, res) => {
    await Notification.updateMany({ userId: uid(req), read: false }, { $set: { read: true } });
    res.json({ ok: true });
  }));

  return r;
}
