export type ReminderStatus = "draft" | "blocked" | "cancelled" | "approved" | "queued" | "sent" | "failed";
export type WhatsAppDeliveryStatus = "sent" | "delivered" | "read" | "failed" | null;

/** Immediate success notice: WhatsApp acceptance is not delivery confirmation; email keeps its existing notice. */
export function sendAcceptedNotice(channel: string | undefined, recipient: string) {
  return channel === "whatsapp" ? "Accepted – Awaiting delivery confirmation" : `Sent to ${recipient}.`;
}

/** User-facing reminder status. A provider acceptance is not proof that WhatsApp delivered the message. */
export function reminderStatusLabel(status: ReminderStatus | string, channel?: string, deliveryStatus?: WhatsAppDeliveryStatus) {
  if (status === "sent" && channel === "whatsapp") {
    if (deliveryStatus === "delivered") return "Delivered";
    if (deliveryStatus === "read") return "Read";
    if (deliveryStatus === "failed") return "Failed: not sent";
    return "Accepted – Awaiting delivery confirmation";
  }

  const labels: Record<string, string> = {
    draft: "Draft waiting", blocked: "Draft needs fixing", approved: "Approved", queued: "Waiting to send",
    sent: "Sent", failed: "Failed: not sent", cancelled: "Cancelled",
  };
  return labels[status] ?? status;
}

export function reminderDeliverySentence(channel: string | undefined, deliveryStatus: WhatsAppDeliveryStatus, recipient: string, at: string) {
  if (channel !== "whatsapp") return `Sent to ${recipient} on ${at}.`;
  if (deliveryStatus === "delivered") return `Delivered to ${recipient} on ${at}.`;
  if (deliveryStatus === "read") return `Read by ${recipient} on ${at}.`;
  if (deliveryStatus === "failed") return `Not delivered to ${recipient} on ${at}.`;
  return `Accepted – Awaiting delivery confirmation for ${recipient}. Accepted on ${at}.`;
}
