import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { formatMinor } from '@procurehub/shared';
import { Card, Empty, PendingTag } from '../components/ui';
import { db } from '../db/local';
import { syncManager } from '../sync/manager';

export function Orders() {
  const approved = useLiveQuery(() => db.requisitions.where('status').equals('APPROVED').toArray(), [], []);
  const pos = useLiveQuery(() => db.pos.reverse().toArray(), [], []);
  const suppliers = useLiveQuery(() => db.suppliers.toArray(), [], []);
  const [supplier, setSupplier] = useState<Record<string, string>>({});

  const issue = async (reqId: string) => {
    const code = supplier[reqId];
    if (!code) return;
    const r = approved.find((x) => x.id === reqId)!;
    const id = crypto.randomUUID();
    await db.transaction('rw', db.pos, db.requisitions, db.outbox, async () => {
      await db.pos.put({ id, poNo: null, requisitionId: reqId, supplierCode: code, currency: r.currency, total: r.total, expectedDate: r.neededBy, status: 'ISSUED', lines: r.lines.map((l, i) => ({ ...l, lineNo: i + 1, receivedQty: 0, invoicedQty: 0 })), _pending: 1 });
      await db.requisitions.update(reqId, { status: 'ORDERED', _pending: 1 });
      await syncManager.enqueue('po', 'issue', { id, requisitionId: reqId, supplierCode: code, expectedDate: r.neededBy }, { table: 'pos', id });
    });
  };

  return (
    <>
      <Card title="Approved - ready to order (buyer)">
        {approved.length === 0 && <Empty>No approved requisitions waiting.</Empty>}
        <ul className="list">
          {approved.map((r) => (
            <li key={r.id}>
              <div><strong>{r.reqNo}</strong> · {formatMinor(r.total, r.currency)}<p className="muted">{r.justification}</p></div>
              <div className="row">
                <select value={supplier[r.id] ?? ''} onChange={(e) => setSupplier({ ...supplier, [r.id]: e.target.value })} style={{ width: 'auto' }}>
                  <option value="">Supplier…</option>
                  {suppliers.filter((s) => s.currency === r.currency && s.status === 'ACTIVE').map((s) => <option key={s.id} value={s.code}>{s.code}</option>)}
                </select>
                <button className="primary" disabled={!supplier[r.id]} onClick={() => void issue(r.id)}>Issue PO</button>
              </div>
            </li>
          ))}
        </ul>
      </Card>
      <Card title="Purchase orders">
        <table>
          <thead><tr><th>PO</th><th>Supplier</th><th>Status</th><th className="num">Total</th></tr></thead>
          <tbody>
            {pos.map((p) => (
              <tr key={p.id}>
                <td><Link to={`/orders/${p.id}`}>{p.poNo ?? 'pending'}</Link> <PendingTag pending={p._pending} /></td>
                <td>{p.supplierCode}</td><td>{p.status}</td><td className="num">{formatMinor(p.total, p.currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  );
}
