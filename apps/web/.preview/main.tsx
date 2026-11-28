import { createRoot } from "react-dom/client";
import { HashRouter, Route, Routes } from "react-router-dom";
import "./preview.css";
import { AppShell } from "../src/components/AppShell";
import { Dashboard } from "../src/pages/Dashboard";
import { Invoices } from "../src/pages/Invoices";
import { InvoiceDetail } from "../src/pages/InvoiceDetail";
import { Priority } from "../src/pages/Priority";
import { DraftReview, Drafts } from "../src/pages/Drafts";
import { Import } from "../src/pages/Import";
import { Settings } from "../src/pages/Settings";
import { Login } from "../src/pages/Login";
import { Onboarding } from "../src/pages/Onboarding";
import { Replies } from "../src/pages/Replies";
import { Audit } from "../src/pages/Audit";
import { Team } from "../src/pages/Team";
import { Ops } from "../src/pages/Ops";
import { ClientDetail, Clients } from "../src/pages/Clients";
// Local design preview with synthetic data. Pages by hash: #/invoices, #/login, ...
createRoot(document.getElementById("root")!).render(
  <HashRouter>
    <Routes>
      <Route path="login" element={<Login />} />
      <Route path="onboarding" element={<Onboarding />} />
      <Route element={<AppShell />}>
        <Route index element={<Dashboard />} />
        <Route path="invoices" element={<Invoices />} />
        <Route path="invoices/:id" element={<InvoiceDetail />} />
        <Route path="priority" element={<Priority />} />
        <Route path="approvals" element={<Drafts />} />
        <Route path="approvals/:id" element={<DraftReview />} />
        <Route path="import" element={<Import kind="invoices" />} />
        <Route path="payments" element={<Import kind="payments" />} />
        <Route path="clients" element={<Clients />} />
        <Route path="clients/:id" element={<ClientDetail />} />
        <Route path="replies" element={<Replies />} />
        <Route path="audit" element={<Audit />} />
        <Route path="team" element={<Team />} />
        <Route path="ops" element={<Ops />} />
        <Route path="settings" element={<Settings />} />
      </Route>
    </Routes>
  </HashRouter>,
);
