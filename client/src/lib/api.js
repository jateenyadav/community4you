// One request() for the whole app. It asks /api/health once:
// - database configured → the real API (same origin, httpOnly session cookie)
// - no database, or no API at all → the in-browser sample data (mockBackend.js), with a banner.
import { mockRequest } from "./mockBackend.js";
import { ApiError } from "./errors.js";

export { ApiError };

let modePromise;
async function detectMode() {
  try {
    const res = await fetch("/api/health", { headers: { Accept: "application/json" } });
    if (!res.ok || !res.headers.get("content-type")?.includes("application/json")) return "mock";
    const health = await res.json();
    return health.db ? "live" : "mock";
  } catch {
    return "mock";
  }
}
/** "live" or "mock". Decided once per page load. */
export const getMode = () => (modePromise ||= detectMode());

async function request(path, { method = "GET", body } = {}) {
  if ((await getMode()) === "mock") return mockRequest(path, { method, body });
  const res = await fetch(`/api${path}`, {
    method,
    credentials: "same-origin",
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error || `Request failed (${res.status})`, data.code);
  return data;
}

const qs = (params) => {
  const s = new URLSearchParams(Object.entries(params).filter(([, v]) => v != null && v !== "")).toString();
  return s ? `?${s}` : "";
};
const post = (path, body = {}) => request(path, { method: "POST", body });
const patch = (path, body) => request(path, { method: "PATCH", body });
const del = (path, body) => request(path, { method: "DELETE", body });

export const api = {
  // auth (session cookie; nothing stored in localStorage)
  me: () => request("/auth/me"),
  register: (payload) => post("/auth/register", payload),
  login: (payload) => post("/auth/login", payload),
  demo: () => post("/auth/demo"),
  logout: () => post("/auth/logout"),
  deleteAccount: (password) => del("/auth/account", { password }),

  // communities
  listCommunities: (params = {}) => request(`/communities${qs(params)}`),
  categories: () => request("/communities/categories"),
  stats: () => request("/communities/stats"),
  trending: () => request("/communities/trending"),
  getCommunity: (slug) => request(`/communities/${slug}`),
  createCommunity: (payload) => post("/communities", payload),
  updateCommunity: (slug, payload) => patch(`/communities/${slug}`, payload),
  deleteCommunity: (slug) => del(`/communities/${slug}`),
  join: (slug) => post(`/communities/${slug}/join`),
  leave: (slug) => del(`/communities/${slug}/join`),
  setRole: (slug, userId, role) => patch(`/communities/${slug}/members/${userId}`, { role }),
  removeMember: (slug, userId) => del(`/communities/${slug}/members/${userId}`),

  // posts + comments
  createPost: (slug, payload) => post(`/communities/${slug}/posts`, payload),
  editPost: (id, payload) => patch(`/posts/${id}`, payload),
  deletePost: (id) => del(`/posts/${id}`),
  toggleLike: (id) => post(`/posts/${id}/like`),
  reportPost: (id, reason) => post(`/posts/${id}/report`, { reason }),
  listComments: (id) => request(`/posts/${id}/comments`),
  addComment: (id, payload) => post(`/posts/${id}/comments`, payload),
  deleteComment: (id) => del(`/comments/${id}`),
  reportComment: (id, reason) => post(`/comments/${id}/report`, { reason }),

  // moderation
  queue: (slug) => request(`/communities/${slug}/queue`),
  review: (kind, id, action) => post(`/queue/${kind}/${id}`, { action }),

  // events
  events: (slug) => request(`/communities/${slug}/events`),
  createEvent: (slug, payload) => post(`/communities/${slug}/events`, payload),
  rsvp: (id) => post(`/events/${id}/rsvp`),
  deleteEvent: (id) => del(`/events/${id}`),
  myEvents: () => request("/me/events"),

  // search, me, notifications
  search: (q) => request(`/search${qs({ q })}`),
  profile: () => request("/me/profile"),
  updateProfile: (payload) => patch("/me/profile", payload),
  myCommunities: () => request("/me/communities"),
  notifications: () => request("/notifications"),
  readNotifications: () => post("/notifications/read"),

  // AI
  summarisePost: (id) => post(`/posts/${id}/summary`),
  summariseCommunity: (slug) => post(`/communities/${slug}/summary`),
  draft: (payload) => post("/ai/draft", payload),
  recommendations: () => request("/recommendations"),
};
