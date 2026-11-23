/**
 * Reminder templates (FR-12, asset AS-07). Wording written 2026-11-23 from the approved example in the
 * Complete PRD §20.4 and the safety policies P1-P10 (polite, facts only, no fees, threats or links).
 * APPROVED by Nasreen on 2026-11-23 (AS-07). Change it here only, and get the change approved.
 * Pure functions: the facts snapshot in, subject and body out. Every amount and date comes from the snapshot.
 */

export type TemplateName = "first" | "follow_up" | "partial" | "broken_promise" | "po_request";

export interface SnapshotInvoice {
  id: string;
  number: string;
  currency: string;
  exponent: number;
  total_minor: string;
  received_minor: string; // paid minus reversals
  credit_minor: string;   // credit notes minus credit reversals
  balance_minor: string;
  issue_date: string | null;
  due_date: string | null;
  days_late: number;
  promise_date: string | null;
}

export interface FactsSnapshot {
  business: { id: string; name: string };
  customer: { id: string; name: string };
  recipient: { contact_id: string; name: string | null; email: string };
  template: TemplateName;
  today: string;
  invoices: SnapshotInvoice[];
  totals: Array<{ currency: string; exponent: number; balance_minor: string }>;
}

export const TEMPLATE_LABEL: Record<TemplateName, string> = {
  first: "First reminder", follow_up: "Follow-up", partial: "Part payment received", broken_promise: "Promised payment not received", po_request: "PO number request",
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-10-31" -> "31 Oct 2026" (unambiguous worldwide). */
export function formatDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`;
}

/** Exact money text from minor units: "$1,000.00", "₹350,000.00", "¥125,000", "KWD 310.500" (en-US style). */
export function formatAmount(minor: string, currency: string, exponent: number): string {
  const neg = minor.startsWith("-");
  const digits = (neg ? minor.slice(1) : minor).padStart(exponent + 1, "0");
  const decimal = exponent ? `${digits.slice(0, -exponent)}.${digits.slice(-exponent)}` : digits;
  try {
    const f = new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: exponent, maximumFractionDigits: exponent });
    // Intl may put a non-breaking space after a currency code ("KWD 310.500"); use a plain space.
    return (neg ? "-" : "") + f.format(decimal as unknown as number).replace(/ /g, " ");
  } catch {
    return `${neg ? "-" : ""}${currency} ${decimal}`;
  }
}

const list = (items: string[]) => (items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

function invoiceLine(i: SnapshotInvoice): string {
  const money = (m: string) => formatAmount(m, i.currency, i.exponent);
  const due = i.due_date ? ` (due ${formatDate(i.due_date)})` : "";
  const paidOrCredited = BigInt(i.received_minor) + BigInt(i.credit_minor);
  if (paidOrCredited > 0n) {
    const parts = [`${money(i.total_minor)} invoiced`];
    if (BigInt(i.received_minor) > 0n) parts.push(`${money(i.received_minor)} received`);
    if (BigInt(i.credit_minor) > 0n) parts.push(`${money(i.credit_minor)} credited`);
    return `- ${i.number}: ${parts.join(", ")}, ${money(i.balance_minor)} due${due}`;
  }
  return `- ${i.number}: ${money(i.balance_minor)} due${due}`;
}

/** Renders a template from the snapshot. */
export function render(s: FactsSnapshot): { subject: string; body: string } {
  const numbers = s.invoices.map((i) => i.number);
  const plural = s.invoices.length > 1;
  const lines = s.invoices.map(invoiceLine).join("\n");
  const totals = list(s.totals.map((t) => formatAmount(t.balance_minor, t.currency, t.exponent)));
  const totalLine = s.invoices.length > 1 || s.totals.length > 1 ? `\nTotal outstanding: ${totals}\n` : "";
  const hello = `Hi ${s.customer.name} team,`;
  const signoff = `Kind regards,\n${s.business.name}`;
  const ask = "Could you let us know when we can expect payment? If anything needs checking, just reply to this email.";

  switch (s.template) {
    case "po_request":
      return {
        subject: `PO number needed: ${list(numbers)} (${s.business.name})`,
        body: [hello, "",
          `To make sure ${plural ? "these invoices" : "this invoice"} can be processed for payment, could you send us the purchase order (PO) number for:`,
          s.invoices.map((i) => `- ${i.number}`).join("\n"), "",
          "Thank you for your help.", "", signoff].join("\n"),
      };
    case "partial": {
      const paid = s.invoices.filter((i) => BigInt(i.received_minor) > 0n)
        .map((i) => `${formatAmount(i.received_minor, i.currency, i.exponent)} towards ${i.number}`);
      return {
        subject: `Payment reminder: ${list(numbers)} (${s.business.name})`,
        body: [hello, "", `Thank you for your payment of ${list(paid)}.`,
          `The following ${plural ? "amounts are" : "amount is"} still outstanding:`, lines, totalLine, ask, "", signoff].join("\n"),
      };
    }
    case "broken_promise": {
      const dates = [...new Set(s.invoices.map((i) => i.promise_date).filter((d): d is string => !!d))].map(formatDate);
      return {
        subject: `Payment reminder: ${list(numbers)} (${s.business.name})`,
        body: [hello, "", `Thank you for letting us know you planned to pay by ${list(dates)}. We haven't received the payment yet, so here is a short summary:`,
          lines, totalLine, "Could you let us know the new expected date? If the payment has already been made, please send us the payment reference.", "", signoff].join("\n"),
      };
    }
    case "follow_up":
      return {
        subject: `Following up: ${list(numbers)} (${s.business.name})`,
        body: [hello, "", `Following up on our earlier reminder, the following ${plural ? "invoices are" : "invoice is"} still outstanding:`,
          lines, totalLine, ask, "", signoff].join("\n"),
      };
    default:
      return {
        subject: `Payment reminder: ${list(numbers)} (${s.business.name})`,
        body: [hello, "", `I hope you are well. This is a friendly reminder that the following ${plural ? "invoices are" : "invoice is"} now past due:`,
          lines, totalLine, "If payment is already on its way, thank you, and please ignore this message. If anything needs checking, just reply to this email.",
          "", signoff].join("\n"),
      };
  }
}
