import { useEffect, useRef, useState } from "react";
import { Download, ExternalLink, FileText, X } from "lucide-react";
import { Button, ErrorNote, Pill, SkeletonRows } from "./ui";
import { apiFile, ApiError } from "../lib/api";

interface NavigatorUAData {
  platform?: string;
}

export function isAndroidBrowser(
  ua = typeof navigator !== "undefined" ? navigator.userAgent : "",
  platformHint = typeof navigator !== "undefined"
    ? (navigator as Navigator & { userAgentData?: NavigatorUAData }).userAgentData?.platform
    : undefined,
): boolean {
  if (/Android/i.test(ua)) return true;
  return typeof platformHint === "string" && /^Android$/i.test(platformHint);
}

export function PdfPreviewModal({
  invoiceId,
  invoiceNumber,
  pdfKind,
  pdfFileName,
  onClose,
}: {
  invoiceId: string;
  invoiceNumber: string;
  pdfKind: "original" | "generated";
  pdfFileName?: string | null;
  onClose: () => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const android = isAndroidBrowser();

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    apiFile(`/invoices/${invoiceId}/pdf`)
      .then((raw) => {
        const pdfBlob = raw.type === "application/pdf" ? raw : new Blob([raw], { type: "application/pdf" });
        objectUrl = URL.createObjectURL(pdfBlob);
        if (active) setUrl(objectUrl);
        else URL.revokeObjectURL(objectUrl);
      })
      .catch((e) => {
        if (active) setError(e instanceof ApiError ? e.message : "Could not load the PDF preview.");
      });
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onCloseRef.current(); };
    window.addEventListener("keydown", onKey);
    return () => {
      active = false;
      window.removeEventListener("keydown", onKey);
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [invoiceId]);

  const downloadName = pdfFileName || `Invoice ${invoiceNumber.replace(/[^A-Za-z0-9._-]+/g, "-")}.pdf`;

  function download() {
    if (!url) return;
    const a = document.createElement("a");
    a.href = url;
    a.download = downloadName;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdf-preview-title"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="flex h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-[var(--radius-panel)] border border-edge bg-panel text-ink shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-raised px-4 py-3 sm:px-5">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <FileText size={16} aria-hidden className="shrink-0 text-accent2" />
            <h2 id="pdf-preview-title" className="text-[15px] font-semibold tracking-tight">
              PDF Preview · {invoiceNumber}
            </h2>
            <Pill tone="ok">{pdfKind === "original" ? "Original uploaded PDF" : "Generated PDF"}</Pill>
            {pdfFileName ? <span className="truncate text-[12px] text-muted">{pdfFileName}</span> : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!android ? (
              <>
                <Button variant="accent" className="px-3 py-1.5 text-xs" disabled={!url} onClick={download}>
                  <Download size={14} aria-hidden /> Download PDF
                </Button>
                {url ? (
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-edge bg-panel px-3 py-1.5 text-xs font-semibold text-ink hover:bg-card"
                  >
                    <ExternalLink size={13} aria-hidden /> Open tab
                  </a>
                ) : null}
              </>
            ) : null}
            <Button variant="ghost" className="px-2.5 py-1.5 text-xs" aria-label="Close PDF preview" onClick={onClose}>
              <X size={15} aria-hidden /> Close
            </Button>
          </div>
        </div>
        <div className="flex-1 overflow-auto bg-card p-2 sm:p-4">
          {error ? (
            <div className="mx-auto max-w-lg pt-8"><ErrorNote>{error}</ErrorNote></div>
          ) : !url ? (
            <div className="mx-auto max-w-lg pt-6"><SkeletonRows rows={5} label="Loading PDF preview…" /></div>
          ) : android ? (
            <div className="mx-auto flex max-w-md flex-col items-center gap-4 rounded-xl border border-edge bg-panel p-6 text-center shadow-sm">
              <FileText size={28} aria-hidden className="text-accent2" />
              <div className="space-y-1.5">
                <h3 className="text-[15px] font-semibold text-ink">Open PDF to view on Android</h3>
                <p className="text-[13px] text-muted">
                  Android Chrome does not support inline PDF previews inside frames. Open the PDF in your browser or download it to view.
                </p>
              </div>
              <div className="flex w-full flex-col gap-2 sm:flex-row sm:justify-center">
                <a
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-on-accent hover:opacity-90"
                >
                  <ExternalLink size={14} aria-hidden /> Open PDF in browser
                </a>
                <Button variant="ghost" className="min-h-10 px-4 py-2 text-xs" onClick={download}>
                  <Download size={14} aria-hidden /> Download PDF
                </Button>
              </div>
            </div>
          ) : (
            <iframe
              title={`PDF preview for invoice ${invoiceNumber}`}
              src={url}
              className="h-full min-h-[480px] w-full rounded-xl border border-edge bg-white"
            />
          )}
        </div>
      </div>
    </div>
  );
}
