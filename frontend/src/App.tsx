import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  ArrowUpRight,
  Database,
  Droplet,
  RefreshCw,
} from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { Link, Route, Routes } from "react-router";
import { Button } from "@/components/ui/button";
import { api } from "@/services/api";
import { RequireSession, useSession } from "@/features/auth/session";
import {
  NotificationLink,
  NotificationsPage,
} from "@/features/community/notifications";
import { Text, useLocale } from "@/lib/locale";

const LoginPage = lazy(() =>
  import("@/features/auth/pages").then((m) => ({ default: m.LoginPage })),
);
const RegisterPage = lazy(() =>
  import("@/features/auth/pages").then((m) => ({ default: m.RegisterPage })),
);
const RequestLinkPage = lazy(() =>
  import("@/features/auth/pages").then((m) => ({ default: m.RequestLinkPage })),
);
const ConfirmEmailPage = lazy(() =>
  import("@/features/auth/pages").then((m) => ({
    default: m.ConfirmEmailPage,
  })),
);
const ResetPasswordPage = lazy(() =>
  import("@/features/auth/pages").then((m) => ({
    default: m.ResetPasswordPage,
  })),
);
const ChangePasswordPage = lazy(() =>
  import("@/features/auth/pages").then((m) => ({
    default: m.ChangePasswordPage,
  })),
);
const PolicyPage = lazy(() =>
  import("@/features/auth/pages").then((m) => ({ default: m.PolicyPage })),
);
const Dashboard = lazy(() =>
  import("@/features/organizations/dashboard").then((m) => ({
    default: m.Dashboard,
  })),
);
const ApplyOrganization = lazy(() =>
  import("@/features/organizations/dashboard").then((m) => ({
    default: m.ApplyOrganization,
  })),
);
const OrganizationWorkspace = lazy(() =>
  import("@/features/organizations/dashboard").then((m) => ({
    default: m.OrganizationWorkspace,
  })),
);
const ProfilePage = lazy(() =>
  import("@/features/organizations/dashboard").then((m) => ({
    default: m.ProfilePage,
  })),
);
const DonorPortal = lazy(() =>
  import("@/features/operations/donor").then((m) => ({
    default: m.DonorPortal,
  })),
);
const CertificatePage = lazy(() =>
  import("@/features/operations/donor").then((m) => ({
    default: m.CertificatePage,
  })),
);
const FinderPage = lazy(() =>
  import("@/features/operations/finder").then((m) => ({
    default: m.FinderPage,
  })),
);
const CampsPage = lazy(() =>
  import("@/features/community/pages").then((m) => ({ default: m.CampsPage })),
);
const EnquiriesPage = lazy(() =>
  import("@/features/community/pages").then((m) => ({
    default: m.EnquiriesPage,
  })),
);

function Home() {
  const { t } = useLocale();
  const health = useQuery({
    queryKey: ["health"],
    queryFn: () => api<{ status: "ok" }>("/health"),
  });
  const readiness = useQuery({
    queryKey: ["readiness"],
    queryFn: () => api<{ status: "ready" }>("/ready"),
  });
  const pending = health.isPending || readiness.isPending;
  const connected = health.isSuccess && readiness.isSuccess;

  return (
    <main
      className="mx-auto grid w-full max-w-6xl gap-10 px-6 py-14 sm:px-10 lg:grid-cols-[1.4fr_1fr] lg:items-center lg:gap-16 lg:py-24"
      id="main"
    >
      <section>
        <h1 className="text-[clamp(2.8rem,6vw,5rem)] leading-[1.02] font-semibold tracking-[-.07em]">
          <Text>Blood Bank Management System</Text>
        </h1>
        <p className="mt-6 max-w-md text-base leading-relaxed text-muted-foreground">
          <Text>
            A shared workspace for blood banks, hospitals, laboratory staff, and
            donors.
          </Text>
        </p>
        <div className="mt-8 flex flex-wrap gap-2">
          <Button asChild>
            <Link to="/find-blood">
              <Text>Find blood</Text>
            </Link>
          </Button>
          <Button asChild variant="outline">
            <a href="/api/docs/">
              <Text>API documentation</Text> <ArrowUpRight aria-hidden="true" />
            </a>
          </Button>
        </div>
      </section>
      <section
        className="rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8"
        aria-labelledby="service-status"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="service-status" className="text-lg font-semibold">
              <Text>System status</Text>
            </h2>
            <p role="status" className="mt-1 text-sm text-muted-foreground">
              <Text>
                {pending
                  ? "Checking connectivity…"
                  : connected
                    ? "All services connected"
                    : "Some services are unavailable"}
              </Text>
            </p>
          </div>
          <Button
            variant="ghost"
            onClick={() => {
              void health.refetch();
              void readiness.refetch();
            }}
            aria-label={t("Refresh system status")}
            title={t("Refresh system status")}
            className="px-2"
          >
            <RefreshCw aria-hidden="true" />
          </Button>
        </div>
        <dl className="mt-5 divide-y divide-border border-y border-border">
          <div className="flex items-center justify-between gap-3 py-4">
            <dt className="flex items-center gap-2">
              <Activity size={18} aria-hidden="true" /> API
            </dt>
            <dd className="text-sm" data-connected={health.isSuccess}>
              {t(
                health.isPending
                  ? "Checking"
                  : health.isSuccess
                    ? "Online"
                    : "Unavailable",
              )}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3 py-4">
            <dt className="flex items-center gap-2">
              <Database size={18} aria-hidden="true" /> MySQL
            </dt>
            <dd className="text-sm" data-connected={readiness.isSuccess}>
              {t(
                readiness.isPending
                  ? "Checking"
                  : readiness.isSuccess
                    ? "Ready"
                    : "Unavailable",
              )}
            </dd>
          </div>
        </dl>
      </section>
    </main>
  );
}

export function App() {
  const { session, signOut } = useSession();
  const [signOutError, setSignOutError] = useState(false);
  const { language, setLanguage, messages, t } = useLocale();
  return (
    <div className="min-h-dvh">
      <a className="skip-link" href="#main">
        <Text>Skip to content</Text>
      </a>
      <header className="border-b border-border bg-background print:hidden">
        <div className="mx-auto flex min-h-17 max-w-6xl flex-wrap items-center justify-between gap-3 px-6 py-3 sm:px-10">
          <Link
            to="/"
            className="inline-flex items-center gap-2.5 text-lg font-semibold tracking-tight"
          >
            <span className="grid size-9 place-items-center rounded-xl bg-primary text-primary-foreground">
              <Droplet size={20} aria-hidden="true" />
            </span>{" "}
            BBMS
          </Link>
          <nav
            className="flex flex-wrap items-center gap-2"
            aria-label={t("Main navigation")}
          >
            <Button variant="ghost" asChild>
              <Link to="/find-blood">{messages.finder}</Link>
            </Button>
            <Button variant="ghost" asChild>
              <Link to="/camps">{messages.camps}</Link>
            </Button>
            {session ? (
              <>
                <Button variant="ghost" asChild>
                  <Link to="/dashboard">{messages.dashboard}</Link>
                </Button>
                <NotificationLink />
                <Button
                  variant="outline"
                  onClick={() => {
                    setSignOutError(false);
                    void signOut().catch(() => setSignOutError(true));
                  }}
                >
                  {messages.signOut}
                </Button>
              </>
            ) : (
              <>
                <Button variant="ghost" asChild>
                  <Link to="/login">{messages.signIn}</Link>
                </Button>
                <Button asChild>
                  <Link to="/register">{messages.signUp}</Link>
                </Button>
              </>
            )}
            <select
              className="w-auto rounded-lg border border-border bg-background p-2 text-xs"
              aria-label={messages.language}
              value={language}
              onChange={(event) => {
                const { value } = event.target;
                if (value === "en" || value === "hi" || value === "te")
                  setLanguage(value);
              }}
            >
              <option value="en">English</option>
              <option value="hi">हिन्दी</option>
              <option value="te">తెలుగు</option>
            </select>
          </nav>
          {signOutError && (
            <p className="form-error basis-full text-right" role="alert">
              <Text>Sign-out failed. Try again.</Text>
            </p>
          )}
        </div>
      </header>
      <Suspense
        fallback={
          <main
            id="main"
            role="status"
            className="mx-auto max-w-6xl px-6 py-10"
          >
            <Text>Loading…</Text>
          </main>
        }
      >
        <Routes>
          <Route index element={<Home />} />
          <Route path="find-blood" element={<FinderPage />} />
          <Route path="camps" element={<CampsPage />} />
          <Route path="login" element={<LoginPage />} />
          <Route path="register" element={<RegisterPage />} />
          <Route path="forgot-password" element={<RequestLinkPage />} />
          <Route
            path="resend-verification"
            element={<RequestLinkPage verify />}
          />
          <Route path="verify-email" element={<ConfirmEmailPage />} />
          <Route path="reset-password" element={<ResetPasswordPage />} />
          <Route path="terms" element={<PolicyPage />} />
          <Route path="privacy" element={<PolicyPage privacy />} />
          <Route
            path="about"
            element={
              <main id="main" className="mx-auto max-w-3xl px-6 py-10">
                <h1 className="mb-4 text-4xl font-semibold tracking-tight">
                  <Text>About BBMS</Text>
                </h1>
                <p>
                  <Text>
                    BBMS is a demonstration of the workflows that connect
                    donors, blood banks, laboratories, and hospitals. Use
                    synthetic records when testing its features.
                  </Text>
                </p>
              </main>
            }
          />
          <Route
            path="contact"
            element={
              <main id="main" className="mx-auto max-w-3xl px-6 py-10">
                <h1 className="mb-4 text-4xl font-semibold tracking-tight">
                  <Text>Contact a blood bank</Text>
                </h1>
                <p className="mb-4">
                  <Text>
                    The finder lists the verified bank’s contact information and
                    any opening hours it has published.
                  </Text>
                </p>
                <Button asChild>
                  <Link to="/find-blood">
                    <Text>Open blood bank finder</Text>
                  </Link>
                </Button>
              </main>
            }
          />
          <Route element={<RequireSession />}>
            <Route path="dashboard" element={<Dashboard />} />
            <Route path="dashboard/donor" element={<DonorPortal />} />
            <Route
              path="dashboard/donor/certificates/:id"
              element={<CertificatePage />}
            />
            <Route path="enquiries" element={<EnquiriesPage />} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route
              path="dashboard/organizations/apply"
              element={<ApplyOrganization />}
            />
            <Route
              path="dashboard/organizations/:id"
              element={<OrganizationWorkspace />}
            />
            <Route path="settings/password" element={<ChangePasswordPage />} />
            <Route path="settings/profile" element={<ProfilePage />} />
          </Route>
          <Route
            path="*"
            element={
              <main id="main" className="mx-auto max-w-6xl px-6 py-14">
                <h1 className="text-3xl font-semibold">
                  <Text>Page not found</Text>
                </h1>
                <Button asChild className="mt-6">
                  <Link to="/">
                    <Text>Go to homepage</Text>
                  </Link>
                </Button>
              </main>
            }
          />
        </Routes>
      </Suspense>
      <footer className="mx-auto flex max-w-6xl flex-wrap gap-5 px-6 py-8 text-sm text-muted-foreground print:hidden sm:px-10">
        <Link className="form-link" to="/about">
          <Text>About</Text>
        </Link>
        <Link className="form-link" to="/contact">
          <Text>Contact</Text>
        </Link>
        <Link className="form-link" to="/privacy">
          <Text>Privacy</Text>
        </Link>
      </footer>
    </div>
  );
}
