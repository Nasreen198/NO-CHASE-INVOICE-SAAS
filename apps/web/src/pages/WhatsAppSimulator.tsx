import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { CheckCheck, List, SendHorizontal, Smartphone, X } from "lucide-react";
import { EmptyState, ErrorNote, Field, fieldClass, Panel, PanelTitle, Pill, SkeletonRows } from "../components/ui";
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
/** The message a client's tap answered: the nearest earlier message from the business that offered that answer. As on WhatsApp, it is quoted above the tap. */
function answered(msgs: SimMessage[], i: number): SimMessage | null {
  const m = msgs[i];
  if (m?.direction !== "from_client") return null;
  for (let j = i - 1; j >= 0; j--) {
    const e = msgs[j];
    if (e?.direction === "to_client" && e.options.some((o) => o.title === m?.body)) return e;
  }
  return null;
}

export function WhatsAppSimulator() {
  const { me } = useAuth();
  const canPress = me?.membership?.role === "admin" || me?.membership?.role === "member";
  const [s, setS] = useState<SimState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState("");
  const [words, setWords] = useState("");
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState<SimMessage | null>(null); // the message whose "Reply options" list is open
  const [choice, setChoice] = useState("");
  const [sent, setSent] = useState<string | null>(null); // what the client just sent, shown at once while NoChase answers
  const [typing, setTyping] = useState(false); // "typing…" before the business's next message appears, as on a phone
  const log = useRef<HTMLOListElement>(null);
  const [shown, setShown] = useState(0); // the chat plays in order: how many messages of this phone are on screen so far
  const calm = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  const load = useCallback(async () => {
    try { setS(await api<SimState>("/whatsapp/simulator")); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not load the simulator"); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  // live: a reminder sent from another page (or another tab) arrives on the phone without a reload
  useEffect(() => {
    if (!s?.simulation) return;
    const t = setInterval(() => { if (document.visibilityState === "visible" && !busy) void load(); }, 4000);
    return () => clearInterval(t);
  }, [s?.simulation, busy, load]);

  // the phone that got the latest message comes first, so a reminder just sent is what you see
  const phones = [...(s?.phones ?? [])].sort((a, b) => last(b).localeCompare(last(a)));
  const phone = phones.find((p) => p.contact_id === picked) ?? phones[0] ?? null;
  const count = phone?.messages.length ?? 0;
  const msgs = phone?.messages.slice(0, shown) ?? [];
  // play the chat: the business "types" before each of its messages (the reminder first), the client's answers follow
  useEffect(() => { setShown(calm ? count : 0); }, [phone?.contact_id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (shown >= count) { setTyping(false); return; }
    const next = phone?.messages[shown];
    const business = next?.direction === "to_client";
    if (business) setTyping(true);
    const t = setTimeout(() => { setTyping(false); setShown((n) => n + 1); }, calm ? 0 : business ? 700 : 400);
    return () => clearTimeout(t);
  }, [shown, count, phone, calm]);
  useEffect(() => { if (log.current) log.current.scrollTop = log.current.scrollHeight; }, [shown, phone?.contact_id, sent, typing]);

  async function press(body: { option: string } | { text: string }) {
    if (!phone) return;
    setPicked(phone.contact_id);
    setBusy(true); setError(null);
    const shown = "text" in body ? body.text : menu?.options.find((o) => o.id === body.option)?.title ?? "";
    setMenu(null); setChoice(""); setWords(""); setSent(shown);
    try {
      const before = phone.messages.length;
      await api("/whatsapp/simulator/messages", { method: "POST", body: { contact_id: phone.contact_id, ...body } });
      refreshAll(); // the replies beside the phone, and the counts in the menu
      await load();
      setShown(before + 1); // the client's message stays on screen; NoChase's answer then "types" in
    } catch (e) { setError(e instanceof Error ? e.message : "Could not do that"); }
    finally { setSent(null); setBusy(false); }
  }
  const write = (e: FormEvent) => { e.preventDefault(); if (words.trim()) void press({ text: words.trim() }); };

  if (!s) return <Panel><PanelTitle>WhatsApp simulator</PanelTitle>{error ? <ErrorNote>{error}</ErrorNote> : <SkeletonRows rows={4} label="Loading the simulator…" />}</Panel>;

  return (
    <div className="flex flex-col gap-2.5">
      <Panel>
        <PanelTitle aside={s.simulation ? <Pill tone="warn">Simulation</Pill> : <Pill>Off</Pill>}>WhatsApp simulator</PanelTitle>
        <p className="max-w-3xl text-[12.5px] text-muted">
          {s.simulation
            ? <><b className="font-semibold text-ink">Nothing here is sent to WhatsApp.</b> The phone shows what the client would see. Open <b className="font-semibold text-ink">Reply options</b> or write as the client, and NoChase reacts as it would to a real reply. Each answer lands in Replies, beside the phone.</>
            : <>Simulation mode is off, so this phone only shows earlier messages. An Admin can switch it on in <Link className="text-accent2 underline" to="/settings/sending">Settings, Sending</Link>.</>}
        </p>
      </Panel>
      {!phone ? (
        <Panel>
          <EmptyState icon={<Smartphone size={22} aria-hidden />} title="No client is on WhatsApp yet">
            To see a reminder arrive here: open a client, press <b>Add phone number</b> (a made-up number), then <b>Record WhatsApp opt-in</b> and
            set <b>Reminders go by WhatsApp</b>. Then prepare, approve and send their reminder from Follow-up.{" "}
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
            {count ? (
              <button type="button" onClick={() => setShown(0)} disabled={shown < count} className="mt-2 text-[12.5px] font-semibold text-accent2 underline disabled:no-underline disabled:opacity-60">
                {shown < count ? "Playing the chat…" : "Replay the chat"}
              </button>
            ) : null}
            <div className="relative mt-3 overflow-hidden rounded-[26px] border-4 border-ink bg-[#efeae2]">
              <div className="flex items-center gap-2.5 bg-[#008069] px-3 py-2.5 text-white">
                <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/25 text-[15px] font-semibold">{(me?.business?.name ?? "B").slice(0, 1).toUpperCase()}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px] font-semibold">{me?.business?.name ?? "Your business"}</p>
                  <p className="truncate text-[11px] text-white/90" aria-live="polite">{typing ? "typing…" : `Business account · to ${phone.phone}`}</p>
                </div>
                <span className="rounded-full bg-accent px-2 py-0.5 text-[10.5px] font-semibold text-on-accent">Simulation</span>
              </div>
              <ol ref={log} tabIndex={0} aria-label="Messages on the client's phone" aria-live="polite" className="flex h-[440px] flex-col gap-1.5 overflow-y-auto px-2.5 py-3">
                {count || sent ? null : (
                  <li className="m-auto max-w-[270px] rounded-lg bg-white px-3 py-2.5 text-[12.5px] text-[#3b4a54]">
                    <p className="mb-1 font-semibold text-[#111b21]">No reminder yet</p>
                    <ol className="list-decimal space-y-0.5 pl-4">
                      <li>Open <Link className="text-[#00664f] underline" to="/priority">Follow-up</Link> and press <b>Prepare reminder</b> for {phone.customer_name}.</li>
                      <li>Press <b>Approve this text</b>, then <b>Send now</b>.</li>
                      <li>Come back: the reminder arrives here, with <b>Reply options</b>.</li>
                    </ol>
                  </li>
                )}
                {msgs.map((m, i) => {
                  const mine = m.direction === "from_client";
                  const quote = answered(msgs, i);
                  return (
                    <li key={m.id} className={cn("nc-msg max-w-[85%]", mine ? "self-end" : "self-start")}>
                      <div className={cn("rounded-lg px-2 pb-1 pt-1.5 text-[12.5px] text-[#111b21] shadow-[0_1px_0.5px_rgba(11,20,26,.13)]", mine ? "bg-[#d9fdd3]" : "bg-white")}>
                        <span className="sr-only">{mine ? "The client: " : "Your business: "}</span>
                        {quote ? (
                          <div className="mb-1 rounded-md border-l-4 border-[#06cf9c] bg-[#cfe9c9] px-2 py-1">
                            <span className="sr-only">In reply to: </span>
                            <p className="text-[11.5px] font-semibold text-[#00664f]">{me?.business?.name ?? "Your business"}</p>
                            <p className="line-clamp-2 text-[11.5px] text-[#3b4a54]">{quote.body}</p>
                          </div>
                        ) : null}
                        <p className="whitespace-pre-wrap break-words px-0.5">{m.body}</p>
                        <p className="num mt-0.5 flex items-center justify-end gap-1 text-[10.5px] text-[#54656f]">
                          {time(m.at)}{mine ? <CheckCheck size={14} className="text-[#027eb5]" aria-label="Read" /> : null}
                        </p>
                        {m.options.length ? (
                          <button type="button" disabled={busy || !canPress || !s.simulation} onClick={() => { setMenu(m); setChoice(""); }}
                            className="mt-1 flex w-full items-center justify-center gap-1.5 border-t border-[#e9edef] pb-0.5 pt-1.5 text-[12.5px] font-semibold text-[#008069] disabled:opacity-60">
                            <List size={15} aria-hidden /> Reply options
                          </button>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
                {sent ? (
                  <li className="nc-msg max-w-[85%] self-end">
                    <div className="rounded-lg bg-[#d9fdd3] px-2.5 pb-1 pt-1.5 text-[12.5px] text-[#111b21] shadow-[0_1px_0.5px_rgba(11,20,26,.13)]">
                      <span className="sr-only">The client: </span><p className="whitespace-pre-wrap break-words">{sent}</p>
                      <p className="mt-0.5 text-right text-[10.5px] text-[#54656f]">sending…</p>
                    </div>
                  </li>
                ) : null}
                {typing ? (
                  <li className="nc-msg self-start" aria-label={`${me?.business?.name ?? "The business"} is typing`}>
                    <div className="flex gap-1 rounded-lg bg-white px-3 py-3 shadow-[0_1px_0.5px_rgba(11,20,26,.13)]">
                      {[0, 1, 2].map((d) => <span key={d} aria-hidden className="nc-dot h-2 w-2 rounded-full bg-[#8696a0]" style={{ animationDelay: `${d * 0.18}s` }} />)}
                    </div>
                  </li>
                ) : null}
              </ol>
              <form onSubmit={write} className="flex items-center gap-2 bg-[#f0f2f5] p-2">
                <input aria-label="Write as the client" placeholder="Type a message" maxLength={1000} value={words} disabled={!canPress || !s.simulation}
                  onChange={(e) => setWords(e.target.value)} className="min-h-10 min-w-0 flex-1 rounded-full border-0 bg-white px-4 text-[13px] text-[#111b21] placeholder:text-[#54656f] focus:outline-none focus:ring-2 focus:ring-[#00a884]" />
                <button type="submit" aria-label="Send" disabled={busy || !words.trim() || !canPress || !s.simulation}
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#008069] text-white disabled:opacity-50"><SendHorizontal size={18} aria-hidden /></button>
              </form>
              {menu ? (
                <div className="absolute inset-0 flex flex-col justify-end bg-black/40">
                  <form role="dialog" aria-label="Reply options" onSubmit={(e) => { e.preventDefault(); if (choice) void press({ option: choice }); }} className="rounded-t-2xl bg-white pb-3 text-[#111b21]">
                    <div className="flex items-center gap-3 px-4 py-3">
                      <button type="button" aria-label="Close" onClick={() => setMenu(null)} className="grid h-8 w-8 place-items-center rounded-full hover:bg-[#f0f2f5]"><X size={18} aria-hidden /></button>
                      <p className="text-[14px] font-semibold">Reply options</p>
                    </div>
                    <div role="radiogroup" aria-label="Answers the client can press" className="flex flex-col">
                      {menu.options.map((o) => (
                        <label key={o.id} className="flex min-h-12 cursor-pointer items-center justify-between gap-3 px-5 text-[13.5px] hover:bg-[#f5f6f6]">
                          {o.title}
                          <input type="radio" name="sim-option" value={o.id} checked={choice === o.id} onChange={() => setChoice(o.id)} className="h-5 w-5 accent-[#008069]" />
                        </label>
                      ))}
                    </div>
                    <div className="flex justify-end px-4 pt-2">
                      <button type="submit" disabled={busy || !choice} className="min-h-10 rounded-full bg-[#008069] px-5 text-[13px] font-semibold text-white disabled:opacity-50">{busy ? "Sending…" : "Send reply"}</button>
                    </div>
                  </form>
                </div>
              ) : null}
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
