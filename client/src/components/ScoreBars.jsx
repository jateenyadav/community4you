import { pct } from "../lib/format.js";

function Bar({ label, value }) {
  const level = value >= 0.7 ? "high" : value >= 0.4 ? "mid" : "";
  return (
    <div className="score">
      <span>{label}</span>
      <div className="track" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct(value)}>
        <div className={`fill ${level}`} style={{ width: `${Math.max(3, pct(value))}%` }} />
      </div>
      <b>{pct(value)}%</b>
    </div>
  );
}

/** Spam and toxicity scores with who scored them (AI model or the fallback rules). */
export default function ScoreBars({ moderation, showReason = true }) {
  if (!moderation) return null;
  return (
    <div className="scores">
      <Bar label="Spam" value={moderation.spam} />
      <Bar label="Toxicity" value={moderation.toxicity} />
      {showReason && (
        <div className="small faint">
          {moderation.by === "ai" ? "Scored by AI" : "Scored by rules"}: {moderation.reason}
        </div>
      )}
    </div>
  );
}
