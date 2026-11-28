import { useLiveQuery } from 'dexie-react-hooks';
import { formatMinor } from '@procurehub/shared';
import { Card, Empty } from '../components/ui';
import { db } from '../db/local';
import { useSession } from '../sync/session';
import { syncManager } from '../sync/manager';

export function Approvals() {
  const { actorId, roles } = useSession();
  const mine = roles.split(',');
  const inbox = useLiveQuery(
    () => db.requisitions.where('status').equals('PENDING').filter((r) => !!r.nextLevel && mine.includes(r.nextLevel.role) && r.requestedBy !== actorId && !r.decisions.some((d) => d.actorId === actorId)).toArray(),
    [actorId, roles],
    [],
  );

  const decide = async (id: string, level: number, decision: 'APPROVE' | 'REJECT') => {
    const comment = decision === 'REJECT' ? prompt('Reason for rejection') ?? undefined : undefined;
    await db.requisitions.update(id, { _pending: 1 });
    await syncManager.enqueue('requisition', 'decide', { requisitionId: id, level, decision, comment });
  };

  return (
    <Card title={`Approvals inbox (${inbox.length})`}>
      {inbox.length === 0 && <Empty>Nothing waiting for your roles ({roles}).</Empty>}
      <ul className="list">
        {inbox.map((r) => (
          <li key={r.id}>
            <div>
              <strong>{r.reqNo} · {r.costCenter} · {formatMinor(r.total, r.currency)}</strong>
              <p className="muted">{r.justification} — by {r.requestedBy}, level {r.nextLevel?.level} of {r.requiredLevels.length}</p>
              <p className="muted">{r.lines.map((l) => `${l.qty}× ${l.description}`).join(', ')}</p>
            </div>
            <div className="row">
              <button className="danger" disabled={!!r._pending} onClick={() => void decide(r.id, r.nextLevel!.level, 'REJECT')}>Reject</button>
              <button className="primary" disabled={!!r._pending} onClick={() => void decide(r.id, r.nextLevel!.level, 'APPROVE')}>Approve</button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
