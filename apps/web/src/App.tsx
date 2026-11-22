import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./auth/AuthProvider";
import { AppShell } from "./components/AppShell";
import { ErrorNote, Panel } from "./components/ui";
import { Dashboard } from "./pages/Dashboard";
import { Login } from "./pages/Login";
import { Onboarding } from "./pages/Onboarding";
import { Settings } from "./pages/Settings";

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
  if (!me.membership) return <Onboarding />;
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Dashboard />} />
        <Route path="settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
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
