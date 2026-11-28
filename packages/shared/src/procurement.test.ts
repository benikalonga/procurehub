import { describe, expect, it } from 'vitest';
import { approvalState, budgetAvailable, canDecide, requiredLevels, threeWayMatch, type ApprovalLevel } from './procurement';

const policy: ApprovalLevel[] = [
  { level: 1, role: 'LINE_MANAGER', minAmount: 0 },
  { level: 2, role: 'FINANCE_MANAGER', minAmount: 5_000_00 },
  { level: 3, role: 'DIRECTOR', minAmount: 25_000_00 },
];

describe('approval workflow', () => {
  it('scales required levels with amount', () => {
    expect(requiredLevels(100_00, policy).map((l) => l.level)).toEqual([1]);
    expect(requiredLevels(10_000_00, policy).map((l) => l.level)).toEqual([1, 2]);
    expect(requiredLevels(30_000_00, policy).map((l) => l.level)).toEqual([1, 2, 3]);
  });

  it('progresses sequentially and stops on rejection', () => {
    const req = requiredLevels(10_000_00, policy);
    expect(approvalState(req, [])).toMatchObject({ status: 'PENDING', next: { level: 1 } });
    expect(approvalState(req, [{ level: 1, decision: 'APPROVE', actorId: 'A' }])).toMatchObject({ next: { level: 2 } });
    expect(approvalState(req, [{ level: 1, decision: 'APPROVE', actorId: 'A' }, { level: 2, decision: 'APPROVE', actorId: 'B' }])).toEqual({ status: 'APPROVED' });
    expect(approvalState(req, [{ level: 1, decision: 'REJECT', actorId: 'A' }])).toEqual({ status: 'REJECTED', level: 1 });
  });

  it('enforces segregation of duties', () => {
    const state = approvalState(requiredLevels(10_000_00, policy), [{ level: 1, decision: 'APPROVE', actorId: 'M1' }]);
    expect(canDecide(state, 2, { id: 'R', roles: ['FINANCE_MANAGER'] }, 'R', ['M1'])).toMatch(/own/);
    expect(canDecide(state, 2, { id: 'M1', roles: ['FINANCE_MANAGER'] }, 'R', ['M1'])).toMatch(/two levels/);
    expect(canDecide(state, 1, { id: 'F', roles: ['FINANCE_MANAGER'] }, 'R', ['M1'])).toMatch(/Level 2/);
    expect(canDecide(state, 2, { id: 'F', roles: ['LINE_MANAGER'] }, 'R', ['M1'])).toMatch(/FINANCE_MANAGER/);
    expect(canDecide(state, 2, { id: 'F', roles: ['FINANCE_MANAGER'] }, 'R', ['M1'])).toBeNull();
  });
});

describe('threeWayMatch', () => {
  const po = [
    { id: 'l1', unitPrice: 1000, receivedQty: 10, invoicedQty: 0 },
    { id: 'l2', unitPrice: 500, receivedQty: 4, invoicedQty: 2 },
  ];
  it('matches within tolerance', () => {
    const r = threeWayMatch(po, [{ poLineId: 'l1', qty: 10, unitPrice: 1020 }], { priceBps: 200 });
    expect(r.status).toBe('MATCHED');
    expect(r.invoiceTotal).toBe(10_200);
  });
  it('flags price and quantity exceptions', () => {
    const r = threeWayMatch(po, [{ poLineId: 'l1', qty: 10, unitPrice: 1100 }, { poLineId: 'l2', qty: 3, unitPrice: 500 }], { priceBps: 200 });
    expect(r.status).toBe('EXCEPTION');
    expect(r.lines.map((l) => l.result)).toEqual(['PRICE_VARIANCE', 'QTY_EXCEEDS_RECEIVED']);
  });
  it('computes budget headroom', () => {
    expect(budgetAvailable({ amount: 1000, committed: 300, actual: 200 })).toBe(500);
  });
});
