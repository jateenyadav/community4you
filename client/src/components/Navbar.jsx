import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { api } from "../lib/api.js";
import { timeAgo } from "../lib/format.js";
import Avatar from "./Avatar.jsx";

const navClass = ({ isActive }) => `nav-link${isActive ? " active" : ""}`;

function Bell() {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState({ items: [], unread: 0 });
  const location = useLocation();
  const box = useRef(null);

  const load = () => api.notifications().then(setData).catch(() => {});
  useEffect(() => { load(); }, [location.pathname]);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (next && data.unread) {
      await api.readNotifications().catch(() => {});
      setTimeout(() => setData((d) => ({ unread: 0, items: d.items.map((n) => ({ ...n, read: true })) })), 1500);
    }
  };

  return (
    <div ref={box} style={{ position: "relative" }}>
      <button className="bell" onClick={toggle} aria-label={`Notifications${data.unread ? `, ${data.unread} unread` : ""}`} aria-expanded={open}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>
        {data.unread > 0 && <span className="bell-count" data-testid="unread">{data.unread}</span>}
      </button>
      {open && (
        <div className="notif-panel" data-testid="notifications">
          <h4>Notifications</h4>
          {data.items.length === 0 ? (
            <p className="muted small" style={{ margin: 10 }}>Nothing yet. Replies, events and moderation updates land here.</p>
          ) : (
            data.items.map((n) => (
              <Link key={n.id} to={n.link || "/"} className={`notif${n.read ? "" : " unread"}`} onClick={() => setOpen(false)}>
                <span className="dot" />
                <span>{n.text}<time>{timeAgo(n.createdAt)}</time></span>
              </Link>
            ))
          )}
        </div>
      )}
    </div>
  );
}

export default function Navbar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [q, setQ] = useState("");

  const search = (e) => {
    e.preventDefault();
    if (q.trim().length >= 2) navigate(`/search?q=${encodeURIComponent(q.trim())}`);
  };

  return (
    <nav className="nav">
      <div className="container nav-inner">
        <Link to="/" className="brand">
          <img className="brand-logo" src="/community.png" alt="" width="32" height="32" />
          <span className="brand-name">Community4You</span>
        </Link>
        <form className="nav-search" role="search" onSubmit={search}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /></svg>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search posts and communities" aria-label="Search posts and communities" />
        </form>
        <div className="nav-links">
          <NavLink to="/" className={navClass} end>Explore</NavLink>
          {user ? (
            <>
              <NavLink to="/dashboard" className={navClass}>Dashboard</NavLink>
              <NavLink to="/create" className={(s) => `${navClass(s)} hide-sm`}>Create</NavLink>
              <Bell />
              <button className="btn btn-ghost btn-sm" onClick={async () => { await logout(); navigate("/"); }}>Log out</button>
              <Link to="/dashboard" title={user.name} aria-label="Your dashboard"><Avatar name={user.name} size={34} /></Link>
            </>
          ) : (
            <>
              <NavLink to="/login" className={navClass}>Log in</NavLink>
              <Link to="/register" className="btn btn-primary btn-sm">Sign up</Link>
            </>
          )}
        </div>
      </div>
    </nav>
  );
}
