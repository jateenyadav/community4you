// Shared lookups, permission checks and response shapes used by every route file.

import mongoose from 'mongoose';
import { z } from 'zod';
import { kitModels } from '../lib/db.js';
import { ApiError, log } from '../lib/http.js';
import { models } from '../models.js';

export const CATEGORIES = ['General', 'Women in Tech', 'Open Source', 'Career', 'Content', 'Frontend', 'Backend', 'Data Science', 'DevOps', 'AI', 'Design'];

export const uid = (req) => (req.user ? String(req.user._id) : null);

export function objectId(id, what = 'That item') {
  if (!mongoose.isValidObjectId(id)) throw new ApiError(404, `${what} was not found.`);
  return String(id);
}

/** Communities a viewer may see: every public one, plus their own demo sandbox. */
export const visibleTo = (viewerId) => (viewerId ? { $or: [{ sandboxOf: null }, { sandboxOf: viewerId }] } : { sandboxOf: null });

const canSee = (community, viewerId) => community && (!community.sandboxOf || community.sandboxOf === viewerId);

export async function communityBySlug(slug, viewerId) {
  const { Community } = models();
  const c = typeof slug === 'string' && slug.length <= 120 ? await Community.findOne({ slug }).lean() : null;
  if (!canSee(c, viewerId)) throw new ApiError(404, 'Community not found.');
  return c;
}

export async function communityById(id, viewerId) {
  const { Community } = models();
  const c = mongoose.isValidObjectId(id) ? await Community.findById(id).lean() : null;
  if (!canSee(c, viewerId)) throw new ApiError(404, 'Community not found.');
  return c;
}

export async function roleOf(communityId, userId) {
  if (!userId) return null;
  const { Membership } = models();
  const m = await Membership.findOne({ communityId: String(communityId), userId }).lean();
  return m?.role ?? null;
}

export const isMod = (role) => role === 'owner' || role === 'mod';

export function requireRole(role, need, message) {
  const ok = need === 'owner' ? role === 'owner' : need === 'mod' ? isMod(role) : Boolean(role);
  if (!ok) throw new ApiError(403, message || (need === 'member' ? 'Join this community first.' : need === 'mod' ? 'Only moderators can do that.' : 'Only the owner can do that.'));
}

/** A post the viewer may see, with its community and the viewer's role there. */
export async function loadPost(id, viewerId) {
  const { Post } = models();
  const post = await Post.findById(objectId(id, 'Post')).lean();
  if (!post) throw new ApiError(404, 'Post was not found.');
  const community = await communityById(post.communityId, viewerId);
  const role = await roleOf(post.communityId, viewerId);
  const visible = post.status === 'published' || post.authorId === viewerId || (isMod(role) && post.status === 'held');
  if (!visible) throw new ApiError(404, 'Post was not found.');
  return { post, community, role };
}

export async function namesOf(ids) {
  const { User } = kitModels();
  const valid = [...new Set(ids.map(String))].filter((id) => mongoose.isValidObjectId(id));
  const users = valid.length ? await User.find({ _id: { $in: valid } }).select('name').lean() : [];
  return new Map(users.map((u) => [String(u._id), u.name]));
}

/** Fire-and-check notifications: never fail the request because a notification could not be saved. */
export async function notify(userIds, { type, text, link }) {
  const { Notification } = models();
  const to = [...new Set(userIds.filter(Boolean).map(String))].slice(0, 500);
  if (!to.length) return;
  try {
    await Notification.insertMany(to.map((userId) => ({ userId, type, text: text.slice(0, 240), link })));
  } catch (err) {
    log('warn', { msg: 'notification failed', detail: String(err?.message || err).slice(0, 120) });
  }
}

export async function moderatorIds(communityId) {
  const { Membership } = models();
  return (await Membership.find({ communityId: String(communityId), role: { $in: ['owner', 'mod'] } }).select('userId').limit(20).lean()).map((m) => m.userId);
}

/* ---------------- response shapes ---------------- */

export const communityView = (c, extra = {}) => ({
  id: String(c._id), slug: c.slug, name: c.name, tagline: c.tagline, description: c.description, category: c.category,
  tags: c.tags || [], cover: c.cover, link: c.link, ownerId: c.ownerId, memberCount: c.memberCount, postCount: c.postCount,
  demo: Boolean(c.sandboxOf), createdAt: c.createdAt, ...extra,
});

const modView = (m) => (m ? { spam: m.spam, toxicity: m.toxicity, reason: m.reason, by: m.by } : null);

export function postView(p, { viewerId, names, role }) {
  const mine = p.authorId === viewerId;
  return {
    id: String(p._id), communityId: p.communityId, authorId: p.authorId, authorName: names.get(p.authorId) || 'Former member',
    title: p.title, body: p.body, status: p.status, likeCount: p.likeCount, commentCount: p.commentCount,
    liked: Boolean(viewerId && (p.likes || []).includes(viewerId)), mine, createdAt: p.createdAt, editedAt: p.editedAt ?? null,
    reports: (p.reports || []).length,
    // Scores are shown to the author (so a held post explains itself) and to moderators.
    moderation: mine || isMod(role) ? modView(p.moderation) : null,
  };
}

export function commentView(c, { viewerId, names, role }) {
  const mine = c.authorId === viewerId;
  return {
    id: String(c._id), postId: c.postId, authorId: c.authorId, authorName: names.get(c.authorId) || 'Former member', body: c.body,
    status: c.status, mine, createdAt: c.createdAt, reports: (c.reports || []).length,
    moderation: mine || isMod(role) ? modView(c.moderation) : null,
  };
}

export function eventView(e, viewerId) {
  const going = (e.rsvps || []).length;
  return {
    id: String(e._id), communityId: e.communityId, title: e.title, description: e.description, startsAt: e.startsAt, location: e.location,
    capacity: e.capacity, going, iAmGoing: Boolean(viewerId && (e.rsvps || []).includes(viewerId)),
    spotsLeft: e.capacity ? Math.max(0, e.capacity - going) : null,
  };
}

/* ---------------- input shapes ---------------- */

export const tag = z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{0,23}$/, 'Tags use letters, numbers and dashes.');
const https = z.string().trim().max(500).refine((v) => v === '' || /^https:\/\/[^\s]+$/.test(v), 'Links must start with https://');

export const communityInput = z.object({
  name: z.string().trim().min(3, 'Name needs at least 3 characters.').max(80),
  tagline: z.string().trim().max(140).default(''),
  description: z.string().trim().max(2000).default(''),
  category: z.enum(CATEGORIES).default('General'),
  tags: z.array(tag).max(8).default([]),
  cover: https.default(''),
  link: https.default(''),
});

export const postInput = z.object({
  title: z.string().trim().min(3, 'Title needs at least 3 characters.').max(140),
  body: z.string().trim().min(1, 'Write something first.').max(5000),
});

export const commentInput = z.object({ body: z.string().trim().min(1, 'Write something first.').max(2000) });
export const reportInput = z.object({ reason: z.string().trim().max(200).default('') });

export const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function slugify(name) {
  return name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'community';
}
