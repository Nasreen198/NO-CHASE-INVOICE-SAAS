import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AuthProvider, useAuth } from "./auth/AuthProvider";
import { AppShell } from "./components/AppShell";
import { ErrorNote, Panel } from "./components/ui";
import { Dashboard } from "./pages/Dashboard";
import { Import } from "./pages/Import";
import { Invoices } from "./pages/Invoices";
import { Payments } from "./pages/Payments";
import { XeroPage } from "./pages/Xero";
import { InvoiceDetail } from "./pages/InvoiceDetail";
import { InvoiceForm } from "./pages/InvoiceForm";
import { Priority } from "./pages/Priority";
import { DraftReview, Drafts } from "./pages/Drafts";
import { Login } from "./pages/Login";
import { Onboarding } from "./pages/Onboarding";
import { SettingsArea } from "./pages/Settings";
import { Replies } from "./pages/Replies";
import { WhatsAppSimulator } from "./pages/WhatsAppSimulator";
import { Promises } from "./pages/Promises";
import { Ops } from "./pages/Ops";
import { ClientDetail, Clients } from "./pages/Clients";

function Gate() {
  const { session, me, loading, error, refreshMe, signOut } = useAuth();
  if (loading) return <Loading />;
  if (!session) return <Login />;
  if (!me) {
    return (
      <main className="grid min-h-full place-items-center p-4">
        <Panel className="max-w-sm">
          {error ? <ErrorNote>{error}</ErrorNote> : <p className="text-muted">Loading your account…</p>}
          {error ? (
            <div className="mt-3 flex gap-4 text-[12.5px]">
              <button className="text-accent2 underline" onClick={() => void refreshMe()}>Try again</button>
              <button className="text-muted underline" onClick={() => void signOut()}>Sign out</button>
            </div>
          ) : null}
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

function Loading() {
  return (
    <main className="grid min-h-full place-items-center">
      <div role="status" className="h-8 w-8 animate-pulse rounded-lg bg-accent" aria-label="Loading" />
    </main>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Gate />
      </AuthProvider>
    </BrowserRouter>
  );
}

/** Redirect to a page's new address, keeping its search filters (e.g. /audit?customer=…). */
function MovedTo({ path }: { path: string }) {
  const { search } = useLocation();
  return <Navigate to={`${path}${search}`} replace />;
}
