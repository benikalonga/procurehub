import { useLiveQuery } from 'dexie-react-hooks';
import { formatMinor } from '@procurehub/shared';
import { Card } from '../components/ui';
import { db } from '../db/local';

export function Budgets() {
  const budgets = useLiveQuery(() => db.budgets.toArray(), [], []);
  return (
    <Card title="Budget utilisation">
      <table>
        <thead><tr><th>Cost center</th><th>Year</th><th className="num">Budget</th><th className="num">Committed</th><th className="num">Actual</th><th className="num">Available</th><th>Used</th></tr></thead>
        <tbody>
          {budgets.map((b) => {
            const used = b.amount ? Math.round((100 * (b.committed + b.actual)) / b.amount) : 0;
            return (
              <tr key={b.id}>
                <td>{b.costCenter}</td><td>{b.fiscalYear}</td>
                <td className="num">{formatMinor(b.amount, b.currency)}</td><td className="num">{formatMinor(b.committed, b.currency)}</td>
                <td className="num">{formatMinor(b.actual, b.currency)}</td><td className="num">{formatMinor(b.available, b.currency)}</td>
                <td><progress max={100} value={used} /> {used}%</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}
