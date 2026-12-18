import { lazy, Suspense, useEffect } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AuthProvider, useAuth } from "./auth/AuthProvider";
import { AppShell } from "./components/AppShell";
import { ErrorNote, PageSkeleton, Panel, ShellSkeleton } from "./components/ui";
import { Login } from "./pages/Login";
import { Signup } from "./pages/Signup";
import { ForgotPassword } from "./pages/ForgotPassword";
import { ResetPassword } from "./pages/ResetPassword";

/** Each page is its own file, so the first visit downloads only the page being opened. */
const pages = {
  Import: () => import("./pages/Import"),
  Invoices: () => import("./pages/Invoices"),
  Payments: () => import("./pages/Payments"),
  Xero: () => import("./pages/Xero"),
  InvoiceDetail: () => import("./pages/InvoiceDetail"),
  InvoiceForm: () => import("./pages/InvoiceForm"),
  Priority: () => import("./pages/Priority"),
  Drafts: () => import("./pages/Drafts"),
  Onboarding: () => import("./pages/Onboarding"),
  Settings: () => import("./pages/Settings"),
  Replies: () => import("./pages/Replies"),
  WhatsAppSimulator: () => import("./pages/WhatsAppSimulator"),
  Promises: () => import("./pages/Promises"),
  Ops: () => import("./pages/Ops"),
  Clients: () => import("./pages/Clients"),
  Dashboard: () => import("./pages/Dashboard"),
};
const Import = lazy(() => pages.Import().then((m) => ({ default: m.Import })));
const Invoices = lazy(() => pages.Invoices().then((m) => ({ default: m.Invoices })));
const Payments = lazy(() => pages.Payments().then((m) => ({ default: m.Payments })));
const XeroPage = lazy(() => pages.Xero().then((m) => ({ default: m.XeroPage })));
const InvoiceDetail = lazy(() => pages.InvoiceDetail().then((m) => ({ default: m.InvoiceDetail })));
const InvoiceForm = lazy(() => pages.InvoiceForm().then((m) => ({ default: m.InvoiceForm })));
const Priority = lazy(() => pages.Priority().then((m) => ({ default: m.Priority })));
const DraftReview = lazy(() => pages.Drafts().then((m) => ({ default: m.DraftReview })));
const Drafts = lazy(() => pages.Drafts().then((m) => ({ default: m.Drafts })));
const Onboarding = lazy(() => pages.Onboarding().then((m) => ({ default: m.Onboarding })));
const SettingsArea = lazy(() => pages.Settings().then((m) => ({ default: m.SettingsArea })));
const Replies = lazy(() => pages.Replies().then((m) => ({ default: m.Replies })));
const WhatsAppSimulator = lazy(() => pages.WhatsAppSimulator().then((m) => ({ default: m.WhatsAppSimulator })));
const Promises = lazy(() => pages.Promises().then((m) => ({ default: m.Promises })));
const Ops = lazy(() => pages.Ops().then((m) => ({ default: m.Ops })));
const ClientDetail = lazy(() => pages.Clients().then((m) => ({ default: m.ClientDetail })));
const Clients = lazy(() => pages.Clients().then((m) => ({ default: m.Clients })));
const Dashboard = lazy(() => pages.Dashboard().then((m) => ({ default: m.Dashboard })));

// The dashboard's file is asked for at once, not after the sign-in check.
if (typeof window !== "undefined" && window.location.pathname === "/") void pages.Dashboard().catch(() => undefined);

/** Once the first page is up, the other pages are fetched quietly, so moving between them doesn't wait. */
function usePreloadPages(on: boolean) {
  useEffect(() => {
    if (!on) return;
    const t = setTimeout(() => { for (const load of Object.values(pages)) void load().catch(() => undefined); }, 2500);
    return () => clearTimeout(t);
  }, [on]);
}

function Gate() {
  const { session, me, loading, error, passwordRecovery, refreshMe, signOut } = useAuth();
  const location = useLocation();
  usePreloadPages(Boolean(me?.membership));
  // Password reset URLs must remain public so an expired link can show recovery guidance,
  // while a valid recovery session is checked by ResetPassword before allowing an update.
  if (location.pathname === "/reset-password") return loading ? <ShellSkeleton /> : <ResetPassword />;
  if (passwordRecovery) return <Navigate to="/reset-password" replace />;
  if (location.pathname === "/forgot-password") return <ForgotPassword />;
  if (loading || (session && !me && !error)) return <ShellSkeleton />;
  if (!session) return (
    <Routes>
      <Route path="signup" element={<Signup />} />
      <Route path="*" element={<Login />} />
    </Routes>
  );
  if (!me) {
    return (
      <main className="grid min-h-full place-items-center p-4">
        <Panel className="max-w-sm">
          <ErrorNote>{error}</ErrorNote>
          <div className="mt-3 flex gap-4 text-[12.5px]">
            <button className="text-accent2 underline" onClick={() => void refreshMe()}>Try again</button>
            <button className="text-muted underline" onClick={() => void signOut()}>Sign out</button>
          </div>
        </Panel>
      </main>
    );
  }
  // NoChase staff who belong to no business still reach the health screen (they never need a business of their own).
  if (!me.membership && me.user.is_staff) {
    return (
      <Routes>
        <Route path="ops" element={<main className="p-2.5"><Ops /></main>} />
        <Route path="*" element={<Navigate to="/ops" replace />} />
      </Routes>
    );
  }
  if (!me.membership) return <Onboarding />;
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Dashboard />} />
        <Route path="invoices" element={<Invoices />} />
        {/* M9: new invoice and draft editing (Viewers are sent back by the API's 403 and see the form's error) */}
        <Route path="invoices/new" element={<InvoiceForm />} />
        <Route path="invoices/:id/edit" element={<InvoiceForm />} />
        <Route path="invoices/:id" element={<InvoiceDetail />} />
        <Route path="priority" element={<Priority />} />
        <Route path="approvals" element={<Drafts />} />
        <Route path="approvals/:id" element={<DraftReview />} />
        <Route path="import" element={<ImportFor role={me.membership.role} kind="invoices" />} />
        {/* 2026-12-08: the payments list (every role); importing moved under it */}
        <Route path="payments" element={<Payments />} />
        {/* 2026-12-08: the accounting tool's own page (every role sees it; actions follow the role) */}
        <Route path="integrations/xero" element={<XeroPage />} />
        <Route path="integrations" element={<Navigate to="/integrations/xero" replace />} />
        <Route path="payments/import" element={<ImportFor role={me.membership.role} kind="payments" />} />
        <Route path="clients" element={<Clients />} />
        <Route path="clients/:id" element={<ClientDetail />} />
        <Route path="replies" element={<Replies />} />
        <Route path="promises" element={<Promises />} />
        {/* M13: the on-screen phone (simulation mode); reached from Replies, a WhatsApp reminder and Settings */}
        <Route path="whatsapp-simulator" element={<WhatsAppSimulator />} />
        {/* Team, the Activity log (was Audit log) and NoChase health moved into Settings (D59); old links still work, filters kept. */}
        <Route path="audit" element={<MovedTo path="/settings/activity" />} />
        <Route path="team" element={<MovedTo path="/settings/team" />} />
        {me.user.is_staff ? <Route path="ops" element={<MovedTo path="/settings/health" />} /> : null}
        <Route path="settings" element={<Navigate to="/settings/business" replace />} />
        <Route path="settings/:section" element={<SettingsArea />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

/** Viewers can read invoices but not import (FR-01 AC2); they go to the invoice list instead. */
function ImportFor({ role, kind }: { role: string; kind: "invoices" | "payments" }) {
  return role === "viewer" ? <Navigate to="/invoices" replace /> : <Import key={kind} kind={kind} />;
}

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Suspense fallback={<PageSkeleton />}><Gate /></Suspense>
      </AuthProvider>
    </BrowserRouter>
  );
}

/** Redirect to a page's new address, keeping its search filters (e.g. /audit?customer=…). */
function MovedTo({ path }: { path: string }) {
  const { search } = useLocation();
  return <Navigate to={`${path}${search}`} replace />;
}
