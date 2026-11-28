import { useLiveQuery } from 'dexie-react-hooks';
import { formatMinor } from '@procurehub/shared';
import { Card, Empty, PendingTag } from '../components/ui';
import { db } from '../db/local';
import { useSession } from '../sync/session';

const TONE: Record<string, string> = { PENDING: 'tag-warn', APPROVED: 'tag-ok', ORDERED: 'tag-ok', REJECTED: 'tag-danger' };

export function Requisitions() {
  const { actorId } = useSession();
  const reqs = useLiveQuery(() => db.requisitions.where('requestedBy').equals(actorId).reverse().toArray(), [actorId], []);
  return (
    <Card title="My requisitions">
      {reqs.length === 0 && <Empty>You have not raised any requisitions.</Empty>}
      <ul className="list">
        {reqs.map((r) => (
          <li key={r.id}>
            <div>
              <strong>{r.reqNo ?? 'Draft'} · {r.costCenter}</strong> <PendingTag pending={r._pending} />
              <p className="muted">{r.justification}</p>
              <p className="muted">
                {r.requiredLevels.map((l) => {
                  const d = r.decisions.find((x) => x.level === l.level);
                  return `${l.role}: ${d ? d.decision : r.nextLevel?.level === l.level ? 'waiting' : '—'}`;
                }).join(' → ')}
              </p>
            </div>
            <div style={{ textAlign: 'right' }}>
              <strong>{formatMinor(r.total, r.currency)}</strong>
              <p><span className={`tag ${TONE[r.status] ?? ''}`}>{r.status}</span></p>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
