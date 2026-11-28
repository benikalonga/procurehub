import { z } from 'zod';
import { CURRENCY_CODES, roundHalfEven, type CurrencyCode } from './money';
import { codeSchema, idSchema, isoDateSchema } from './sync';

const currency = z.enum(CURRENCY_CODES as [CurrencyCode, ...CurrencyCode[]]);
const qty = z.number().int().positive().max(1_000_000);

export const requisitionSubmitSchema = z.object({
  id: idSchema,
  costCenter: codeSchema,
  fiscalYear: z.number().int().min(2000).max(2100),
  currency,
  justification: z.string().min(5).max(500),
  neededBy: isoDateSchema,
  lines: z
    .array(z.object({ id: idSchema, description: z.string().min(1).max(200), qty, unitPrice: z.number().int().positive(), supplierCode: codeSchema.optional() }))
    .min(1)
    .max(100),
});
export type RequisitionInput = z.infer<typeof requisitionSubmitSchema>;

export const decisionSchema = z.object({
  requisitionId: idSchema,
  level: z.number().int().positive(),
  decision: z.enum(['APPROVE', 'REJECT']),
  comment: z.string().max(300).optional(),
});

export const poIssueSchema = z.object({ id: idSchema, requisitionId: idSchema, supplierCode: codeSchema, expectedDate: isoDateSchema });
export const receiptSchema = z.object({ id: idSchema, poId: idSchema, lines: z.array(z.object({ poLineId: idSchema, qty })).min(1) });
export const invoiceMatchSchema = z.object({
  id: idSchema,
  poId: idSchema,
  supplierInvoiceRef: z.string().regex(/^[A-Z0-9/_-]{1,40}$/),
  lines: z.array(z.object({ poLineId: idSchema, qty, unitPrice: z.number().int().positive() })).min(1),
});

export interface ApprovalLevel {
  level: number;
  role: string;
  /** Requisitions at or above this total require this level. */
  minAmount: number;
}

export function requisitionTotal(lines: Array<{ qty: number; unitPrice: number }>): number {
  return lines.reduce((a, l) => a + l.qty * l.unitPrice, 0);
}

/** Levels that apply to an amount, in sign-off order. Level 1 always applies. */
export function requiredLevels(total: number, policy: ApprovalLevel[]): ApprovalLevel[] {
  return [...policy].sort((a, b) => a.level - b.level).filter((p, i) => i === 0 || total >= p.minAmount);
}

export interface Decision {
  level: number;
  decision: 'APPROVE' | 'REJECT';
  actorId: string;
}

export type ApprovalState = { status: 'PENDING'; next: ApprovalLevel } | { status: 'APPROVED' } | { status: 'REJECTED'; level: number };

/** Sequential approval: each level must approve before the next can act; any rejection ends it. */
export function approvalState(required: ApprovalLevel[], decisions: Decision[]): ApprovalState {
  for (const lvl of required) {
    const d = decisions.find((x) => x.level === lvl.level);
    if (!d) return { status: 'PENDING', next: lvl };
    if (d.decision === 'REJECT') return { status: 'REJECTED', level: lvl.level };
  }
  return { status: 'APPROVED' };
}

/** Returns why the actor cannot decide now, or null. */
export function canDecide(
  state: ApprovalState,
  level: number,
  actor: { id: string; roles: string[] },
  requesterId: string,
  priorApprovers: string[],
): string | null {
  if (state.status !== 'PENDING') return `Requisition is ${state.status}`;
  if (state.next.level !== level) return `Level ${state.next.level} must decide first`;
  if (!actor.roles.includes(state.next.role)) return `Requires role ${state.next.role}`;
  if (actor.id === requesterId) return 'Requesters cannot approve their own requisition';
  if (priorApprovers.includes(actor.id)) return 'The same person cannot approve two levels';
  return null;
}

export interface Tolerance {
  /** Allowed unit-price increase over PO price, in basis points. */
  priceBps: number;
}

export type LineMatch = 'MATCHED' | 'PRICE_VARIANCE' | 'QTY_EXCEEDS_RECEIVED' | 'UNKNOWN_LINE';

export interface MatchResult {
  status: 'MATCHED' | 'EXCEPTION';
  invoiceTotal: number;
  lines: Array<{ poLineId: string; result: LineMatch; invoicedQty: number; receivedQty: number; poPrice: number; invoicePrice: number }>;
}

/**
 * Three-way match: invoice vs PO (price, within tolerance) vs goods receipt
 * (quantity invoiced must not exceed quantity received minus already invoiced).
 */
export function threeWayMatch(
  po: Array<{ id: string; unitPrice: number; receivedQty: number; invoicedQty: number }>,
  invoice: Array<{ poLineId: string; qty: number; unitPrice: number }>,
  tol: Tolerance,
): MatchResult {
  const byId = new Map(po.map((l) => [l.id, l]));
  const lines = invoice.map((inv) => {
    const p = byId.get(inv.poLineId);
    if (!p) return { poLineId: inv.poLineId, result: 'UNKNOWN_LINE' as const, invoicedQty: inv.qty, receivedQty: 0, poPrice: 0, invoicePrice: inv.unitPrice };
    const maxPrice = p.unitPrice + roundHalfEven((p.unitPrice * tol.priceBps) / 10_000);
    const result: LineMatch =
      inv.qty > p.receivedQty - p.invoicedQty ? 'QTY_EXCEEDS_RECEIVED' : inv.unitPrice > maxPrice ? 'PRICE_VARIANCE' : 'MATCHED';
    return { poLineId: inv.poLineId, result, invoicedQty: inv.qty, receivedQty: p.receivedQty, poPrice: p.unitPrice, invoicePrice: inv.unitPrice };
  });
  return {
    status: lines.every((l) => l.result === 'MATCHED') ? 'MATCHED' : 'EXCEPTION',
    invoiceTotal: invoice.reduce((a, l) => a + l.qty * l.unitPrice, 0),
    lines,
  };
}

export function budgetAvailable(b: { amount: number; committed: number; actual: number }): number {
  return b.amount - b.committed - b.actual;
}
