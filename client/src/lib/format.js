export function timeAgo(value) {
  const s = Math.round((Date.now() - new Date(value).getTime()) / 1000);
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d} d ago`;
  return new Date(value).toLocaleDateString();
}

export const eventDay = (value) => {
  const d = new Date(value);
  return { day: d.getDate(), month: d.toLocaleString("en", { month: "short" }), time: d.toLocaleString("en", { weekday: "short", hour: "numeric", minute: "2-digit" }) };
};

/** Friendly text for an AI error: the API (or offline demo) says "AI switches on soon" when no keys are set. */
export const aiMessage = (err) => (err?.status === 503 ? err.message : err?.message || "Something went wrong.");

export const pct = (n) => Math.round((Number(n) || 0) * 100);
