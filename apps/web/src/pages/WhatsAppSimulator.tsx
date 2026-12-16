import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Smartphone } from "lucide-react";
import { Button, EmptyState, ErrorNote, Field, fieldClass, Panel, PanelTitle, Pill, SkeletonRows } from "../components/ui";
import { WhatsAppReplies } from "../components/WhatsApp";
import { refreshAll } from "../components/Activity";
import { useAuth } from "../auth/AuthProvider";
import { api } from "../lib/api";
import { cn } from "../lib/cn";

/**
 * M13 simulation mode: the client's phone, on screen. The messages and the buttons are the ones a real WhatsApp reminder carries and
 * every press runs the real NoChase logic, but nothing is sent to WhatsApp. For testing and demonstrations.
 */
interface SimMessage { id: string; direction: "to_client" | "from_client"; body: string; options: Array<{ id: string; title: string }>; at: string }
interface SimPhone { contact_id: string; contact_name: string | null; customer_id: string; customer_name: string; phone: string; opted_out: boolean; messages: SimMessage[] }
interface SimState { simulation: boolean; phones: SimPhone[] }

const time = (d: string) => new Date(d).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
const last = (p: SimPhone) => p.messages[p.messages.length - 1]?.at ?? "";

export function WhatsAppSimulator() {
  const { me } = useAuth();
  const canPress = me?.membership?.role === "admin" || me?.membership?.role === "member";
  const [s, setS] = useState<SimState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState("");
  const [words, setWords] = useState("");
  const [busy, setBusy] = useState(false);
  const log = useRef<HTMLOListElement>(null);

  const load = useCallback(async () => {
    try { setS(await api<SimState>("/whatsapp/simulator")); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not load the simulator"); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  // the phone that got the latest message comes first, so a reminder just sent is what you see
  const phones = [...(s?.phones ?? [])].sort((a, b) => last(b).localeCompare(last(a)));
  const phone = phones.find((p) => p.contact_id === picked) ?? phones[0] ?? null;
  const count = phone?.messages.length ?? 0;
  useEffect(() => { if (log.current) log.current.scrollTop = log.current.scrollHeight; }, [count, phone?.contact_id]);

  async function press(body: { option: string } | { text: string }) {
    if (!phone) return;
    setPicked(phone.contact_id);
    setBusy(true); setError(null);
    try {
      await api("/whatsapp/simulator/messages", { method: "POST", body: { contact_id: phone.contact_id, ...body } });
      setWords("");
      refreshAll(); // the replies beside the phone, and the counts in the menu
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Could not do that"); }
    finally { setBusy(false); }
  }
  const write = (e: FormEvent) => { e.preventDefault(); if (words.trim()) void press({ text: words.trim() }); };

  if (!s) return <Panel><PanelTitle>WhatsApp simulator</PanelTitle>{error ? <ErrorNote>{error}</ErrorNote> : <SkeletonRows rows={4} label="Loading the simulator…" />}</Panel>;

  return (
    <div className="flex flex-col gap-2.5">
      <Panel>
        <PanelTitle aside={s.simulation ? <Pill tone="warn">Simulation</Pill> : <Pill>Off</Pill>}>WhatsApp simulator</PanelTitle>
        <p className="max-w-3xl text-[12.5px] text-muted">
          {s.simulation
            ? <><b className="font-semibold text-ink">Nothing here is sent to WhatsApp.</b> The phone shows what the client would see. Press a button or write as the client, and NoChase reacts as it would to a real reply.</>
            : <>Simulation mode is off, so this phone only shows earlier messages. An Admin can switch it on in <Link className="text-accent2 underline" to="/settings/sending">Settings, Sending</Link>.</>}
        </p>
      </Panel>
      {!phone ? (
        <Panel>
          <EmptyState icon={<Smartphone size={22} aria-hidden />} title="No client is on WhatsApp yet">
            Open a client, add a made-up phone number to the contact and record that they agreed to WhatsApp.{" "}
            <Link className="text-accent2 underline" to="/clients">Go to Clients</Link>
          </EmptyState>
        </Panel>
      ) : (
        <div className="grid items-start gap-2.5 lg:grid-cols-[380px_minmax(0,1fr)]">
          <Panel>
            <Field label="Client's phone" htmlFor="sim-phone">
              <select id="sim-phone" className={fieldClass} value={phone.contact_id} onChange={(e) => { setPicked(e.target.value); setError(null); }}>
                {phones.map((p) => <option key={p.contact_id} value={p.contact_id}>{p.customer_name}{p.contact_name ? ` (${p.contact_name})` : ""}</option>)}
              </select>
            </Field>
            <div className="mt-3 overflow-hidden rounded-[26px] border-4 border-ink bg-card">
              <div className="flex items-center justify-between gap-2 bg-side px-4 py-2.5 text-side-ink">
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-semibold">{me?.business?.name ?? "Your business"}</p>
                  <p className="text-[11px] text-side-muted">on {phone.phone}</p>
                </div>
                <span className="rounded-full bg-accent px-2 py-0.5 text-[10.5px] font-semibold text-on-accent">Simulation</span>
              </div>
              <ol ref={log} tabIndex={0} aria-label="Messages on the client's phone" aria-live="polite" className="flex h-[420px] flex-col gap-2 overflow-y-auto p-3">
                {count ? null : <li className="m-auto max-w-[240px] text-center text-[12.5px] text-muted">No messages yet. Approve a WhatsApp reminder for this client and press Send.</li>}
                {phone.messages.map((m, i) => {
                  const mine = m.direction === "from_client";
                  const old = i < count - 1 && m.options.length > 0; // an earlier menu can still be pressed, as on a real phone
                  return (
                    <li key={m.id} className={cn("max-w-[88%]", mine ? "self-end" : "self-start")}>
                      <div className={cn("rounded-2xl px-3 py-2 text-[12.5px]", mine ? "border border-accent bg-card2 text-ink" : "border border-line bg-panel")}>
                        <span className="sr-only">{mine ? "The client: " : "Your business: "}</span>
                        <p className="whitespace-pre-wrap break-words">{m.body}</p>
                        <p className={"num mt-1 text-right text-[10.5px] text-muted"}>{time(m.at)}</p>
                      </div>
                      {m.options.length ? (
                        <div className="mt-1 flex flex-col gap-1" role="group" aria-label="Answers the client can press">
                          {m.options.map((o) => (
                            <button key={o.id} type="button" disabled={busy || !canPress || !s.simulation} onClick={() => void press({ option: o.id })}
                              className={cn("min-h-9 rounded-xl border border-field bg-panel px-3 text-[12.5px] font-semibold hover:bg-card2 disabled:opacity-60", old ? "text-muted" : "text-accent2")}>
                              {o.title}
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ol>
              <form onSubmit={write} className="flex items-center gap-2 border-t border-line bg-panel p-2">
                <input aria-label="Write as the client" placeholder="Write as the client" maxLength={1000} value={words} disabled={!canPress || !s.simulation}
                  onChange={(e) => setWords(e.target.value)} className={cn(fieldClass, "min-w-0 flex-1")} />
                <Button type="submit" variant="accent" disabled={busy || !words.trim() || !canPress || !s.simulation}>Send</Button>
              </form>
            </div>
            {phone.opted_out ? <p className="mt-2 text-[12px] text-warn" role="status">This client is no longer on WhatsApp (they sent STOP, or it was withdrawn). Reminders go by email.</p> : null}
            {!canPress ? <p className="mt-2 text-[12px] text-dim">Viewers can look, but not press.</p> : null}
            {error ? <div className="mt-2"><ErrorNote>{error}</ErrorNote></div> : null}
          </Panel>
          <div className="flex min-w-0 flex-col gap-2.5">
            <WhatsAppReplies showEmpty />
          </div>
        </div>
      )}
    </div>
  );
}
