import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api } from "../lib/api.js";

const AuthContext = createContext(null);

/** The session lives in an httpOnly cookie set by the API; the app only keeps the public user. */
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.me().then(({ user }) => setUser(user)).catch(() => setUser(null)).finally(() => setLoading(false));
  }, []);

  const signIn = useCallback(async (call) => {
    const { user } = await call();
    setUser(user);
    return user;
  }, []);

  const value = {
    user,
    loading,
    setUser,
    login: (credentials) => signIn(() => api.login(credentials)),
    register: (payload) => signIn(() => api.register(payload)),
    demo: () => signIn(() => api.demo()),
    logout: async () => { await api.logout().catch(() => {}); setUser(null); },
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
