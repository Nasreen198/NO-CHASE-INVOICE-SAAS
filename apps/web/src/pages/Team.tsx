import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Button, ErrorNote, Field, Input, Panel, PanelTitle } from "../components/ui";
import { ROLE_LABEL } from "../components/AppShell";
import { useAuth } from "../auth/AuthProvider";
import { api, ApiError, type TeamMember } from "../lib/api";

const selectClass = "rounded-lg border border-field bg-card px-3 py-2 text-[13px] text-ink focus:border-accent2 disabled:opacity-60";
type Role = TeamMember["role"];
const ROLES: Role[] = ["admin", "member", "viewer"];
/** A change waiting for "Yes": a new role, or removal. */
type Pending = { userId: string; email: string; self: boolean } & ({ kind: "role"; role: Role } | { kind: "remove" });

/**
 * FR-01 / D18: the team. An Admin adds people who already have a NoChase sign-in (the operator creates sign-ins; the app
 * never does), changes roles and removes people. The last Admin always stays. Every change is confirmed on the page
 * first (a role is never changed just by moving through the list).
 */
export function Team() {
  const { me, refreshMe } = useAuth();
  const isAdmin = me?.membership?.role === "admin";
  const [members, setMembers] = useState<TeamMember[] | null>(null);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("member");
  const [chosen, setChosen] = useState<Record<string, Role>>({});
  const [pending, setPending] = useState<Pending | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api<{ members: TeamMember[] }>("/team").then((r) => { setMembers(r.members); setChosen({}); }).catch((e) => setError(e instanceof Error ? e.message : "Could not load the team"));
  }, []);
  useEffect(load, [load]);

  async function run(fn: () => Promise<unknown>, ok: string): Promise<boolean> {
    setBusy(true); setError(null); setNotice(null);
    try { await fn(); setNotice(ok); load(); return true; } catch (e) { setError(e instanceof ApiError ? e.message : "Something went wrong."); return false; } finally { setBusy(false); }
  }
  async function add(e: FormEvent) {
    e.preventDefault();
    if (await run(() => api("/team", { method: "POST", body: { email, role } }), `${email} added as ${ROLE_LABEL[role]}.`)) setEmail("");
  }
  async function confirm(p: Pending) {
    setPending(null);
    const ok = p.kind === "role"
      ? await run(() => api(`/team/${p.userId}`, { method: "PATCH", body: { role: p.role } }), `${p.email} is now ${ROLE_LABEL[p.role]}.`)
      : await run(() => api(`/team/${p.userId}/remove`, { method: "POST", body: {} }), `${p.email} removed.`);
    // Your own role changed (or you left): reload your account so the pages match your new rights.
    if (ok && p.self) await refreshMe();
  }
  const question = (p: Pending) => p.kind === "role"
    ? (p.self ? `Change your own role to ${ROLE_LABEL[p.role]}? You will lose the Admin rights on this page.` : `Make ${p.email} ${ROLE_LABEL[p.role]}?`)
    : (p.self ? "Remove yourself from this business? You will lose access to it." : `Remove ${p.email} from this business? Their sign-in stays.`);

  return (
    <div className="grid gap-2.5 lg:grid-cols-[2fr_1fr]">
      <Panel>
        <PanelTitle aside={isAdmin ? "Admin" : "Read-only for your role"}>Team</PanelTitle>
        <div aria-live="polite">
          {notice ? <p className="mb-3 rounded-lg bg-ok/10 px-3 py-2 text-[12.5px] text-ok">{notice}</p> : null}
        </div>
        {error ? <div className="mb-3"><ErrorNote>{error}</ErrorNote></div> : null}
        {!members && !error ? <p role="status" className="text-[12.5px] text-muted">Loading…</p> : null}
        {members ? (
          <ul className="divide-y divide-line text-[13px]">
            {members.map((m) => {
              const self = m.user_id === me?.user.id;
              const pick = chosen[m.user_id] ?? m.role;
              return (
                <li key={m.user_id} className="py-2.5">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="min-w-0 flex-1 break-all">{m.email}{self ? <span className="text-dim"> (you)</span> : null}</span>
                    {isAdmin ? (
                      <>
                        <label className="sr-only" htmlFor={`role-${m.user_id}`}>Role for {m.email}</label>
                        <select id={`role-${m.user_id}`} className={selectClass} value={pick} onChange={(e) => setChosen({ ...chosen, [m.user_id]: e.target.value as Role })}>
                          {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                        </select>
                        {pick !== m.role ? (
                          <Button variant="primary" className="px-2.5 py-1.5 text-xs" disabled={busy} onClick={() => setPending({ kind: "role", role: pick, userId: m.user_id, email: m.email, self })}>Save role</Button>
                        ) : null}
                        <Button variant="ghost" className="px-2.5 py-1.5 text-xs" disabled={busy} onClick={() => setPending({ kind: "remove", userId: m.user_id, email: m.email, self })}>Remove</Button>
                      </>
                    ) : <span className="text-[12px] text-muted">{ROLE_LABEL[m.role]}</span>}
                  </div>
                  {pending?.userId === m.user_id ? (
                    <div role="group" aria-label={pending.kind === "role" ? `Confirm the new role for ${m.email}` : `Confirm removing ${m.email}`}
                      className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-card px-3 py-2 text-[12.5px]">
                      <span>{question(pending)}</span>
                      <Button autoFocus variant="accent" className="px-3 py-1.5 text-xs" disabled={busy} onClick={() => void confirm(pending)}>Yes</Button>
                      <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => setPending(null)}>No</Button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : null}
      </Panel>
      <Panel>
        <PanelTitle>Add a person</PanelTitle>
        {isAdmin ? (
          <form onSubmit={(e) => void add(e)} className="grid gap-3">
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
