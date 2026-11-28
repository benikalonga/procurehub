import type { Table } from 'dexie';
import type { ApprovalLevel, CurrencyCode, MatchResult } from '@procurehub/shared';
import { BASE_STORES, BaseDb, type Pending } from './base';

export interface Supplier { id: string; code: string; label: string; currency: CurrencyCode; paymentTermsDays: number; status: string }
export interface Budget { id: string; costCenter: string; fiscalYear: number; currency: CurrencyCode; amount: number; committed: number; actual: number; available: number }
export interface Policy { id: string; levels: ApprovalLevel[] }
export interface ReqLine { id: string; description: string; qty: number; unitPrice: number; supplierCode?: string }
export interface Requisition extends Pending {
  id: string;
  reqNo: string | null;
  costCenter: string;
  fiscalYear: number;
  currency: CurrencyCode;
  justification: string;
  neededBy: string;
  lines: ReqLine[];
  total: number;
  requiredLevels: ApprovalLevel[];
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'ORDERED';
  requestedBy: string;
  nextLevel: ApprovalLevel | null;
  decisions: Array<{ level: number; decision: string; actorId: string; comment?: string | null }>;
}
export interface PoLine { id: string; lineNo: number; description: string; qty: number; unitPrice: number; receivedQty: number; invoicedQty: number }
export interface PurchaseOrder extends Pending { id: string; poNo: string | null; requisitionId: string; supplierCode: string; currency: CurrencyCode; total: number; expectedDate: string; status: string; lines: PoLine[] }
export interface Invoice { id: string; poId: string; supplierInvoiceRef: string; total: number; status: 'APPROVED_FOR_PAYMENT' | 'ON_HOLD'; match: MatchResult }

class ProcureDb extends BaseDb {
  declare suppliers: Table<Supplier, string>;
  declare budgets: Table<Budget, string>;
  declare policies: Table<Policy, string>;
  declare requisitions: Table<Requisition, string>;
  declare pos: Table<PurchaseOrder, string>;
  declare receipts: Table<{ id: string; poId: string }, string>;
  declare invoices: Table<Invoice, string>;

  constructor() {
    super('procurehub');
    this.version(1).stores({
      ...BASE_STORES,
      suppliers: 'id',
      budgets: 'id',
      policies: 'id',
      requisitions: 'id, status, requestedBy',
      pos: 'id, requisitionId, status',
      receipts: 'id, poId',
      invoices: 'id, poId, status',
    });
  }
}

export const db = new ProcureDb();

export const ENTITY_TABLES: Record<string, string> = {
  supplier: 'suppliers',
  budget: 'budgets',
  policy: 'policies',
  requisition: 'requisitions',
  po: 'pos',
  receipt: 'receipts',
  invoice: 'invoices',
};
