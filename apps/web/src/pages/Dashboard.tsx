import { Panel, PanelTitle, Pill } from "../components/ui";
import { useAuth } from "../auth/AuthProvider";

/**
 * Milestone 1 shell of the dashboard (W3 / approved mockup). Cards are in place with honest empty states;
 * they fill with real data from Milestone 2 (import) onwards.
 */
export function Dashboard() {
  const { me } = useAuth();
  const cur = me?.business?.home_currency ?? "USD";
  return (
    <div className="grid gap-2.5 lg:grid-cols-[1fr_1fr_2fr]">
      <Panel className="bg-accent">
        <PanelTitle aside={<span className="text-on-accent">›</span>}><span className="text-on-accent">Needs you today</span></PanelTitle>
        <p className="text-[34px] font-semibold leading-none tracking-tight text-white">0</p>
        <p className="mt-2 text-[11px] text-on-accent">Nothing yet. Import invoices to get started.</p>
      </Panel>
      <Panel>
        <PanelTitle aside="30 days">Paid after reminder</PanelTitle>
        <p className="text-[34px] font-semibold leading-none tracking-tight">–</p>
        <p className="mt-2 text-[11px] text-dim">Shown once reminders have been sent.</p>
      </Panel>
      <Panel>
        <PanelTitle aside="Email + WhatsApp">Reminders this week</PanelTitle>
        <div className="flex gap-2.5">
          {["Sent", "Blocked by re-check", "Replies"].map((label) => (
            <div key={label} className="flex-1 rounded-[10px] bg-card px-3 py-2.5">
              <small className="mb-1 block text-[10px] text-dim">{label}</small>
              <b className="text-xl font-semibold">0</b>
            </div>
          ))}
        </div>
      </Panel>
      <Panel className="lg:col-span-2">
        <PanelTitle aside={`${cur} (home currency) · balance after part-payments`}>Outstanding by age</PanelTitle>
        <p className="text-[34px] font-semibold leading-none tracking-tight">
          {new Intl.NumberFormat(undefined, { style: "currency", currency: cur }).format(0)}
        </p>
        <div className="mt-6 grid h-40 place-items-center rounded-xl border border-dashed border-line text-center text-[12.5px] text-muted">
          <div>
            <p className="font-medium text-ink">No invoices yet</p>
            <p className="mt-1 text-dim">CSV import arrives in Milestone 2.</p>
          </div>
        </div>
      </Panel>
      <Panel className="lg:row-span-2">
        <PanelTitle aside="why each one is first">Priority list</PanelTitle>
        <ul className="flex flex-col gap-2 text-[12.5px] text-muted">
          <li className="flex items-center justify-between"><span>Example status labels</span><span className="flex gap-1.5"><Pill tone="accent">Overdue</Pill><Pill tone="warn">On hold</Pill><Pill tone="ok">Paid</Pill></span></li>
          <li className="text-dim">Clients appear here, ranked with a reason, once invoices are imported.</li>
        </ul>
      </Panel>
    </div>
  );
}
