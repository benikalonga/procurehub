import {
  approvalState,
  budgetAvailable,
  canDecide,
  decisionSchema,
  invoiceMatchSchema,
  poIssueSchema,
  receiptSchema,
  requiredLevels,
  requisitionSubmitSchema,
  requisitionTotal,
  threeWayMatch,
  type ApprovalLevel,
  type Decision,
} from '@procurehub/shared';
import { parseJson, type Conn } from '../db/pool';
import { ConflictError, DomainError, NotFoundError, invariant } from '../errors';
import type { RequestContext } from '../http/context';
import type { Change, CommandRegistry } from '../sync/engine';

const PRICE_TOLERANCE_BPS = 200; // 2 % unit price tolerance on supplier invoices

function role(ctx: RequestContext, r: string) {
  if (!ctx.roles.includes(r)) throw new DomainError(`Requires role ${r}`, 'FORBIDDEN');
}

async function nextNumber(conn: Conn, table: string, column: string, prefix: string): Promise<string> {
  const [r] = await conn.query(`SELECT COUNT(*) AS n FROM ${table}`);
  return `${prefix}-${new Date().getUTCFullYear()}-${String(Number(r.n) + 1).padStart(5, '0')}`;
}

async function lockBudget(conn: Conn, costCenter: string, year: number, currency: string) {
  const [b] = await conn.query('SELECT * FROM budgets WHERE cost_center = ? AND fiscal_year = ? AND currency = ? FOR UPDATE', [costCenter, year, currency]);
  if (!b) throw new DomainError(`No ${currency} budget for ${costCenter} in ${year}`);
  return b;
}

async function budgetChange(conn: Conn, costCenter: string, year: number, currency: string): Promise<Change> {
  const [b] = await conn.query('SELECT * FROM budgets WHERE cost_center = ? AND fiscal_year = ? AND currency = ?', [costCenter, year, currency]);
  const id = `${costCenter}:${year}:${currency}`;
  return { entity: 'budget', id, data: { id, costCenter, fiscalYear: year, currency, amount: b.amount, committed: b.committed, actual: b.actual, available: budgetAvailable(b) } };
}

async function reqChange(conn: Conn, id: string): Promise<Change> {
  const [r] = await conn.query('SELECT * FROM requisitions WHERE id = ?', [id]);
  const decisions = await conn.query('SELECT level, decision, actor_id, comment, decided_at FROM requisition_decisions WHERE requisition_id = ? ORDER BY level', [id]);
  const required: ApprovalLevel[] = parseJson(r.required_levels);
  const state = approvalState(required, decisions.map((d: any) => ({ level: d.level, decision: d.decision, actorId: d.actor_id })));
  return {
    entity: 'requisition',
    id,
    data: {
      id, reqNo: r.req_no, costCenter: r.cost_center, fiscalYear: r.fiscal_year, currency: r.currency, justification: r.justification, neededBy: r.needed_by,
      lines: parseJson(r.req_lines), total: r.total, requiredLevels: required, status: r.req_status, requestedBy: r.requested_by, submittedAt: r.submitted_at,
      nextLevel: state.status === 'PENDING' ? state.next : null,
      decisions: decisions.map((d: any) => ({ level: d.level, decision: d.decision, actorId: d.actor_id, comment: d.comment, decidedAt: d.decided_at })),
    },
  };
}

async function poChange(conn: Conn, id: string): Promise<Change> {
  const [po] = await conn.query('SELECT * FROM purchase_orders WHERE id = ?', [id]);
  const lines = await conn.query('SELECT * FROM po_lines WHERE po_id = ? ORDER BY line_no', [id]);
  return {
    entity: 'po',
    id,
    data: {
      id, poNo: po.po_no, requisitionId: po.requisition_id, supplierCode: po.supplier_code, currency: po.currency, total: po.total, expectedDate: po.expected_date,
      status: po.po_status, issuedBy: po.issued_by, issuedAt: po.issued_at,
      lines: lines.map((l: any) => ({ id: l.id, lineNo: l.line_no, description: l.description, qty: l.qty, unitPrice: l.unit_price, receivedQty: l.received_qty, invoicedQty: l.invoiced_qty })),
    },
  };
}

const submit = async (conn: Conn, data: unknown, ctx: RequestContext): Promise<Change[]> => {
  role(ctx, 'REQUESTER');
  const r = requisitionSubmitSchema.parse(data);
  const [dup] = await conn.query('SELECT id FROM requisitions WHERE id = ?', [r.id]);
  if (dup) throw new ConflictError('Requisition already submitted');
  const total = requisitionTotal(r.lines);
  const budget = await lockBudget(conn, r.costCenter, r.fiscalYear, r.currency);
  // Pending requisitions are not committed yet, but we refuse ones that cannot possibly be funded.
  invariant(total <= budgetAvailable(budget), `Insufficient budget: ${budgetAvailable(budget)} available, ${total} requested`);
  const policy: ApprovalLevel[] = (await conn.query('SELECT level, role, min_amount FROM approval_policy WHERE currency = ? ORDER BY level', [r.currency])).map((p: any) => ({
    level: p.level, role: p.role, minAmount: p.min_amount,
  }));
  invariant(policy.length, `No approval policy configured for ${r.currency}`);
  await conn.query(
    `INSERT INTO requisitions (id, req_no, cost_center, fiscal_year, currency, justification, needed_by, req_lines, total, required_levels, requested_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [r.id, await nextNumber(conn, 'requisitions', 'req_no', 'PR'), r.costCenter, r.fiscalYear, r.currency, r.justification, r.neededBy, JSON.stringify(r.lines), total, JSON.stringify(requiredLevels(total, policy)), ctx.actorId],
  );
  return [await reqChange(conn, r.id)];
};

const decide = async (conn: Conn, data: unknown, ctx: RequestContext): Promise<Change[]> => {
  const d = decisionSchema.parse(data);
  const [r] = await conn.query('SELECT * FROM requisitions WHERE id = ? FOR UPDATE', [d.requisitionId]);
  if (!r) throw new NotFoundError('Requisition');
  const rows = await conn.query('SELECT level, decision, actor_id FROM requisition_decisions WHERE requisition_id = ?', [r.id]);
  const decisions: Decision[] = rows.map((x: any) => ({ level: x.level, decision: x.decision, actorId: x.actor_id }));
  const required: ApprovalLevel[] = parseJson(r.required_levels);
  const state = approvalState(required, decisions);
  const why = canDecide(state, d.level, { id: ctx.actorId, roles: ctx.roles }, r.requested_by, decisions.map((x) => x.actorId));
  if (why) throw new DomainError(why, 'APPROVAL');
  await conn.query('INSERT INTO requisition_decisions (requisition_id, level, decision, actor_id, comment) VALUES (?, ?, ?, ?, ?)', [r.id, d.level, d.decision, ctx.actorId, d.comment ?? null]);
  const after = approvalState(required, [...decisions, { level: d.level, decision: d.decision, actorId: ctx.actorId }]);
  if (after.status !== 'PENDING') await conn.query('UPDATE requisitions SET req_status = ? WHERE id = ?', [after.status, r.id]);
  return [await reqChange(conn, r.id)];
};

const issuePo = async (conn: Conn, data: unknown, ctx: RequestContext): Promise<Change[]> => {
  role(ctx, 'BUYER');
  const p = poIssueSchema.parse(data);
  const [r] = await conn.query('SELECT * FROM requisitions WHERE id = ? FOR UPDATE', [p.requisitionId]);
  if (!r) throw new NotFoundError('Requisition');
  if (r.req_status === 'ORDERED') throw new ConflictError('Requisition already converted to a PO');
  invariant(r.req_status === 'APPROVED', `Requisition is ${r.req_status}`);
  const [s] = await conn.query('SELECT * FROM suppliers WHERE code = ?', [p.supplierCode]);
  invariant(s && s.status === 'ACTIVE', `Supplier ${p.supplierCode} is not active`);
  invariant(s.currency === r.currency, `Supplier invoices in ${s.currency}`);
  const budget = await lockBudget(conn, r.cost_center, r.fiscal_year, r.currency);
  invariant(r.total <= budgetAvailable(budget), 'Budget no longer covers this requisition');

  await conn.query(
    'INSERT INTO purchase_orders (id, po_no, requisition_id, supplier_code, currency, total, expected_date, issued_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [p.id, await nextNumber(conn, 'purchase_orders', 'po_no', 'PO'), r.id, s.code, r.currency, r.total, p.expectedDate, ctx.actorId],
  );
  let n = 0;
  for (const l of parseJson<Array<{ id: string; description: string; qty: number; unitPrice: number }>>(r.req_lines)) {
    await conn.query('INSERT INTO po_lines (id, po_id, line_no, description, qty, unit_price) VALUES (?, ?, ?, ?, ?, ?)', [l.id, p.id, ++n, l.description, l.qty, l.unitPrice]);
  }
  await conn.query("UPDATE requisitions SET req_status = 'ORDERED' WHERE id = ?", [r.id]);
  await conn.query('UPDATE budgets SET committed = committed + ? WHERE cost_center = ? AND fiscal_year = ? AND currency = ?', [r.total, r.cost_center, r.fiscal_year, r.currency]);
  return [await poChange(conn, p.id), await reqChange(conn, r.id), await budgetChange(conn, r.cost_center, r.fiscal_year, r.currency)];
};

async function lockPo(conn: Conn, id: string) {
  const [po] = await conn.query('SELECT po.*, r.cost_center, r.fiscal_year FROM purchase_orders po JOIN requisitions r ON r.id = po.requisition_id WHERE po.id = ? FOR UPDATE', [id]);
  if (!po) throw new NotFoundError('Purchase order');
  const lines = await conn.query('SELECT * FROM po_lines WHERE po_id = ? FOR UPDATE', [id]);
  return { po, lines: lines as any[] };
}

const receive = async (conn: Conn, data: unknown, ctx: RequestContext): Promise<Change[]> => {
  role(ctx, 'STOREKEEPER');
  const g = receiptSchema.parse(data);
  const { po, lines } = await lockPo(conn, g.poId);
  invariant(po.po_status === 'ISSUED' || po.po_status === 'PARTIALLY_RECEIVED', `PO is ${po.po_status}`);
  for (const r of g.lines) {
    const l = lines.find((x) => x.id === r.poLineId);
    invariant(l, `Line ${r.poLineId} is not on this PO`);
    invariant(l.received_qty + r.qty <= l.qty, `Line ${l.line_no}: receiving ${r.qty} exceeds the ${l.qty - l.received_qty} outstanding`);
    l.received_qty += r.qty;
    await conn.query('UPDATE po_lines SET received_qty = ? WHERE id = ?', [l.received_qty, l.id]);
  }
  const complete = lines.every((l) => l.received_qty === l.qty);
  await conn.query('UPDATE purchase_orders SET po_status = ? WHERE id = ?', [complete ? 'RECEIVED' : 'PARTIALLY_RECEIVED', po.id]);
  await conn.query('INSERT INTO goods_receipts (id, po_id, receipt_lines, received_by) VALUES (?, ?, ?, ?)', [g.id, po.id, JSON.stringify(g.lines), ctx.actorId]);
  return [await poChange(conn, po.id), { entity: 'receipt', id: g.id, data: { id: g.id, poId: po.id, lines: g.lines, receivedBy: ctx.actorId, receivedAt: new Date().toISOString() } }];
};

const matchInvoice = async (conn: Conn, data: unknown, ctx: RequestContext): Promise<Change[]> => {
  role(ctx, 'AP_CLERK');
  const inv = invoiceMatchSchema.parse(data);
  const { po, lines } = await lockPo(conn, inv.poId);
  const [dup] = await conn.query('SELECT id FROM supplier_invoices WHERE po_id = ? AND supplier_invoice_ref = ?', [po.id, inv.supplierInvoiceRef]);
  if (dup) throw new ConflictError(`Invoice ${inv.supplierInvoiceRef} already captured for this PO (duplicate payment risk)`);
  const result = threeWayMatch(
    lines.map((l) => ({ id: l.id, unitPrice: l.unit_price, receivedQty: l.received_qty, invoicedQty: l.invoiced_qty })),
    inv.lines,
    { priceBps: PRICE_TOLERANCE_BPS },
  );
  const status = result.status === 'MATCHED' ? 'APPROVED_FOR_PAYMENT' : 'ON_HOLD';
  const [s] = await conn.query('SELECT payment_terms_days FROM suppliers WHERE code = ?', [po.supplier_code]);
  await conn.query(
    `INSERT INTO supplier_invoices (id, po_id, supplier_invoice_ref, invoice_lines, match_result, total, invoice_status, due_date, captured_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, DATE_ADD(CURDATE(), INTERVAL ? DAY), ?)`,
    [inv.id, po.id, inv.supplierInvoiceRef, JSON.stringify(inv.lines), JSON.stringify(result), result.invoiceTotal, status, s.payment_terms_days, ctx.actorId],
  );
  const changes: Change[] = [];
  if (status === 'APPROVED_FOR_PAYMENT') {
    let relieved = 0;
    for (const il of inv.lines) {
      const l = lines.find((x) => x.id === il.poLineId)!;
      relieved += il.qty * l.unit_price;
      await conn.query('UPDATE po_lines SET invoiced_qty = invoiced_qty + ? WHERE id = ?', [il.qty, l.id]);
    }
    // Commitment (at PO price) becomes actual spend (at invoiced price).
    await conn.query('UPDATE budgets SET committed = committed - ?, actual = actual + ? WHERE cost_center = ? AND fiscal_year = ? AND currency = ?', [
      relieved, result.invoiceTotal, po.cost_center, po.fiscal_year, po.currency,
    ]);
    const [{ open }] = await conn.query('SELECT COUNT(*) AS open FROM po_lines WHERE po_id = ? AND invoiced_qty < qty', [po.id]);
    if (Number(open) === 0) await conn.query("UPDATE purchase_orders SET po_status = 'CLOSED' WHERE id = ?", [po.id]);
    changes.push(await budgetChange(conn, po.cost_center, po.fiscal_year, po.currency));
  }
  changes.push(await poChange(conn, po.id), { entity: 'invoice', id: inv.id, data: { id: inv.id, poId: po.id, supplierInvoiceRef: inv.supplierInvoiceRef, total: result.invoiceTotal, status, match: result } });
  return changes;
};

export const procurementCommands: CommandRegistry = {
  'requisition.submit': submit,
  'requisition.decide': decide,
  'po.issue': issuePo,
  'receipt.record': receive,
  'invoice.match': matchInvoice,
};
