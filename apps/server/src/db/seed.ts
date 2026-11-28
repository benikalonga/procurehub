import { emit } from '../sync/engine';
import { pool, withTx } from './pool';

async function main(): Promise<void> {
  await withTx(async (conn) => {
    for (const [code, label, terms] of [['SUP-001', 'SUPPLIER_001', 30], ['SUP-002', 'SUPPLIER_002', 45], ['SUP-003', 'SUPPLIER_003', 15]] as const) {
      await conn.query('INSERT IGNORE INTO suppliers (code, label, currency, payment_terms_days) VALUES (?, ?, ?, ?)', [code, label, 'USD', terms]);
      await emit(conn, [{ entity: 'supplier', id: code, data: { id: code, code, label, currency: 'USD', paymentTermsDays: terms, status: 'ACTIVE' } }]);
    }
    const year = new Date().getUTCFullYear();
    for (const [cc, amount] of [['CC_ADMIN', 50_000_00], ['CC_OPS', 250_000_00], ['CC_IT', 120_000_00]] as const) {
      await conn.query('INSERT IGNORE INTO budgets (cost_center, fiscal_year, currency, amount) VALUES (?, ?, ?, ?)', [cc, year, 'USD', amount]);
      const id = `${cc}:${year}:USD`;
      await emit(conn, [{ entity: 'budget', id, data: { id, costCenter: cc, fiscalYear: year, currency: 'USD', amount, committed: 0, actual: 0, available: amount } }]);
    }
    const policy = [[1, 'LINE_MANAGER', 0], [2, 'FINANCE_MANAGER', 5_000_00], [3, 'DIRECTOR', 25_000_00]] as const;
    for (const [level, role, min] of policy) await conn.query('INSERT IGNORE INTO approval_policy VALUES (?, ?, ?, ?)', ['USD', level, role, min]);
    await emit(conn, [{ entity: 'policy', id: 'USD', data: { id: 'USD', levels: policy.map(([level, role, minAmount]) => ({ level, role, minAmount })) } }]);
  });
  console.log('Seed complete.');
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
