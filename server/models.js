// Mongo models for Community4You. Users and sessions come from the kit (lib/db.js kitModels()).
// Counters (memberCount, postCount, likeCount, commentCount) are kept with atomic $inc; recount() repairs them.

import mongoose from 'mongoose';

const { Schema } = mongoose;
const model = (name, schema) => mongoose.models[name] || mongoose.model(name, schema);

export const ROLES = ['owner', 'mod', 'member'];
export const STATUSES = ['published', 'held', 'removed'];

const moderationSchema = new Schema({
  spam: Number,
  toxicity: Number,
  reason: String,
  by: String, // 'ai' | 'rules'
  reviewedBy: String,
  reviewedAt: Date,
}, { _id: false });

const reportSchema = new Schema({ userId: String, reason: String, at: { type: Date, default: Date.now } }, { _id: false });
const summarySchema = new Schema({ tldr: String, points: [String], basis: Number, at: Date }, { _id: false });

export function models() {
  if (mongoose.models.Community) {
    const m = mongoose.models;
    return { Profile: m.Profile, Community: m.Community, Membership: m.Membership, Post: m.Post, Comment: m.Comment, Event: m.Event, Notification: m.Notification, Meta: m.Meta };
  }

  const Profile = model('Profile', new Schema({
    userId: { type: String, required: true, unique: true },
    bio: { type: String, default: '', maxlength: 280 },
    interests: { type: [String], default: [] },
  }, { timestamps: true }));

  const communitySchema = new Schema({
    name: { type: String, required: true, trim: true, maxlength: 80 },
    slug: { type: String, required: true, unique: true },
    tagline: { type: String, default: '', maxlength: 140 },
    description: { type: String, default: '', maxlength: 2000 },
    category: { type: String, default: 'General', index: true },
    tags: { type: [String], default: [] },
    cover: { type: String, default: '' },
    link: { type: String, default: '' },
    ownerId: { type: String, required: true, index: true },
    sample: { type: Boolean, default: false },
    // Communities made by demo accounts are only visible to that account, so Explore never fills with demo copies.
    sandboxOf: { type: String, default: null, index: true },
    memberCount: { type: Number, default: 0 },
    postCount: { type: Number, default: 0 },
    summary: summarySchema,
  }, { timestamps: true });
  communitySchema.index({ name: 'text', tagline: 'text', description: 'text', tags: 'text' }, { name: 'community_text', weights: { name: 6, tags: 4, tagline: 2, description: 1 } });
  const Community = model('Community', communitySchema);

  const membershipSchema = new Schema({
    communityId: { type: String, required: true },
    userId: { type: String, required: true, index: true },
    role: { type: String, enum: ROLES, default: 'member' },
  }, { timestamps: true });
  membershipSchema.index({ communityId: 1, userId: 1 }, { unique: true });
  const Membership = model('Membership', membershipSchema);

  const postSchema = new Schema({
    communityId: { type: String, required: true, index: true },
    authorId: { type: String, required: true, index: true },
    title: { type: String, required: true, maxlength: 140 },
    body: { type: String, required: true, maxlength: 5000 },
    status: { type: String, enum: STATUSES, default: 'published', index: true },
    moderation: moderationSchema,
    reports: { type: [reportSchema], default: [] },
    likes: { type: [String], default: [] },
    likeCount: { type: Number, default: 0 },
    commentCount: { type: Number, default: 0 },
    summary: summarySchema,
    editedAt: Date,
  }, { timestamps: true });
  postSchema.index({ title: 'text', body: 'text' }, { name: 'post_text', weights: { title: 3, body: 1 } });
  const Post = model('Post', postSchema);

  const Comment = model('Comment', new Schema({
    postId: { type: String, required: true, index: true },
    communityId: { type: String, required: true, index: true },
    authorId: { type: String, required: true, index: true },
    body: { type: String, required: true, maxlength: 2000 },
    status: { type: String, enum: STATUSES, default: 'published' },
    moderation: moderationSchema,
    reports: { type: [reportSchema], default: [] },
  }, { timestamps: true }));

  const Event = model('Event', new Schema({
    communityId: { type: String, required: true, index: true },
    title: { type: String, required: true, maxlength: 120 },
    description: { type: String, default: '', maxlength: 1000 },
    startsAt: { type: Date, required: true, index: true },
    location: { type: String, default: 'Online', maxlength: 120 },
    capacity: { type: Number, default: 0 }, // 0 = no limit
    createdBy: String,
    rsvps: { type: [String], default: [] },
  }, { timestamps: true }));

  const Notification = model('Notification', new Schema({
    userId: { type: String, required: true, index: true },
    type: String,
    text: { type: String, maxlength: 240 },
    link: String,
    read: { type: Boolean, default: false },
    createdAt: { type: Date, default: Date.now, expires: 60 * 86400 }, // kept 60 days
  }));

  const Meta = model('Meta', new Schema({ _id: String, at: Date }, { versionKey: false }));

  return { Profile, Community, Membership, Post, Comment, Event, Notification, Meta };
}

/** Recompute stored counters for some communities and posts (after bulk deletes). */
export async function recount({ communityIds = [], postIds = [] }) {
  const { Community, Membership, Post, Comment } = models();
  for (const id of new Set(communityIds.map(String))) {
    const [memberCount, postCount] = await Promise.all([
      Membership.countDocuments({ communityId: id }),
      Post.countDocuments({ communityId: id, status: { $ne: 'removed' } }),
    ]);
    await Community.updateOne({ _id: id }, { $set: { memberCount, postCount } });
  }
  for (const id of new Set(postIds.map(String))) {
    const commentCount = await Comment.countDocuments({ postId: id, status: { $ne: 'removed' } });
    await Post.updateOne({ _id: id }, { $set: { commentCount } });
  }
}
