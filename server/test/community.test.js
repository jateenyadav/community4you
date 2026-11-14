// Communities, roles and permissions, the moderation queue, search, events and notifications.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { setup, makeCommunity } from './setup.js';

let t, owner, member, outsider, slug;
before(async () => {
  t = await setup();
  owner = await t.user('Olivia Owner');
  member = await t.user('Manu Member');
  outsider = await t.user('Ola Outsider');
  slug = await makeCommunity(owner, 'Test Builders');
  await member.post(`/api/communities/${slug}/join`).send({}).expect(200);
});
after(async () => { await t.close(); });

const detail = (agent, s = slug) => agent.get(`/api/communities/${s}`).expect(200).then((r) => r.body);

test('explore shows the public sample communities, categories and stats', async () => {
  const res = await request(t.app).get('/api/communities').expect(200);
  assert.ok(res.body.communities.length >= 8);
  assert.ok(res.body.communities.some((c) => c.slug === 'codess-cafe'));
  const cats = await request(t.app).get('/api/communities/categories').expect(200);
  assert.ok(cats.body.categories.find((c) => c.category === 'Open Source').count >= 2);
  const stats = await request(t.app).get('/api/communities/stats').expect(200);
  assert.ok(stats.body.stats.communities >= 9 && stats.body.stats.events >= 4);
  const popular = await request(t.app).get('/api/communities?sort=popular&category=DevOps').expect(200);
  assert.ok(popular.body.communities.every((c) => c.category === 'DevOps'));
});

test('roles: creator is owner, joiner is member, owner cannot leave', async () => {
  assert.equal((await detail(owner)).community.myRole, 'owner');
  assert.equal((await detail(member)).community.myRole, 'member');
  assert.equal((await detail(outsider)).community.myRole, null);
  await owner.delete(`/api/communities/${slug}/join`).expect(400);
  const members = (await detail(owner)).members;
  assert.deepEqual(members.map((m) => m.role), ['owner', 'member']);
});

test('permissions: a member cannot moderate, change roles, edit the community or create events', async () => {
  await member.get(`/api/communities/${slug}/queue`).expect(403);
  await member.patch(`/api/communities/${slug}/members/${owner.id}`).send({ role: 'member' }).expect(403);
  await member.patch(`/api/communities/${slug}`).send({ tagline: 'hacked' }).expect(403);
  await member.delete(`/api/communities/${slug}`).expect(403);
  await member.post(`/api/communities/${slug}/events`).send({ title: 'My event', startsAt: new Date(Date.now() + 86400000).toISOString() }).expect(403);
  await outsider.post(`/api/communities/${slug}/posts`).send({ title: 'Hello there', body: 'Not a member yet' }).expect(403);
});

test('permissions: nobody else can edit your post; a moderator can delete it', async () => {
  const { body } = await member.post(`/api/communities/${slug}/posts`).send({ title: 'My first post', body: 'Happy to be here, working on a CLI tool.' }).expect(201);
  const id = body.post.id;
  assert.equal(body.held, false);
  await owner.patch(`/api/posts/${id}`).send({ title: 'Owner edit', body: 'changed' }).expect(403);
  await outsider.patch(`/api/posts/${id}`).send({ title: 'Outsider edit', body: 'changed' }).expect(403);
  await outsider.delete(`/api/posts/${id}`).expect(403);
  const edited = await member.patch(`/api/posts/${id}`).send({ title: 'My first post (edited)', body: 'Working on a CLI tool in Go.' }).expect(200);
  assert.ok(edited.body.post.editedAt);
  await owner.delete(`/api/posts/${id}`).expect(200);
  assert.equal((await detail(owner)).community.postCount, 0);
});

test('owner promotes a member to mod; mods moderate but cannot change roles or remove mods', async () => {
  const helper = await t.user('Hana Helper');
  await helper.post(`/api/communities/${slug}/join`).send({}).expect(200);
  await owner.patch(`/api/communities/${slug}/members/${helper.id}`).send({ role: 'mod' }).expect(200);
  await helper.get(`/api/communities/${slug}/queue`).expect(200);
  await helper.patch(`/api/communities/${slug}/members/${member.id}`).send({ role: 'mod' }).expect(403);
  await owner.patch(`/api/communities/${slug}/members/${owner.id}`).send({ role: 'member' }).expect(400);
  const other = await t.user('Mo Mod');
  await other.post(`/api/communities/${slug}/join`).send({}).expect(200);
  await owner.patch(`/api/communities/${slug}/members/${other.id}`).send({ role: 'mod' }).expect(200);
  await helper.delete(`/api/communities/${slug}/members/${other.id}`).expect(403);
  await owner.delete(`/api/communities/${slug}/members/${other.id}`).expect(200);
  const notes = await helper.get('/api/notifications').expect(200);
  assert.match(notes.body.items[0].text, /now a moderator/);
});

test('moderation: spam is held for review, hidden from others, approved or removed from the queue', async () => {
  const spam = await member.post(`/api/communities/${slug}/posts`).send({ title: 'Cheap followers', body: 'Buy now, cheap followers for your repo!' }).expect(201);
  assert.equal(spam.body.held, true);
  assert.equal(spam.body.post.status, 'held');
  assert.ok(spam.body.post.moderation.spam >= 0.7);
  assert.equal(spam.body.post.moderation.by, 'ai');

  assert.ok(!(await detail(outsider)).posts.some((p) => p.id === spam.body.post.id), 'outsiders do not see held posts');
  assert.ok((await detail(member)).posts.some((p) => p.id === spam.body.post.id && p.status === 'held'), 'the author sees it, marked held');

  const queue = await owner.get(`/api/communities/${slug}/queue`).expect(200);
  const item = queue.body.items.find((i) => i.id === spam.body.post.id);
  assert.equal(item.kind, 'post');
  assert.match(item.moderation.reason, /Selling followers/);
  assert.ok((await detail(owner)).community.queueCount >= 1);

  await member.post(`/api/queue/post/${item.id}`).send({ action: 'approve' }).expect(403);
  await owner.post(`/api/queue/post/${item.id}`).send({ action: 'remove' }).expect(200);
  assert.ok(!(await detail(member)).posts.some((p) => p.id === item.id));
  const notes = await member.get('/api/notifications').expect(200);
  assert.ok(notes.body.items.some((n) => /was removed by a moderator/.test(n.text)));

  // A clean post that gets reported shows up in the queue; approving clears the reports.
  const ok = await member.post(`/api/communities/${slug}/posts`).send({ title: 'Pairing tonight', body: 'Who wants to pair on the parser?' }).expect(201);
  await outsider.post(`/api/posts/${ok.body.post.id}/report`).send({ reason: 'off topic?' }).expect(200);
  const q2 = await owner.get(`/api/communities/${slug}/queue`).expect(200);
  assert.deepEqual(q2.body.items.find((i) => i.id === ok.body.post.id).reportReasons, ['off topic?']);
  await owner.post(`/api/queue/post/${ok.body.post.id}`).send({ action: 'approve' }).expect(200);
  const q3 = await owner.get(`/api/communities/${slug}/queue`).expect(200);
  assert.ok(!q3.body.items.some((i) => i.id === ok.body.post.id));
});

test('moderation: a toxic comment is held; approving it publishes it and counts it', async () => {
  const post = await owner.post(`/api/communities/${slug}/posts`).send({ title: 'Feedback wanted', body: 'Rate my landing page.' }).expect(201);
  const pid = post.body.post.id;
  const bad = await member.post(`/api/posts/${pid}/comments`).send({ body: 'You are an idiot.' }).expect(201);
  assert.equal(bad.body.held, true);
  const good = await member.post(`/api/posts/${pid}/comments`).send({ body: 'The hero image is lovely.' }).expect(201);
  assert.equal(good.body.held, false);
  const seen = await outsider.get(`/api/posts/${pid}/comments`).expect(200);
  assert.deepEqual(seen.body.comments.map((c) => c.body), ['The hero image is lovely.']);
  await owner.post(`/api/queue/comment/${bad.body.comment.id}`).send({ action: 'approve' }).expect(200);
  const after = await outsider.get(`/api/posts/${pid}/comments`).expect(200);
  assert.equal(after.body.comments.length, 2);
  const p = (await detail(owner)).posts.find((x) => x.id === pid);
  assert.equal(p.commentCount, 2);
  // Others cannot delete your comment; the author can.
  await outsider.delete(`/api/comments/${good.body.comment.id}`).expect(403);
  await member.delete(`/api/comments/${good.body.comment.id}`).expect(200);
  // The post author got a reply notification.
  const notes = await owner.get('/api/notifications').expect(200);
  assert.ok(notes.body.unread >= 1);
  assert.ok(notes.body.items.some((n) => n.type === 'comment'));
  await owner.post('/api/notifications/read').send({}).expect(200);
  assert.equal((await owner.get('/api/notifications').expect(200)).body.unread, 0);
});

test('likes toggle and never double count', async () => {
  const post = await owner.post(`/api/communities/${slug}/posts`).send({ title: 'Like me', body: 'A post to like.' }).expect(201);
  const id = post.body.post.id;
  const [a, b] = await Promise.all([member.post(`/api/posts/${id}/like`).send({}), member.post(`/api/posts/${id}/like`).send({})]);
  assert.ok([a.body.likeCount, b.body.likeCount].includes(0) || [a.body.likeCount, b.body.likeCount].includes(1));
  const p = (await detail(member)).posts.find((x) => x.id === id);
  assert.equal(p.likeCount, p.liked ? 1 : 0);
});

test('search: Mongo text search over communities and posts', async () => {
  await owner.post(`/api/communities/${slug}/posts`).send({ title: 'Kubernetes probes explained', body: 'Readiness versus liveness probes, with examples.' }).expect(201);
  const res = await outsider.get('/api/search?q=kubernetes').expect(200);
  assert.ok(res.body.communities.some((c) => c.slug === 'cloud-native-circle'));
  assert.ok(res.body.posts.some((p) => p.title === 'Kubernetes probes explained' && p.community.slug === slug));
  await outsider.get('/api/search?q=k').expect(400);
  const list = await outsider.get('/api/communities?q=python').expect(200);
  assert.equal(list.body.communities[0].slug, 'pyladies-global');
  const prefix = await outsider.get('/api/communities?q=pyla').expect(200);
  assert.ok(prefix.body.communities.some((c) => c.slug === 'pyladies-global'), 'partial words fall back to a prefix match');
});

test('events: mods create, members RSVP, capacity is enforced, members are notified', async () => {
  const startsAt = new Date(Date.now() + 2 * 86400000).toISOString();
  await owner.post(`/api/communities/${slug}/events`).send({ title: 'Too early', startsAt: '2001-01-01T00:00:00Z' }).expect(400);
  const ev = await owner.post(`/api/communities/${slug}/events`).send({ title: 'Build night', startsAt, location: 'Online', capacity: 2 }).expect(201);
  assert.equal(ev.body.event.going, 1);
  const id = ev.body.event.id;
  await outsider.post(`/api/events/${id}/rsvp`).send({}).expect(403);
  const going = await member.post(`/api/events/${id}/rsvp`).send({}).expect(200);
  assert.equal(going.body.event.iAmGoing, true);
  assert.equal(going.body.event.spotsLeft, 0);
  const late = await t.user('Late Larry');
  await late.post(`/api/communities/${slug}/join`).send({}).expect(200);
  await late.post(`/api/events/${id}/rsvp`).send({}).expect(409);
  const notGoing = await member.post(`/api/events/${id}/rsvp`).send({}).expect(200);
  assert.equal(notGoing.body.event.iAmGoing, false);
  const notes = await member.get('/api/notifications').expect(200);
  assert.ok(notes.body.items.some((n) => n.type === 'event' && /Build night/.test(n.text)));
  const mine = await member.get('/api/me/events').expect(200);
  assert.ok(mine.body.events.some((e) => e.id === id && e.community.slug === slug));
  await member.delete(`/api/events/${id}`).expect(403);
  await owner.delete(`/api/events/${id}`).expect(200);
});

test('profile and dashboard', async () => {
  const p = await member.patch('/api/me/profile').send({ name: 'Manu M', bio: 'Go and Rust.', interests: ['go', 'rust'] }).expect(200);
  assert.deepEqual(p.body.profile.interests, ['go', 'rust']);
  await member.patch('/api/me/profile').send({ interests: ['Not a tag!'] }).expect(400);
  const mine = await member.get('/api/me/communities').expect(200);
  assert.ok(mine.body.joined.some((c) => c.slug === slug && c.myRole === 'member'));
  assert.equal((await owner.get('/api/me/communities').expect(200)).body.owned[0].slug, slug);
});

test('Try demo: a private community with a ready moderation queue, invisible to everyone else', async () => {
  const demo = await t.demo();
  const mine = await demo.get('/api/me/communities').expect(200);
  const own = mine.body.owned[0];
  assert.equal(own.demo, true);
  assert.equal(mine.body.joined.length, 2);
  const queue = await demo.get(`/api/communities/${own.slug}/queue`).expect(200);
  assert.ok(queue.body.items.length >= 3, 'held post, held comment and a reported comment');
  const notes = await demo.get('/api/notifications').expect(200);
  assert.ok(notes.body.unread >= 2);
  // Hidden from other people everywhere.
  await outsider.get(`/api/communities/${own.slug}`).expect(404);
  const list = await outsider.get('/api/communities').expect(200);
  assert.ok(!list.body.communities.some((c) => c.slug === own.slug));
  const search = await outsider.get('/api/search?q=habit tracker').expect(200);
  assert.ok(!search.body.posts.some((p) => p.title === 'Show and tell: my habit tracker'));
  const own_search = await demo.get('/api/search?q=habit tracker').expect(200);
  assert.ok(own_search.body.posts.some((p) => p.title === 'Show and tell: my habit tracker'), 'the owner still finds it');
  // A community a demo visitor creates is private too.
  const made = await demo.post('/api/communities').send({ name: 'Demo made this' }).expect(201);
  assert.equal(made.body.community.demo, true);
  await outsider.get(`/api/communities/${made.body.community.slug}`).expect(404);
});

test('deleting an account removes its content and repairs counters', async () => {
  const leaver = await t.user('Lee Leaver');
  await leaver.post('/api/communities/codess-cafe/join').send({}).expect(200);
  const before = (await detail(outsider, 'codess-cafe')).community;
  const post = await leaver.post('/api/communities/codess-cafe/posts').send({ title: 'Bye soon', body: 'Short stay.' }).expect(201);
  const sample = (await detail(outsider, 'codess-cafe')).posts.find((p) => p.title === 'Welcome to CODESS Cafe');
  await leaver.post(`/api/posts/${sample.id}/like`).send({}).expect(200);
  await leaver.delete('/api/auth/account').send({ password: 'longpassword' }).expect(200);
  const after = await detail(outsider, 'codess-cafe');
  assert.equal(after.community.memberCount, before.memberCount - 1);
  assert.ok(!after.posts.some((p) => p.id === post.body.post.id));
  assert.equal(after.posts.find((p) => p.id === sample.id).likeCount, sample.likeCount);
});
