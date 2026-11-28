import { Router } from 'express';
import { pool } from '../db/pool';
import { ah, requireRole } from '../http/context';

export const domainRouter = Router();

/** Spend & commitment per cost center (budget vs committed vs actual). */
domainRouter.get(
  '/reports/budget-utilisation',
  ah(async (_req, res) => {
    const rows = await pool.query(
      `SELECT cost_center, fiscal_year, currency, amount, committed, actual, amount - committed - actual AS available,
              ROUND(100 * (committed + actual) / NULLIF(amount, 0), 1) AS used_pct
       FROM budgets ORDER BY fiscal_year DESC, cost_center`,
    );
    res.json({ budgets: rows });
  }),
);

/** Invoices on hold with their match exceptions, for AP follow-up. */
domainRouter.get(
  '/reports/match-exceptions',
  requireRole('AP_CLERK', 'FINANCE_MANAGER'),
  ah(async (_req, res) => {
    const rows = await pool.query(
      `SELECT i.id, i.supplier_invoice_ref, i.total, i.captured_at, po.po_no, po.supplier_code, i.match_result
       FROM supplier_invoices i JOIN purchase_orders po ON po.id = i.po_id WHERE i.invoice_status = 'ON_HOLD' ORDER BY i.captured_at`,
    );
    res.json({ exceptions: rows.map((r: any) => ({ ...r, match_result: typeof r.match_result === 'string' ? JSON.parse(r.match_result) : r.match_result })) });
  }),
);

/** Approval cycle-time KPI: hours from submission to final decision. */
domainRouter.get(
  '/reports/approval-cycle-time',
  ah(async (_req, res) => {
    const rows = await pool.query(
      `SELECT r.req_no, r.total, r.currency, r.req_status, TIMESTAMPDIFF(HOUR, r.submitted_at, MAX(d.decided_at)) AS hours
       FROM requisitions r JOIN requisition_decisions d ON d.requisition_id = r.id
       WHERE r.req_status <> 'PENDING' GROUP BY r.id ORDER BY r.submitted_at DESC LIMIT 200`,
    );
    res.json({ requisitions: rows });
  }),
);
