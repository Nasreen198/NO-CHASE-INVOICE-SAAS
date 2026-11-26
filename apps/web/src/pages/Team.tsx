import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Button, ErrorNote, Field, Input, Panel, PanelTitle } from "../components/ui";
import { ROLE_LABEL } from "../components/AppShell";
import { useAuth } from "../auth/AuthProvider";
import { api, ApiError, type TeamMember } from "../lib/api";

const selectClass = "rounded-lg border border-field bg-card px-3 py-2 text-[13px] text-ink focus:border-accent2 disabled:opacity-60";
type Role = TeamMember["role"];
const ROLES: Role[] = ["admin", "member", "viewer"];

/**
 * FR-01 / D18: the team. An Admin adds people who already have a NoChase sign-in (the operator creates sign-ins; the app
 * never does), changes roles and removes people. The last Admin always stays.
 */
export function Team() {
  const { me } = useAuth();
  const isAdmin = me?.membership?.role === "admin";
  const [members, setMembers] = useState<TeamMember[] | null>(null);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("member");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);

  const load = useCallback(() => {
    api<{ members: TeamMember[] }>("/team").then((r) => setMembers(r.members)).catch((e) => setError(e instanceof Error ? e.message : "Could not load the team"));
  }, []);
  useEffect(load, [load]);

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true); setError(null); setNotice(null);
    try { await fn(); setNotice(ok); load(); } catch (e) { setError(e instanceof ApiError ? e.message : "Something went wrong."); } finally { setBusy(false); }
  }
  function add(e: FormEvent) {
    e.preventDefault();
    void run(() => api("/team", { method: "POST", body: { email, role } }), `${email} added as ${ROLE_LABEL[role]}.`).then(() => setEmail(""));
  }

  return (
    <div className="grid gap-2.5 lg:grid-cols-[2fr_1fr]">
      <Panel>
        <PanelTitle aside={isAdmin ? "Admin" : "Read-only for your role"}>Team</PanelTitle>
        {notice ? <p role="status" className="mb-3 rounded-lg bg-ok/10 px-3 py-2 text-[12.5px] text-ok">{notice}</p> : null}
        {error ? <div className="mb-3"><ErrorNote>{error}</ErrorNote></div> : null}
        {!members && !error ? <p role="status" className="text-[12.5px] text-muted">Loading…</p> : null}
        {members ? (
          <ul className="divide-y divide-line text-[13px]">
            {members.map((m) => (
              <li key={m.user_id} className="flex flex-wrap items-center gap-3 py-2.5">
                <span className="min-w-0 flex-1 truncate">{m.email}{m.user_id === me?.user.id ? <span className="text-dim"> (you)</span> : null}</span>
                {isAdmin ? (
                  <>
                    <label className="sr-only" htmlFor={`role-${m.user_id}`}>Role for {m.email}</label>
                    <select id={`role-${m.user_id}`} className={selectClass} disabled={busy} value={m.role}
                      onChange={(e) => void run(() => api(`/team/${m.user_id}`, { method: "PATCH", body: { role: e.target.value } }), `${m.email} is now ${ROLE_LABEL[e.target.value as Role]}.`)}>
                      {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                    </select>
                    {removing === m.user_id ? (
                      <span role="group" aria-label="Confirm" className="flex items-center gap-2 text-[12px]">
                        Remove from this business?
                        <Button variant="accent" className="px-2.5 py-1 text-xs" disabled={busy} onClick={() => { setRemoving(null); void run(() => api(`/team/${m.user_id}/remove`, { method: "POST", body: {} }), `${m.email} removed.`); }}>Yes</Button>
                        <Button variant="ghost" className="px-2.5 py-1 text-xs" onClick={() => setRemoving(null)}>No</Button>
                      </span>
                    ) : (
                      <Button variant="ghost" className="px-2.5 py-1.5 text-xs" disabled={busy} onClick={() => setRemoving(m.user_id)}>Remove</Button>
                    )}
                  </>
                ) : <span className="text-[12px] text-muted">{ROLE_LABEL[m.role]}</span>}
              </li>
            ))}
          </ul>
        ) : null}
      </Panel>
      <Panel>
        <PanelTitle>Add a person</PanelTitle>
        {isAdmin ? (
          <form onSubmit={add} className="grid gap-3">
            <Field label="Their sign-in email" htmlFor="tm-email" hint="They need a NoChase sign-in first. Ask the NoChase operator to create it.">
              <Input id="tm-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label="Role" htmlFor="tm-role">
              <select id="tm-role" className={selectClass} value={role} onChange={(e) => setRole(e.target.value as Role)}>
                {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
              </select>
            </Field>
            <div><Button type="submit" disabled={busy}>{busy ? "Adding…" : "Add to the team"}</Button></div>
          </form>
        ) : <p className="text-[12.5px] text-muted">Only Admins can add or remove people.</p>}
        <dl className="mt-4 grid gap-1.5 text-[12px] text-muted">
          <div><dt className="inline font-semibold text-ink">Admin:</dt> <dd className="inline">everything, including settings, sending and the team.</dd></div>
          <div><dt className="inline font-semibold text-ink">Accounts team:</dt> <dd className="inline">imports, replies, drafts and approvals (unless only Admins approve).</dd></div>
          <div><dt className="inline font-semibold text-ink">Viewer:</dt> <dd className="inline">reads everything, changes nothing.</dd></div>
        </dl>
      </Panel>
    </div>
  );
}
