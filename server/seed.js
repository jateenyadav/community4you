// Sample data. Two layers:
// 1. Public sample communities, created once per database (idempotent, safe with parallel functions).
//    Their authors are sample accounts with no password, so nobody can sign in as them.
// 2. "Try demo": each visitor gets a private community they own (visible only to them), with a mod
//    queue that already has items in it, an event and a few notifications. Swept with the demo account.

import { kitModels } from './lib/db.js';
import { models } from './models.js';

const H = 3600000;
const D = 24 * H;

export const SAMPLE_USERS = [
  { key: 'aria', name: 'Aria Mehta', bio: 'Frontend engineer and community organiser.' },
  { key: 'leo', name: 'Leo Park', bio: 'Backend dev who loves clean APIs.' },
  { key: 'sana', name: 'Sana Iqbal', bio: 'PyLadies lead, data science mentor.' },
  { key: 'kofi', name: 'Kofi Mensah', bio: 'DevOps, Kubernetes and coffee.' },
];

const px = (id) => `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=1200`;

export const SAMPLE_COMMUNITIES = [
  { owner: 'aria', name: 'CODESS Cafe', tagline: 'A cosy space for women in tech', category: 'Women in Tech', tags: ['career', 'mentoring', 'interviews', 'women-in-tech'], cover: px(3184292), link: 'https://codess.cafe/', description: 'CODESS Cafe is a welcoming community for women and non-binary folks in software. We host mock interviews, resume reviews and weekly coffee chats.' },
  { owner: 'leo', name: 'Learn For Cause', tagline: 'Code for impact, not just resumes', category: 'Open Source', tags: ['open-source', 'react', 'node', 'nonprofit'], cover: px(1181675), link: '', description: 'We build open-source projects that help NGOs and small nonprofits. Beginner-friendly, mentor-supported, and shipping real software.' },
  { owner: 'sana', name: 'PyLadies Global', tagline: 'Empowering women through Python', category: 'Data Science', tags: ['python', 'data-science', 'pandas', 'women-in-tech'], cover: px(9553909), link: 'https://pyladies.com/', description: 'An international mentorship network for women using Python: data science, web dev, automation and more. All skill levels welcome.' },
  { owner: 'aria', name: 'Dev Career Collective', tagline: 'Level up from junior to senior', category: 'Career', tags: ['career', 'system-design', 'salary', 'interviews'], cover: px(3153201), link: '', description: 'Salary negotiation playbooks, system design study groups, and honest career advice from engineers who have been there.' },
  { owner: 'leo', name: 'Tech Writers Guild', tagline: 'Home for developers who write', category: 'Content', tags: ['writing', 'blogging', 'docs'], cover: px(261662), link: '', description: 'A guild of developers who write. Share drafts, get feedback, and grow your technical blog with a supportive crowd.' },
  { owner: 'sana', name: 'Open Source Saturdays', tagline: 'Ship your first PR with us', category: 'Open Source', tags: ['open-source', 'git', 'beginners'], cover: px(270348), link: '', description: 'Every Saturday we pair up to find good-first-issues and land contributions together. Bring your laptop and your curiosity.' },
  { owner: 'kofi', name: 'Cloud Native Circle', tagline: 'Kubernetes without the tears', category: 'DevOps', tags: ['devops', 'kubernetes', 'docker', 'cloud'], cover: px(1148820), link: '', description: 'Hands-on study group for containers, Kubernetes, CI/CD and observability. Monthly lab nights and a friendly help channel.' },
  { owner: 'kofi', name: 'React India', tagline: 'Hooks, servers and everything between', category: 'Frontend', tags: ['react', 'javascript', 'frontend', 'typescript'], cover: px(11035471), link: '', description: 'React developers across India sharing patterns, performance tips, job leads and meetups in Bengaluru, Pune and online.' },
];

// [community index, author, title, body, [[commenter, text]...], likes]
const SAMPLE_POSTS = [
  [0, 'aria', 'Welcome to CODESS Cafe', 'Introduce yourself below! What are you working on this week?', [['leo', 'Welcome all! Ping me if you want to pair on anything backend.'], ['sana', 'Learning Rust this month. Anyone else?']], 3],
  [0, 'sana', 'Mock interview slots open', 'I have 3 mock interview slots this Friday. Drop a comment to grab one. Frontend or data roles.', [['aria', 'Friday 3pm works for me, frontend please.']], 2],
  [2, 'sana', 'Intro to pandas workshop', 'Saturday 5pm UTC. We will cover dataframes, filtering and groupby with real datasets. Notebook shared beforehand.', [['kofi', 'Will it be recorded?'], ['sana', 'Yes, recording goes up on Sunday.']], 3],
  [1, 'leo', 'New NGO project: food bank tracker', 'Looking for 2 React devs and 1 backend dev for a food bank inventory tracker. Weekly 30 minute sync, everything else async.', [['aria', 'Count me in for the React work.']], 1],
  [3, 'aria', 'How did you negotiate your last offer?', 'Share one thing that worked (or did not) when you negotiated. I will collect the best ones into a playbook.', [['leo', 'Having a competing offer in writing changed everything for me.'], ['kofi', 'Asking for the band before the first number helped.']], 4],
  [6, 'kofi', 'Lab night: zero-downtime deploys', 'This month we try rolling updates, readiness probes and a canary with two replicas. Bring a laptop with Docker installed.', [], 2],
  [7, 'kofi', 'Server Components: worth it yet?', 'We moved one dashboard to Server Components. Bundle went down a lot, but caching rules took a week to understand. Your experience?', [['aria', 'Same here. The mental model clicked after reading the RFC twice.']], 3],
];

const SAMPLE_EVENTS = [
  [0, 'Resume review night', 'Bring your CV; we review in pairs for 15 minutes each.', 3 * D, 'Online (Zoom)', 30],
  [2, 'Pandas from zero', 'Hands-on notebook session for beginners.', 5 * D, 'Online', 0],
  [6, 'Kubernetes lab night', 'Rolling updates, probes and a canary deploy.', 9 * D, 'Bengaluru, Koramangala', 40],
  [7, 'React India monthly meetup', 'Two talks and open Q&A about React 19 in production.', 12 * D, 'Pune, Baner', 80],
];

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

  await Profile.create({ userId: me, bio: 'Trying Community4You.', interests: ['react', 'open-source', 'career'] });

  const own = await Community.create({
    name: 'Weekend Builders', slug: `weekend-builders-${me.slice(-6)}`, tagline: 'Side projects, shipped on Sundays',
    category: 'Open Source', tags: ['side-projects', 'react', 'node', 'open-source'], cover: px(3861969), ownerId: me, sandboxOf: me,
    description: 'Your demo community. You are the owner: edit it, promote moderators, review the moderation queue and plan events.',
  });
  const cid = String(own._id);
  await Membership.insertMany([
    { communityId: cid, userId: me, role: 'owner' },
    { communityId: cid, userId: ids.aria, role: 'mod' },
    { communityId: cid, userId: ids.leo, role: 'member' },
    { communityId: cid, userId: ids.kofi, role: 'member' },
  ]);

  const posts = await Post.insertMany([
    { communityId: cid, authorId: ids.leo, title: 'Show and tell: my habit tracker', body: 'Built it with React and a tiny Express API over two weekends. Looking for feedback on the onboarding screen.', likes: [ids.aria, me], likeCount: 2, commentCount: 2, moderation: { spam: 0.03, toxicity: 0.01, reason: 'looks fine', by: 'rules' }, createdAt: new Date(now - 5 * H) },
    { communityId: cid, authorId: ids.aria, title: 'Sunday plan: pair on open issues', body: 'Let us pick three small issues from our repos and pair for an hour each. Reply with yours.', likes: [ids.leo], likeCount: 1, commentCount: 1, moderation: { spam: 0.02, toxicity: 0.01, reason: 'looks fine', by: 'rules' }, createdAt: new Date(now - 26 * H) },
    { communityId: cid, authorId: ids.kofi, title: 'CHEAP FOLLOWERS buy now', body: 'Buy now!!! Cheap followers and crypto giveaway, click here https://spam.example https://spam.example/2 https://spam.example/3', status: 'held', moderation: { spam: 0.96, toxicity: 0.05, reason: 'sales words, 3 links', by: 'rules' }, createdAt: new Date(now - 2 * H) },
  ]);
  await Comment.insertMany([
    { postId: String(posts[0]._id), communityId: cid, authorId: ids.aria, body: 'Love the colours. The second onboarding step could be skipped for returning users.', createdAt: new Date(now - 4 * H) },
    { postId: String(posts[0]._id), communityId: cid, authorId: ids.kofi, body: 'This is a stupid idea, nobody needs another tracker.', status: 'held', moderation: { spam: 0.05, toxicity: 0.82, reason: 'insults', by: 'rules' }, createdAt: new Date(now - 3 * H) },
    { postId: String(posts[1]._id), communityId: cid, authorId: ids.leo, body: 'I will bring the date-picker bug from my repo.', reports: [{ userId: ids.aria, reason: 'Check this is not off-topic' }], createdAt: new Date(now - 20 * H) },
  ]);
  await Community.updateOne({ _id: own._id }, { $set: { memberCount: 4, postCount: 3 } });

  // Join two public communities and RSVP to one event, so the dashboard has something in it.
  const publicOnes = await Community.find({ sample: true, slug: { $in: ['codess-cafe', 'react-india'] } }).lean();
  for (const c of publicOnes) {
    await Membership.create({ communityId: String(c._id), userId: me, role: 'member' });
    await Community.updateOne({ _id: c._id }, { $inc: { memberCount: 1 } });
  }
  const event = publicOnes.length ? await Event.findOne({ communityId: String(publicOnes[0]._id) }) : null;
  if (event) await Event.updateOne({ _id: event._id }, { $addToSet: { rsvps: me } });
  await Event.create({ communityId: cid, title: 'Sunday build session', description: 'Two hours of focused building, then demos.', startsAt: new Date(now + 2 * D), location: 'Online', createdBy: me, rsvps: [me, ids.aria] });

  await Notification.insertMany([
    { userId: me, type: 'queue', text: '2 items are waiting in the Weekend Builders moderation queue.', link: `/c/${own.slug}?tab=queue`, createdAt: new Date(now - 2 * H) },
    { userId: me, type: 'comment', text: 'Aria Mehta replied in "Show and tell: my habit tracker".', link: `/c/${own.slug}`, createdAt: new Date(now - 4 * H) },
    { userId: me, type: 'event', text: 'New event in CODESS Cafe: Resume review night.', link: '/c/codess-cafe', read: true, createdAt: new Date(now - 30 * H) },
  ]);
}
