import type { Tx } from "./db.js";

export interface AuditEvent {
  businessId: string;
  actor: string;
  entity: string;
  entityId?: string;
  action: string;
  before?: unknown;
  after?: unknown;
  reason?: string;
}

/** Append-only audit trail (FR-20). Runs inside the caller's transaction as api_user. */
export async function writeAudit(tx: Tx, e: AuditEvent): Promise<void> {
  await tx.query(
    `insert into public.audit_events (business_id, actor, entity, entity_id, action, before, after, reason)
     values ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [e.businessId, e.actor, e.entity, e.entityId ?? null, e.action,
     e.before === undefined ? null : JSON.stringify(e.before),
     e.after === undefined ? null : JSON.stringify(e.after),
     e.reason ?? null],
  );
}
