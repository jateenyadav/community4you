const COLOURS = ["#1f5eff", "#ff5a3c", "#0b9f62", "#f2780c", "#0899a8", "#e8366f", "#2f3a52"];

/** Initials on a solid colour picked from the name: no external avatar service needed. */
export default function Avatar({ name = "?", size = 32 }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("") || "?";
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return (
    <span className="avatar" aria-hidden="true" style={{ width: size, height: size, fontSize: Math.round(size * 0.4), background: COLOURS[h % COLOURS.length] }}>
      {initials}
    </span>
  );
}
