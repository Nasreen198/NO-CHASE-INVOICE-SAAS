import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiMocks = vi.hoisted(() => ({
  api: vi.fn(),
  apiFile: vi.fn(),
}));

vi.mock("../lib/api", async () => {
  const actual = await vi.importActual<typeof import("../lib/api")>("../lib/api");
  return {
    ...actual,
    api: apiMocks.api,
    apiFile: apiMocks.apiFile,
  };
});

import { ApiError } from "../lib/api";
import { hasCompleteImportedPdfDetails, SendInvoice } from "./SendInvoice";

function makeFile(name: string, type: string, sizeBytes = 32) {
  const bytes = new Uint8Array(sizeBytes);
  bytes.set([0x25, 0x50, 0x44, 0x46, 0x2d]); // %PDF-
  const file = new File([bytes], name, { type });
  Object.defineProperty(file, "size", { value: sizeBytes });
  return file;
}

describe("SendInvoice original PDF upload", () => {
  beforeEach(() => {
    cleanup();
    apiMocks.api.mockReset().mockResolvedValue({ uploaded: true, file_name: "invoice.pdf" });
    apiMocks.apiFile.mockReset();
    vi.restoreAllMocks();
  });

  it("checks the invoice-match confirmation before reading the selected file", async () => {
    const readSpy = vi.spyOn(FileReader.prototype, "readAsDataURL");
    const onSent = vi.fn();
    render(<SendInvoice invoiceId="inv-1" onSent={onSent} canUploadOriginalPdf />);

    const input = screen.getByLabelText("Choose original invoice PDF") as HTMLInputElement;
    fireEvent.change(input, { target: { files: [makeFile("invoice.pdf", "application/pdf")] } });

    expect(await screen.findByRole("alert")).toHaveTextContent(/confirm that this pdf matches/i);
    expect(readSpy).not.toHaveBeenCalled();
    expect(apiMocks.api).not.toHaveBeenCalled();
    expect(onSent).not.toHaveBeenCalled();
    expect(input.value).toBe("");
  });

  it.each([
    { label: "empty browser MIME type with .pdf extension", name: "orig.PDF", type: "" },
    { label: "application/x-pdf MIME type", name: "orig.pdf", type: "application/x-pdf" },
    { label: "application/pdf MIME type", name: "orig.pdf", type: "application/pdf" },
  ])("accepts and uploads valid PDFs with $label when confirmed", async ({ name, type }) => {
    const onSent = vi.fn();
    render(<SendInvoice invoiceId="inv-2" onSent={onSent} canUploadOriginalPdf />);

    fireEvent.click(screen.getByRole("checkbox"));
    const input = screen.getByLabelText("Choose original invoice PDF") as HTMLInputElement;
    fireEvent.change(input, { target: { files: [makeFile(name, type)] } });

    await waitFor(() => expect(apiMocks.api).toHaveBeenCalledWith(
      "/invoices/inv-2/original-pdf",
      expect.objectContaining({
        method: "PUT",
        body: expect.objectContaining({
          file_name: name,
          confirmed_invoice_match: true,
          pdf_base64: expect.any(String),
        }),
      }),
    ));
    expect(onSent).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/original invoice pdf attached/i)).toBeInTheDocument();
  });

  it("rejects non-PDF or oversized files before reading or calling the API", async () => {
    const readSpy = vi.spyOn(FileReader.prototype, "readAsDataURL");
    render(<SendInvoice invoiceId="inv-3" onSent={vi.fn()} canUploadOriginalPdf />);
    fireEvent.click(screen.getByRole("checkbox"));
    const input = screen.getByLabelText("Choose original invoice PDF");

    fireEvent.change(input, { target: { files: [makeFile("notes.txt", "text/plain")] } });
    expect(await screen.findByRole("alert")).toHaveTextContent(/choose an unencrypted pdf under 5 mb/i);

    fireEvent.change(input, { target: { files: [makeFile("extensionless", "")] } });
    expect(await screen.findByRole("alert")).toHaveTextContent(/choose an unencrypted pdf under 5 mb/i);

    fireEvent.change(input, { target: { files: [makeFile("huge.pdf", "application/pdf", 5 * 1024 * 1024 + 1)] } });
    expect(await screen.findByRole("alert")).toHaveTextContent(/choose an unencrypted pdf under 5 mb/i);

    expect(readSpy).not.toHaveBeenCalled();
    expect(apiMocks.api).not.toHaveBeenCalled();
  });

  it("displays strict server-side PDF validation errors", async () => {
    apiMocks.api.mockRejectedValueOnce(new ApiError(400, "validation_failed", "The PDF is damaged, encrypted, or cannot be opened."));
    render(<SendInvoice invoiceId="inv-4" onSent={vi.fn()} canUploadOriginalPdf />);
    fireEvent.click(screen.getByRole("checkbox"));
    const input = screen.getByLabelText("Choose original invoice PDF");

    fireEvent.change(input, { target: { files: [makeFile("broken.pdf", "")] } });

    expect(await screen.findByRole("alert")).toHaveTextContent("The PDF is damaged, encrypted, or cannot be opened.");
  });

  it("shows attached original PDF filename when present", () => {
    render(<SendInvoice invoiceId="inv-5" onSent={vi.fn()} canUploadOriginalPdf originalPdfName="Vendor-INV-42.pdf" />);

    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("Original PDF attached");
    expect(status).toHaveTextContent("Vendor-INV-42.pdf");
    expect(screen.getByRole("button", { name: /view the pdf/i })).not.toBeDisabled();
  });

  it("shows PDF generation readiness when complete invoice line details exist", () => {
    const complete = hasCompleteImportedPdfDetails({
      invoice_number: "IMP-10",
      customer_name: "Acme Ltd",
      currency: "INR",
      total_minor: "11800",
      subtotal_minor: "10000",
      tax_minor: "1800",
      lines: [{ position: 1, description: "Consulting", quantity: "1.000", unit_price_minor: "10000", line_total_minor: "10000" }],
    });
    expect(complete).toBe(true);

    render(<SendInvoice invoiceId="inv-6" onSent={vi.fn()} canUploadOriginalPdf hasCompleteDetails={complete} />);
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("PDF ready");
    expect(status).toHaveTextContent(/complete invoice line details are available for pdf generation/i);
    expect(screen.getByRole("button", { name: /view the pdf/i })).not.toBeDisabled();
  });

  it("shows sending is unavailable when neither original PDF nor complete details exist", () => {
    const incomplete = hasCompleteImportedPdfDetails({
      invoice_number: "IMP-11",
      customer_name: "Acme Ltd",
      currency: "INR",
      total_minor: "11800",
      subtotal_minor: null,
      tax_minor: null,
      lines: [],
    });
    expect(incomplete).toBe(false);

    render(<SendInvoice invoiceId="inv-7" onSent={vi.fn()} canUploadOriginalPdf hasCompleteDetails={incomplete} />);
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("PDF required");
    expect(status).toHaveTextContent(/sending is unavailable/i);
    expect(screen.getByRole("button", { name: /view the pdf/i })).toBeDisabled();
  });
});
