import { Link } from "react-router-dom";

export default function CommunityCard({ community }) {
  const { slug, name, tagline, category, cover, memberCount, postCount, tags = [] } = community;
  return (
    <Link to={`/c/${slug}`} className="card">
      <div className="card-cover">
        {cover ? <img src={cover} alt="" loading="lazy" /> : null}
        <span className="cat" data-cat={category}>{category}</span>
      </div>
      <div className="card-body">
        <h3>{name}</h3>
        <p className="tagline">{tagline || "A community for developers."}</p>
        {tags.length > 0 && (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {tags.slice(0, 3).map((t) => <span key={t} className="tag">#{t}</span>)}
          </div>
        )}
        <div className="card-meta">
          <span>{memberCount} members</span>
          <span className="dot-sep">{postCount} posts</span>
        </div>
      </div>
    </Link>
  );
}
