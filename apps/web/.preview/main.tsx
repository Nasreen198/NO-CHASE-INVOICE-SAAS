import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import "./preview.css";
import { AppShell } from "../src/components/AppShell";
import { Dashboard } from "../src/pages/Dashboard";
createRoot(document.getElementById("root")!).render(
  <MemoryRouter><Routes><Route element={<AppShell />}><Route index element={<Dashboard />} /></Route></Routes></MemoryRouter>,
);
