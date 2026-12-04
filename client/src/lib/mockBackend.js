// Offline demo: the same API as server/routes/*, answered from this browser's localStorage.
// Used only when /api/health says there is no database (or there is no API at all), so the site
// keeps working before MongoDB is connected. The app shows a "Sample data: offline demo" banner.
//
// This is a stand-in, not security: passwords here live only in the visitor's own browser.
// AI features answer "AI switches on soon"; moderation uses the same rules as the API's fallback.

import { ApiError } from "./errors.js";
import { ruleScores } from "../../../shared/moderation-rules.js";
import {
  H, D, SAMPLE_USERS, SAMPLE_COMMUNITIES, SAMPLE_POSTS, SAMPLE_EVENTS,
  DEMO_COMMUNITY, DEMO_JOINS, DEMO_INTERESTS, DEMO_POSTS, DEMO_MEMBERS, DEMO_EVENT, DEMO_NOTIFICATIONS,
} from "../../../shared/sample-data.js";

const STORE_KEY = "c4y_mock_db_v2";
const SESSION_KEY = "c4y_mock_session";
const RESEED_AFTER = 3 * D; // keep event dates in the future
const HOLD_AT = 0.7;
const CATEGORIES = ["General", "Women in Tech", "Open Source", "Career", "Content", "Frontend", "Backend", "Data Science", "DevOps", "AI", "Design"];
const AI_OFF = () => new ApiError(503, "AI switches on soon. Everything else works now.", "ai_off");

const iso = (ms) => new Date(ms).toISOString();
const slugify = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "community";

/* ---------------- seed ---------------- */

function seedDb() {
  const now = Date.now();
  let n = 0;
  const id = (p) => `${p}${++n}`;
  const db = { seededAt: now, users: [], profiles: {}, communities: [], memberships: [], posts: [], comments: [], events: [], notifications: [] };
  const ids = {};
  for (const u of SAMPLE_USERS) {
    ids[u.key] = id("u");
    db.users.push({ id: ids[u.key], name: u.name, email: `${u.key}@sample.community4you.invalid`, password: null });
    db.profiles[ids[u.key]] = { bio: u.bio, interests: [] };
  }
  db.users.push({ id: "demo", name: "Demo visitor", email: null, password: null, demo: true });
  db.profiles.demo = { bio: "Trying Community4You.", interests: DEMO_INTERESTS };
  ids.me = "demo";

  const communities = SAMPLE_COMMUNITIES.map((c, i) => {
    const row = { id: id("c"), slug: slugify(c.name), name: c.name, tagline: c.tagline, description: c.description, category: c.category, tags: c.tags, cover: c.cover, link: c.link, ownerId: ids[c.owner], sandboxOf: null, createdAt: iso(now - (20 - i) * D) };
    db.communities.push(row);
    return row;
  });
  const keys = SAMPLE_USERS.map((u) => u.key);
  communities.forEach((c, i) => {
    for (const key of keys) {
      const role = ids[key] === c.ownerId ? "owner" : (i + key.length) % 3 === 0 ? "mod" : "member";
      if (role === "owner" || role === "mod" || (i + key.length) % 2 === 0) db.memberships.push({ communityId: c.id, userId: ids[key], role, createdAt: c.createdAt });
    }
  });
  SAMPLE_POSTS.forEach(([ci, author, title, body, replies, likes], k) => {
    const p = { id: id("p"), communityId: communities[ci].id, authorId: ids[author], title, body, status: "published", moderation: { spam: 0.02, toxicity: 0.01, reason: "looks fine", by: "rules" }, reports: [], likes: keys.slice(0, likes).map((x) => ids[x]), createdAt: iso(now - (k + 1) * 7 * H), editedAt: null };
    db.posts.push(p);
    replies.forEach(([who, text], j) => db.comments.push({ id: id("m"), postId: p.id, communityId: p.communityId, authorId: ids[who], body: text, status: "published", reports: [], createdAt: iso(now - (k + 1) * 7 * H + (j + 1) * 40 * 60000) }));
  });
  SAMPLE_EVENTS.forEach(([ci, title, description, inMs, location, capacity]) => {
    db.events.push({ id: id("e"), communityId: communities[ci].id, title, description, startsAt: iso(now + inMs), location, capacity, rsvps: [ids.aria, ids.leo] });
  });

  // The demo visitor's private community, with a moderation queue that already has items.
  const own = { id: id("c"), slug: "weekend-builders-demo", ...DEMO_COMMUNITY, link: "", ownerId: "demo", sandboxOf: "demo", createdAt: iso(now - 3 * D) };
  db.communities.push(own);
  db.memberships.push({ communityId: own.id, userId: "demo", role: "owner", createdAt: own.createdAt });
  DEMO_MEMBERS.forEach(([key, role]) => db.memberships.push({ communityId: own.id, userId: ids[key], role, createdAt: own.createdAt }));
  for (const p of DEMO_POSTS) {
    const post = { id: id("p"), communityId: own.id, authorId: ids[p.author], title: p.title, body: p.body, status: p.status ?? "published", moderation: p.moderation, reports: [], likes: p.likes.map((k) => ids[k]), createdAt: iso(now - p.ago), editedAt: null };
    db.posts.push(post);
    for (const c of p.comments) db.comments.push({ id: id("m"), postId: post.id, communityId: own.id, authorId: ids[c.author], body: c.body, status: c.status ?? "published", moderation: c.moderation, reports: (c.reports || []).map((r) => ({ userId: ids[r.by], reason: r.reason })), createdAt: iso(now - c.ago) });
  }
  for (const slug of DEMO_JOINS) {
    const c = db.communities.find((x) => x.slug === slug);
    if (c) db.memberships.push({ communityId: c.id, userId: "demo", role: "member", createdAt: iso(now - D) });
  }
  const firstJoined = db.communities.find((x) => x.slug === DEMO_JOINS[0]);
  db.events.find((e) => e.communityId === firstJoined?.id)?.rsvps.push("demo");
  db.events.push({ id: id("e"), communityId: own.id, title: DEMO_EVENT.title, description: DEMO_EVENT.description, startsAt: iso(now + DEMO_EVENT.in), location: DEMO_EVENT.location, capacity: 0, rsvps: DEMO_EVENT.rsvps.map((k) => ids[k]) });
  DEMO_NOTIFICATIONS.forEach((x) => db.notifications.push({ id: id("n"), userId: "demo", type: x.type, text: x.text, link: x.link.replace("{own}", own.slug), read: Boolean(x.read), createdAt: iso(now - x.ago) }));
  db.seq = n;
  return db;
}

/* ---------------- storage ---------------- */

function store() {
  try { return window.localStorage; } catch { return null; }
}
function loadDb() {
  try {
    const raw = store()?.getItem(STORE_KEY);
    if (raw) {
      const db = JSON.parse(raw);
      if (db.seededAt > Date.now() - RESEED_AFTER) return db;
    }
  } catch { /* corrupt or blocked: start again */ }
  return seedDb();
}
function saveDb(db) {
  try { store()?.setItem(STORE_KEY, JSON.stringify(db)); } catch { /* storage full or blocked: changes last until reload */ }
}
const session = {
  get: () => { try { return store()?.getItem(SESSION_KEY) || null; } catch { return null; } },
  set: (v) => { try { v ? store()?.setItem(SESSION_KEY, v) : store()?.removeItem(SESSION_KEY); } catch { /* ignore */ } },
};

/* ---------------- shapes (same as server/routes/helpers.js) ---------------- */

const nameOf = (db, id) => db.users.find((u) => u.id === id)?.name || "Former member";
const roleOf = (db, communityId, userId) => (userId ? db.memberships.find((m) => m.communityId === communityId && m.userId === userId)?.role ?? null : null);
const isMod = (r) => r === "owner" || r === "mod";
const visible = (c, me) => c && (!c.sandboxOf || c.sandboxOf === me);
const publicUser = (u) => ({ id: u.id, name: u.name, email: u.demo ? null : u.email, demo: Boolean(u.demo) });

function communityView(db, c, extra = {}) {
  return {
    id: c.id, slug: c.slug, name: c.name, tagline: c.tagline, description: c.description, category: c.category, tags: c.tags || [],
    cover: c.cover, link: c.link, ownerId: c.ownerId, demo: Boolean(c.sandboxOf), createdAt: c.createdAt,
    memberCount: db.memberships.filter((m) => m.communityId === c.id).length,
    postCount: db.posts.filter((p) => p.communityId === c.id && p.status === "published").length,
    ...extra,
  };
}
const modView = (m) => (m ? { spam: m.spam, toxicity: m.toxicity, reason: m.reason, by: m.by } : null);
function postView(db, p, me, role) {
  const mine = p.authorId === me;
  return {
    id: p.id, communityId: p.communityId, authorId: p.authorId, authorName: nameOf(db, p.authorId), title: p.title, body: p.body, status: p.status,
    likeCount: p.likes.length, commentCount: db.comments.filter((c) => c.postId === p.id && c.status === "published").length,
    liked: Boolean(me && p.likes.includes(me)), mine, createdAt: p.createdAt, editedAt: p.editedAt, reports: p.reports.length,
    moderation: mine || isMod(role) ? modView(p.moderation) : null,
  };
}
function commentView(db, c, me, role) {
  const mine = c.authorId === me;
  return { id: c.id, postId: c.postId, authorId: c.authorId, authorName: nameOf(db, c.authorId), body: c.body, status: c.status, mine, createdAt: c.createdAt, reports: c.reports.length, moderation: mine || isMod(role) ? modView(c.moderation) : null };
}
function eventView(e, me) {
  const going = e.rsvps.length;
  return { id: e.id, communityId: e.communityId, title: e.title, description: e.description, startsAt: e.startsAt, location: e.location, capacity: e.capacity, going, iAmGoing: Boolean(me && e.rsvps.includes(me)), spotsLeft: e.capacity ? Math.max(0, e.capacity - going) : null };
}

/* ---------------- helpers ---------------- */

const need = (cond, status, message) => { if (!cond) throw new ApiError(status, message); };
const text = (v, min, max, label) => {
  const s = String(v ?? "").trim();
  need(s.length >= min, 400, min > 1 ? `${label} needs at least ${min} characters.` : "Write something first.");
  return s.slice(0, max);
};
const nextId = (db, p) => `${p}${++db.seq}`;
function notify(db, userIds, { type, text: t, link }) {
  for (const userId of new Set(userIds.filter(Boolean))) db.notifications.push({ id: nextId(db, "n"), userId, type, text: t, link, read: false, createdAt: iso(Date.now()) });
}
const modsOf = (db, cid) => db.memberships.filter((m) => m.communityId === cid && isMod(m.role)).map((m) => m.userId);
const words = (s) => String(s).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1);
function matches(q, ...fields) {
  const hay = fields.join(" ").toLowerCase();
  const terms = words(q);
  return terms.some((w) => hay.includes(w));
}

/* ---------------- router ---------------- */

export async function mockRequest(path, { method = "GET", body } = {}) {
  const db = loadDb();
  const [raw, query = ""] = path.split("?");
  const seg = raw.split("/").filter(Boolean);
  const q = Object.fromEntries(new URLSearchParams(query));
  await new Promise((r) => setTimeout(r, 90)); // loading states stay visible
  const me = session.get() && db.users.some((u) => u.id === session.get()) ? session.get() : null;
  const result = route(db, method, seg, body || {}, q, me);
  saveDb(db);
  return structuredClone(result);
}

function requireMe(me) {
  need(me, 401, "Please sign in to continue.");
  return me;
}

function route(db, method, seg, body, q, me) {
  const [a, b, c, d] = seg;
  const user = me ? db.users.find((u) => u.id === me) : null;

  /* auth */
  if (a === "auth") {
    if (b === "me" && method === "GET") return { user: user ? publicUser(user) : null };
    if (b === "demo" && method === "POST") { session.set("demo"); return { user: publicUser(db.users.find((u) => u.id === "demo")) }; }
    if (b === "logout") { session.set(null); return { ok: true }; }
    if (b === "register") {
      const name = text(body.name, 1, 80, "Name");
      const email = String(body.email || "").trim().toLowerCase();
      need(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 400, "email: Invalid email address");
      need(String(body.password || "").length >= 8, 400, "password: Too small: expected string to have >=8 characters");
      need(!db.users.some((u) => u.email === email), 409, "This email already has an account. Please sign in.");
      const u = { id: nextId(db, "u"), name, email, password: body.password };
      db.users.push(u);
      db.profiles[u.id] = { bio: "", interests: [] };
      session.set(u.id);
      return { user: publicUser(u) };
    }
    if (b === "login") {
      const u = db.users.find((x) => x.email === String(body.email || "").trim().toLowerCase());
      need(u?.password && u.password === body.password, 401, "Incorrect email or password.");
      session.set(u.id);
      return { user: publicUser(u) };
    }
    if (b === "account" && method === "DELETE") {
      requireMe(me);
      need(user.demo || user.password === body.password, 403, "That password is not correct.");
      db.users = db.users.filter((u) => u.id !== me);
      db.memberships = db.memberships.filter((m) => m.userId !== me);
      db.posts = db.posts.filter((p) => p.authorId !== me);
      db.comments = db.comments.filter((x) => x.authorId !== me);
      session.set(null);
      return { ok: true };
    }
  }

  /* communities collection */
  if (a === "communities" && !b) {
    if (method === "GET") {
      let list = db.communities.filter((x) => visible(x, me));
      if (q.category && q.category !== "All") list = list.filter((x) => x.category === q.category);
      if (q.q && q.q.trim().length >= 2) list = list.filter((x) => matches(q.q, x.name, x.tagline, x.description, x.tags.join(" ")) || x.name.toLowerCase().includes(q.q.trim().toLowerCase()));
      let views = list.map((x) => communityView(db, x));
      views.sort((x, y) => (q.sort === "popular" ? y.memberCount - x.memberCount : 0) || new Date(y.createdAt) - new Date(x.createdAt));
      return { communities: views };
    }
    if (method === "POST") {
      requireMe(me);
      const name = text(body.name, 3, 80, "Name");
      let slug = slugify(name);
      if (db.communities.some((x) => x.slug === slug)) slug = `${slug}-${Math.random().toString(16).slice(2, 8)}`;
      const row = { id: nextId(db, "c"), slug, name, tagline: body.tagline || "", description: body.description || "", category: CATEGORIES.includes(body.category) ? body.category : "General", tags: (body.tags || []).slice(0, 8), cover: body.cover || "", link: body.link || "", ownerId: me, sandboxOf: user.demo ? me : null, createdAt: iso(Date.now()) };
      db.communities.push(row);
      db.memberships.push({ communityId: row.id, userId: me, role: "owner", createdAt: row.createdAt });
      return { community: communityView(db, row, { myRole: "owner" }) };
    }
  }
  if (a === "communities" && b === "categories") {
    const counts = {};
    db.communities.filter((x) => !x.sandboxOf).forEach((x) => { counts[x.category] = (counts[x.category] || 0) + 1; });
    return { categories: Object.entries(counts).map(([category, count]) => ({ category, count })).sort((x, y) => y.count - x.count || x.category.localeCompare(y.category)), all: CATEGORIES };
  }
  if (a === "communities" && b === "stats") {
    const pub = db.communities.filter((x) => !x.sandboxOf).map((x) => communityView(db, x));
    return { stats: { communities: pub.length, members: pub.reduce((s, x) => s + x.memberCount, 0), posts: pub.reduce((s, x) => s + x.postCount, 0), events: db.events.filter((e) => new Date(e.startsAt) > new Date()).length } };
  }
  if (a === "communities" && b === "trending") {
    const list = db.communities.filter((x) => !x.sandboxOf).map((x) => communityView(db, x)).sort((x, y) => y.postCount - x.postCount || y.memberCount - x.memberCount);
    return { communities: list.slice(0, 5) };
  }

  /* one community */
  if (a === "communities" && b) {
    const com = db.communities.find((x) => x.slug === b);
    need(visible(com, me), 404, "Community not found.");
    const role = roleOf(db, com.id, me);
    if (!c && method === "GET") {
      const posts = db.posts.filter((p) => p.communityId === com.id && (p.status === "published" || (p.status === "held" && p.authorId === me))).sort((x, y) => new Date(y.createdAt) - new Date(x.createdAt));
      const rank = { owner: 0, mod: 1, member: 2 };
      const members = db.memberships.filter((m) => m.communityId === com.id).map((m) => ({ id: m.userId, name: nameOf(db, m.userId), role: m.role, joinedAt: m.createdAt })).sort((x, y) => rank[x.role] - rank[y.role]);
      return {
        community: communityView(db, com, { myRole: role, queueCount: isMod(role) ? queueItems(db, com.id, me, role).length : 0, summary: null }),
        members,
        posts: posts.map((p) => postView(db, p, me, role)),
        events: db.events.filter((e) => e.communityId === com.id && new Date(e.startsAt) > Date.now() - 3 * H).sort((x, y) => new Date(x.startsAt) - new Date(y.startsAt)).map((e) => eventView(e, me)),
      };
    }
    if (!c && method === "PATCH") {
      requireMe(me);
      need(role === "owner", 403, "Only the owner can edit this community.");
      for (const k of ["name", "tagline", "description", "category", "tags", "cover", "link"]) if (body[k] !== undefined) com[k] = body[k];
      return { community: communityView(db, com, { myRole: role }) };
    }
    if (!c && method === "DELETE") {
      requireMe(me);
      need(role === "owner", 403, "Only the owner can delete this community.");
      db.communities = db.communities.filter((x) => x.id !== com.id);
      db.memberships = db.memberships.filter((m) => m.communityId !== com.id);
      db.posts = db.posts.filter((p) => p.communityId !== com.id);
      db.comments = db.comments.filter((x) => x.communityId !== com.id);
      db.events = db.events.filter((e) => e.communityId !== com.id);
      return { ok: true };
    }
    if (c === "join") {
      requireMe(me);
      if (method === "POST") {
        if (!role) db.memberships.push({ communityId: com.id, userId: me, role: "member", createdAt: iso(Date.now()) });
        return { myRole: role || "member" };
      }
      need(role !== "owner", 400, "The owner cannot leave their own community.");
      db.memberships = db.memberships.filter((m) => !(m.communityId === com.id && m.userId === me));
      return { myRole: null };
    }
    if (c === "members" && d) {
      requireMe(me);
      const theirs = roleOf(db, com.id, d);
      need(theirs, 404, "Member was not found.");
      if (method === "PATCH") {
        need(role === "owner", 403, "Only the owner can change roles.");
        need(theirs !== "owner", 400, "The owner role cannot be changed.");
        need(["mod", "member"].includes(body.role), 400, "role: Invalid option");
        db.memberships.find((m) => m.communityId === com.id && m.userId === d).role = body.role;
        if (theirs !== body.role) notify(db, [d], { type: "role", text: body.role === "mod" ? `You are now a moderator of ${com.name}.` : `You are no longer a moderator of ${com.name}.`, link: `/c/${com.slug}` });
        return { member: { id: d, role: body.role } };
      }
      need(isMod(role), 403, "Only moderators can do that.");
      need(theirs !== "owner" && !(theirs === "mod" && role !== "owner"), 403, "You cannot remove this member.");
      db.memberships = db.memberships.filter((m) => !(m.communityId === com.id && m.userId === d));
      return { ok: true };
    }
    if (c === "posts" && method === "POST") {
      requireMe(me);
      need(role, 403, "Join this community to post.");
      const title = text(body.title, 3, 140, "Title");
      const text_ = text(body.body, 1, 5000, "Body");
      const moderation = ruleScores(`${title}\n\n${text_}`);
      const held = Math.max(moderation.spam, moderation.toxicity) >= HOLD_AT;
      const p = { id: nextId(db, "p"), communityId: com.id, authorId: me, title, body: text_, status: held ? "held" : "published", moderation, reports: [], likes: [], createdAt: iso(Date.now()), editedAt: null };
      db.posts.push(p);
      if (held) notify(db, modsOf(db, com.id).filter((x) => x !== me), { type: "queue", text: `A post in ${com.name} is waiting for review.`, link: `/c/${com.slug}?tab=queue` });
      return { post: postView(db, p, me, role), held };
    }
    if (c === "queue") {
      requireMe(me);
      need(isMod(role), 403, "Only moderators can see the queue.");
      return { items: queueItems(db, com.id, me, role) };
    }
    if (c === "events" && method === "GET") return { events: db.events.filter((e) => e.communityId === com.id).map((e) => eventView(e, me)) };
    if (c === "events" && method === "POST") {
      requireMe(me);
      need(isMod(role), 403, "Only moderators can create events.");
      const title = text(body.title, 3, 120, "Title");
      const at = new Date(body.startsAt);
      need(!Number.isNaN(at.getTime()) && at.getTime() > Date.now() - 60000, 400, "startsAt: Pick a date in the next 12 months.");
      const e = { id: nextId(db, "e"), communityId: com.id, title, description: body.description || "", startsAt: at.toISOString(), location: body.location || "Online", capacity: Number(body.capacity) || 0, rsvps: [me] };
      db.events.push(e);
      notify(db, db.memberships.filter((m) => m.communityId === com.id && m.userId !== me).map((m) => m.userId), { type: "event", text: `New event in ${com.name}: ${title}.`, link: `/c/${com.slug}?tab=events` });
      return { event: eventView(e, me) };
    }
    if (c === "summary") { requireMe(me); throw AI_OFF(); }
  }

  /* posts */
  if (a === "posts" && b) {
    const p = db.posts.find((x) => x.id === b);
    const com = p && db.communities.find((x) => x.id === p.communityId);
    const role = p ? roleOf(db, p.communityId, me) : null;
    need(p && visible(com, me) && (p.status === "published" || p.authorId === me || (isMod(role) && p.status === "held")), 404, "Post was not found.");
    if (!c && method === "PATCH") {
      requireMe(me);
      need(p.authorId === me, 403, "Only the author can edit this post.");
      p.title = text(body.title, 3, 140, "Title");
      p.body = text(body.body, 1, 5000, "Body");
      p.moderation = ruleScores(`${p.title}\n\n${p.body}`);
      const held = Math.max(p.moderation.spam, p.moderation.toxicity) >= HOLD_AT;
      if (held) p.status = "held";
      p.editedAt = iso(Date.now());
      return { post: postView(db, p, me, role), held: p.status === "held" };
    }
    if (!c && method === "DELETE") {
      requireMe(me);
      need(p.authorId === me || isMod(role), 403, "You cannot delete this post.");
      db.posts = db.posts.filter((x) => x.id !== p.id);
      db.comments = db.comments.filter((x) => x.postId !== p.id);
      return { ok: true };
    }
    if (c === "like") {
      requireMe(me);
      need(p.status === "published", 400, "This post is not published yet.");
      p.likes = p.likes.includes(me) ? p.likes.filter((x) => x !== me) : [...p.likes, me];
      return { liked: p.likes.includes(me), likeCount: p.likes.length };
    }
    if (c === "report") {
      requireMe(me);
      if (!p.reports.some((r) => r.userId === me)) p.reports.push({ userId: me, reason: String(body.reason || "").slice(0, 200) });
      return { ok: true };
    }
    if (c === "summary") { requireMe(me); throw AI_OFF(); }
    if (c === "comments" && method === "GET") {
      const list = db.comments.filter((x) => x.postId === p.id && (x.status === "published" || (x.status === "held" && x.authorId === me))).sort((x, y) => new Date(x.createdAt) - new Date(y.createdAt));
      return { comments: list.map((x) => commentView(db, x, me, role)) };
    }
    if (c === "comments" && method === "POST") {
      requireMe(me);
      need(role, 403, "Join this community to comment.");
      const t = text(body.body, 1, 2000, "Comment");
      const moderation = ruleScores(t);
      const held = Math.max(moderation.spam, moderation.toxicity) >= HOLD_AT;
      const x = { id: nextId(db, "m"), postId: p.id, communityId: p.communityId, authorId: me, body: t, status: held ? "held" : "published", moderation, reports: [], createdAt: iso(Date.now()) };
      db.comments.push(x);
      if (held) notify(db, modsOf(db, p.communityId).filter((y) => y !== me), { type: "queue", text: `A comment in ${com.name} is waiting for review.`, link: `/c/${com.slug}?tab=queue` });
      else if (p.authorId !== me) notify(db, [p.authorId], { type: "comment", text: `${user.name} replied to "${p.title}".`, link: `/c/${com.slug}` });
      return { comment: commentView(db, x, me, role), held };
    }
  }

  /* comments */
  if (a === "comments" && b) {
    requireMe(me);
    const x = db.comments.find((y) => y.id === b);
    need(x && x.status !== "removed", 404, "Comment was not found.");
    const role = roleOf(db, x.communityId, me);
    if (c === "report") {
      if (!x.reports.some((r) => r.userId === me)) x.reports.push({ userId: me, reason: String(body.reason || "").slice(0, 200) });
      return { ok: true };
    }
    need(x.authorId === me || isMod(role), 403, "You cannot delete this comment.");
    db.comments = db.comments.filter((y) => y.id !== x.id);
    return { ok: true };
  }

  /* moderation queue */
  if (a === "queue" && b && c) {
    requireMe(me);
    const list = b === "post" ? db.posts : db.comments;
    const item = list.find((x) => x.id === c);
    need(item && item.status !== "removed", 404, "That item was not found.");
    need(isMod(roleOf(db, item.communityId, me)), 403, "Only moderators can review the queue.");
    need(["approve", "remove"].includes(body.action), 400, "action: Invalid option");
    item.status = body.action === "approve" ? "published" : "removed";
    item.reports = [];
    const com = db.communities.find((x) => x.id === item.communityId);
    notify(db, [item.authorId], { type: "moderation", text: `${b === "post" ? `Your post "${item.title}"` : "Your comment"} in ${com?.name} was ${body.action === "approve" ? "approved" : "removed"} by a moderator.`, link: `/c/${com?.slug}` });
    return { ok: true, status: item.status };
  }

  /* events */
  if (a === "events" && b) {
    requireMe(me);
    const e = db.events.find((x) => x.id === b);
    need(e, 404, "Event was not found.");
    const role = roleOf(db, e.communityId, me);
    if (c === "rsvp") {
      need(role, 403, "Join this community to RSVP.");
      if (e.rsvps.includes(me)) e.rsvps = e.rsvps.filter((x) => x !== me);
      else {
        need(!e.capacity || e.rsvps.length < e.capacity, 409, "This event is full.");
        e.rsvps.push(me);
      }
      return { event: eventView(e, me) };
    }
    need(isMod(role), 403, "Only moderators can cancel events.");
    db.events = db.events.filter((x) => x.id !== e.id);
    return { ok: true };
  }

  /* search */
  if (a === "search") {
    const term = String(q.q || "").trim();
    need(term.length >= 2, 400, "q: Type at least 2 characters.");
    const communities = db.communities.filter((x) => visible(x, me) && matches(term, x.name, x.tagline, x.description, x.tags.join(" "))).slice(0, 8).map((x) => communityView(db, x));
    const posts = db.posts.filter((p) => p.status === "published" && visible(db.communities.find((x) => x.id === p.communityId), me) && matches(term, p.title, p.body)).slice(0, 10).map((p) => {
      const home = db.communities.find((x) => x.id === p.communityId);
      const v = postView(db, p, me, null);
      return { id: p.id, title: p.title, snippet: p.body.slice(0, 160), authorName: v.authorName, community: { slug: home.slug, name: home.name }, likeCount: v.likeCount, commentCount: v.commentCount, createdAt: p.createdAt };
    });
    return { communities, posts };
  }

  /* me */
  if (a === "me") {
    requireMe(me);
    const profile = db.profiles[me] || (db.profiles[me] = { bio: "", interests: [] });
    if (b === "profile" && method === "GET") return { profile: { name: user.name, ...profile } };
    if (b === "profile" && method === "PATCH") {
      if (body.name) user.name = String(body.name).trim().slice(0, 80);
      if (body.bio !== undefined) profile.bio = String(body.bio).slice(0, 280);
      if (body.interests) {
        need(body.interests.every((t) => /^[a-z0-9][a-z0-9-]{0,23}$/.test(t)), 400, "interests: Tags use letters, numbers and dashes.");
        profile.interests = [...new Set(body.interests)].slice(0, 10);
      }
      return { profile: { name: user.name, ...profile } };
    }
    if (b === "communities") {
      const mine = db.memberships.filter((m) => m.userId === me);
      const views = mine.map((m) => db.communities.find((x) => x.id === m.communityId)).filter(Boolean).map((x) => communityView(db, x, { myRole: roleOf(db, x.id, me) }));
      return { owned: views.filter((x) => x.myRole === "owner"), joined: views.filter((x) => x.myRole !== "owner") };
    }
    if (b === "events") {
      const ids = new Set(db.memberships.filter((m) => m.userId === me).map((m) => m.communityId));
      const list = db.events.filter((e) => ids.has(e.communityId) && new Date(e.startsAt) > new Date()).sort((x, y) => new Date(x.startsAt) - new Date(y.startsAt)).slice(0, 10);
      return { events: list.map((e) => { const home = db.communities.find((x) => x.id === e.communityId); return { ...eventView(e, me), community: { slug: home?.slug, name: home?.name } }; }) };
    }
  }

  /* notifications */
  if (a === "notifications") {
    requireMe(me);
    const mine = db.notifications.filter((x) => x.userId === me);
    if (b === "read") { mine.forEach((x) => { x.read = true; }); return { ok: true }; }
    return { items: [...mine].sort((x, y) => new Date(y.createdAt) - new Date(x.createdAt)).slice(0, 30), unread: mine.filter((x) => !x.read).length };
  }

  /* AI (needs the real API) */
  if (a === "ai") { requireMe(me); throw AI_OFF(); }
  if (a === "recommendations") {
    requireMe(me);
    const joined = new Set(db.memberships.filter((m) => m.userId === me).map((m) => m.communityId));
    const mineTags = new Set([...(db.profiles[me]?.interests || []), ...db.communities.filter((x) => joined.has(x.id)).flatMap((x) => x.tags)]);
    const items = db.communities.filter((x) => !x.sandboxOf && !joined.has(x.id)).map((x) => {
      const shared = x.tags.filter((t) => mineTags.has(t));
      const union = new Set([...mineTags, ...x.tags]).size || 1;
      return { community: communityView(db, x), score: +(shared.length / union).toFixed(3), reason: shared.length ? `You follow ${shared.slice(0, 3).join(", ")}` : "Popular right now" };
    }).sort((x, y) => y.score - x.score || y.community.memberCount - x.community.memberCount).slice(0, 4);
    return { method: "tags", items };
  }

  throw new ApiError(404, "Not found.");
}

function queueItems(db, communityId, me, role) {
  const flagged = (x) => x.communityId === communityId && (x.status === "held" || (x.status === "published" && x.reports.length));
  const reasons = (x) => x.reports.map((r) => r.reason).filter(Boolean).slice(0, 3);
  return [
    ...db.posts.filter(flagged).map((p) => ({ kind: "post", ...postView(db, p, me, role), reportReasons: reasons(p) })),
    ...db.comments.filter(flagged).map((x) => ({ kind: "comment", ...commentView(db, x, me, role), reportReasons: reasons(x) })),
  ].sort((x, y) => new Date(y.createdAt) - new Date(x.createdAt));
}
