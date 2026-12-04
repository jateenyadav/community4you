import { useEffect, useState } from "react";
import { getMode } from "../lib/api.js";

/** Shown when the site runs on in-browser sample data (no database configured yet). */
export default function OfflineBanner() {
  const [mock, setMock] = useState(false);
  useEffect(() => { getMode().then((m) => setMock(m === "mock")); }, []);
  if (!mock) return null;
  return (
    <div className="offline-banner" role="status" data-testid="offline-banner">
      Sample data: offline demo. Your changes stay in this browser.
    </div>
  );
}
