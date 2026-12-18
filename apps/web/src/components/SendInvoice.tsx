import { useEffect, useRef, useState } from "react";
import { FileText, Mail, MessageCircle, Upload } from "lucide-react";
import { Button, ErrorNote, Panel, PanelTitle, Pill, SkeletonRows } from "./ui";
import { api, ApiError, apiFile, type InvoiceDetail } from "../lib/api";
import { cn } from "../lib/cn";

type Channel = "email" | "whatsapp";
interface Preview {
  channel: Channel; to: string | null; subject: string | null; body: string; attachment: string | null; pdf_kind?: "original" | "generated" | null;
  content_hash: string; simulated: boolean;
  can_send: boolean; problem: { code: string; message: string } | null;
  sent_before: Array<{ id: string; at: string; channel: Channel; result: string; recipient: string }>;
}
const RESULT: Record<string, [string, "ok" | "warn" | "neutral"]> = {
  sent: ["Sent", "ok"], failed: ["Not sent", "warn"], unknown: ["Not sure it arrived", "warn"], pending: ["Sending…", "neutral"],
};
const when = (at: string) => new Date(at.replace(" ", "T").replace(/\+00$/, "Z")).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const isAcceptedPdfFile = (file: File) => {
  const mime = file.type.toLowerCase();
  return mime === "application/pdf" || mime === "application/x-pdf" || (mime === "" && file.name.toLowerCase().endsWith(".pdf"));
};

export function hasCompleteImportedPdfDetails(
  d: Pick<InvoiceDetail, "invoice_number" | "customer_name" | "currency" | "total_minor" | "subtotal_minor" | "tax_minor" | "lines">,
): boolean {
  const lines = d.lines ?? [];
  if (!d.invoice_number.trim() || !d.customer_name.trim() || !d.currency.trim() || !lines.length) return false;
  if (d.subtotal_minor == null || d.tax_minor == null) return false;
  try {
    const total = BigInt(d.total_minor);
    const subtotal = BigInt(d.subtotal_minor);
    const tax = BigInt(d.tax_minor);
    if (total < 0n) return false;
    return lines.reduce((sum, line) => sum + BigInt(line.line_total_minor), 0n) === subtotal && subtotal + tax === total;
  } catch {
    return false;
  }
}

/**
 * M15 (D89): send this invoice to the client from NoChase. The preview shows exactly what goes and to whom; pressing Send
 * is the approval of THAT content. Every safety gate is checked again on the server.
 */
export function SendInvoice({
  invoiceId,
  onSent,
  canUploadOriginalPdf = false,
  originalPdfName = null,
  hasCompleteDetails = false,
  onPreviewPdf,
}: {
  invoiceId: string;
  onSent: () => void;
  canUploadOriginalPdf?: boolean;
  originalPdfName?: string | null;
  hasCompleteDetails?: boolean;
  onPreviewPdf?: () => void;
}) {
  const [channel, setChannel] = useState<Channel | null>(null);
  const [p, setP] = useState<Preview | null>(null);
  const [again, setAgain] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ ok: boolean; text: string } | null>(null);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [confirmedPdfMatch, setConfirmedPdfMatch] = useState(false);
  const uploadRef = useRef<HTMLInputElement>(null);

  async function load(c: Channel) {
    setP(null); setError(null); setAgain(false);
    try { setP(await api<Preview>(`/invoices/${invoiceId}/send-preview?channel=${c}`)); }
    catch (e) { setError(e instanceof ApiError ? e.message : "Could not prepare the preview."); }
  }
  useEffect(() => { if (channel) void load(channel); }, [channel, invoiceId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function viewPdf() {
    const w = window.open("", "_blank");
    if (w) { w.opener = null; w.document.title = "Preparing the PDF…"; w.document.body.textContent = "Preparing the PDF…"; }
    try {
      const blob = await apiFile(`/invoices/${invoiceId}/pdf`);
      const url = URL.createObjectURL(blob);
      if (w) w.location.href = url; else window.open(url, "_blank");
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) { w?.close(); setError(e instanceof ApiError ? e.message : "Could not open the PDF."); }
  }

  async function uploadPdf(file?: File) {
    if (!file) return;
    setError(null);
    if (!confirmedPdfMatch) {
      setError("Confirm that this PDF matches the invoice number, client, and total.");
      if (uploadRef.current) uploadRef.current.value = "";
      return;
    }
    if (!isAcceptedPdfFile(file) || file.size > 5 * 1024 * 1024) {
      setError("Choose an unencrypted PDF under 5 MB.");
      if (uploadRef.current) uploadRef.current.value = "";
      return;
    }
    setUploadBusy(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader(); reader.onerror = () => reject(new Error("Could not read the PDF."));
        reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Could not read the PDF."));
        reader.readAsDataURL(file);
      });
      await api(`/invoices/${invoiceId}/original-pdf`, { method: "PUT", body: { pdf_base64: dataUrl.split(",")[1], file_name: file.name, confirmed_invoice_match: true } });
      if (channel) await load(channel);
      onSent();
      setDone({ ok: true, text: "Original invoice PDF attached. Review the preview before sending." });
    } catch (e) { setError(e instanceof ApiError ? e.message : "Could not attach the PDF."); }
    finally { setUploadBusy(false); if (uploadRef.current) uploadRef.current.value = ""; }
  }

  async function send() {
    if (!p || !channel) return;
    setBusy(true); setError(null);
    try {
      const r = await api<{ status: string; message: string }>(`/invoices/${invoiceId}/send`, { method: "POST", body: { channel, content_hash: p.content_hash, send_again: again, last_send_id: again ? sentBefore[0]?.id : undefined } });
      setDone({ ok: r.status === "sent", text: r.message });
      setChannel(null); setP(null);
      onSent();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not send.");
      if (e instanceof ApiError && ["content_changed", "already_sent"].includes(e.code)) void load(channel);
    } finally { setBusy(false); }
  }

  const sentBefore = p?.sent_before.filter((s) => s.channel === channel && (s.result === "sent" || s.result === "unknown")) ?? [];
  const pdfReady = !canUploadOriginalPdf || Boolean(originalPdfName) || hasCompleteDetails;
  return (
    <Panel>
      <PanelTitle aside="With the PDF">Send to the client</PanelTitle>
      {canUploadOriginalPdf ? (
        <div role="status" className={cn("mb-3 flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 text-[12.5px]", pdfReady ? "bg-card text-ink" : "bg-warn/10 text-warn")}>
          {originalPdfName ? (
            <>
              <Pill tone="ok">Original PDF attached</Pill>
              <span>Using <b className="font-semibold">{originalPdfName}</b> for PDF preview and sending.</span>
            </>
          ) : hasCompleteDetails ? (
            <>
              <Pill tone="ok">PDF ready</Pill>
              <span>Complete invoice line details are available for PDF generation. You can also attach the original PDF below if preferred.</span>
            </>
          ) : (
            <>
              <Pill tone="warn">PDF required</Pill>
              <span>Sending is unavailable: this imported invoice has neither complete invoice line details for PDF generation nor an attached original PDF. Attach the original PDF below before sending.</span>
            </>
          )}
        </div>
      ) : null}
      <div aria-live="polite">
        {done ? <p className={cn("mb-3 rounded-lg px-3 py-2 text-[12.5px]", done.ok ? "bg-ok/10 text-ok" : "bg-warn/10 text-warn")}>{done.text}</p> : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant={channel === "email" ? "accent" : "ghost"} className="px-3 py-1.5 text-xs" aria-pressed={channel === "email"} onClick={() => { setDone(null); setChannel("email"); }}>
          <Mail size={14} aria-hidden /> By email
        </Button>
        <Button variant={channel === "whatsapp" ? "accent" : "ghost"} className="px-3 py-1.5 text-xs" aria-pressed={channel === "whatsapp"} onClick={() => { setDone(null); setChannel("whatsapp"); }}>
          <MessageCircle size={14} aria-hidden /> On WhatsApp
        </Button>
        <Button variant="ghost" className="px-3 py-1.5 text-xs" disabled={!pdfReady} onClick={() => onPreviewPdf ? onPreviewPdf() : void viewPdf()}><FileText size={14} aria-hidden /> Preview PDF</Button>
        {canUploadOriginalPdf ? <>
          <input ref={uploadRef} type="file" accept="application/pdf,.pdf" className="sr-only" aria-label="Choose original invoice PDF" onChange={(e) => void uploadPdf(e.target.files?.[0])} />
          <label className="flex w-full items-start gap-2 text-[12px] text-muted sm:col-span-2">
            <input type="checkbox" checked={confirmedPdfMatch} onChange={(e) => setConfirmedPdfMatch(e.target.checked)} />
            I checked that this original PDF matches the invoice number, client, and total shown above.
          </label>
          <Button variant="ghost" className="px-3 py-1.5 text-xs" disabled={uploadBusy || !confirmedPdfMatch} onClick={() => uploadRef.current?.click()}>
            <Upload size={14} aria-hidden /> {uploadBusy ? "Attaching PDF…" : "Attach original PDF"}
          </Button>
        </> : null}
      </div>
      {error ? <div className="mt-3"><ErrorNote>{error}</ErrorNote></div> : null}
      {channel && !p && !error ? <div className="mt-3"><SkeletonRows rows={3} label="Preparing the preview…" /></div> : null}
      {channel && p ? (
        <div className="mt-3 grid gap-3 rounded-xl bg-card p-3 text-[13px]">
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
            <dt className="text-muted">To</dt><dd className="break-all">{p.to ?? "–"}{p.simulated ? <span className="ml-2 text-[11.5px] text-muted">(the on-screen phone; nothing leaves NoChase)</span> : null}</dd>
            {p.subject ? <><dt className="text-muted">Subject</dt><dd>{p.subject}</dd></> : null}
            <dt className="text-muted">Attached</dt>
            <dd className="flex flex-wrap items-center gap-1.5">
              {p.attachment ? (
                <>
                  <FileText size={13} aria-hidden className="text-dim" />
                  <span>{p.attachment}</span>
                  {p.pdf_kind ? <Pill tone="ok">{p.pdf_kind === "original" ? "Original PDF" : "Generated PDF"}</Pill> : null}
                </>
              ) : (
                <span className="text-warn">None (PDF required)</span>
              )}
            </dd>
          </dl>
          <p className="whitespace-pre-wrap rounded-lg border border-line bg-panel p-3 text-[12.5px] leading-relaxed">{p.body}</p>
          {sentBefore.length ? (
            <div className="rounded-lg bg-warn/10 px-3 py-2 text-[12.5px]">
              <p>Already {sentBefore[0]!.result === "unknown" ? "tried" : "sent"} this way on {when(sentBefore[0]!.at)} to {sentBefore[0]!.recipient}.</p>
              <label className="mt-1.5 flex items-center gap-2"><input type="checkbox" checked={again} onChange={(e) => setAgain(e.target.checked)} /> Send it again</label>
            </div>
          ) : null}
          {p.problem ? <p role="status" className="rounded-lg bg-warn/10 px-3 py-2 text-[12.5px] text-warn">{p.problem.message}</p> : null}
          <div className="flex flex-wrap gap-2">
            <Button variant="accent" disabled={busy || !p.can_send || (sentBefore.length > 0 && !again)} onClick={() => void send()}>
              {busy ? "Sending…" : p.simulated ? "Send to the simulator" : "Send"}
            </Button>
            <Button variant="ghost" onClick={() => { setChannel(null); setP(null); setError(null); }}>Cancel</Button>
          </div>
        </div>
      ) : null}
      {p?.sent_before.length ? (
        <ul className="mt-3 flex flex-col gap-1 border-t border-line pt-3 text-[12px] text-muted">
          {p.sent_before.slice(0, 5).map((s, k) => (
            <li key={k} className="flex flex-wrap items-center gap-2"><Pill tone={RESULT[s.result]?.[1] ?? "neutral"}>{RESULT[s.result]?.[0] ?? s.result}</Pill>
              {s.channel === "whatsapp" ? "WhatsApp" : "Email"} to <span className="break-all">{s.recipient}</span> · {when(s.at)}</li>
          ))}
        </ul>
      ) : null}
    </Panel>
  );
}
