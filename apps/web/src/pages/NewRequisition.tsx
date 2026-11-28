import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { formatMinor, requiredLevels, requisitionSubmitSchema, requisitionTotal, toMinor } from '@procurehub/shared';
import { Card, Field } from '../components/ui';
import { db, type Requisition } from '../db/local';
import { getSession } from '../sync/session';
import { syncManager } from '../sync/manager';

interface Draft { id: string; description: string; qty: string; price: string }
const blank = (): Draft => ({ id: crypto.randomUUID(), description: '', qty: '1', price: '' });

export function NewRequisition() {
  const nav = useNavigate();
  const budgets = useLiveQuery(() => db.budgets.toArray(), [], []);
  const policy = useLiveQuery(() => db.policies.get('USD'), []);
  const [budgetId, setBudgetId] = useState('');
  const [justification, setJustification] = useState('');
  const [neededBy, setNeededBy] = useState(new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10));
  const [lines, setLines] = useState<Draft[]>([blank()]);
  const [error, setError] = useState<string | null>(null);
  const budget = budgets.find((b) => b.id === budgetId);

  const parsed = lines.map((l) => {
    let unitPrice = 0;
    try { unitPrice = l.price ? toMinor(l.price, 'USD') : 0; } catch { /* typing */ }
    return { id: l.id, description: l.description, qty: Number(l.qty), unitPrice };
  });
  const total = requisitionTotal(parsed);
  const levels = policy ? requiredLevels(total, policy.levels) : [];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!budget) return setError('Choose a budget line');
    const input = requisitionSubmitSchema.safeParse({ id: crypto.randomUUID(), costCenter: budget.costCenter, fiscalYear: budget.fiscalYear, currency: budget.currency, justification, neededBy, lines: parsed });
    if (!input.success) return setError(input.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
    if (total > budget.available) return setError('Amount exceeds the available budget');
    const row: Requisition = { ...input.data, reqNo: null, total, requiredLevels: levels, status: 'PENDING', requestedBy: getSession().actorId, nextLevel: levels[0] ?? null, decisions: [], _pending: 1 };
    await db.transaction('rw', db.requisitions, db.outbox, async () => {
      await db.requisitions.put(row);
      await syncManager.enqueue('requisition', 'submit', input.data, { table: 'requisitions', id: row.id });
    });
    nav('/');
  };

  return (
    <Card title="New purchase requisition">
      <form className="form" onSubmit={submit}>
        <div className="grid">
          <Field label="Budget line">
            <select value={budgetId} onChange={(e) => setBudgetId(e.target.value)} required>
              <option value="">—</option>
              {budgets.map((b) => <option key={b.id} value={b.id}>{b.costCenter} {b.fiscalYear} · {formatMinor(b.available, b.currency)} left</option>)}
            </select>
          </Field>
          <Field label="Needed by"><input type="date" value={neededBy} onChange={(e) => setNeededBy(e.target.value)} /></Field>
        </div>
        <Field label="Justification"><textarea value={justification} onChange={(e) => setJustification(e.target.value)} rows={2} required minLength={5} /></Field>
        <table>
          <thead><tr><th>Description</th><th className="num">Qty</th><th className="num">Unit price</th><th className="num">Amount</th><th /></tr></thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={l.id}>
                <td><input value={l.description} onChange={(e) => setLines(lines.map((x, j) => (i === j ? { ...x, description: e.target.value } : x)))} required /></td>
                <td><input type="number" min={1} value={l.qty} onChange={(e) => setLines(lines.map((x, j) => (i === j ? { ...x, qty: e.target.value } : x)))} style={{ width: '5rem' }} /></td>
                <td><input inputMode="decimal" value={l.price} onChange={(e) => setLines(lines.map((x, j) => (i === j ? { ...x, price: e.target.value } : x)))} style={{ width: '8rem' }} required /></td>
                <td className="num">{formatMinor(parsed[i]!.qty * parsed[i]!.unitPrice, 'USD')}</td>
                <td>{lines.length > 1 && <button type="button" className="danger" onClick={() => setLines(lines.filter((_, j) => j !== i))}>✕</button>}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td colSpan={3}>Total</td><td className="num">{formatMinor(total, 'USD')}</td><td /></tr></tfoot>
        </table>
        <button type="button" onClick={() => setLines([...lines, blank()])}>+ Line</button>
        <p className="muted">Approval route: {levels.map((l) => l.role).join(' → ') || '—'}</p>
        {error && <p className="error">{error}</p>}
        <button className="primary">Submit for approval</button>
      </form>
    </Card>
  );
}
