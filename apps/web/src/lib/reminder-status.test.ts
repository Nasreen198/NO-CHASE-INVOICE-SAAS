import { describe, expect, it } from "vitest";
import { reminderDeliverySentence, reminderStatusLabel, sendAcceptedNotice } from "./reminder-status";

describe("WhatsApp reminder status wording", () => {
  it("does not call provider acceptance sent or delivered", () => {
    expect(reminderStatusLabel("sent", "whatsapp", null)).toBe("Accepted – Awaiting delivery confirmation");
    expect(reminderStatusLabel("sent", "whatsapp", "sent")).toBe("Accepted – Awaiting delivery confirmation");
  });

  it("shows delivered and read only after those webhook statuses", () => {
    expect(reminderStatusLabel("sent", "whatsapp", "delivered")).toBe("Delivered");
    expect(reminderStatusLabel("sent", "whatsapp", "read")).toBe("Read");
  });

  it("preserves failed, pending, other reminder states, and email wording", () => {
    expect(reminderStatusLabel("failed", "whatsapp", "failed")).toBe("Failed: not sent");
    expect(reminderStatusLabel("queued", "whatsapp", null)).toBe("Waiting to send");
    expect(reminderStatusLabel("sent", "email", null)).toBe("Sent");
  });

  it("uses consistent detail wording for every WhatsApp outcome", () => {
    expect(reminderDeliverySentence("whatsapp", null, "client", "time")).toContain("Accepted – Awaiting delivery confirmation");
    expect(reminderDeliverySentence("whatsapp", "delivered", "client", "time")).toBe("Delivered to client on time.");
    expect(reminderDeliverySentence("whatsapp", "read", "client", "time")).toBe("Read by client on time.");
    expect(reminderDeliverySentence("whatsapp", "failed", "client", "time")).toBe("Not delivered to client on time.");
    expect(reminderDeliverySentence("email", null, "client", "time")).toBe("Sent to client on time.");
  });

  it("uses an awaiting-confirmation notice for WhatsApp and preserves the email success notice", () => {
    expect(sendAcceptedNotice("whatsapp", "+1 555 0100")).toBe("Accepted – Awaiting delivery confirmation");
    expect(sendAcceptedNotice("email", "billing@example.com")).toBe("Sent to billing@example.com.");
  });
});
