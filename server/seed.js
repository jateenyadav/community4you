// Sample data. Two layers:
// 1. Public sample communities, created once per database (idempotent, safe with parallel functions).
//    Their authors are sample accounts with no password, so nobody can sign in as them.
// 2. "Try demo": each visitor gets a private community they own (visible only to them), with a mod
//    queue that already has items in it, an event and a few notifications. Swept with the demo account.

import { kitModels } from './lib/db.js';
import { models } from './models.js';
import { H, D, SAMPLE_USERS, SAMPLE_COMMUNITIES, SAMPLE_POSTS, SAMPLE_EVENTS, DEMO_COMMUNITY, DEMO_JOINS, DEMO_INTERESTS, DEMO_POSTS, DEMO_MEMBERS, DEMO_EVENT, DEMO_NOTIFICATIONS } from '../shared/sample-data.js';

export { SAMPLE_USERS, SAMPLE_COMMUNITIES };

let seeding;

/** Create the public sample data once. Concurrent callers share one promise; other instances skip via a marker. */
export function ensureSampleData() {
  seeding ||= createSampleData().catch((err) => { seeding = undefined; throw err; });
  return seeding;
}

async function createSampleData() {
  const { Meta } = models();
  if (await Meta.exists({ _id: 'sample:v1' })) return;
  try {
    await Meta.create({ _id: 'sample:v1', at: new Date() });
  } catch (err) {
    if (err?.code === 11000) return; // another instance is seeding
    throw err;
  }
  try {
    await insertSample();
  } catch (err) {
    await Meta.deleteOne({ _id: 'sample:v1' }).catch(() => {});
    throw err;
  }
}

async function insertSample() {
  const { User } = kitModels();
  const { Profile, Community, Membership, Post, Comment, Event } = models();
  const ids = {};
  for (const u of SAMPLE_USERS) {
    const email = `${u.key}@sample.community4you.invalid`;
    const doc = await User.findOneAndUpdate({ email }, { $setOnInsert: { name: u.name, email } }, { upsert: true, returnDocument: 'after', lean: true });
    ids[u.key] = String(doc._id);
    await Profile.updateOne({ userId: ids[u.key] }, { $setOnInsert: { bio: u.bio } }, { upsert: true });
  }

  const now = Date.now();
  const communities = [];
  for (const [i, c] of SAMPLE_COMMUNITIES.entries()) {
    const slug = c.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const doc = await Community.create({ ...c, owner: undefined, slug, ownerId: ids[c.owner], sample: true, createdAt: new Date(now - (20 - i) * D) });
    communities.push(doc);
  }

  // Owners, plus everyone joins a few, so counts look alive.
  const memberships = [];
  communities.forEach((c, i) => {
    for (const key of Object.keys(ids)) {
      const role = ids[key] === c.ownerId ? 'owner' : (i + key.length) % 3 === 0 ? 'mod' : 'member';
      if (role === 'owner' || (i + key.length) % 2 === 0 || role === 'mod') memberships.push({ communityId: String(c._id), userId: ids[key], role });
    }
  });
  await Membership.insertMany(memberships);

  for (const [n, [ci, author, title, body, replies, likes]] of SAMPLE_POSTS.entries()) {
    const c = communities[ci];
    const likers = Object.values(ids).slice(0, likes);
    const post = await Post.create({ communityId: String(c._id), authorId: ids[author], title, body, likes: likers, likeCount: likers.length, commentCount: replies.length, moderation: { spam: 0.02, toxicity: 0.01, reason: 'looks fine', by: 'rules' }, createdAt: new Date(now - (n + 1) * 7 * H) });
    await Comment.insertMany(replies.map(([who, text], k) => ({ postId: String(post._id), communityId: String(c._id), authorId: ids[who], body: text, createdAt: new Date(now - (n + 1) * 7 * H + (k + 1) * 40 * 60000) })));
  }

  await Event.insertMany(SAMPLE_EVENTS.map(([ci, title, description, inMs, location, capacity]) => ({
    communityId: String(communities[ci]._id), title, description, startsAt: new Date(now + inMs), location, capacity, createdBy: communities[ci].ownerId, rsvps: Object.values(ids).slice(0, 2),
  })));

  for (const c of communities) {
    const memberCount = memberships.filter((m) => m.communityId === String(c._id)).length;
    const postCount = SAMPLE_POSTS.filter(([ci]) => communities[ci] === c).length;
    await Community.updateOne({ _id: c._id }, { $set: { memberCount, postCount } });
  }
}

export async function sampleUserIds() {
  const { User } = kitModels();
  const users = await User.find({ email: { $regex: /@sample\.community4you\.invalid$/ } }).select('_id email').lean();
  return Object.fromEntries(users.map((u) => [u.email.split('@')[0], String(u._id)]));
}

/** Private sample data for one "Try demo" visitor. */
export async function seedDemoData(user) {
  await ensureSampleData();
  const { Profile, Community, Membership, Post, Comment, Event, Notification } = models();
  const me = String(user._id);
  const ids = await sampleUserIds();
  const now = Date.now();

  await Profile.create({ userId: me, bio: 'Trying Community4You.', interests: DEMO_INTERESTS });

  const own = await Community.create({ ...DEMO_COMMUNITY, slug: `weekend-builders-${me.slice(-6)}`, ownerId: me, sandboxOf: me });
  const cid = String(own._id);
  const who = (key) => (key === 'me' ? me : ids[key]);
  await Membership.insertMany([{ communityId: cid, userId: me, role: 'owner' }, ...DEMO_MEMBERS.map(([key, role]) => ({ communityId: cid, userId: ids[key], role }))]);
  let published = 0;
  for (const p of DEMO_POSTS) {
    const comments = p.comments.filter((c) => (c.status ?? 'published') === 'published').length;
    const post = await Post.create({ communityId: cid, authorId: who(p.author), title: p.title, body: p.body, status: p.status ?? 'published', moderation: p.moderation, likes: p.likes.map(who), likeCount: p.likes.length, commentCount: comments, createdAt: new Date(now - p.ago) });
    if ((p.status ?? 'published') === 'published') published += 1;
    await Comment.insertMany(p.comments.map((c) => ({
      postId: String(post._id), communityId: cid, authorId: who(c.author), body: c.body, status: c.status ?? 'published', moderation: c.moderation,
      reports: (c.reports || []).map((r) => ({ userId: who(r.by), reason: r.reason })), createdAt: new Date(now - c.ago),
    })));
  }
  await Community.updateOne({ _id: own._id }, { $set: { memberCount: DEMO_MEMBERS.length + 1, postCount: published } });

  // Join two public communities and RSVP to one event, so the dashboard has something in it.
  const publicOnes = await Community.find({ sample: true, slug: { $in: DEMO_JOINS } }).lean();
  for (const c of publicOnes) {
    await Membership.create({ communityId: String(c._id), userId: me, role: 'member' });
    await Community.updateOne({ _id: c._id }, { $inc: { memberCount: 1 } });
  }
  const event = publicOnes.length ? await Event.findOne({ communityId: String(publicOnes[0]._id) }) : null;
  if (event) await Event.updateOne({ _id: event._id }, { $addToSet: { rsvps: me } });
  await Event.create({ communityId: cid, title: DEMO_EVENT.title, description: DEMO_EVENT.description, startsAt: new Date(now + DEMO_EVENT.in), location: DEMO_EVENT.location, createdBy: me, rsvps: DEMO_EVENT.rsvps.map(who) });
  await Notification.insertMany(DEMO_NOTIFICATIONS.map((n) => ({ userId: me, type: n.type, text: n.text, link: n.link.replace('{own}', own.slug), read: Boolean(n.read), createdAt: new Date(now - n.ago) })));
}
