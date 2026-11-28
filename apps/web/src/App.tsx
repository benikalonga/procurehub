import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout, type NavItem } from './components/Layout';
import { Approvals } from './pages/Approvals';
import { Budgets } from './pages/Budgets';
import { NewRequisition } from './pages/NewRequisition';
import { Orders } from './pages/Orders';
import { PoDetail } from './pages/PoDetail';
import { Requisitions } from './pages/Requisitions';
import { Settings } from './pages/Settings';
import { SyncIssues } from './pages/SyncIssues';

const NAV: NavItem[] = [
  { to: '/', label: 'Requisitions' },
  { to: '/new', label: 'New request' },
  { to: '/approvals', label: 'Approvals' },
  { to: '/orders', label: 'Orders' },
  { to: '/budgets', label: 'Budgets' },
  { to: '/sync', label: 'Sync' },
  { to: '/settings', label: 'Settings' },
];

export function App() {
  return (
    <Layout title="ProcureHub" nav={NAV}>
      <Routes>
        <Route path="/" element={<Requisitions />} />
        <Route path="/new" element={<NewRequisition />} />
        <Route path="/approvals" element={<Approvals />} />
        <Route path="/orders" element={<Orders />} />
        <Route path="/orders/:id" element={<PoDetail />} />
        <Route path="/budgets" element={<Budgets />} />
        <Route path="/sync" element={<SyncIssues />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}
