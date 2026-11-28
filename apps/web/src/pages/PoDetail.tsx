import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { formatMinor, threeWayMatch, toMinor } from '@procurehub/shared';
import { Card, Empty, Field } from '../components/ui';
import { db } from '../db/local';
import { syncManager } from '../sync/manager';

export function PoDetail() {
  const { id = '' } = useParams();
  const po = useLiveQuery(() => db.pos.get(id), [id]);
  const invoices = useLiveQuery(() => db.invoices.where('poId').equals(id).toArray(), [id], []);
  const [recv, setRecv] = useState<Record<string, string>>({});
  const [inv, setInv] = useState<Record<string, { qty: string; price: string }>>({});
  const [ref, setRef] = useState('');
  if (!po) return <Empty>PO not on this device.</Empty>;
  const fmt = (n: number) => formatMinor(n, po.currency);

  const receive = async () => {
    const lines = Object.entries(recv).filter(([, q]) => Number(q) > 0).map(([poLineId, q]) => ({ poLineId, qty: Number(q) }));
    if (!lines.length) return;
    await syncManager.enqueue('receipt', 'record', { id: crypto.randomUUID(), poId: po.id, lines });
    setRecv({});
  };

  const invLines = Object.entries(inv).filter(([, v]) => Number(v.qty) > 0 && v.price).map(([poLineId, v]) => {
    let unitPrice = 0;
    try { unitPrice = toMinor(v.price, po.currency); } catch { /* typing */ }
    return { poLineId, qty: Number(v.qty), unitPrice };
  });
  const preview = invLines.length ? threeWayMatch(po.lines.map((l) => ({ id: l.id, unitPrice: l.unitPrice, receivedQty: l.receivedQty, invoicedQty: l.invoicedQty })), invLines, { priceBps: 200 }) : null;

  const capture = async () => {
    await syncManager.enqueue('invoice', 'match', { id: crypto.randomUUID(), poId: po.id, supplierInvoiceRef: ref, lines: invLines });
    setInv({});
    setRef('');
  };

  return (
    <>
      <Card title={`${po.poNo ?? 'PO (pending)'} · ${po.supplierCode}`} actions={<span className="tag">{po.status}</span>}>
        <table>
          <thead><tr><th>#</th><th>Item</th><th className="num">Ordered</th><th className="num">Received</th><th className="num">Invoiced</th><th className="num">Price</th><th className="num">Receive now</th></tr></thead>
          <tbody>
            {po.lines.map((l) => (
              <tr key={l.id}>
                <td>{l.lineNo}</td><td>{l.description}</td><td className="num">{l.qty}</td><td className="num">{l.receivedQty}</td><td className="num">{l.invoicedQty}</td><td className="num">{fmt(l.unitPrice)}</td>
                <td className="num"><input type="number" min={0} max={l.qty - l.receivedQty} value={recv[l.id] ?? ''} onChange={(e) => setRecv({ ...recv, [l.id]: e.target.value })} style={{ width: '5rem' }} disabled={l.receivedQty >= l.qty} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        <button style={{ marginTop: '0.5rem' }} onClick={() => void receive()}>Record goods receipt (storekeeper)</button>
      </Card>
      <Card title="Supplier invoice - three-way match (AP)">
        <Field label="Supplier invoice reference"><input value={ref} onChange={(e) => setRef(e.target.value.toUpperCase())} placeholder="INV_REF_0001" /></Field>
        <table>
          <thead><tr><th>Line</th><th className="num">Qty</th><th className="num">Unit price</th><th>Check</th></tr></thead>
          <tbody>
            {po.lines.map((l) => (
              <tr key={l.id}>
                <td>{l.lineNo}. {l.description}</td>
                <td className="num"><input type="number" min={0} value={inv[l.id]?.qty ?? ''} onChange={(e) => setInv({ ...inv, [l.id]: { qty: e.target.value, price: inv[l.id]?.price ?? '' } })} style={{ width: '5rem' }} /></td>
                <td className="num"><input inputMode="decimal" value={inv[l.id]?.price ?? ''} onChange={(e) => setInv({ ...inv, [l.id]: { qty: inv[l.id]?.qty ?? '', price: e.target.value } })} style={{ width: '7rem' }} /></td>
                <td>{preview?.lines.find((x) => x.poLineId === l.id)?.result ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {preview && <p className={preview.status === 'MATCHED' ? 'muted' : 'error'}>{preview.status} · {fmt(preview.invoiceTotal)} {preview.status !== 'MATCHED' && '- will be placed ON HOLD'}</p>}
        <button className="primary" disabled={!ref || !invLines.length} onClick={() => void capture()}>Capture invoice</button>
      </Card>
      {invoices.length > 0 && (
        <Card title="Invoices">
          <ul className="list">{invoices.map((i) => <li key={i.id}><span>{i.supplierInvoiceRef}</span><span className={`tag ${i.status === 'ON_HOLD' ? 'tag-danger' : 'tag-ok'}`}>{i.status}</span><strong>{fmt(i.total)}</strong></li>)}</ul>
        </Card>
      )}
    </>
  );
}
