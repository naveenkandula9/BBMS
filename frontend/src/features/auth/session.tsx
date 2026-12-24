import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { Navigate, Outlet, useLocation } from "react-router";
import { api, HttpError } from "@/services/api";

export interface User {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: "SUPER_ADMIN" | "DONOR" | "PATIENT";
  emailVerified: boolean;
}

interface Session {
  user: User;
  accessToken: string;
}

let pendingRefresh: Promise<Session | null> | undefined;

function refreshSession(): Promise<Session | null> {
  pendingRefresh ??= withSessionLock(() =>
    api<Session>("/auth/refresh", { method: "POST" }),
  )
    .catch(() => null)
    .finally(() => {
      pendingRefresh = undefined;
    });
  return pendingRefresh;
}

async function withSessionLock<T>(work: () => Promise<T>): Promise<T> {
  if (navigator.locks)
    return await navigator.locks.request("bbms-session", work);
  return work();
}

interface AuthState {
  session: Session | null;
  loading: boolean;
  signIn: (email: string, password: string, remember: boolean) => Promise<void>;
  signOut: () => Promise<void>;
  request: <T>(path: string, options?: RequestInit) => Promise<T>;
}

const AuthContext = createContext<AuthState | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let subscribed = true;
    void refreshSession().then((result) => {
      if (subscribed) {
        setSession(result);
        setLoading(false);
      }
    });
    return () => {
      subscribed = false;
    };
  }, []);

  async function signIn(email: string, password: string, remember: boolean) {
    const result = await withSessionLock(() =>
      api<Session>("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password, remember }),
      }),
    );
    setSession(result);
  }

  async function signOut() {
    await withSessionLock(() => api("/auth/logout", { method: "POST" }));
    setSession(null);
  }

  async function request<T>(path: string, options: RequestInit = {}) {
    const authorized = (active: Session) => {
      const headers = new Headers(options.headers);
      headers.set("Authorization", `Bearer ${active.accessToken}`);
      return api<T>(path, { ...options, headers });
    };
    if (!session) throw new HttpError(401);
    try {
      return await authorized(session);
    } catch (error) {
      if (!(
        error instanceof HttpError &&
        error.status === 401 &&
        error.details?.code === "INVALID_SESSION"
      ))
        throw error;
      const refreshed = await refreshSession();
      setSession(refreshed);
      if (!refreshed) throw error;
      return authorized(refreshed);
    }
  }

  return (
    <AuthContext.Provider
      value={{ session, loading, signIn, signOut, request }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useSession() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("Missing session provider");
  return value;
}

export function RequireSession() {
  const { loading, session } = useSession();
  const location = useLocation();
  if (loading)
    return (
      <main id="main" className="mx-auto max-w-6xl p-8" role="status">
        Checking your session…
      </main>
    );
  return session ? (
    <Outlet />
  ) : (
    <Navigate to="/login" state={{ next: location.pathname }} replace />
  );
}
